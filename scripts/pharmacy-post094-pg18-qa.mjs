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
  await owner.query('BEGIN READ ONLY');
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  const pending=await owner.query(
    "SELECT count(*)::int AS n FROM pharmacy_operator_verification_requests "+
    "WHERE shop_id=$1 AND operator_user_id=$2 AND status='PENDING'",[a.shop,cashier]);
  assert(pending.rows[0].n===1,'one pending record after concurrent API submissions observed='+pending.rows[0].n);
  pass('real_HTTP_concurrent_idempotent_operator_request_replay');

  const source=await owner.query(
    "SELECT COUNT(*)::int AS count FROM pharmacy_batch_events e "+
    "WHERE e.shop_id=$1 AND e.product_id=$2",[a.shop,product]);
  assert(source.rows[0].count===0,'no phantom original sale/lot event');
  await owner.query('COMMIT');

  // Cross-feature live PG18 evidence: two real original supplier receipts,
  // FEFO checkout, recall/hold, disposal and exact-GRN supplier credit.
  const shopPost=async(method,route,payload,key)=>httpApp.inject({
    method,url:'/api/shops/'+a.shop+route,
    headers:{...headers,...(key?{'idempotency-key':key}:{})},
    ...(payload===undefined?{}:{payload})
  });
  const httpOk=(reply,status,phase)=>assert(reply.statusCode===status,
    phase+' expected '+status+' got '+reply.statusCode+' '+reply.body);
  const shopRead=async(sql,args=[])=>{
    await owner.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try{
      await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
      const rows=(await owner.query(sql,args)).rows;
      await owner.query('COMMIT');
      return rows;
    }catch(error){
      await owner.query('ROLLBACK').catch(()=>{});
      throw error;
    }
  };
  const supplier=await shopPost('POST','/suppliers',{
    name:'Synthetic original-lot supplier '+unique(),phone:'01712345678',
    contact:null,address:null
  });
  httpOk(supplier,201,'supplier create');
  const supplierId=supplier.json().supplier.id;
  const po=await shopPost('POST','/purchases',{
    supplierId,reference:'PHARMA-CUSTODY-QA-PO-'+unique(),note:null,
    lines:[{productId:product,packageLabel:'12 Tablet Strip',
      packQuantity:'2',contentQuantity:'12',unitCostMinor:12000}]
  },randomUUID());
  httpOk(po,201,'original supplier purchase order');
  const orderId=po.json().orderId;
  const poRead=await shopPost('GET','/purchases/'+orderId);
  httpOk(poRead,200,'supplier order read');
  const poLine=poRead.json().order.lines[0].purchaseOrderLineId;
  httpOk(await shopPost('POST','/purchases/'+orderId+'/confirm',{}),200,
    'supplier order confirm');
  const root='/purchases/'+orderId+'/receipts';
  const manufacturerReady=poRead.json().order.lines[0].manufacturerRequired===true;
  const manufacturer=manufacturerReady?{manufacturer:'Synthetic Manufacturer QA'}:{};
  const missing=await shopPost('POST',root,{
    reference:'NO-BATCH-'+unique(),
    lines:[{purchaseOrderLineId:poLine,receivePacks:'1'}]
  },randomUUID());
  assert(missing.statusCode===422 && missing.json().code==='PHARMACY_GRN_ORIGINAL_BATCH_REQUIRED',
    'no unprovenanced supplier stock may enter');
  const dateFromNow=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
  const expired=await shopPost('POST',root,{
    reference:'EXPIRED-'+unique(),
    lines:[{purchaseOrderLineId:poLine,receivePacks:'1',pharmacyBatch:{
      ...manufacturer,batchNumber:'EXPIRED-LOT',expiresOn:dateFromNow(-2),
      sourceReference:'EXPIRED-EVIDENCE-'+unique()}}]
  },randomUUID());
  assert(expired.statusCode===422,'expired original GRN receipt must reject');
  pass('PG18_original_GRN_missing_and_expired_fail_closed');

  const firstBody={reference:'LOT-OLDER-'+unique(),lines:[{
    purchaseOrderLineId:poLine,receivePacks:'1',pharmacyBatch:{
      ...manufacturer,batchNumber:'PHARMA-OLDER-'+unique(),expiresOn:dateFromNow(180),
      sourceReference:'ORIGINAL-GRN-OLDER-'+unique()}}]};
  if(manufacturerReady){
   const missingManufacturer=structuredClone(firstBody);delete missingManufacturer.lines[0].pharmacyBatch.manufacturer;
   const denied=await shopPost('POST',root,missingManufacturer,randomUUID());
   assert(denied.statusCode===422&&denied.json().code==='PHARMACY_GRN_MANUFACTURER_REQUIRED','new GRN requires manufacturer');
  }
  const firstKey=randomUUID();
  const first=await shopPost('POST',root,firstBody,firstKey);
  httpOk(first,201,'original lot one receipt');
  const replay=await shopPost('POST',root,firstBody,firstKey);
  httpOk(replay,200,'original lot one receipt replay');
  assert(first.json().receiptId===replay.json().receiptId,'GRN same-key replay same receipt');
  const second=await shopPost('POST',root,{
    reference:'LOT-NEWER-'+unique(),lines:[{
      purchaseOrderLineId:poLine,receivePacks:'1',pharmacyBatch:{
        ...manufacturer,batchNumber:'PHARMA-NEWER-'+unique(),expiresOn:dateFromNow(360),
        sourceReference:'ORIGINAL-GRN-NEWER-'+unique()}}]
  },randomUUID());
  httpOk(second,201,'original lot two receipt');
  const lotRows=await shopRead(
    'SELECT id,expires_on,saleable_pieces::int AS qty,purchase_receipt_line_id '+
    'FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 '+
    'ORDER BY expires_on,id',[a.shop,product]);
  assert(lotRows.length===2&&lotRows.every(x=>x.qty===12&&x.purchase_receipt_line_id),
    'two original GRN lots must be retained');
  pass('PG18_two_original_GRNs_idempotent_receipt_and_batch_provenance');

  const paidSale=await shopPost('POST','/bills',{
    customer:null,lines:[{description:'Synthetic OTC QA',quantity:'15',
      unitPriceMinor:100,productId:product}],
    payments:[{method:'CASH',amountMinor:1500}]
  },randomUUID());
  httpOk(paidSale,201,'FEFO canonical invoice');
  const remaining=await shopRead(
    'SELECT id,saleable_pieces::int AS qty FROM pharmacy_batches '+
    'WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id',[a.shop,product]);
  assert(remaining[0].qty===0&&remaining[1].qty===9,
    'FEFO must sell 12 from oldest original GRN and 3 from newer');
  pass('PG18_canonical_invoice_FEFO_two_original_lots');

  const newer=lotRows[1];
  const recallKey=randomUUID();
  const hold=await shopPost('POST','/pharmacy/lots/'+newer.id+'/hold',{
    kind:'RECALL',reason:'Synthetic verified recall isolates remaining lot',
    evidenceReference:'SYNTHETIC-RECALL-'+unique()
  },recallKey);
  httpOk(hold,201,'original-lot recall hold');
  const held=await shopRead(
    'SELECT b.saleable_pieces::int AS saleable,b.quarantined_pieces::int AS held,'+
    'b.recalled,p.stock_on_hand::int AS physical FROM pharmacy_batches b '+
    'JOIN catalog_products p ON p.shop_id=b.shop_id AND p.id=b.product_id '+
    'WHERE b.shop_id=$1 AND b.id=$2',[a.shop,newer.id]);
  assert(held[0].saleable===0&&held[0].held===9&&held[0].recalled&&
    held[0].physical===9,'recall holds original lot without changing physical balance');
  pass('PG18_recall_original_lot_hold_zero_physical_delta');
  const report=await shopPost('GET','/pharmacy/batches?productId='+product);
  httpOk(report,200,'shop-level pharmacy report');
  assert(report.json().scope==='SHOP_ONLY'&&report.json().truncated===false&&
    report.json().batches.some(x=>x.id===newer.id&&x.custody_status==='RECALLED'&&Number.isInteger(x.days_to_expiry)),
    'report holds recalled lot and distinguishes shop-only scope');
  const trace=await shopPost('GET','/pharmacy/lots/'+newer.id+'/trace?limit=1');
  httpOk(trace,200,'original lot trace first page');
  assert(trace.json().events.length===1&&trace.json().nextOffset===1&&!trace.json().currentLocationVerified,
    'paged trace never claims a current location');
  const nextTrace=await shopPost('GET','/pharmacy/lots/'+newer.id+'/trace?limit=1&offset=1');
  httpOk(nextTrace,200,'original lot trace second page');
  assert(nextTrace.json().events[0].kind==='SALE'&&nextTrace.json().events[0].invoice_id,
    'recall trace includes original invoice identity');
  const deniedTrace=await httpApp.inject({method:'GET',url:'/api/shops/'+b.shop+'/pharmacy/lots/'+newer.id+'/trace',headers});
  assert(deniedTrace.statusCode===403,'foreign shop trace must deny');
  pass('PG18_authenticated_shop_report_paginated_recall_invoice_trace_foreign_denial');

  const disposalBody={pieces:'4',reason:'Synthetic physically verified disposal evidence',
    evidenceReference:'SYNTHETIC-DISPOSAL-'+unique()};
  const disposalKey=randomUUID();
  const disposed=await shopPost('POST','/pharmacy/lots/'+newer.id+'/dispose',
    disposalBody,disposalKey);
  httpOk(disposed,201,'verified original-lot disposal');
  const disposedAgain=await shopPost('POST','/pharmacy/lots/'+newer.id+'/dispose',
    disposalBody,disposalKey);
  httpOk(disposedAgain,200,'disposed same-key replay');
  assert(disposedAgain.json().actionId===disposed.json().actionId,
    'disposal idempotency exact action');
  const afterDisposal=await shopRead(
    'SELECT b.quarantined_pieces::int AS held,b.saleable_pieces::int AS saleable,'+
    'p.stock_on_hand::int AS physical FROM pharmacy_batches b '+
    'JOIN catalog_products p ON p.shop_id=b.shop_id AND p.id=b.product_id '+
    'WHERE b.shop_id=$1 AND b.id=$2',[a.shop,newer.id]);
  assert(afterDisposal[0].held===5&&afterDisposal[0].saleable===0&&
    afterDisposal[0].physical===5,'disposal reduces physical stock once and exact lot');
  const tooMuch=await shopPost('POST','/pharmacy/lots/'+newer.id+'/dispose',{
    pieces:'6',reason:'Unallowable stock destruction quantity',
    evidenceReference:'SYNTHETIC-EXCESS-'+unique()
  },randomUUID());
  assert(tooMuch.statusCode===409,'excess disposal must fail atomically');
  pass('PG18_controlled_disposal_single_canonical_damage_and_retry_safe');

  const secondPayable=await shopRead(
    'SELECT p.id AS payable_id,rl.id AS receipt_line_id '+
    'FROM purchase_payables p JOIN purchase_receipt_lines rl '+
    'ON rl.shop_id=p.shop_id AND rl.receipt_id=p.receipt_id '+
    'WHERE p.shop_id=$1 AND p.receipt_id=$2 AND rl.product_id=$3',
    [a.shop,second.json().receiptId,product]);
  assert(secondPayable.length===1,'supplier payable references exact second GRN');
  const payableAmount=await shopRead(
    'SELECT original_amount_minor::text AS amount FROM purchase_payables '+
    'WHERE shop_id=$1 AND id=$2',[a.shop,secondPayable[0].payable_id]);
  const prepaid=await shopPost('POST',
    '/purchase-payables/'+secondPayable[0].payable_id+'/payments',{
      amountMinor:Number(payableAmount[0].amount),method:'CASH',
      reference:'SYNTHETIC-PREPAY-'+unique()
    },randomUUID());
  httpOk(prepaid,201,'synthetic supplier paid evidence');
  assert(prepaid.json().recordedOnly===true,
    'supplier payment is a manual record, not proved real-bank payment');
  const returned=await shopPost('POST',
    '/purchase-payables/'+secondPayable[0].payable_id+'/returns',{
      purchaseReceiptLineId:secondPayable[0].receipt_line_id,
      returnBaseUnits:'5',reason:'Synthetic recalled lot supplier return',
      reference:'SYNTHETIC-RETURN-'+unique()
    },randomUUID());
  httpOk(returned,201,'recalled exact-lot supplier return');
  assert(returned.json().receivedMoney===false &&
    returned.json().refundReceivableId &&
    BigInt(returned.json().refundReceivableMinor)>0n,
    'paid supplier credit creates refund receivable, not received cash');
  const linked=await shopRead(
    'SELECT e.batch_id,e.returned_pieces::int AS pieces,e.from_quarantine::int AS held,'+
    'e.from_saleable::int AS saleable,e.credit_minor::text AS credit '+
    'FROM pharmacy_supplier_lot_return_evidence e '+
    'WHERE e.shop_id=$1 AND e.supplier_return_id=$2',
    [a.shop,returned.json().returnId]);
  assert(linked.length===1&&linked[0].batch_id===newer.id&&
    linked[0].pieces===5&&linked[0].held===5&&linked[0].saleable===0,
    'supplier returned exact original GRN batch, no mixing');
  const lastStock=await shopRead(
    'SELECT stock_on_hand::int AS qty FROM catalog_products '+
    'WHERE shop_id=$1 AND id=$2',[a.shop,product]);
  assert(lastStock[0].qty===0,
    'canonical physical stock and supplier return must agree');
  pass('PG18_supplier_return_exact_original_GRN_AP_credit_no_fake_refund');
  const refundClaim=BigInt(returned.json().refundReceivableMinor);
  const halfRefund=(refundClaim/2n).toString();
  const refundBody={amountMinor:halfRefund,method:'CASH',
    reference:'SYNTHETIC-SUPPLIER-REFUND-'+unique(),
    receivedAt:new Date(Date.now()+2000).toISOString()};
  const refundKey=randomUUID();
  const refundRecorded=await shopPost('POST',
    '/supplier-refund-receivables/'+returned.json().refundReceivableId+'/receipts',
    refundBody,refundKey);
  httpOk(refundRecorded,201,'record-only supplier refund');
  assert(refundRecorded.json().recordedOnly===true &&
    refundRecorded.json().bankPosted===false &&
    refundRecorded.json().drawerPosted===false,
    'refund is recorded-only, never a fabricated bank/drawer settlement');
  const refundAgain=await shopPost('POST',
    '/supplier-refund-receivables/'+returned.json().refundReceivableId+'/receipts',
    refundBody,refundKey);
  httpOk(refundAgain,200,'supplier refund idempotency');
  const receiptEvidence=await shopPost('GET','/pharmacy/supplier-lot-returns');
  httpOk(receiptEvidence,200,'pharmacy supplier return evidence');
  const evidence=receiptEvidence.json().returns.find(
    x=>x.supplier_return_id===returned.json().returnId);
  assert(evidence && BigInt(evidence.refund_recorded_minor)===BigInt(halfRefund),
    'exact lot evidence joins real existing recorded refund receipt');
  const overRefund=await shopPost('POST',
    '/supplier-refund-receivables/'+returned.json().refundReceivableId+'/receipts',
    {...refundBody,amountMinor:refundClaim.toString(),
      reference:'SYNTHETIC-OVER-REFUND-'+unique()},randomUUID());
  assert(overRefund.statusCode===422,
    'supplier refund cannot exceed existing cash receivable');
  pass('PG18_supplier_refund_receipt_reconciliation_idempotent_and_overcredit_denial');

  // Two customer partial-return events explicitly bind the same original SALE
  // movement while allocating across its older/newer supplier-owned lots.
  const sourceSale=await shopRead(
    "SELECT m.id AS movement_id,m.invoice_line_id,l.invoice_id FROM stock_movements m "+
    "JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id "+
    "WHERE m.shop_id=$1 AND m.product_id=$2 AND m.kind='SALE'",
    [a.shop,product]);
  assert(sourceSale.length===1,'one immutable original SALE source');
  const hasExactBatch=(await owner.query("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.stock_movements'::regclass AND attname='pharmacy_original_batch_sale_event_id' AND NOT attisdropped) AS ready")).rows[0].ready;
  const saleLots=await shopRead("SELECT id,batch_id FROM pharmacy_batch_events WHERE shop_id=$1 AND stock_movement_id=$2 AND kind='SALE'",[a.shop,sourceSale[0].movement_id]);
  const olderSaleEvent=saleLots.find(x=>x.batch_id===lotRows[0].id).id;
  const newerSaleEvent=saleLots.find(x=>x.batch_id===lotRows[1].id).id;
  async function originalSaleReturn(pieces,before,exactEvent){
    const credit=pieces*100;
    const event=(await owner.query(
      "INSERT INTO invoice_order_partial_returns "+
      "(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) "+
      "VALUES($1,$2,$3,$4,0,'Synthetic original SALE partial physical return') RETURNING id",
      [a.shop,sourceSale[0].invoice_id,a.user,credit])).rows[0].id;
    await owner.query(
      "INSERT INTO invoice_order_partial_return_lines "+
      "(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,"+
      "unhanded_quantity,received_quantity,released_pieces,restocked_pieces,"+
      "credit_minor,inspected,restockable) "+
      "VALUES($1,$2,$3,$4,$5::numeric,0,$5::numeric,0,$5::bigint,$6,true,true)",
      [a.shop,event,sourceSale[0].invoice_id,sourceSale[0].invoice_line_id,
        pieces,credit]);
    await owner.query(
      "UPDATE catalog_products SET stock_on_hand=$3 WHERE shop_id=$1 AND id=$2",
      [a.shop,product,before+pieces]);
    await owner.query(
      "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,"+
      "delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,"+
      "order_partial_return_id,pharmacy_original_sale_movement_id"+
      (exactEvent?",pharmacy_original_batch_sale_event_id":"")+") "+
      "VALUES($1,$2,$3,'RETURN',$4,$5,$6,'Return original sold lot to quarantine',"+
      "$7,$8,$9"+(exactEvent?",$10":"")+")",
      [a.shop,product,a.user,pieces,before,before+pieces,
        sourceSale[0].invoice_line_id,event,sourceSale[0].movement_id,...(exactEvent?[exactEvent]:[])]);
    return event;
  }
  await owner.query('BEGIN');
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  if(hasExactBatch){
    await failExpected(owner,()=>originalSaleReturn(2,0),
      'ambiguous original sale must not guess a batch','23514');
    await originalSaleReturn(2,0,newerSaleEvent);
    await failExpected(owner,()=>originalSaleReturn(2,2,newerSaleEvent),
      'exact newer batch over-return must roll back','23514');
    await originalSaleReturn(12,2,olderSaleEvent);
    pass('PG18_exact_batch_selection_newer_before_older_ambiguous_and_overreturn_denial');
  }else{
    await originalSaleReturn(8,0);
    await originalSaleReturn(6,8);
  }
  await owner.query('COMMIT');
  const originalReturns=await shopRead(
    "SELECT e.batch_id,COALESCE(SUM(e.pieces),0)::int AS pieces "+
    "FROM pharmacy_batch_events e "+
    "JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id "+
    "WHERE e.shop_id=$1 AND m.pharmacy_original_sale_movement_id=$2 "+
    "AND e.kind='QUARANTINE_RETURN' GROUP BY e.batch_id",
    [a.shop,sourceSale[0].movement_id]);
  const lotsReturned=new Map(originalReturns.map(r=>[r.batch_id,r.pieces]));
  assert(lotsReturned.get(lotRows[0].id)===12&&
    lotsReturned.get(lotRows[1].id)===2,
    'repeated returns MUST retain original 12+2 lots, never FEFO on return');
  const physicalReturned=await shopRead(
    'SELECT stock_on_hand::int AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,product]);
  assert(physicalReturned[0].qty===14,'customer returns increase physical once per event');
  pass('PG18_multi_event_partial_customer_returns_original_sale_and_batch_identity');
  await owner.query('BEGIN');
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  await failExpected(owner,()=>originalSaleReturn(2,14),
    'overreturn across original 15 tablets must atomically reject','23514');
  await owner.query('COMMIT');
  const afterOverreturn=await shopRead(
    'SELECT stock_on_hand::int AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,product]);
  assert(afterOverreturn[0].qty===14,'overreturn rolls physical stock back');
  pass('PG18_original_sale_overreturn_rollback_conserves_physical_stock');

  await owner.query('BEGIN');
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  const revoked=await owner.query(
    "UPDATE pharmacy_operator_verification_requests SET status='REVOKED',"+
    "verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC-REVOCATION-QA' "+
    "WHERE shop_id=$1 AND operator_user_id=$2 AND status='VERIFIED' RETURNING id",
    [a.shop,a.user,reviewer]);
  assert(revoked.rowCount===1,'independently verified operator can be revoked');
  await failExpected(owner,async()=>{
    const invoice=(await owner.query(
      "INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor) "+
      "VALUES($1,900001,$2,'POSTED',100,0) RETURNING id",
      [a.shop,a.user])).rows[0].id;
    const line=(await owner.query(
      "INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,"+
      "unit_price_minor,total_minor,product_id) "+
      "VALUES($1,$2,1,'Blocked revoked operator',1,100,100,$3) RETURNING id",
      [a.shop,invoice,product])).rows[0].id;
    await owner.query(
      "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,"+
      "delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) "+
      "VALUES($1,$2,$3,'SALE',-1,14,13,'Revoked operator test',$4)",
      [a.shop,product,a.user,line]);
  },'revoked operator must never dispense','23514');
  await owner.query('COMMIT');
  const lifecycle=await shopRead(
    "SELECT new_status FROM pharmacy_operator_verification_events "+
    "WHERE shop_id=$1 AND request_id=$2 ORDER BY recorded_at DESC,id DESC LIMIT 1",
    [a.shop,revoked.rows[0].id]);
  assert(lifecycle[0].new_status==='REVOKED',
    'append-only operator lifecycle records revocation');
  pass('PG18_independent_operator_revocation_fences_new_sales');

  // Pharmacy authority must not inadvertently block an ordinary retail SKU.
  await owner.query('BEGIN');
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shop]);
  const ordinaryProduct=(await owner.query(
    "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,"+
    "track_stock,stock_on_hand) "+
    "VALUES($1,'Ordinary non-pharmacy QA SKU',$2,100,'PCS',true,3) RETURNING id",
    [a.shop,'NON-PHARMACY-'+unique()])).rows[0].id;
  await owner.query('COMMIT');
  const ordinaryBill=await shopPost('POST','/bills',{
    customer:null,lines:[{description:'Ordinary non-pharmacy QA SKU',
      quantity:'1',unitPriceMinor:100,productId:ordinaryProduct}],
    payments:[{method:'CASH',amountMinor:100}]
  },randomUUID());
  httpOk(ordinaryBill,201,'ordinary retail billing remains unaffected');
  const ordinaryBalances=await shopRead(
    'SELECT p.stock_on_hand::int AS physical,'+
    '(SELECT COUNT(*)::int FROM pharmacy_batches b '+
    'WHERE b.shop_id=p.shop_id AND b.product_id=p.id) AS lots '+
    'FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2',
    [a.shop,ordinaryProduct]);
  assert(ordinaryBalances[0].physical===2&&ordinaryBalances[0].lots===0,
    'ordinary retail must retain native stock writer and zero medicine lots');
  pass('PG18_unrelated_nonpharmacy_checkout_and_stock_unchanged');

  // Cashier cannot use Owner-only custody or independently approve an operator.
  const cashierToken=randomBytes(32).toString('base64url');
  await owner.query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) "+
    "VALUES($1,$2,now()+interval '40 minutes')",
    [createHash('sha256').update(cashierToken).digest('hex'),cashier]);
  const cashierHeaders={cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1'};
  const cashierRead=await httpApp.inject({method:'GET',
    url:base+'/operator-verifications',headers:cashierHeaders});
  assert(cashierRead.statusCode===403,'cashier may not inspect Owner operator credentials');
  const cashierHold=await httpApp.inject({method:'POST',
    url:base+'/lots/'+newer.id+'/hold',
    headers:{...cashierHeaders,'idempotency-key':randomUUID()},
    payload:{kind:'RECALL',reason:'Cashier must not authorize a recall',
      evidenceReference:'DENIED-CASHIER-'+unique()}});
  assert(cashierHold.statusCode===403,'cashier may not mutate pharmacy custody');
  pass('PG18_restricted_cashier_read_write_custody_denial');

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
