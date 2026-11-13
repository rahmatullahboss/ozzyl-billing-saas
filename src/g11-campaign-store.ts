import {createHash} from 'node:crypto';
import {scopedTx} from './db.js';
import {withG11MarketingWriteTx,G11MarketingNotReady} from './g11-marketing-db.js';
import type {G11CampaignDraftReview} from '../shared/g11-campaign-draft.js';

export class G11CampaignStoreError extends Error {
  constructor(readonly statusCode:number,readonly code:string,message=code){
    super(message);this.name='G11CampaignStoreError';
  }
}
export type G11SavedCampaign=Readonly<{
  id:string;shopId:string;kind:string;channel:string;title:string;
  state:'DRAFT'|'SCHEDULED'|'PAUSED'|'CANCELLED'|'COMPLETED';
  startsAt:string;endsAt:string;budgetMinor:string;
  reservedMinor:string;spentMinor:string;killSwitch:true;
}>;
export type G11CampaignCreateReceipt=Readonly<{
  created:boolean;campaign:G11SavedCampaign;
  sendingEnabled:false;providerConfigured:false;
}>;
type Row={
  id:string;shop_id:string;kind:string;channel:string;title:string;
  state:G11SavedCampaign['state'];starts_at:Date|string;ends_at:Date|string;
  budget_minor:string;reserved_minor:string;spent_minor:string;kill_switch:boolean;
};
function present(row:Row):G11SavedCampaign{
  // Do not claim any draft is sendable even if a future schema writes a flag.
  if(!row.kill_switch)throw new G11CampaignStoreError(409,'G11_DRAFT_KILL_SWITCH_INTEGRITY');
  return {id:row.id,shopId:row.shop_id,kind:row.kind,channel:row.channel,
    title:row.title,state:row.state,startsAt:new Date(row.starts_at).toISOString(),
    endsAt:new Date(row.ends_at).toISOString(),budgetMinor:String(row.budget_minor),
    reservedMinor:String(row.reserved_minor),spentMinor:String(row.spent_minor),
    killSwitch:true};
}
async function ownerInTx(
  tx:{query:(sql:string,params:unknown[])=>Promise<{rows:readonly {role:string}[]}>},
  shopId:string,userId:string
):Promise<void>{
  const result=await tx.query(`
    SELECT role FROM memberships WHERE shop_id=$1 AND user_id=$2
       AND role='OWNER' AND active=true AND invite_revoked_at IS NULL LIMIT 1
  `,[shopId,userId]);
  if(result.rows[0]?.role!=='OWNER')
    throw new G11CampaignStoreError(403,'G11_OWNER_REQUIRED','দোকানের মালিকের অনুমতি প্রয়োজন');
}
function friendlyDbError(e:unknown):never{
  if(e instanceof G11CampaignStoreError)throw e;
  if(e instanceof G11MarketingNotReady)
    throw new G11CampaignStoreError(503,e.code,'Campaign draft storage is not activated');
  const code=(e as {code?:string})?.code;
  if(code==='42P01'||code==='42703')
    throw new G11CampaignStoreError(503,'G11_CAMPAIGN_SCHEMA_NOT_REGISTERED',
      'Campaign candidate migration is awaiting A00 registration');
  if(code==='40001')
    throw new G11CampaignStoreError(409,'G11_CAMPAIGN_RETRY','দয়া করে একই request key দিয়ে আবার চেষ্টা করুন');
  throw e;
}
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function saveG11CampaignDraft(
  shopId:string,ownerId:string,draft:G11CampaignDraftReview,requestKey:string
):Promise<G11CampaignCreateReceipt>{
  if(!UUID.test(requestKey)||draft.shopId!==shopId||
     draft.previewOnly!==true||draft.sendingEnabled!==false||
     draft.approvalStatus!=='NOT_REQUESTED')
    throw new G11CampaignStoreError(422,'G11_CAMPAIGN_DRAFT_INVALID');
  if(draft.channel!=='SMS'&&draft.channel!=='WHATSAPP')
    throw new G11CampaignStoreError(422,'G11_CHANNEL_NOT_SUPPORTED');
  if(draft.kind==='BIRTHDAY')
    throw new G11CampaignStoreError(422,'G11_BIRTHDAY_PROOF_NOT_READY');
  const fingerprint=createHash('sha256').update(JSON.stringify(draft)).digest('hex');
  try{return await withG11MarketingWriteTx(shopId,async tx=>{
    await ownerInTx(tx,shopId,ownerId);
    if(draft.productId!==null){
      const product=await tx.query(`
        SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2 AND active=true
      `,[shopId,draft.productId]);
      if(product.rowCount!==1)
        throw new G11CampaignStoreError(422,'G11_PRODUCT_NOT_AVAILABLE');
    }
    const existing=await tx.query<Row&{request_fingerprint:string}>(`
      SELECT * FROM g11_campaigns WHERE shop_id=$1 AND created_by=$2 AND request_key=$3
    `,[shopId,ownerId,requestKey]);
    if(existing.rows[0]){
      if(existing.rows[0].request_fingerprint!==fingerprint)
        throw new G11CampaignStoreError(409,'G11_CAMPAIGN_IDEMPOTENCY_CONFLICT');
      return {created:false,campaign:present(existing.rows[0]),
        sendingEnabled:false,providerConfigured:false};
    }
    const inserted=await tx.query<Row>(`
      INSERT INTO g11_campaigns(shop_id,created_by,request_key,request_fingerprint,
        kind,channel,purpose,segment,window_days,language,title,body,product_id,
        starts_at,ends_at,estimated_unit_cost_minor,budget_minor)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
        $14::timestamptz,$15::timestamptz,$16::bigint,$17::bigint)
      ON CONFLICT(shop_id,created_by,request_key) DO NOTHING
      RETURNING *
    `,[shopId,ownerId,requestKey,fingerprint,draft.kind,draft.channel,
      draft.purpose,draft.segment,draft.windowDays,draft.language,
      draft.title,draft.body,draft.productId,draft.startsAt,draft.endsAt,
      draft.estimatedUnitCostMinor,draft.budgetMinor]);
    if(inserted.rows[0])return {created:true,campaign:present(inserted.rows[0]),
      sendingEnabled:false,providerConfigured:false};
    const winner=await tx.query<Row&{request_fingerprint:string}>(`
      SELECT * FROM g11_campaigns WHERE shop_id=$1 AND created_by=$2 AND request_key=$3
    `,[shopId,ownerId,requestKey]);
    if(!winner.rows[0]||winner.rows[0].request_fingerprint!==fingerprint)
      throw new G11CampaignStoreError(409,'G11_CAMPAIGN_IDEMPOTENCY_CONFLICT');
    return {created:false,campaign:present(winner.rows[0]),
      sendingEnabled:false,providerConfigured:false};
  });}catch(e){friendlyDbError(e);}
}

export async function listG11CampaignDrafts(
  shopId:string,ownerId:string
):Promise<Readonly<{campaigns:readonly G11SavedCampaign[];sendingEnabled:false}>>{
  try{return await scopedTx(shopId,async tx=>{
    await ownerInTx(tx,shopId,ownerId);
    const q=await tx.query<Row>(`
      SELECT * FROM g11_campaigns WHERE shop_id=$1 AND created_by=$2
      ORDER BY created_at DESC,id DESC LIMIT 50
    `,[shopId,ownerId]);
    return {campaigns:q.rows.map(present),sendingEnabled:false};
  },{isolation:'REPEATABLE READ',readOnly:true});}catch(e){friendlyDbError(e);}
}
