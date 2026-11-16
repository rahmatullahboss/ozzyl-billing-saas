// Disposable-only PostgreSQL 18 adversarial safety tests. A00 must reserve and
// apply the unnumbered candidate in a disposable DB before running this script.
// NEVER point this at shared/local customer, production, or restored real data.
import pg from 'pg';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
if(process.env.OZZYL_PHARMACY_POST094_DISPOSABLE_QA!=='1'||
   process.env.NODE_ENV==='production')throw Error('PHARMACY_POST094_QA_DISABLED');
const ownerUrl=new URL(process.env.DATABASE_OWNER_URL||'');
const appUrl=new URL(process.env.DATABASE_URL||'');
for(const uri of [ownerUrl,appUrl]){
  if(uri.protocol!=='postgres:'||uri.hostname!=='127.0.0.1'||
     uri.port!=='55559'||uri.pathname!=='/pharmacy_post094_qa'||
     uri.password||uri.search||uri.hash)
    throw Error('PHARMACY_POST094_DISPOSABLE_PG18_ONLY');
}
if(ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app')
  throw Error('PHARMACY_POST094_QA_CREDENTIALS_INVALID');
const owner=new pg.Client({connectionString:ownerUrl.toString()});
const app=new pg.Client({connectionString:appUrl.toString()});
let httpApp;
const unique=()=>randomBytes(7).toString('hex');
const assert=(valid,message)=>{if(!valid)throw Error('PHARMACY_POST094_QA_FAIL '+message)};
let groups=0;
function pass(name){groups++;console.log('PASS '+name);}
async function failExpected(connection,run,message,errCode){
  await connection.query('SAVEPOINT qa_negative');
  let denied=false;
  try{await run();}
  catch(e){denied=!errCode||e.code===errCode;}
  finally{
    await connection.query('ROLLBACK TO SAVEPOINT qa_negative');
    await connection.query('RELEASE SAVEPOINT qa_negative');
  }
  assert(denied,message);
}
async function tenant(label){
  const user=(await owner.query(
    "INSERT INTO users(email,display_name,password_hash,email_verified_at) "+
    "VALUES($1,$2,'!QA_ONLY!',now()) RETURNING id",
    [label+'-'+unique()+'@example.invalid',label])).rows[0].id;
  const shop=(await owner.query(
    "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) "+
    "VALUES($1,$2,$3,now()+interval '30 days',true) RETURNING id",
    ['pharmacy-post094-'+unique(),label,user])).rows[0].id;
  await owner.query(
    "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
    [shop,user]);
  return {shop,user};
}
try{
  await owner.connect();await app.connect();
  const dbVersion=await owner.query("SHOW server_version_num");
  assert(Number(dbVersion.rows[0].server_version_num)>=180000,'PG18 required');
  const schema=await owner.query(
    "SELECT to_regclass('public.pharmacy_lot_custody_actions') IS NOT NULL AS custody,"+
    "to_regclass('public.pharmacy_supplier_lot_return_evidence') IS NOT NULL AS supplier,"+
    "to_regclass('public.pharmacy_operator_verification_requests') IS NOT NULL AS operator");
  assert(schema.rows[0].custody&&schema.rows[0].supplier&&schema.rows[0].operator,
    'A00-numbered post-094 candidate not applied');
  pass('real_PG18_candidate_schema_present');
  const triggers=await owner.query(
    "SELECT tgname FROM pg_trigger WHERE tgrelid='stock_movements'::regclass AND NOT tgisinternal");
  const names=new Set(triggers.rows.map(r=>r.tgname));
  assert(names.has('pharmacy_post094_stock_guard')&&names.has('pharmacy_post094_supplier_return')&&
    names.has('pharmacy094_original_lot_return'),'required movement triggers');
  pass('single_canonical_stock_writer_and_exact_original_return_triggers');

  await owner.query('BEGIN');
  const a=await tenant('Custody A'),b=await tenant('Custody B');
  const cashier=(await owner.query(
    "INSERT INTO users(email,display_name,password_hash,email_verified_at) "+
    "VALUES($1,'QA Pharmacy Cashier','!QA_ONLY!',now()) RETURNING id",
    ['cashier-'+unique()+'@example.invalid'])).rows[0].id;
  await owner.query(
    "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
    [a.shop,cashier]);
  const reviewer=(await owner.query(
    "INSERT INTO users(email,display_name,password_hash,email_verified_at) "+
    "VALUES($1,'Independent QA Reviewer','!QA_ONLY!',now()) RETURNING id",
    ['reviewer-'+unique()+'@example.invalid'])).rows[0].id;
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  const product=(await owner.query(
    "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,"+
    "track_stock,stock_on_hand) VALUES($1,'Synthetic OTC QA',$2,100,'PCS',true,0) RETURNING id",
    [a.shop,'PHARMA-POST094-'+unique()])).rows[0].id;
  await owner.query(
    "UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() "+
    "WHERE singleton_id=1",[reviewer]);
  await owner.query(
    "INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,"+
    "regulatory_reference,regulatory_verified_by,regulatory_verified_at,"+
    "enabled,approved_by,approved_at) "+
    "VALUES($1,$2,'OTC','SYNTHETIC-TEST-NOT-DGDA',$3,now(),true,$3,now())",
    [a.shop,product,reviewer]);
  await owner.query('COMMIT');
  pass('synthetic_independently_approved_disposable_eligibility_only');

  await owner.query('BEGIN');
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  await failExpected(owner,()=>owner.query(
    'INSERT INTO pharmacy_batches(shop_id,product_id,batch_number,expires_on,'+
    'evidence_reference,created_by) VALUES($1,$2,$3,CURRENT_DATE+100,$4,$5)',
    [a.shop,product,'NO-GRN','NO-GRN-SYNTHETIC-TEST',a.user]),
    'unprovenanced batch must reject','23514');
  await failExpected(owner,()=>owner.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,"+
    "delta_pieces,before_pieces,after_pieces,reason) "+
    "VALUES($1,$2,$3,'IN',5,0,5,'Unprovenanced receipt')",
    [a.shop,product,a.user]),'unprovenanced canonical IN must reject','23514');
  await failExpected(owner,()=>owner.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,"+
    "delta_pieces,before_pieces,after_pieces,reason) "+
    "VALUES($1,$2,$3,'CORRECTION',5,0,5,'Forged inventory correction')",
    [a.shop,product,a.user]),'correction must reject','23514');
  await failExpected(owner,()=>owner.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,"+
    "delta_pieces,before_pieces,after_pieces,reason) "+
    "VALUES($1,$2,$3,'DAMAGE',-1,1,0,'No evidence no destruction')",
    [a.shop,product,a.user]),'damage without custody evidence must reject','23514');
  const physical=(await owner.query(
    "SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2",
    [a.shop,product])).rows[0].n;
  assert(physical===0,'failed movement may never create physical stock');
  await owner.query('COMMIT');
  pass('GRN_IN_correction_and_damage_fail_closed_with_atomic_stock_conservation');

  await app.query('BEGIN');
  await app.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  await failExpected(app,()=>app.query(
    'INSERT INTO pharmacy_operator_verification_requests('+
    'shop_id,operator_user_id,requested_by,credential_reference,status,'+
    'verified_by,verified_at,authority_reference) '+
    "VALUES($1,$2,$2,'QA-OP-REFERENCE','VERIFIED',$3,now(),'FAKE-MERCHANT')",
    [a.shop,a.user,a.user]),'merchant may not self-verify','23514');
  await app.query(
    'INSERT INTO pharmacy_operator_verification_requests('+
    'shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$2,$3)',
    [a.shop,a.user,'SYNTHETIC-OP-CREDENTIAL-QA']);
  await app.query('COMMIT');
  await app.query('BEGIN');
  await app.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  await failExpected(app,()=>app.query(
    "UPDATE pharmacy_operator_verification_requests SET status='VERIFIED' "+
    "WHERE shop_id=$1 AND operator_user_id=$2",[a.shop,a.user]),
    'ordinary app cannot approve legal operator','42501');
  await app.query('COMMIT');
  pass('merchant_operator_request_allowed_but_verification_must_be_independent');

  await owner.query('BEGIN');
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  await failExpected(owner,()=>owner.query(
    'INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) '+
    'VALUES($1,$2,$2,true)',[a.shop,a.user]),
    'operator approval needs VERIFIED request','23514');
  await owner.query(
    "UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',"+
    "verified_by=$3,verified_at=now(),authority_reference='INDEPENDENT-QA-NOT-REAL' "+
    "WHERE shop_id=$1 AND operator_user_id=$2",
    [a.shop,a.user,reviewer]);
  await owner.query('INSERT INTO pharmacy_operator_approvals('+
    'shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)',[a.shop,a.user,reviewer]);
  await owner.query('COMMIT');
  pass('independent_verification_prerequisite_enforced_at_DB');

  await app.query('BEGIN READ ONLY');
  await app.query("SELECT set_config('app.shop_id',$1,true)",[b.shop]);
  const foreign=await app.query(
    'SELECT id FROM pharmacy_operator_verification_requests WHERE shop_id=$1',[a.shop]);
  assert(foreign.rows.length===0,'cross-shop operator records must be hidden by FORCE RLS');
  await app.query('COMMIT');
  pass('cross_shop_FORCE_RLS_denial');

  // Real Fastify injection against the same isolated PG18 source; repeated
  // concurrent requests must observe the one idempotency result.
  const token=randomBytes(32).toString('base64url');
  await owner.query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",
    [createHash('sha256').update(token).digest('hex'),a.user]);
  const {buildApp}=await import('../src/app.js');
  httpApp=await buildApp();await httpApp.ready();
  const headers={cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'};
  const base='/api/shops/'+a.shop+'/pharmacy';
  const candidate=await httpApp.inject({method:'GET',
    url:base+'/operator-candidates',headers});
  assert(candidate.statusCode===200,'operator candidate HTTP '+candidate.statusCode+' '+candidate.body);
  const blocked=await httpApp.inject({method:'POST',
    url:base+'/products/'+product+'/batches/receive',
    headers:{...headers,'idempotency-key':randomUUID()},
    payload:{batchNumber:'NON-GRN',expiresOn:'2029-01-01',receivedPieces:5,
      receiptEvidenceReference:'UNVERIFIED-HTTP-SOURCE',reason:'Without original GRN'}});
  assert(blocked.statusCode===409&&blocked.json().code==='PHARMACY_SUPPLIER_GRN_REQUIRED',
    'legacy unprovenanced receipt HTTP must fail 409');
  const foreignHttp=await httpApp.inject({method:'GET',
    url:'/api/shops/'+b.shop+'/pharmacy/batches',headers});
  assert(foreignHttp.statusCode===403,'cross-shop HTTP access must be denied');
  pass('real_HTTP_legacy_receiving_denial_shop_authorization_and_operators');

  const idem=randomUUID();
  const operatorPath=base+'/operators/'+cashier+'/verification-requests';
  const operatorHeaders={...headers,'idempotency-key':idem};
  const body={credentialReference:'SYNTHETIC-QA-OP-REFERENCE'};
  const [one,two]=await Promise.all([
    httpApp.inject({method:'POST',url:operatorPath,headers:operatorHeaders,payload:body}),
    httpApp.inject({method:'POST',url:operatorPath,headers:operatorHeaders,payload:body})
  ]);
  const statuses=[one.statusCode,two.statusCode].sort((a,b)=>a-b);
  assert(statuses[0]===200&&statuses[1]===201,
    'same-key concurrent operator requests must replay once '+statuses);
  assert(one.json().requestId===two.json().requestId,'replay identity stable');
  const tampered=await httpApp.inject({method:'POST',url:operatorPath,
    headers:operatorHeaders,payload:{credentialReference:'ALTERED-CREDENTIAL-REFERENCE'}});
  assert(tampered.statusCode===409,'idempotency mismatch must reject');
  const pending=await owner.query(
    "SELECT count(*)::int AS n FROM pharmacy_operator_verification_requests "+
    "WHERE shop_id=$1 AND operator_user_id=$2 AND status='PENDING'",[a.shop,cashier]);
  assert(pending.rows[0].n===1,'one pending record after concurrent API submissions');
  pass('real_HTTP_concurrent_idempotent_operator_request_replay');

  const source=await owner.query(
    "SELECT COUNT(*)::int AS count FROM pharmacy_batch_events e "+
    "WHERE e.shop_id=$1 AND e.product_id=$2",[a.shop,product]);
  assert(source.rows[0].count===0,'no phantom original sale/lot event');
  console.log(JSON.stringify({status:'PHARMACY_POST094_PG18_PASS',
    groups,realDb:true,externalApproval:false}));
}catch(error){
  console.error('PHARMACY_POST094_PG18_FAIL',String(error.code||'ERROR'),
    String(error.message||error).slice(0,1600));
  process.exitCode=1;
}finally{
  await httpApp?.close().catch(()=>{});
  await app.query('ROLLBACK').catch(()=>{});
  await owner.query('ROLLBACK').catch(()=>{});
  await app.end().catch(()=>{});
  await owner.end().catch(()=>{});
}
