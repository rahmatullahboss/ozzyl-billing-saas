/** Agent 3 original payment + OPEN drawer canonical correction acceptance.
 * Run ONLY against a freshly initialized loopback disposable PostgreSQL 18 g16qa.
 * The 111th SQL candidate is QA_ONLY; migration ledger must remain unchanged.
 */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[name])throw Error('LIVE_OR_EXISTING_TARGET_DENIED '+name);
if(process.env.NODE_ENV==='production'||process.env.AGENT3_CASH_CORRECTION_DISPOSABLE_QA!=='YES'||
 !/^55\d{3}$/.test(process.env.G16_QA_PORT??''))throw Error('DISPOSABLE_PG18_ONLY');
const review232=process.env.A00_232_ORIGINAL_CASH_QA==='YES';
if(review232)assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
const expectedLedger=review232?232:87;
const target='127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa';
const admin=new pg.Client({connectionString:'postgres://postgres@'+target});
const [shop,foreignShop,owner,cashier,foreignOwner,branch]=Array.from({length:6},()=>randomUUID());
const ownerToken=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID(),foreignToken=randomUUID()+randomUUID();
const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|null=null;
try{
 await admin.connect();
 const q=(await admin.query(`SELECT current_database() db,current_setting('server_version_num')::int pg,
 (SELECT count(*)::int FROM schema_migrations) migration,
 to_regprocedure('public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)') IS NOT NULL AS ready`)).rows[0];
 assert.deepEqual([q.db,Math.floor(q.pg/10000),q.migration,q.ready],['g16qa',18,expectedLedger,true]);
  if(review232){
   const names=['213_agent6_forward_agent3_original_cash_payment_reclassification.sql','214_agent6_forward_agent3_immediate_cash_method_successor.sql'];
   const ledger=(await admin.query("SELECT filename FROM schema_migrations WHERE filename=ANY($1::text[]) ORDER BY filename",[names])).rows.map(r=>r.filename);
   assert.deepEqual(ledger,names);
  }
 const role=(await admin.query(`SELECT pg_get_userbyid(p.proowner) owner,p.prosecdef definer FROM pg_proc p
 WHERE p.oid=to_regprocedure('public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)')`)).rows[0];
 assert.deepEqual(role,{owner:'ozzyl_g16_correction_writer',definer:true});
 for(const [id,token] of [[owner,ownerToken],[cashier,cashierToken],[foreignOwner,foreignToken]]){
  await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Cash QA','qa-only',now())",[id,id+'@example.invalid']);
  await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 days')",[createHash('sha256').update(token).digest('hex'),id]);
 }
 await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Cash Correction QA',$3,now()+interval '30 days'),($4,$5,'Foreign QA',$6,now()+interval '30 days')",
  [shop,'a3-cash-'+shop.slice(0,8),owner,foreignShop,'a3-cash-'+foreignShop.slice(0,8),foreignOwner]);
 await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",
  [shop,owner,cashier,foreignShop,foreignOwner]);
 await admin.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Finance cashier branch',$3)",[shop,branch,owner]);
 await admin.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'source-qa','source-qa')",[shop]);
 process.env.NODE_ENV='test';
 Object.assign(process.env,{DATABASE_URL:'postgres://ozzyl_app@'+target,
  DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const send=(url:string,payload?:unknown,key=randomUUID(),token=ownerToken,s=shop)=>app!.inject({
  method:payload===undefined?'GET':'POST',url:'/api/shops/'+s+url,
  remoteAddress:'10.230.0.23',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},
  ...(payload===undefined?{}:{payload})
 });
 const success=(r:{statusCode:number;body:string;json:()=>any})=>{
  assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);
  return r.json();
 };
 const open=success(await send('/cash-shifts/open',{openingFloatMinor:'0',branchId:branch}));
 assert.equal(open.status,'OPEN');const shift=open.shiftId as string;
 const addSource=async(invoiceNo:number,method:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE',amount:number)=>{
  const invoice=randomUUID(),payment=randomUUID();
  await admin.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,status)
   VALUES($1,$2,$3,$4,$5,$5,true,$6,'POSTED')`,[invoice,shop,invoiceNo,owner,amount,branch]);
  await admin.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,received_at,received_on,reference)
   VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp(),$8,'ORIGINAL_QA_RECEIPT')`,
   [payment,shop,invoice,method,amount,branch,owner,today]);
  if(method==='CASH')await admin.query(`INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,
    invoice_payment_id,branch_id) VALUES($1,$2,$3,$3,'CASH_COLLECTION',$4,$5,$6)`,[shop,shift,owner,amount,payment,branch]);
  return {invoice,payment};
 };
 const original=await addSource(997001,'CASH',200);
 const path=(invoice:string)=>'/orders/'+invoice+'/payment-correction-review';
 const review=async(source:{invoice:string;payment:string},amountMinor:number,targetMethod?:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE')=>{
  const body={paymentId:source.payment,amountMinor,reason:'Verified original cash recording source differs from real drawer',
    ...(targetMethod?{targetMethod}:{})};
  const preview=success(await send(path(source.invoice)+'/preview',body));
  assert.equal(preview.sourceMethod,targetMethod==='CASH'?'MANUAL_BANK':preview.sourceMethod);
  const request=success(await send(path(source.invoice),{...body,reviewOnly:true,snapshotDigest:preview.snapshotDigest}));
  return {reviewId:request.reviewId as string,digest:preview.snapshotDigest as string};
 };
 const first=await review(original,75);
 const post=(invoice:string,r:{reviewId:string;digest:string},observedCashMinor:string,idem=randomUUID(),token=ownerToken,s=shop)=>
  send(path(invoice)+'/'+r.reviewId+'/post-cash',{snapshotDigest:r.digest,
   cashShiftId:shift,observedCashMinor,confirmedCashReconciliation:true},idem,token,s);
 assert.equal((await post(original.invoice,first,'125',randomUUID(),cashierToken)).statusCode,403);
 const foreign=await post(original.invoice,first,'125',randomUUID(),foreignToken,foreignShop);
 assert.ok([403,404,409].includes(foreign.statusCode),foreign.body);
 assert.equal((await post(original.invoice,first,'124')).statusCode,409,'incorrect owner cash count must fail');
 const idem=randomUUID(),posted=success(await post(original.invoice,first,'125',idem));
 assert.equal(posted.status,'POSTED_CASH_CORRECTION');assert.equal(posted.netPaidMinor,'125');
 assert.equal(posted.recordedCorrectionMinor,75);assert.equal(posted.cashDrawerExpectedAfterMinor,'125');
 assert.equal(posted.physicalCashDisbursed,false);assert.equal(posted.externalReversalExecuted,false);
 const replay=success(await post(original.invoice,first,'125',idem));
 assert.equal(replay.replayed,true);assert.equal(replay.drawerEventId,posted.drawerEventId);
 assert.equal((await post(original.invoice,first,'125')).statusCode,409);
 const firstRead=(await admin.query(`SELECT i.paid_minor::text paid,p.amount_minor::text original,
  (SELECT SUM(p2.amount_minor)::text FROM invoice_payments p2 WHERE p2.shop_id=i.shop_id AND p2.invoice_id=i.id) payment_sum,
  (SELECT COUNT(*)::int FROM cash_drawer_events d WHERE d.shop_id=i.shop_id AND d.shift_id=$3 AND d.event_kind='CASH_RECORD_CORRECTION') corrections
  FROM invoices i JOIN invoice_payments p ON p.shop_id=i.shop_id AND p.id=$2 WHERE i.shop_id=$1 AND i.id=$4`,
  [shop,original.payment,shift,original.invoice])).rows[0];
 assert.deepEqual(firstRead,{paid:'125',original:'200',payment_sum:'125',corrections:1});
 console.log('PASS CASH amount correction owner/open-shift/count proof; source immutable; replay/duplicate/foreign/cashier denied');

 const second=await addSource(997002,'CASH',100);
 const toManual=await review(second,60,'MANUAL_MOBILE');
 const manualPosted=success(await post(second.invoice,toManual,'165'));
 assert.equal(manualPosted.status,'POSTED_CASH_METHOD_RECLASSIFICATION');
 assert.equal(manualPosted.netPaidMinor,'100');assert.ok(manualPosted.reclassifiedPaymentId);
 console.log('PASS CASH -> MANUAL_MOBILE original equal debit/credit + source drawer de-attribution; no provider transfer');

 const third=await addSource(997003,'MANUAL_BANK',80);
 const toCash=await review(third,50,'CASH');
 const cashPosted=success(await post(third.invoice,toCash,'215'));
 assert.equal(cashPosted.status,'POSTED_CASH_METHOD_RECLASSIFICATION');
 assert.equal(cashPosted.netPaidMinor,'80');assert.ok(cashPosted.reclassifiedPaymentId);
 const beforeClose=success(await send('/cash-shifts/'+shift));
 assert.equal(beforeClose.shift.expectedCashMinor,'215');
 assert.equal(beforeClose.shift.collectedCashMinor,'215');
 const h=success(await send(path(third.invoice)));
 assert.equal(h.reviews[0].status,'POSTED_CASH_METHOD_RECLASSIFICATION');
 console.log('PASS MANUAL_BANK -> CASH original equal debit/credit + actual OPEN shift evidence; original due unchanged');
 // A paired replacement is NOT an unlinked second original source. Do not
 // allow an orphan review that can never pass the writer.
 const pairedPreview=await send(path(third.invoice)+'/preview',{
  paymentId:cashPosted.reclassifiedPaymentId,amountMinor:1,
  reason:'Synthetic paired replacement must not permit another source correction'});
 assert.equal(pairedPreview.statusCode,422,pairedPreview.body);

 // The normal pooled app login cannot forge a negative CASH amount or a
 // corrected drawer event directly. Only the restricted original writer can.
 const ordinary=new pg.Client({connectionString:'postgres://ozzyl_app@'+target});
 try{
  await ordinary.connect();await ordinary.query('BEGIN');
  await ordinary.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await assert.rejects(ordinary.query(`INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,
    collected_branch_id,received_by,received_at,received_on,g16_correction_source_payment_id,
    g16_correction_review_id,g16_cash_correction_shift_id)
    VALUES($1,$2,'CASH',-1,$3,$4,now(),$5,$6,$7,$8)`,
    [shop,original.invoice,branch,owner,today,original.payment,randomUUID(),shift]),
    e=>(e as {code?:string}).code==='42501');
 }finally{await ordinary.query('ROLLBACK').catch(()=>undefined);await ordinary.end().catch(()=>undefined);}
 console.log('PASS least-privileged app login cannot forge negative source-linked CASH compensation');


 const report=success(await send('/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today));
 assert.equal(report.finance.cashDrawerCollectedMinor,'215');
 assert.equal(report.finance.cashCollectionRecordedMinor,'215');
 assert.equal(report.financePeriod.events.find((e:any)=>e.kind==='DRAWER_COLLECTION').branch.minor,'215');
 assert.equal(report.financePeriod.paymentMethods.find((e:any)=>e.direction==='COLLECTION'&&e.method==='CASH').branch.minor,'215');
 const noPayout=(await admin.query("SELECT count(*)::int refunds FROM cash_refund_payouts WHERE shop_id=$1",[shop])).rows[0].refunds;
 assert.equal(noPayout,0);
 console.log('PASS original lifetime + day finance, shift, cash payment channel all agree; ZERO payout');

 // Signed original money may not outlive the enclosing transaction. Source,
 // cache, review/audit and drawer correction must all atomically roll back.
 const fourth=await addSource(997004,'CASH',35);
 const aborted=await review(fourth,10);
 const {scopedTx}=await import('../src/db.js');
 const {postOriginalCashPaymentAdjustmentTx}=await import('../src/branch/g16-payment-correction-review.js');
 const principal={actor:{id:owner,shopId:shop,role:'OWNER' as const},
   sessionHash:createHash('sha256').update(ownerToken).digest('hex')};
 await assert.rejects(scopedTx(shop,async tx=>{
  const partial=await postOriginalCashPaymentAdjustmentTx(tx,principal as any,fourth.invoice,aborted.reviewId,aborted.digest,shift,'240',true);
  assert.equal(partial.netPaidMinor,'25');
  throw Error('SIMULATED_ROLLBACK_AFTER_CASH_JOURNAL');
 }),/SIMULATED_ROLLBACK_AFTER_CASH_JOURNAL/);
 const still=(await admin.query('SELECT paid_minor::text paid FROM invoices WHERE shop_id=$1 AND id=$2',[shop,fourth.invoice])).rows[0];
 assert.equal(still.paid,'35');
 const pair=(await admin.query("SELECT count(*)::int n FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2",[shop,fourth.invoice])).rows[0].n;
 assert.equal(pair,1);
 const afterAborted=success(await post(fourth.invoice,aborted,'240'));
 assert.equal(afterAborted.netPaidMinor,'25');
 // Two independent requests race on the same immutable review: one wins,
 // one must fail without a second cash/drawer posting.
 const contested=await review(fourth,5);
 const pairOutcomes=await Promise.all([
  post(fourth.invoice,contested,'235',randomUUID()),
  post(fourth.invoice,contested,'235',randomUUID())
 ]);
 assert.deepEqual(pairOutcomes.map(r=>r.statusCode).sort((a,b)=>a-b),[201,409],
  pairOutcomes.map(r=>r.body).join(' | '));
 const drawerCount=(await admin.query("SELECT count(*)::int n FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$2 AND event_kind='CASH_RECORD_CORRECTION'",[shop,shift])).rows[0].n;
 assert.equal(drawerCount,4);
 const close=success(await send('/cash-shifts/'+shift+'/close',{countedCashMinor:'235',closingNote:'Original source counted by owner'}));
 assert.equal(close.status,'CLOSED');assert.equal(close.expectedCashMinor,'235');
 const afterClose=await review(original,10);
 assert.equal((await post(original.invoice,afterClose,'230')).statusCode,409);
 console.log('PASS rollback, immutable CLOSED shift, cash drawer counted close, no hidden collection adjustment');
 assert.equal((await admin.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,expectedLedger);
 console.log('PASS PG18 original CASH correction + CASH/Manual reclassification ; '+expectedLedger+' ledger unchanged');
  if(review232)console.log('A00_232_ORIGINAL_TRACKED_CASH_CORRECTION_PASS');
}finally{
 await app?.close().catch(()=>undefined);
 await admin.end().catch(()=>undefined);
}
