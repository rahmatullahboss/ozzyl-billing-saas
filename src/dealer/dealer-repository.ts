import { createHmac, randomUUID } from 'node:crypto';
import { pool } from '../db.js';
import type { PoolClient } from 'pg';
import { HttpError } from '../http-error.js';
import { canonicalHash, type Application, type LeadInput } from './dealer-schema.js';

/** Dealer control-plane tables are GLOBAL, not governed by shop RLS. No POS money tables. */
export type ControlTx=PoolClient;
export async function controlTx<T>(handler:(tx:ControlTx)=>Promise<T>):Promise<T>{
  const tx=await pool.connect();
  try {
    await tx.query('BEGIN');
    await tx.query("SET LOCAL lock_timeout='3s'");
    await tx.query("SET LOCAL statement_timeout='12s'");
    const result=await handler(tx);
    await tx.query('COMMIT');
    return result;
  }catch(error){await tx.query('ROLLBACK').catch(()=>undefined);throw error;}
  finally{tx.release();}
}
const hmac=(secret:string,value:string)=>createHmac('sha256',secret).update(value).digest('hex');
const missing=():never=>{throw new HttpError(404,'NOT_FOUND','তথ্য পাওয়া যায়নি');};
export async function audit(tx:ControlTx,actorId:string,kind:string,targetId:string,reason:string,detail:Record<string,unknown>={}){
  await tx.query(
    'INSERT INTO dealer_events(actor_user_id,kind,target_id,reason,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [actorId,kind,targetId,reason,JSON.stringify(detail)]);
}
/** Claims an immutable operator request; ON CONFLICT waits for any racing commit. */
export async function adminCommand<T,TInput extends {requestKey:string}>(tx:ControlTx,actorId:string,kind:string,input:TInput,
  perform:()=>Promise<T>):Promise<T>{
  const hash=canonicalHash({kind,input});
  await tx.query(
    'INSERT INTO dealer_command_requests(actor_user_id,request_key,kind,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [actorId,input.requestKey,kind,hash]);
  const previous=await tx.query(
    'SELECT kind,request_hash,response_json FROM dealer_command_requests WHERE actor_user_id=$1 AND request_key=$2 FOR UPDATE',
    [actorId,input.requestKey]);
  if(previous.rows[0]?.request_hash!==hash || previous.rows[0]?.kind!==kind)
    throw new HttpError(409,'IDEMPOTENCY_MISMATCH','একই অনুরোধ আইডিতে ভিন্ন পরিবর্তন');
  if(previous.rows[0]?.response_json!==null && previous.rows[0]?.response_json!==undefined)
    return previous.rows[0].response_json as T;
  const result=await perform();
  await tx.query('UPDATE dealer_command_requests SET response_json=$3::jsonb WHERE actor_user_id=$1 AND request_key=$2',
    [actorId,input.requestKey,JSON.stringify(result)]);
  return result;
}
/** The two receipt tables are INSERT+SELECT-only for the app role. A completed
 * receipt is immutable; uniqueness + INSERT ... ON CONFLICT DO NOTHING serializes
 * competing creators and waits for their commit. SELECT FOR SHARE would require
 * UPDATE privilege on those tables without adding useful replay protection.
 * Keep actual mutations under the same transaction; never add app UPDATE grants.
 */
/** Each successful new request key gets a distinct persisted receipt; duplicate contacts cannot be enumerated. */
export async function persistApplication(tx:ControlTx,input:Application,secret:string,retentionDays:number){
  const {requestKey,...fields}=input;
  const keyHash=hmac(secret,'public-request:' + requestKey);
  const requestHash=canonicalHash(fields);
  const old=await tx.query('SELECT id,request_hash FROM dealer_application_receipts WHERE request_key_hash=$1',[keyHash]);
  if(old.rowCount){
    if(old.rows[0].request_hash!==requestHash)
      throw new HttpError(409,'IDEMPOTENCY_MISMATCH','অনুরোধের তথ্য পরিবর্তিত হয়েছে');
    return {requestId:old.rows[0].id as string,received:true as const};
  }
  const phoneFingerprint=hmac(secret,'public-phone:'+input.phone);
  const created=await tx.query(
    "INSERT INTO dealer_applications(contact_fingerprint,name,phone,preferred_area,business_name,email,message,privacy_version,marketing_consent,purge_after) "+
    "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+($10::integer * interval '1 day')) "+
    'ON CONFLICT (contact_fingerprint) DO NOTHING RETURNING id',
    [phoneFingerprint,input.name,input.phone,input.preferredArea,input.businessName||null,input.email||null,
      input.message||null,input.privacyConsent.version,input.marketingConsent,retentionDays]);
  const applicant=created.rows[0]?.id ?? (await tx.query(
    'SELECT id FROM dealer_applications WHERE contact_fingerprint=$1',[phoneFingerprint])).rows[0]?.id;
  if(!applicant)throw new Error('application contact resolution failed');
  const id=randomUUID();
  const receipt=await tx.query(
    "INSERT INTO dealer_application_receipts(id,application_id,request_key_hash,request_hash,privacy_version,marketing_consent,purge_after) "+
    "VALUES($1,$2,$3,$4,$5,$6,now()+($7::integer * interval '1 day')) ON CONFLICT (request_key_hash) DO NOTHING RETURNING id",
    [id,applicant,keyHash,requestHash,input.privacyConsent.version,input.marketingConsent,retentionDays]);
  if(receipt.rowCount)return {requestId:id,received:true as const};
  const replay=await tx.query('SELECT id,request_hash FROM dealer_application_receipts WHERE request_key_hash=$1',[keyHash]);
  if(replay.rows[0]?.request_hash!==requestHash)
    throw new HttpError(409,'IDEMPOTENCY_MISMATCH','অনুরোধের তথ্য পরিবর্তিত হয়েছে');
  return {requestId:replay.rows[0].id as string,received:true as const};
}
export async function persistLead(tx:ControlTx,dealerId:string,actorId:string,input:LeadInput,secret:string){
  const {requestKey,...fields}=input, hash=canonicalHash(fields);
  const keyHash=hmac(secret,'lead-key:'+dealerId+':'+requestKey);
  const previous=await tx.query(
    'SELECT lead_id,request_hash FROM dealer_lead_requests WHERE dealer_id=$1 AND request_key_hash=$2',
    [dealerId,keyHash]);
  if(previous.rowCount){
    if(previous.rows[0].request_hash!==hash)throw new HttpError(409,'IDEMPOTENCY_MISMATCH','একই আইডিতে ভিন্ন লিড');
    return {id:previous.rows[0].lead_id as string,status:'SUBMITTED' as const,replayed:true};
  }
  const contact=hmac(secret,'lead-phone:'+dealerId+':'+input.prospectPhone);
  const result=await tx.query(
    "INSERT INTO dealer_leads(dealer_id,created_by,prospect_name,prospect_phone,preferred_area,business_name,message,consent_reference,contact_fingerprint,request_key_hash,request_hash) "+
    "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (dealer_id,contact_fingerprint) DO NOTHING RETURNING id",
    [dealerId,actorId,input.prospectName,input.prospectPhone,input.preferredArea,input.businessName||null,
      input.message||null,input.consentRef,contact,keyHash,hash]);
  const existing=result.rows[0]?.id ? null : await tx.query(
    'SELECT id FROM dealer_leads WHERE dealer_id=$1 AND contact_fingerprint=$2',[dealerId,contact]);
  const leadId=(result.rows[0]?.id ?? existing?.rows[0]?.id) as string|undefined;
  if(!leadId)throw new HttpError(404,'NOT_FOUND','তথ্য পাওয়া যায়নি');
  const saved=await tx.query(
    'INSERT INTO dealer_lead_requests(dealer_id,request_key_hash,request_hash,lead_id,consent_reference) '+
    'VALUES($1,$2,$3,$4,$5) ON CONFLICT (dealer_id,request_key_hash) DO NOTHING RETURNING lead_id',
    [dealerId,keyHash,hash,leadId,input.consentRef]);
  if(!saved.rowCount){
    const replay=await tx.query(
      'SELECT lead_id,request_hash FROM dealer_lead_requests WHERE dealer_id=$1 AND request_key_hash=$2',
      [dealerId,keyHash]);
    if(replay.rows[0]?.request_hash!==hash)
      throw new HttpError(409,'IDEMPOTENCY_MISMATCH','একই আইডিতে ভিন্ন লিড');
    return {id:replay.rows[0].lead_id as string,status:'SUBMITTED' as const,replayed:true};
  }
  if(result.rowCount)
    await audit(tx,actorId,'LEAD_SUBMITTED',leadId,'Dealer submitted own lead',{dealerId});
  return {id:leadId,status:'SUBMITTED' as const,replayed:!result.rowCount};
}
export async function getDealer(tx:ControlTx,dealerId:string,lock=false){
  const r=await tx.query(
    'SELECT id,display_name,legal_name,phone,email,status,created_at FROM dealers WHERE id=$1'+(lock?' FOR UPDATE':''),
    [dealerId]);
  if(!r.rowCount)missing();
  return r.rows[0];
}
export async function getActiveDealer(tx:ControlTx,id:string){
  const r=await tx.query("SELECT id FROM dealers WHERE id=$1 AND status='ACTIVE' FOR SHARE",[id]);
  if(!r.rowCount)throw new HttpError(409,'DEALER_INACTIVE','ডিলার সক্রিয় নয়');
}
export async function getSignedContract(tx:ControlTx,dealerId:string){
  // App role has no UPDATE on immutable contracts. Scoped SECURITY DEFINER
  // takes FOR SHARE locks to serialize against owner-side revocation.
  const r=await tx.query(
    'SELECT contract_id,term_start,term_end FROM public.dealer_lock_signed_contract($1)',[dealerId]);
  if(!r.rowCount)throw new HttpError(409,'CONTRACT_REQUIRED','সক্রিয় অনুমোদিত চুক্তি প্রয়োজন');
  return {id:r.rows[0].contract_id as string,
    termStart:r.rows[0].term_start as Date,termEnd:r.rows[0].term_end as Date};
}
export async function listDealers(cursor:string|undefined,limit:number,status:string,tx?:ControlTx){
  const r=await (tx??pool).query(
    'SELECT id,display_name,status,created_at FROM dealers WHERE ($1::uuid IS NULL OR id>$1::uuid) '+
    'AND ($2::text=$3 OR status=$2) ORDER BY id LIMIT $4',
    [cursor??null,status,'ALL',limit+1]);
  return page(r.rows,limit,'dealers');
}
export function page(rows:Record<string,unknown>[],limit:number,key:string){
  const hasNext=rows.length>limit,items=rows.slice(0,limit);
  return {[key]:items,hasNext,nextCursor:hasNext?items[items.length-1].id as string:null};
}
export async function listApplications(cursor:string|undefined,limit:number,tx?:ControlTx){
  const r=await (tx??pool).query(
    "SELECT a.id,a.name,a.phone,a.email,a.preferred_area,a.business_name, "+
    "COALESCE(rc.privacy_version,a.privacy_version) AS privacy_version, "+
    "COALESCE(rc.marketing_consent,a.marketing_consent) AS marketing_consent, "+
    "a.status,a.created_at,a.purge_after FROM dealer_applications a "+
    "LEFT JOIN LATERAL (SELECT r.privacy_version,r.marketing_consent "+
    "FROM dealer_application_receipts r WHERE r.application_id=a.id "+
    "ORDER BY r.accepted_at DESC,r.id DESC LIMIT 1) rc ON true "+
    'WHERE a.purge_after>now() AND ($1::uuid IS NULL OR a.id>$1::uuid) ORDER BY a.id LIMIT $2',[cursor??null,limit+1]);
  return page(r.rows,limit,'applications');
}
/** Admin-only minimal catalog, never treat a catalog row as proof of shop geography. */
export async function listActiveTerritoryCatalog(cursor:string|undefined,limit:number,tx:ControlTx){
  const r=await tx.query(
    'SELECT id,code,display_name FROM dealer_territories WHERE active=true '+
    'AND ($1::uuid IS NULL OR id>$1::uuid) ORDER BY id LIMIT $2',
    [cursor??null,limit+1]);
  return page(r.rows,limit,'territories');
}
/** Only the explicitly selected dealer's grants. No shop, customer or financial data. */
export async function listAdminTerritoryGrants(dealerId:string,cursor:string|undefined,limit:number,tx:ControlTx){
  const r=await tx.query(
    'SELECT g.id,g.territory_id,t.code,t.display_name,g.contract_id,g.effective_from,'+
    'g.effective_to,g.exclusive,g.status FROM dealer_territory_grants g '+
    'JOIN dealer_territories t ON t.id=g.territory_id WHERE g.dealer_id=$1 '+
    'AND ($2::uuid IS NULL OR g.id>$2::uuid) ORDER BY g.id LIMIT $3',
    [dealerId,cursor??null,limit+1]);
  return page(r.rows,limit,'grants');
}
export async function listTerritories(dealerId:string,cursor:string|undefined,limit:number,tx?:ControlTx){
  const r=await (tx??pool).query(
    "SELECT g.id,t.code,t.display_name,g.effective_from,g.effective_to,g.exclusive "+
    'FROM dealer_territory_grants g JOIN dealer_territories t ON t.id=g.territory_id '+
    "WHERE g.dealer_id=$1 AND g.status='ACTIVE' AND ($2::uuid IS NULL OR g.id>$2::uuid) "+
    'ORDER BY g.id LIMIT $3',[dealerId,cursor??null,limit+1]);
  return page(r.rows,limit,'territories');
}
export async function listOwnShops(dealerId:string,cursor:string|undefined,limit:number,tx?:ControlTx){
  const r=await (tx??pool).query(
    "SELECT a.id,a.shop_id,s.name AS shop_name,a.effective_from, "+
    "CASE WHEN s.subscription_disabled_at IS NOT NULL THEN 'DISABLED' "+
    "WHEN s.subscription_mode='ONGOING' THEN 'ONGOING_UNVERIFIED' "+
    "WHEN s.active_until<=now() THEN 'EXPIRED' "+
    "WHEN s.subscription_kind='TRIAL' THEN 'TRIAL' ELSE 'ACTIVE_UNVERIFIED' END AS subscription_indicator "+
    'FROM dealer_shop_attributions a JOIN shops s ON s.id=a.shop_id '+
    'WHERE a.dealer_id=$1 AND a.effective_from<=now() AND (a.effective_to IS NULL OR a.effective_to>now()) '+
    'AND ($2::uuid IS NULL OR a.id>$2::uuid) ORDER BY a.id LIMIT $3',
    [dealerId,cursor??null,limit+1]);
  return page(r.rows,limit,'shops');
}
export async function listOwnLeads(dealerId:string,cursor:string|undefined,limit:number,tx?:ControlTx){
  const r=await (tx??pool).query(
    'SELECT id,prospect_name,preferred_area,business_name,status,created_at FROM dealer_leads '+
    'WHERE dealer_id=$1 AND ($2::uuid IS NULL OR id>$2::uuid) ORDER BY id LIMIT $3',
    [dealerId,cursor??null,limit+1]);
  return page(r.rows,limit,'leads');
}
export async function listContracts(dealerId:string,cursor:string|undefined,limit:number,tx?:ControlTx){
  const r=await (tx??pool).query(
    'SELECT id,version,status,term_start,term_end,terms_hash,fee_quote_minor::text AS fee_quote_minor,'+
    'commission_bps,created_at FROM dealer_contracts '+
    'WHERE dealer_id=$1 AND ($2::uuid IS NULL OR id>$2::uuid) ORDER BY id LIMIT $3',
    [dealerId,cursor??null,limit+1]);
  return page(r.rows,limit,'contracts');
}
export async function dealerAnalytics(tx?:ControlTx){
  const r=await (tx??pool).query(
    "SELECT (SELECT count(*)::int FROM dealers WHERE status='ACTIVE') AS active_dealers,"+
    "(SELECT count(*)::int FROM dealer_shop_attributions WHERE effective_from<=now() "+
    "AND (effective_to IS NULL OR effective_to>now())) AS attributed_shops,"+
    "(SELECT count(*)::int FROM dealer_leads) AS submitted_leads");
  return {...r.rows[0],activePaidShops:null,eligibleCollectionMinor:null,commissionMinor:null,
    collectionVerified:false};
}
