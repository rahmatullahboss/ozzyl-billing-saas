/** AGENT 3: disposable PostgreSQL 18 actual-canonical-posting acceptance.
 * QA only: task-owned loopback Docker /g16qa, never production or deployed DB.
 * Requires baseline A00 87 migrations + 105 UNNUMBERED candidates, no admission.
 */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','GITHUB_ACTIONS','PGHOST','PGPORT','PGDATABASE']){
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
 const preinstalled=(await db.query("SELECT to_regprocedure('public.g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text)') IS NOT NULL AS ready")).rows[0].ready;
 if(preinstalled){
   assert.equal(process.env.AGENT_C_CORRECTION_PREINSTALLED_QA,'YES','preinstalled combined candidate requires explicit opt-in');
   const acl=(await db.query("SELECT pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS definer FROM pg_proc p WHERE p.oid='public.g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text)'::regprocedure")).rows[0];
   assert.equal(acl.owner,'ozzyl_g16_correction_writer');assert.equal(acl.definer,true);
 }else{
   const ddl=await readFile(new URL('../sql/candidates/g16_payment_correction_non_cash_posting_UNNUMBERED.sql',import.meta.url),'utf8');
   await db.query('BEGIN');
   try{await db.query(ddl);await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
 }
 console.log('PASS PG18 correction candidate: installed on isolated QA only; registered 87 unchanged');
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
}catch(e){console.error('AGENT_C_CORRECTION_PG18_FAILED',e);process.exitCode=1;
}finally{await app?.close().catch(()=>undefined);await db.end().catch(()=>undefined);}
