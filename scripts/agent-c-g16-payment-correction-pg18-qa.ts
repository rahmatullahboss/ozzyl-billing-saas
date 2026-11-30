/** AGENT 3: disposable PostgreSQL 18 actual-canonical-posting acceptance.
 * QA only: task-owned loopback Docker /g16qa, never production or deployed DB.
 * Requires baseline A00 87 migrations + 105 UNNUMBERED candidates, no admission.
 */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','CI','CODESPACES','GITHUB_ACTIONS','PGHOST','PGPORT','PGDATABASE']){
 if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
}
if(process.env.NODE_ENV==='production'||process.env.AGENT_C_CORRECTION_DISPOSABLE_QA!=='YES'||!/^55\d{3}$/.test(process.env.G16_QA_PORT??''))
 throw Error('AGENT_C_CORRECTION_DISPOSABLE_ONLY');
const base='127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa';
const db=new pg.Client({connectionString:'postgres://postgres@'+base});
const [shop,foreignShop,owner,cashier,foreignOwner,branch,invoice,payment]=Array.from({length:8},()=>randomUUID());
const ownerToken=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID(),foreignToken=randomUUID()+randomUUID();
const today=new Date(Date.now()+21600000).toISOString().slice(0,10);
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|null=null;
try{
 await db.connect();
 const verified=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regprocedure('public.g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb)') IS NOT NULL AS ready")).rows[0];
 assert.deepEqual([verified.db,Math.floor(verified.v/10000),verified.ledger,verified.ready],['g16qa',18,87,true]);
 const correctionReady=(await db.query("SELECT to_regprocedure('public.g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text)') IS NOT NULL AS ready")).rows[0].ready;
 const methodReady=(await db.query("SELECT to_regprocedure('public.g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)') IS NOT NULL AS ready")).rows[0].ready;
 if(correctionReady||methodReady){
   assert.equal(process.env.AGENT_C_CORRECTION_PREINSTALLED_QA,'YES','combined correction pair requires explicit QA opt-in');
   assert.equal(correctionReady&&methodReady,true,'both canonical correction candidates must already be present');
   for(const sig of ['g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text)',
     'g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)']){
     const row=(await db.query("SELECT pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS definer FROM pg_proc p WHERE p.oid=to_regprocedure($1)",['public.'+sig])).rows[0];
     assert.deepEqual(row,{owner:'ozzyl_g16_correction_writer',definer:true},sig);
   }
 }else{
   const ddl=await readFile(new URL('../sql/candidates/g16_payment_correction_non_cash_posting_UNNUMBERED.sql',import.meta.url),'utf8');
   const methodDdl=await readFile(new URL('../sql/candidates/g16_payment_method_reclassification_UNNUMBERED.sql',import.meta.url),'utf8');
   await db.query('BEGIN');
   try{await db.query(ddl);await db.query(methodDdl);await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
 }
 console.log('PASS PG18 two correction candidates: isolated QA only; registered 87 unchanged');
 for(const [u,t] of [[owner,ownerToken],[cashier,cashierToken],[foreignOwner,foreignToken]]){
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Correction fixture','qa-only',now())",[u,u+'@example.invalid']);
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 days')",[createHash('sha256').update(t).digest('hex'),u]);
 }
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Finance QA',$3,now()+interval '30 days'),($4,$5,'Foreign QA',$6,now()+interval '30 days')",
  [shop,'g16cor-'+shop.slice(0,8),owner,foreignShop,'g16cor-'+foreignShop.slice(0,8),foreignOwner]);
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",
  [shop,owner,cashier,foreignShop,foreignOwner]);
 await db.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','QA Branch',$3)",[shop,branch,owner]);
 await db.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-origin','qa-origin')",[shop]);
 await db.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,status)
  VALUES($1,$2,970001,$3,200,200,true,$4,'POSTED')`,[invoice,shop,cashier,branch]);
 await db.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,received_at,received_on,reference)
  VALUES($1,$2,$3,'MANUAL_BANK',200,$4,$5,clock_timestamp(),$6,'ORIGINAL_SYNTHETIC_RECEIPT')`,[payment,shop,invoice,branch,cashier,today]);
 process.env.NODE_ENV='test';
 Object.assign(process.env,{DATABASE_URL:'postgres://ozzyl_app@'+base,DATABASE_OWNER_URL:'postgres://postgres@'+base,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const req=(suffix:string,body?:object,token=ownerToken,key=randomUUID(),s=shop)=>
  app!.inject({method:body?'POST':'GET',url:'/api/shops/'+s+'/orders/'+invoice+'/payment-correction-review'+suffix,
   remoteAddress:'10.222.0.1',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},
   ...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const originalBody={paymentId:payment,amountMinor:75,reason:'Synthetic original payment amount recorded incorrectly'};
 const preview=ok(await req('/preview',originalBody));assert.equal(preview.currentDueMinor,'0');assert.equal(preview.hypotheticalDueMinor,'75');assert.equal(preview.postingAllowed,false);
 const review=ok(await req('',{...originalBody,snapshotDigest:preview.snapshotDigest,reviewOnly:true},ownerToken,randomUUID()));
 assert.equal(review.status,'PENDING_CANONICAL_WRITER');
 const postPath='/'+review.reviewId+'/post',postBody={snapshotDigest:preview.snapshotDigest},idem=randomUUID();
 assert.equal((await req(postPath,postBody,cashierToken)).statusCode,403);
 assert.equal((await req(postPath,postBody,foreignToken,randomUUID(),foreignShop)).statusCode,409);
 const posted=ok(await req(postPath,postBody,ownerToken,idem));
 assert.equal(posted.status,'POSTED_NONCASH_CORRECTION');
 assert.equal(posted.netPaidMinor,'125');assert.equal(posted.reversedRecordedMinor,75);
 assert.equal(posted.physicalCashDisbursed,false);assert.equal(posted.externalReversalExecuted,false);
 const after=(await db.query(`SELECT i.paid_minor::text paid,
  (SELECT SUM(amount_minor)::text FROM invoice_payments WHERE shop_id=i.shop_id AND invoice_id=i.id) payment_sum,
  (SELECT COUNT(*)::int FROM invoice_payments WHERE shop_id=i.shop_id AND invoice_id=i.id) payment_count,
  (SELECT COUNT(*)::int FROM cash_drawer_events WHERE shop_id=i.shop_id) drawer_count,
  (SELECT COUNT(*)::int FROM audit_events WHERE shop_id=i.shop_id AND target_id=i.id AND action='ORDER_PAYMENT_CORRECTION_POSTED') receipt_count
  FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,invoice])).rows[0];
 assert.deepEqual(after,{paid:'125',payment_sum:'125',payment_count:2,drawer_count:0,receipt_count:1});
 const source=(await db.query('SELECT amount_minor::text amount,method,received_at,reference FROM invoice_payments WHERE shop_id=$1 AND id=$2',[shop,payment])).rows[0];
 assert.equal(source.amount,'200');assert.equal(source.method,'MANUAL_BANK');assert.equal(source.reference,'ORIGINAL_SYNTHETIC_RECEIPT');
 const reversal=(await db.query('SELECT amount_minor::text amount,method,g16_correction_source_payment_id source,g16_correction_review_id review FROM invoice_payments WHERE shop_id=$1 AND id=$2',[shop,posted.compensatingPaymentId])).rows[0];
 assert.equal(reversal.amount,'-75');assert.equal(reversal.method,'MANUAL_BANK');assert.equal(reversal.source,payment);assert.equal(reversal.review,review.reviewId);
 const list=ok(await req(''));assert.equal(list.reviews[0].status,'POSTED_NONCASH_CORRECTION');assert.equal(list.reviews[0].compensatingPaymentId,posted.compensatingPaymentId);
 console.log('PASS actual canonical compensated POST, due 75, original immutable, audit 1, no fake bank/cash event');
 const replay=ok(await req(postPath,postBody,ownerToken,idem));
 assert.equal(replay.replayed,true);assert.equal(replay.compensatingPaymentId,posted.compensatingPaymentId);
 assert.equal((await req(postPath,postBody,ownerToken,randomUUID())).statusCode,409);
 assert.equal((await req(postPath,{snapshotDigest:'f'.repeat(64)},ownerToken,idem)).statusCode,409);
 assert.equal((await req('/'+review.reviewId+'/withdraw',{reason:'Already posted so cannot withdraw'})).statusCode,409);
 console.log('PASS replay same receipt, duplicate request and withdrawal after post denied');
 const detail=await app.inject({method:'GET',url:'/api/shops/'+shop+'/orders/'+invoice,
  remoteAddress:'10.222.0.2',headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'}});
 assert.equal(detail.statusCode,200,detail.body);
 const d=detail.json();assert.equal(d.order.dueMinor,75);assert.equal(d.order.receivedMinor,125);assert.equal(d.payments.length,1);
 console.log('PASS invoice detail and original payment history preserve immutable 200 source, due now 75');
 // A refund allocation must never exceed the true remaining 125 recorded units.
 await db.query('BEGIN');
 try{
  const fakeRefund=randomUUID();
  await db.query(`INSERT INTO refund_records(id,shop_id,invoice_id,amount_minor,method,reason,actor_user_id,original_cashier_user_id,refund_branch_id)
   VALUES($1,$2,$3,150,'MANUAL_BANK','QA cap verification only',$4,$5,$6)`,[fakeRefund,shop,invoice,owner,cashier,branch]);
  await assert.rejects(db.query(`INSERT INTO g16_refund_payment_allocations(shop_id,invoice_id,refund_id,payment_id,amount_minor,actor_user_id)
   VALUES($1,$2,$3,$4,150,$5)`,[shop,invoice,fakeRefund,payment,owner]),e=>(e as {code?:string}).code==='23514');
 }finally{await db.query('ROLLBACK');}
 console.log('PASS over-allocation refund blocked even through privileged direct original source');
 const report=await app.inject({method:'GET',url:'/api/shops/'+shop+'/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today,
  remoteAddress:'10.222.0.2',headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'}});
 assert.equal(report.statusCode,200,report.body);
 const summary=report.json();assert.equal(summary.financePeriod.events.find((x:any)=>x.kind==='MANUAL_NONCASH_COLLECTION_RECORDED').branch.minor,'125');
 console.log('PASS branch event-date report reflects compensated source amount, not invented refund');
 const ledger=(await db.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n;
 assert.equal(ledger,87);console.log('PASS isolated PG18 financial acceptance, canonical migration ledger untouched');
 // A second review must be fully rolled back when the surrounding transaction aborts.
 const secondBody={paymentId:payment,amountMinor:25,reason:'Synthetic second correction with forced transaction rollback'};
 const secondPreview=ok(await req('/preview',secondBody));
 const secondReview=ok(await req('',{...secondBody,snapshotDigest:secondPreview.snapshotDigest,reviewOnly:true}));
 const {scopedTx}=await import('../src/db.js');
 const {postOriginalNonCashPaymentCorrectionTx}=await import('../src/branch/g16-payment-correction-review.js');
 const principal={actor:{id:owner,shopId:shop,role:'OWNER' as const},sessionHash:createHash('sha256').update(ownerToken).digest('hex')};
 await assert.rejects(scopedTx(shop,async tx=>{
  const tentative=await postOriginalNonCashPaymentCorrectionTx(tx,principal as any,invoice,secondReview.reviewId,secondPreview.snapshotDigest);
  assert.equal(tentative.netPaidMinor,'100');
  throw Error('SYNTHETIC_ROLLBACK_AFTER_VALID_POST');
 }),/SYNTHETIC_ROLLBACK_AFTER_VALID_POST/);
 const afterRollback=(await db.query(`SELECT paid_minor::text paid,
   (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2) payment_count
   FROM invoices WHERE shop_id=$1 AND id=$2`,[shop,invoice])).rows[0];
 assert.deepEqual(afterRollback,{paid:'125',payment_count:2});
 console.log('PASS rollback restores original due, payment rows and audit receipt count');
 // Two independent keys must not double-post a review; invoice lock serializes both.
 const competing='/'+secondReview.reviewId+'/post',competingBody={snapshotDigest:secondPreview.snapshotDigest};
 const results=await Promise.all([req(competing,competingBody,ownerToken,randomUUID()),req(competing,competingBody,ownerToken,randomUUID())]);
 assert.deepEqual(results.map(x=>x.statusCode).sort((a,b)=>a-b),[201,409],results.map(x=>x.body).join(' | '));
 const finalRow=(await db.query(`SELECT paid_minor::text paid,
  (SELECT COUNT(*)::int FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2) n,
  (SELECT COUNT(*)::int FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_PAYMENT_CORRECTION_POSTED') receipts
  FROM invoices WHERE shop_id=$1 AND id=$2`,[shop,invoice])).rows[0];
 assert.deepEqual(finalRow,{paid:'100',n:3,receipts:2});
 console.log('PASS concurrent two keys: exactly one transaction committed; paid=100, 2 immutable correction receipts');
 // A legitimate historic manual receipt corrected on another day produces
 // negative RECORDED collections on the correction date, not a cash refund.
 const historicInvoice=randomUUID(),historicPayment=randomUUID();
 const yesterday=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 await db.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,status,created_at)
   VALUES($1,$2,970002,$3,300,300,true,$4,'POSTED',$5::timestamptz)`,[historicInvoice,shop,cashier,branch,yesterday+'T00:00:00+06:00']);
 await db.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,received_at,received_on,reference)
   VALUES($1,$2,$3,'MANUAL_MOBILE',300,$4,$5,$6::timestamptz,$7,'HISTORIC_MOBILE_QA')`,
   [historicPayment,shop,historicInvoice,branch,cashier,yesterday+'T12:00:00+06:00',yesterday]);
 const oldReq=(suffix:string,body:object,key=randomUUID())=>app!.inject({method:'POST',
  url:'/api/shops/'+shop+'/orders/'+historicInvoice+'/payment-correction-review'+suffix,
  remoteAddress:'10.222.0.4',headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1','idempotency-key':key},
  payload:body});
 const oldBody={paymentId:historicPayment,amountMinor:250,reason:'Old manual collection was recorded too high; no money movement'};
 const historicPreview=ok(await oldReq('/preview',oldBody));
 const historicReview=ok(await oldReq('',{...oldBody,reviewOnly:true,snapshotDigest:historicPreview.snapshotDigest}));
 const historicPost=ok(await oldReq('/'+historicReview.reviewId+'/post',{snapshotDigest:historicPreview.snapshotDigest}));
 assert.equal(historicPost.netPaidMinor,'50');
 const {orderReport}=await import('../src/order-delivery-repository.js');
 const recorded=await scopedTx(shop,tx=>orderReport(tx,shop,today,today));
 assert.equal(recorded.receivedMinor,-150);
 assert.equal(recorded.recordedNetFlowMinor,-150);
 const negativeResponse=await app!.inject({method:'GET',url:'/api/shops/'+shop+'/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today,
  remoteAddress:'10.222.0.5',headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'}});
 assert.equal(negativeResponse.statusCode,200,negativeResponse.body);
 const negativeEvent=negativeResponse.json().financePeriod.events.find((x:any)=>x.kind==='MANUAL_NONCASH_COLLECTION_RECORDED');
 assert.equal(negativeEvent.branch.minor,'-150');
 console.log('PASS correction-only later-day signed manual net -150 in order and branch reports, no fake cash out');
 // Method correction: original MANUAL_BANK receipt must remain immutable. Change
 // recorded method to MANUAL_MOBILE using one equal and opposite canonical pair.
 const methodInvoice=randomUUID(),methodPayment=randomUUID();
 await db.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,status)
   VALUES($1,$2,970003,$3,120,120,true,$4,'POSTED')`,[methodInvoice,shop,cashier,branch]);
 await db.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,received_at,received_on,reference)
   VALUES($1,$2,$3,'MANUAL_BANK',120,$4,$5,clock_timestamp(),$6,'IMMUTABLE_METHOD_ORIGINAL')`,
   [methodPayment,shop,methodInvoice,branch,cashier,today]);
 const methodReq=(suffix:string,body?:object,token=ownerToken,key=randomUUID(),s=shop)=>
  app!.inject({method:body?'POST':'GET',url:'/api/shops/'+s+'/orders/'+methodInvoice+'/payment-correction-review'+suffix,
   remoteAddress:'10.222.0.6',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},
   ...(body?{payload:body}:{})});
 const initialMethods=ok(await app!.inject({method:'GET',url:'/api/shops/'+shop+'/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today,
  remoteAddress:'10.222.0.7',headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'}})).financePeriod.paymentMethods;
 const byMethod=(values:any[],method:string)=>BigInt(values.find(x=>x.direction==='COLLECTION'&&x.method===method).branch.minor);
 const beforeBank=byMethod(initialMethods,'MANUAL_BANK'),beforeMobile=byMethod(initialMethods,'MANUAL_MOBILE');
 const reclassBody={paymentId:methodPayment,amountMinor:70,targetMethod:'MANUAL_MOBILE' as const,
  reason:'Original recorded method was manual mobile, not manual bank'};
 const cashTargetQuote=ok(await methodReq('/preview',{...reclassBody,targetMethod:'CASH'}));
 assert.equal(cashTargetQuote.targetMethod,'CASH');
 assert.equal(cashTargetQuote.hypotheticalDueMinor,'0');
 assert.equal(cashTargetQuote.postingAllowed,false); // actual CASH needs OPEN-shift attestation
 assert.equal((await methodReq('/preview',{...reclassBody,targetMethod:'MANUAL_BANK'})).statusCode,422);
 const methodPreview=ok(await methodReq('/preview',reclassBody));
 assert.equal(methodPreview.currentDueMinor,'0');assert.equal(methodPreview.hypotheticalDueMinor,'0');
 assert.equal(methodPreview.hypotheticalNetCollectedMinor,'120');
 assert.equal(methodPreview.targetMethod,'MANUAL_MOBILE');
 const methodReview=ok(await methodReq('',{...reclassBody,snapshotDigest:methodPreview.snapshotDigest,reviewOnly:true}));
 assert.equal(methodReview.status,'PENDING_CANONICAL_WRITER');
 assert.equal((await methodReq('/'+methodReview.reviewId+'/post',{snapshotDigest:methodPreview.snapshotDigest})).statusCode,409);
 assert.equal((await methodReq('/'+methodReview.reviewId+'/post-method',{snapshotDigest:methodPreview.snapshotDigest},cashierToken)).statusCode,403);
 assert.equal((await methodReq('/'+methodReview.reviewId+'/post-method',{snapshotDigest:methodPreview.snapshotDigest},foreignToken,randomUUID(),foreignShop)).statusCode,409);
 const methodKey=randomUUID();
 const methodPosted=ok(await methodReq('/'+methodReview.reviewId+'/post-method',{snapshotDigest:methodPreview.snapshotDigest},ownerToken,methodKey));
 assert.equal(methodPosted.status,'POSTED_NONCASH_METHOD_RECLASSIFICATION');
 assert.equal(methodPosted.netPaidMinor,'120');assert.equal(methodPosted.reclassifiedRecordedMinor,70);
 assert.equal(methodPosted.sourceMethod,'MANUAL_BANK');assert.equal(methodPosted.targetMethod,'MANUAL_MOBILE');
 assert.equal(methodPosted.physicalCashDisbursed,false);assert.equal(methodPosted.externalReversalExecuted,false);
 const methodJournal=(await db.query(`SELECT id,method,amount_minor::text minor,reference,
  g16_correction_source_payment_id source,g16_correction_review_id review,g16_correction_paired_payment_id pair
  FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2 ORDER BY received_at,id`,[shop,methodInvoice])).rows;
 assert.equal(methodJournal.length,3);
 const origPay=methodJournal.find(x=>x.id===methodPayment);
 assert.equal(origPay?.minor,'120');assert.equal(origPay?.method,'MANUAL_BANK');
 assert.equal(origPay?.reference,'IMMUTABLE_METHOD_ORIGINAL');
 const debit=methodJournal.find(x=>x.id===methodPosted.compensatingPaymentId);
 const credit=methodJournal.find(x=>x.id===methodPosted.reclassifiedPaymentId);
 assert.equal(debit?.minor,'-70');assert.equal(debit?.method,'MANUAL_BANK');
 assert.equal(debit?.source,methodPayment);assert.equal(debit?.review,methodReview.reviewId);
 assert.equal(credit?.minor,'70');assert.equal(credit?.method,'MANUAL_MOBILE');
 assert.equal(credit?.pair,debit?.id);
 const account=(await db.query(`SELECT paid_minor::text paid,
  (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id) journal,
  (SELECT COUNT(*)::int FROM cash_drawer_events WHERE shop_id=i.shop_id) drawer,
  (SELECT COUNT(*)::int FROM audit_events WHERE shop_id=i.shop_id AND target_id=i.id AND action='ORDER_PAYMENT_METHOD_RECLASS_POSTED') receipts
  FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,methodInvoice])).rows[0];
 assert.deepEqual(account,{paid:'120',journal:'120',drawer:0,receipts:1});
 const shown=ok(await methodReq(''));
 assert.equal(shown.reviews[0].status,'POSTED_NONCASH_METHOD_RECLASSIFICATION');
 assert.equal(shown.reviews[0].reclassifiedPaymentId,credit?.id);
 const replayMethod=ok(await methodReq('/'+methodReview.reviewId+'/post-method',{snapshotDigest:methodPreview.snapshotDigest},ownerToken,methodKey));
 assert.equal(replayMethod.replayed,true);assert.equal(replayMethod.reclassifiedPaymentId,credit?.id);
 assert.equal((await methodReq('/'+methodReview.reviewId+'/post-method',{snapshotDigest:methodPreview.snapshotDigest},ownerToken,randomUUID())).statusCode,422);
 assert.equal((await methodReq('/'+methodReview.reviewId+'/withdraw',{reason:'Already method-posted cannot withdraw'})).statusCode,409);
 const finalMethods=ok(await app!.inject({method:'GET',url:'/api/shops/'+shop+'/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today,
  remoteAddress:'10.222.0.8',headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'}})).financePeriod.paymentMethods;
 assert.equal(byMethod(finalMethods,'MANUAL_BANK'),beforeBank-70n);
 assert.equal(byMethod(finalMethods,'MANUAL_MOBILE'),beforeMobile+70n);
 const {orderDetailForActor}=await import('../src/order-delivery-repository.js');
 const ownerActor={id:owner,shopId:shop,role:'OWNER',name:'Synthetic owner',email:owner+'@example.invalid',
  shopName:'Synthetic QA',activeUntil:new Date('2099-01-01'),subscriptionMode:'ONGOING',subscriptionDisabledAt:null};
 const orderDetail=await orderDetailForActor(ownerActor as any,methodInvoice);
 assert.equal(orderDetail.order.receivedMinor,120);assert.equal(orderDetail.order.dueMinor,0);
 assert.equal(orderDetail.payments.length,1,'reclassification positive leg must not create a customer-printable receipt');
 assert.equal(orderDetail.payments[0].id,methodPayment,'only original collection is customer-printable');
 assert.equal(orderDetail.g16RefundAllocation?.historyComplete,true);
 assert.ok(orderDetail.g16RefundAllocation?.sources.some(x=>x.paymentId===credit?.id&&x.method==='MANUAL_MOBILE'&&x.remainingMinor==='70'));
 assert.ok(orderDetail.g16RefundAllocation?.sources.some(x=>x.paymentId===origPay?.id&&x.remainingMinor==='50'));
 console.log('PASS BANK→MOBILE method reclassification canonical -70/+70, paid/due unchanged, immutable original, refund-source availability and reports');
 // The newly reclassified positive event can itself be reclassified again,
 // never increasing the original customer's paid amount or payable receipts.
 const reverseBody={paymentId:credit.id,amountMinor:30,targetMethod:'MANUAL_BANK' as const,
  reason:'Reclassify part of mobile ledger entry back to manually recorded bank'};
 const reversePreview=ok(await methodReq('/preview',reverseBody));
 assert.equal(reversePreview.currentDueMinor,'0');
 const reverseReview=ok(await methodReq('',{...reverseBody,snapshotDigest:reversePreview.snapshotDigest,reviewOnly:true}));
 const reverseResults=await Promise.all([
  methodReq('/'+reverseReview.reviewId+'/post-method',{snapshotDigest:reversePreview.snapshotDigest},ownerToken,randomUUID()),
  methodReq('/'+reverseReview.reviewId+'/post-method',{snapshotDigest:reversePreview.snapshotDigest},ownerToken,randomUUID())
 ]);
 assert.deepEqual(reverseResults.map(x=>x.statusCode).sort((a,b)=>a-b),[201,409],reverseResults.map(x=>x.body).join(' | '));
 const reverseReceipt=reverseResults.find(x=>x.statusCode===201)!.json();
 assert.equal(reverseReceipt.netPaidMinor,'120');assert.equal(reverseReceipt.targetMethod,'MANUAL_BANK');
 const reverseJournal=(await db.query(`SELECT id,method,amount_minor::text minor,g16_correction_source_payment_id source,
   g16_correction_paired_payment_id pair FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2
   ORDER BY received_at,id`,[shop,methodInvoice])).rows;
 assert.equal(reverseJournal.length,5);
 assert.equal(reverseJournal.find(x=>x.id===reverseReceipt.compensatingPaymentId)?.source,credit.id);
 assert.equal(reverseJournal.find(x=>x.id===reverseReceipt.reclassifiedPaymentId)?.pair,reverseReceipt.compensatingPaymentId);
 const afterReverse=await orderDetailForActor(ownerActor as any,methodInvoice);
 assert.equal(afterReverse.order.receivedMinor,120);assert.equal(afterReverse.order.dueMinor,0);
 assert.equal(afterReverse.payments.length,1);
 assert.equal(afterReverse.g16RefundAllocation?.historyComplete,true);
 const activeSources=afterReverse.g16RefundAllocation!.sources;
 assert.equal(activeSources.find(x=>x.paymentId===origPay?.id)?.remainingMinor,'50');
 assert.equal(activeSources.find(x=>x.paymentId===credit?.id)?.remainingMinor,'40');
 assert.equal(activeSources.find(x=>x.paymentId===reverseReceipt.reclassifiedPaymentId)?.remainingMinor,'30');
 console.log('PASS MOBILE→BANK reverse reclass, concurrent unique posting, 5 canonical rows but only 1 printable original receipt');
 // Force a verified reverse posting to abort; neither half of the pair or its
 // audit event may survive. This includes rollback of the invoice revision.
 const rollbackDraft={paymentId:reverseReceipt.reclassifiedPaymentId,amountMinor:10,
  targetMethod:'MANUAL_MOBILE' as const,reason:'Rollback of second-generation reclassification candidate'};
 const rollbackPreview=ok(await methodReq('/preview',rollbackDraft));
 const rollbackReview=ok(await methodReq('',{...rollbackDraft,snapshotDigest:rollbackPreview.snapshotDigest,reviewOnly:true}));
 const {postOriginalManualMethodReclassificationTx}=await import('../src/branch/g16-payment-correction-review.js');
 const beforeRollback=(await db.query(`SELECT updated_at,paid_minor FROM invoices WHERE shop_id=$1 AND id=$2`,
  [shop,methodInvoice])).rows[0];
 await assert.rejects(scopedTx(shop,async tx=>{
  const tentative=await postOriginalManualMethodReclassificationTx(tx,principal as any,methodInvoice,rollbackReview.reviewId,rollbackPreview.snapshotDigest);
  assert.equal(tentative.netPaidMinor,'120');
  throw Error('METHOD_RECLASS_TRANSACTION_ABORT');
 }),/METHOD_RECLASS_TRANSACTION_ABORT/);
 const afterRollback2=(await db.query(`SELECT updated_at,paid_minor FROM invoices WHERE shop_id=$1 AND id=$2`,
  [shop,methodInvoice])).rows[0];
 assert.deepEqual(afterRollback2,beforeRollback);
 assert.equal((await db.query('SELECT COUNT(*)::int count FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[shop,methodInvoice])).rows[0].count,5);
 assert.equal((await db.query("SELECT COUNT(*)::int count FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_PAYMENT_METHOD_RECLASS_POSTED'",[shop,methodInvoice])).rows[0].count,2);
 console.log('PASS aborted method reclassification rolls back both journal entries, audit and invoice revision');


}catch(e){console.error('AGENT_C_CORRECTION_PG18_FAILED',e);process.exitCode=1;
}finally{await app?.close().catch(()=>undefined);await db.end().catch(()=>undefined);}
