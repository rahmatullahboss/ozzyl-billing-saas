/**
 * Isolated PostgreSQL 18 EMI domain test. ONLY runs with EMI_PG_TEST=1.
 * Uses a fresh temporary schema; never touches original shop, invoice, payment
 * or refund rows. Rejects non-loopback/non-QA DB targets before connecting.
 */
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import pg, {type PoolClient} from 'pg';
import {config} from '../src/config.js';
import {
  createEmiPlan,readEmiPlan,rescheduleEmiPlan,cancelEmiPlan,invoiceEmiEvidence,emiAgingReport,requireEmiCollectionAgreementTx
} from '../src/showroom-emi-repository.js';
import {collectOrder,orderIdempotent} from '../src/order-delivery-repository.js';
import {readOwnerEmiMoneyHistory} from '../src/showroom-emi-customer-read.js';
import {reconcileExchangeEmiInTx} from '../src/commerce/exchange-emi-settlement.js';
import {verifyExchangeEmiReceiptTx} from '../src/commerce/exchange-emi-receipt-proof.js';
import type {ShopActor} from '../src/auth.js';

const active=process.env.EMI_PG_TEST==='1';
const schema='emiqa_'+String(process.pid)+'_'+Math.floor(Math.random()*1000000000);
const shopA=randomUUID(),shopB=randomUUID(),ownerId=randomUUID();
const invoiceA=randomUUID(),invoiceB=randomUUID();
const terms={frequency:'MONTHLY' as const,firstDueOn:'2027-01-31',installmentCount:4};
let owner:pg.Client|null=null;
let appPool:pg.Pool|null=null;
let planId='';
function localPg18Only(){
  const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  if(process.env.NODE_ENV==='production'||config.production)throw Error('EMI QA refuses production');
  const dynamic=process.env.EMI_QA_CONTAINER;
  let expectedPort='55492';
  if(dynamic){
    assert.equal(process.env.NODE_ENV,'test');
    assert.equal(process.env.OZZYL_LOCAL_CI,'1');
    assert.equal(process.env.OZZYL_LOCAL_CI_HOST,'pcare');
    assert.ok(process.env.OZZYL_LOCAL_CI_RUN_ID);
    assert.match(dynamic,/^ozzyl-elec-pg18-[a-f0-9]{10}$/);
    const info=JSON.parse(execFileSync('docker',['inspect',dynamic],{encoding:'utf8',timeout:10000}))[0];
    assert.equal(info.Config.Labels['ozzyl.qa'],'electronics-disposable');
    assert.equal(info.Config.Image,'postgres:18-alpine');
    assert.equal(info.State.Running,true);
    const ports=info.NetworkSettings.Ports;
    assert.deepEqual(Object.keys(ports),['5432/tcp']);
    assert.equal(ports['5432/tcp'].length,1);
    assert.equal(ports['5432/tcp'][0].HostIp,'127.0.0.1');
    expectedPort=ports['5432/tcp'][0].HostPort;
    assert.equal(expectedPort,process.env.EMI_QA_PORT);
    assert.notEqual(expectedPort,'55492');
  }
  for(const [url,role] of [[ownerUrl,'ozzyl_owner'],[appUrl,'ozzyl_app']] as const){
    if(!['localhost','127.0.0.1'].includes(url.hostname)||
      url.username!==role||url.port!==expectedPort||url.pathname!=='/ozzyl_billing')
      throw new Error('EMI PG tests require explicitly isolated local QA connection');
  }
}
async function withShop<T>(shop:string,fn:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const c=await appPool!.connect();
  try{
    await c.query('BEGIN');
    await c.query(`SET LOCAL search_path TO "${schema}",public`);
    await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const result=await fn(c);
    await c.query('COMMIT');
    return result;
  }catch(e){await c.query('ROLLBACK');throw e;}
  finally{c.release();}
}
async function seedInvoice(id:string,shop:string,amount:number,paid:number){
  await owner!.query('INSERT INTO invoices(id,shop_id,invoice_no,total_minor,paid_minor,status,tracked_order,delivery_stage,customer_name,customer_phone,handover_method) VALUES($1,$2,1,$3,$4,\'POSTED\',true,\'PENDING\',\'Demo Buyer\',\'01700000000\',\'PICKUP_LATER\')',[id,shop,amount,paid]);
  if(paid>0)await owner!.query('INSERT INTO invoice_payments(shop_id,invoice_id,amount_minor,method,received_on) VALUES($1,$2,$3,\'MANUAL_BANK\',\'2027-01-01\')',[shop,id,paid]);
}
async function getCount(sql:string,args:unknown[]=[],shop=shopA){
  return withShop(shop,async tx=>Number((await tx.query(sql,args)).rows[0].n));
}
if(active){
  before(async()=>{
    localPg18Only();
    owner=new pg.Client({connectionString:config.ownerUrl,connectionTimeoutMillis:2500});
    await owner.connect();
    const version=Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num);
    assert.ok(version>=180000&&version<190000,'PostgreSQL 18 required');
    appPool=new pg.Pool({connectionString:config.databaseUrl,max:4,connectionTimeoutMillis:2500});
    // Ensure test infrastructure is separate from all existing application data.
    await owner.query(`CREATE SCHEMA "${schema}"`);
    await owner.query(`SET search_path TO "${schema}",public`);
    await owner.query(`
      CREATE TABLE users (id uuid PRIMARY KEY);
      CREATE TABLE shops (id uuid PRIMARY KEY, active_until timestamptz NOT NULL DEFAULT now()+interval '1 year',
        subscription_mode text NOT NULL DEFAULT 'ONGOING', subscription_disabled_at timestamptz);
      CREATE TABLE memberships(shop_id uuid NOT NULL,user_id uuid NOT NULL,role text NOT NULL,
        active boolean NOT NULL DEFAULT true,invite_revoked_at timestamptz,
        PRIMARY KEY(shop_id,user_id));
      CREATE TABLE invoices(
        id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES shops(id),invoice_no integer NOT NULL,
        status text NOT NULL DEFAULT 'POSTED',
        total_minor bigint NOT NULL,paid_minor bigint NOT NULL,
        tracked_order boolean NOT NULL DEFAULT true,delivery_stage text NOT NULL DEFAULT 'PENDING',
        created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
        customer_name text,customer_phone text,handover_method text,
        discount_minor bigint NOT NULL DEFAULT 0,discount_mode text,discount_rate_bps bigint NOT NULL DEFAULT 0,
        payment_due_on date,expected_delivery_on date,voided_at timestamptz, UNIQUE(shop_id,id));
      CREATE TABLE invoice_payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,invoice_id uuid NOT NULL,
        amount_minor bigint NOT NULL,method text NOT NULL,
        received_on date,received_at timestamptz NOT NULL DEFAULT now(),
        received_by uuid,reference text,
        g16_correction_source_payment_id uuid,g16_correction_review_id uuid,
        FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id));
      CREATE TABLE invoice_order_returns(id uuid DEFAULT gen_random_uuid(),shop_id uuid,invoice_id uuid,credit_minor bigint,recorded_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE invoice_order_partial_returns(id uuid DEFAULT gen_random_uuid(),shop_id uuid,invoice_id uuid,credit_minor bigint,actor_user_id uuid,recorded_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE invoice_order_partial_return_lines(shop_id uuid,invoice_id uuid,invoice_line_id uuid,
        unhanded_quantity numeric(12,3),received_quantity numeric(12,3));
      CREATE TABLE refund_records(id uuid DEFAULT gen_random_uuid(),shop_id uuid,invoice_id uuid,partial_return_id uuid,amount_minor bigint,method text NOT NULL DEFAULT 'MANUAL_BANK',recorded_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE invoice_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid,invoice_id uuid,
        line_no integer NOT NULL DEFAULT 1,description text NOT NULL DEFAULT 'TV',
        product_id uuid,unit_code text NOT NULL DEFAULT 'PCS',
        quantity numeric(12,3) NOT NULL DEFAULT 1,delivered_quantity numeric(12,3) NOT NULL DEFAULT 0,
        requires_delivery boolean NOT NULL DEFAULT true,reserved_pieces bigint NOT NULL DEFAULT 0,
        unit_price_minor bigint NOT NULL DEFAULT 0,total_minor bigint NOT NULL DEFAULT 0);
      CREATE TABLE invoice_handovers(
        id uuid PRIMARY KEY,shop_id uuid,invoice_id uuid,handed_over_on date,
        recorded_at timestamptz NOT NULL DEFAULT now(),actor_user_id uuid,
        recipient_name text,note text);
      CREATE TABLE invoice_handover_lines(shop_id uuid,invoice_id uuid,handover_id uuid,
        invoice_line_id uuid,quantity numeric(12,3));
      CREATE TABLE audit_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,user_id uuid NOT NULL,
        action text NOT NULL,target_id uuid,detail jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE idempotency_keys(shop_id uuid NOT NULL,action text NOT NULL,idem_key text NOT NULL,
        request_hash text NOT NULL,response_json jsonb,PRIMARY KEY(shop_id,action,idem_key));
      -- Local disposable test proof: original restricted exchange allocation.
      -- Never a production migration or a second financial writer.
      CREATE TABLE g10_exchange_allocations(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,
        original_invoice_id uuid NOT NULL,original_return_id uuid NOT NULL,
        original_refund_id uuid NOT NULL,replacement_invoice_id uuid NOT NULL,
        replacement_payment_id uuid NOT NULL,actor_user_id uuid NOT NULL,
        allocated_minor bigint NOT NULL);
    `);
    // Baseline invoice fixtures are writable by this QA-only app role. The EMI
    // candidate executes LAST and then revokes its own broad grants.
    await owner.query(`GRANT USAGE ON SCHEMA "${schema}" TO ozzyl_app`);
    await owner.query(`GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA "${schema}" TO ozzyl_app`);
    const candidate=await readFile(new URL('../sql/candidates/pos_emi_01_forward_only_UNNUMBERED.sql',import.meta.url),'utf8');
    await owner.query(candidate);
    await owner.query('INSERT INTO users(id) VALUES($1)',[ownerId]);
    await owner.query('INSERT INTO shops(id) VALUES($1),($2)',[shopA,shopB]);
    await owner.query('INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$3,\'OWNER\'),($2,$3,\'OWNER\')',
      [shopA,shopB,ownerId]);
    await seedInvoice(invoiceA,shopA,1000,200);
    await seedInvoice(invoiceB,shopB,900,100);
  });
  after(async()=>{
    if(owner){
      try{await owner.query('RESET search_path');await owner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);}
      finally{await owner.end();}
    }
    if(appPool)await appPool.end();
  });
}
test('PG18: same-invoice concurrent EMI create serialized; only one active plan', {skip:!active},async()=>{
  const results=await Promise.allSettled([
    withShop(shopA,tx=>createEmiPlan(tx,shopA,invoiceA,ownerId,terms)),
    withShop(shopA,tx=>createEmiPlan(tx,shopA,invoiceA,ownerId,terms))
  ]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected').length,1);
  planId=(results.find(r=>r.status==='fulfilled') as PromiseFulfilledResult<any>).value.planId;
  assert.equal(await getCount('SELECT COUNT(*)::int AS n FROM showroom_emi_plans WHERE shop_id=$1',[shopA]),1);
});
test('PG18: exact canonical later collection, idempotent replay, no extra financial writer', {skip:!active},async()=>{
  const payment={amountMinor:150,method:'MANUAL_BANK' as const,receivedOn:'2027-02-01',reference:'emi-qa'};
  const collect=()=>withShop(shopA,async tx=>orderIdempotent(tx,shopA,ownerId,
    'emi_qa_idempotent_001','showroom_emi:collect:'+planId,payment,
    async()=>{
      const result=await collectOrder(tx,shopA,ownerId,invoiceA,payment);
      return {paymentId:result.newPaymentId};
    }));
  const first=await collect();
  const second=await collect();
  assert.equal(first.replayed,false);
  assert.equal(second.replayed,true);
  assert.equal(first.paymentId,second.paymentId);
  assert.equal(await getCount('SELECT COUNT(*)::int AS n FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[shopA,invoiceA]),2);
  const detail=await withShop(shopA,tx=>readEmiPlan(tx,shopA,planId,'2027-02-01'));
  assert.equal(detail.finances.netPaidMinor,350);
  assert.equal(detail.remainingMinor,650);
  assert.equal(detail.installments[0].paymentState,'PARTIAL');
});
test('PG18: simultaneous different-key collections cannot overcollect', {skip:!active},async()=>{
  const p={amountMinor:650,method:'MANUAL_BANK' as const,receivedOn:'2027-02-02',reference:'end'};
  const promises=[1,2].map(i=>withShop(shopA,tx=>orderIdempotent(tx,shopA,ownerId,
    'emi_overcollection_'+i,'showroom_emi:collect:'+planId,p,
    async()=>{const result=await collectOrder(tx,shopA,ownerId,invoiceA,p);return {id:result.newPaymentId};})));
  const r=await Promise.allSettled(promises);
  assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(r.filter(x=>x.status==='rejected').length,1);
  const f=await withShop(shopA,tx=>invoiceEmiEvidence(tx,shopA,invoiceA));
  assert.equal(f.remainingDueMinor,0);
  assert.equal(f.netPaidMinor,1000);
});
test('PG18: shop RLS and composite cross-shop invoice FK fail closed', {skip:!active},async()=>{
  const hidden=await getCount('SELECT COUNT(*)::int AS n FROM showroom_emi_plans',[],shopB);
  assert.equal(hidden,0);
  await assert.rejects(()=>withShop(shopB,tx=>readEmiPlan(tx,shopB,planId,'2027-04-01')));
  await assert.rejects(()=>withShop(shopB,tx=>tx.query(`INSERT INTO showroom_emi_plans
    (shop_id,invoice_id,original_total_minor,original_paid_minor,original_principal_minor,
    original_frequency,original_first_due_on,original_installment_count,created_by)
    VALUES($1,$2,1000,200,800,'MONTHLY','2027-02-01',4,$3)`,
    [shopB,invoiceA,ownerId])));
});
test('PG18: owner revision keeps original and blocks edit of history', {skip:!active},async()=>{
  // Invoice A is fully paid; reschedule a separate outstanding invoice in shop B.
  const newPlan=await withShop(shopB,tx=>createEmiPlan(tx,shopB,invoiceB,ownerId,terms));
  const updated=await withShop(shopB,tx=>rescheduleEmiPlan(tx,shopB,newPlan.planId,ownerId,{
    frequency:'WEEKLY',firstDueOn:'2027-02-05',installmentCount:2,
    reason:'Signed revised installment agreement'
  }));
  assert.equal(updated.revisionNo,2);
  assert.equal(updated.original.terms.frequency,'MONTHLY');
  assert.equal(updated.current.terms.frequency,'WEEKLY');
  assert.equal(await getCount('SELECT COUNT(*)::int AS n FROM showroom_emi_revisions WHERE shop_id=$1 AND plan_id=$2',
    [shopB,newPlan.planId],shopB),2);
  await assert.rejects(()=>withShop(shopB,tx=>tx.query(
    'UPDATE showroom_emi_installments SET due_minor=1 WHERE shop_id=$1 AND plan_id=$2',
    [shopB,newPlan.planId])));
  await assert.rejects(()=>withShop(shopB,tx=>tx.query(
    'DELETE FROM showroom_emi_plans WHERE shop_id=$1 AND id=$2',[shopB,newPlan.planId])));
  const cancelled=await withShop(shopB,tx=>cancelEmiPlan(tx,shopB,newPlan.planId,ownerId,
    'Customer agreement terminated by owner'));
  assert.equal(cancelled.effectiveStatus,'CANCELLED');
  assert.equal(cancelled.finances.remainingDueMinor,800,'canonical invoice receivable remains');
});
test('PG18: return credit and refund reconcile without altering original agreement', {skip:!active},async()=>{
  // Create a new partially paid invoice with an outstanding active EMI.
  const id=randomUUID();
  await seedInvoice(id,shopA,1000,200);
  const plan=await withShop(shopA,tx=>createEmiPlan(tx,shopA,id,ownerId,terms));
  await owner!.query('INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,credit_minor) VALUES($1,$2,200)',[shopA,id]);
  await owner!.query('INSERT INTO refund_records(shop_id,invoice_id,amount_minor) VALUES($1,$2,100)',[shopA,id]);
  const detail=await withShop(shopA,tx=>readEmiPlan(tx,shopA,plan.planId,'2027-03-01'));
  assert.equal(detail.original.financedMinor,800);
  assert.equal(detail.remainingMinor,700);
  assert.equal(detail.finances.returnCreditMinor,200);
  assert.equal(detail.finances.refundMinor,100);
  assert.equal(detail.installments.reduce((s,x)=>s+x.remainingMinor,0),700);
});
test('PG18: voided invoice has no active EMI reminder or collectible plan due', {skip:!active},async()=>{
  const id=randomUUID();
  await seedInvoice(id,shopA,1000,0);
  const plan=await withShop(shopA,tx=>createEmiPlan(tx,shopA,id,ownerId,terms));
  await owner!.query("UPDATE invoices SET status='VOIDED' WHERE id=$1",[id]);
  const detail=await withShop(shopA,tx=>readEmiPlan(tx,shopA,plan.planId,'2027-08-01'));
  assert.equal(detail.effectiveStatus,'VOIDED');
  assert.equal(detail.reminderEligible,false);
  assert.equal(detail.remainingMinor,0);
  await assert.rejects(()=>withShop(shopA,tx=>collectOrder(tx,shopA,ownerId,id,{
    amountMinor:100,method:'MANUAL_BANK',receivedOn:'2027-08-01'
  })));
});

test('PG18: actual invoice payment/return/refund history reconciles EMI without fictional money', {skip:!active},async()=>{
  const invoice=randomUUID();
  await seedInvoice(invoice,shopA,1000,200);
  const plan=await withShop(shopA,tx=>createEmiPlan(tx,shopA,invoice,ownerId,terms));
  await owner!.query('INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,credit_minor) VALUES($1,$2,200)',[shopA,invoice]);
  await owner!.query('INSERT INTO refund_records(shop_id,invoice_id,amount_minor,method) VALUES($1,$2,100,\'CASH\')',[shopA,invoice]);
  const result=await withShop(shopA,tx=>readOwnerEmiMoneyHistory(tx,shopA,plan.planId));
  assert.equal(result.payments.length,1);
  assert.equal(result.returns.length,1);
  assert.equal(result.refunds.length,1);
  assert.equal(result.totals.paymentMinor,200);
  assert.equal(result.totals.physicalCollectedMinor,200);
  assert.equal(result.totals.noncashExchangeReceivedMinor,0);
  assert.equal(result.totals.returnCreditMinor,200);
  assert.equal(result.totals.refundMinor,100);
  assert.equal(result.totals.physicalRefundMinor,100);
  assert.equal(result.totals.remainingDueMinor,700);
  await assert.rejects(()=>withShop(shopB,tx=>readOwnerEmiMoneyHistory(tx,shopB,plan.planId)),
    (error:any)=>error.code==='EMI_NOT_FOUND');
});
test('PG18: synthetic EXCHANGE_CREDIT payment without approved restricted allocation is denied', {skip:!active},async()=>{
  const invoice=randomUUID();
  await seedInvoice(invoice,shopA,1000,200);
  const plan=await withShop(shopA,tx=>createEmiPlan(tx,shopA,invoice,ownerId,terms));
  await owner!.query("UPDATE invoice_payments SET method='EXCHANGE_CREDIT' WHERE shop_id=$1 AND invoice_id=$2",[shopA,invoice]);
  await assert.rejects(()=>withShop(shopA,tx=>readOwnerEmiMoneyHistory(tx,shopA,plan.planId)),
    (error:any)=>error.code==='EMI_EXCHANGE_PROVENANCE_REQUIRED');
  // Restore only this disposable fixture to its original financial identity.
  await owner!.query("UPDATE invoice_payments SET method='MANUAL_BANK' WHERE shop_id=$1 AND invoice_id=$2",[shopA,invoice]);
});

test('PG18: signed manual downpayment correction reopens real due and owner reschedules without rewriting original terms', {skip:!active},async()=>{
 const id=randomUUID();
 await seedInvoice(id,shopA,1000,200);
 const emi=await withShop(shopA,tx=>createEmiPlan(tx,shopA,id,ownerId,terms));
 const source=(await owner!.query('SELECT id FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[shopA,id])).rows[0].id;
 const reviewId=randomUUID(),negativeId=randomUUID();
 await owner!.query("INSERT INTO audit_events(id,shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,'ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED',$4,$5::jsonb)",
   [reviewId,shopA,ownerId,id,JSON.stringify({paymentId:source,requestedMinor:75})]);
 await owner!.query("INSERT INTO invoice_payments(id,shop_id,invoice_id,amount_minor,method,received_on,g16_correction_source_payment_id,g16_correction_review_id) VALUES($1,$2,$3,-75,'MANUAL_BANK','2027-02-02',$4,$5)",
   [negativeId,shopA,id,source,reviewId]);
 await owner!.query('UPDATE invoices SET paid_minor=125 WHERE shop_id=$1 AND id=$2',[shopA,id]);
 await owner!.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'ORDER_PAYMENT_CORRECTION_POSTED',$3,$4::jsonb)",
   [shopA,ownerId,id,JSON.stringify({sourcePaymentId:source,compensatingPaymentId:negativeId,
     reviewId,reversedRecordedMinor:75,recordedOnly:true,externalReversalExecuted:false,physicalCashDisbursed:false})]);
 const evidence=await withShop(shopA,tx=>readOwnerEmiMoneyHistory(tx,shopA,emi.planId));
 assert.equal(evidence.payments.length,1);
 assert.equal(evidence.corrections[0].sourcePaymentId,source);
 assert.equal(evidence.totals.grossPaymentMinor,200);
 assert.equal(evidence.totals.paymentMinor,125);
 assert.equal(evidence.totals.recordedCorrectionMinor,75);
 assert.equal(evidence.totals.netRecordedExternalMinor,125);
 assert.equal(evidence.totals.remainingDueMinor,875);
 const suspended=await withShop(shopA,tx=>readEmiPlan(tx,shopA,emi.planId,'2027-02-02'));
 assert.equal(suspended.effectiveStatus,'REVIEW_REQUIRED');
 assert.equal(suspended.reminderEligible,false);
 assert.equal(suspended.remainingMinor,875);
 assert.ok(suspended.installments.every(x=>x.status==='REVIEW_REQUIRED'&&x.paidMinor===0));
 await assert.rejects(()=>withShop(shopA,tx=>requireEmiCollectionAgreementTx(tx,shopA,emi.planId)),
  (e:any)=>e.code==='EMI_OWNER_RESCHEDULE_REQUIRED');
 const shopReport=await withShop(shopA,tx=>emiAgingReport(tx,shopA,'2027-02-02'));
 assert.equal(shopReport.reviewRequiredMinor,875);
 assert.ok(shopReport.receivableMinor>=875);
 const next=await withShop(shopA,tx=>rescheduleEmiPlan(tx,shopA,emi.planId,ownerId,{
  frequency:'WEEKLY',firstDueOn:'2027-02-10',installmentCount:5,
  reason:'Signed owner reschedule after audited correction'
 }));
 assert.equal(next.revisionNo,2);
 assert.equal(next.effectiveStatus,'ACTIVE');
 assert.equal(next.current.principalMinor,875);
 assert.equal(next.current.paidBaselineMinor,125);
 assert.equal(next.remainingMinor,875);
 assert.equal(next.original.financedMinor,800);
 const eligible=await withShop(shopA,tx=>requireEmiCollectionAgreementTx(tx,shopA,emi.planId));
 assert.equal(eligible.effectiveStatus,'ACTIVE');
 assert.equal(next.installments.reduce((n,x)=>n+x.dueMinor,0),875);
 assert.equal(await getCount('SELECT COUNT(*)::int AS n FROM showroom_emi_revisions WHERE shop_id=$1 AND plan_id=$2',[shopA,emi.planId]),2);
 assert.equal(await getCount('SELECT COUNT(*)::int AS n FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[shopA,id]),2);
 assert.equal(await getCount('SELECT COUNT(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[shopA,id]),0);
});

test('PG18: original partially adjusted EMI requires an explicit owner-signed revision',{skip:!active},async()=>{
 const original=randomUUID(),replacement=randomUUID();
 await seedInvoice(original,shopA,1000,200);
 await seedInvoice(replacement,shopA,200,200);
 const existing=await withShop(shopA,tx=>createEmiPlan(tx,shopA,original,ownerId,terms));
 const payment=(await owner!.query(
   "UPDATE invoice_payments SET method='EXCHANGE_CREDIT' WHERE shop_id=$1 AND invoice_id=$2 RETURNING id",
   [shopA,replacement])).rows[0].id;
 const previousReturn=(await owner!.query(
   'INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,credit_minor,actor_user_id) VALUES($1,$2,600,$3) RETURNING id',
   [shopA,original,ownerId])).rows[0].id;
 const refund=(await owner!.query(
   "INSERT INTO refund_records(shop_id,invoice_id,partial_return_id,amount_minor,method) VALUES($1,$2,$3,200,'EXCHANGE_CREDIT') RETURNING id",
   [shopA,original,previousReturn])).rows[0].id;
 await owner!.query(
   'INSERT INTO g10_exchange_allocations(shop_id,original_invoice_id,original_return_id,original_refund_id,replacement_invoice_id,replacement_payment_id,actor_user_id,allocated_minor) VALUES($1,$2,$3,$4,$5,$6,$7,200)',
   [shopA,original,previousReturn,refund,replacement,payment,ownerId]);
 const actor={shopId:shopA,id:ownerId,role:'OWNER'} as ShopActor;
 const intent={originalInvoiceId:original,replacementInvoiceId:replacement};
 await assert.rejects(()=>withShop(shopA,tx=>reconcileExchangeEmiInTx(tx,actor,intent)),
   (e:any)=>e.code==='G10_EMI_ORIGINAL_RESCHEDULE_REQUIRED');
 const signed={frequency:'WEEKLY' as const,firstDueOn:'2027-03-01',
   installmentCount:4,reason:'Owner signed corrected residual receivable'};
 const result=await withShop(shopA,tx=>reconcileExchangeEmiInTx(tx,actor,{
   ...intent,originalReschedule:signed
 }));
 assert.equal(result.originalAgreementAction,'RESCHEDULED');
 assert.equal(result.originalRemainingDueMinor,'400');
 assert.equal(result.replacementEmiPlanId,null);
 const history=await withShop(shopA,tx=>readEmiPlan(tx,shopA,existing.planId,'2027-03-02'));
 assert.equal(history.revisionNo,2);
 assert.equal(history.original.financedMinor,800);
 assert.equal(history.current.principalMinor,400);
 assert.equal(history.current.paidBaselineMinor,0);
 assert.equal(history.remainingMinor,400);
 assert.equal(history.finances.returnCreditMinor,600);
 assert.equal(history.finances.refundMinor,200);
 assert.equal(history.installments.reduce((sum,row)=>sum+row.dueMinor,0),400);
 assert.equal(await getCount("SELECT COUNT(*)::int n FROM showroom_emi_events WHERE shop_id=$1 AND plan_id=$2 AND action='RESCHEDULED'",
   [shopA,existing.planId]),1);
});

test('PG18: original financed exchange EMI uses restricted source, rolls back and cancels without fake money',{skip:!active},async()=>{
 const orig=randomUUID(),replacement=randomUUID();
 await seedInvoice(orig,shopA,1000,200);
 await seedInvoice(replacement,shopA,200,200);
 const plan=await withShop(shopA,tx=>createEmiPlan(tx,shopA,orig,ownerId,terms));
 const replacementPayment=(await owner!.query(
  "UPDATE invoice_payments SET method='EXCHANGE_CREDIT' WHERE shop_id=$1 AND invoice_id=$2 RETURNING id",
  [shopA,replacement])).rows[0].id;
 const originalReturn=(await owner!.query(
  'INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,credit_minor,actor_user_id) VALUES($1,$2,1000,$3) RETURNING id',
  [shopA,orig,ownerId])).rows[0].id;
 const originalRefund=(await owner!.query(
  "INSERT INTO refund_records(shop_id,invoice_id,partial_return_id,amount_minor,method) VALUES($1,$2,$3,200,'EXCHANGE_CREDIT') RETURNING id",
  [shopA,orig,originalReturn])).rows[0].id;
 const allocation=(await owner!.query(
  'INSERT INTO g10_exchange_allocations(shop_id,original_invoice_id,original_return_id,original_refund_id,replacement_invoice_id,replacement_payment_id,actor_user_id,allocated_minor) VALUES($1,$2,$3,$4,$5,$6,$7,200) RETURNING id',
  [shopA,orig,originalReturn,originalRefund,replacement,replacementPayment,ownerId])).rows[0].id;
 const actor={shopId:shopA,id:ownerId,role:'OWNER'} as ShopActor;
 const cmd={originalInvoiceId:orig,replacementInvoiceId:replacement};
 await assert.rejects(()=>withShop(shopA,async tx=>{
  const proof=await reconcileExchangeEmiInTx(tx,actor,cmd);
  assert.equal(proof.originalAgreementAction,'CANCELLED');
  throw new Error('QA_EXCHANGE_AFTER_EMI_FAILPOINT');
 }),/QA_EXCHANGE_AFTER_EMI_FAILPOINT/);
 assert.equal((await withShop(shopA,tx=>readEmiPlan(tx,shopA,plan.planId))).planStatus,'ACTIVE');
 assert.equal(await getCount("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='EXCHANGE_EMI_RECONCILED'",[shopA,orig]),0);
 // An altered internal credit source may not be silently accepted.
 await owner!.query('UPDATE g10_exchange_allocations SET allocated_minor=201 WHERE id=$1',[allocation]);
 await assert.rejects(()=>withShop(shopA,tx=>reconcileExchangeEmiInTx(tx,actor,cmd)),
  (e:any)=>e.code==='G10_EMI_CANONICAL_EXCHANGE_AMOUNT_MISMATCH');
 await owner!.query('UPDATE g10_exchange_allocations SET allocated_minor=200 WHERE id=$1',[allocation]);
 const committed=await withShop(shopA,async tx=>{
  const result=await reconcileExchangeEmiInTx(tx,actor,cmd);
  // Use the same transaction to persist the original source exchange audit,
  // not a second financial writer or a fabricated idempotency receipt.
  await tx.query(
    "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'EXCHANGE_ATOMIC_POSTED',$3,$4::jsonb)",
    [shopA,ownerId,orig,JSON.stringify({
      returnEventId:originalReturn,replacementInvoiceId:replacement,emi:result
    })]);
  return result;
 });
 assert.equal(committed.allocationId,allocation);
 assert.equal(committed.originalEmiPlanId,plan.planId);
 assert.equal(committed.originalAgreementAction,'CANCELLED');
 assert.equal(committed.originalRemainingDueMinor,'0');
 assert.equal(committed.replacementRemainingDueMinor,'0');
 assert.equal(committed.internalCreditMinor,'200');
 assert.equal(committed.externalPaymentTransferExecuted,false);
 const receipt={originalInvoiceId:orig,originalReturnEventId:originalReturn,
   replacementInvoiceId:replacement,internalCreditAppliedMinor:'200',emi:committed};
 const source={id:allocation,allocated_minor:'200',actor_user_id:ownerId};
 await withShop(shopA,tx=>verifyExchangeEmiReceiptTx(tx,shopA,receipt,source));
 await assert.rejects(()=>withShop(shopA,tx=>verifyExchangeEmiReceiptTx(
   tx,shopA,{...receipt,emi:undefined},source)),
   (e:any)=>e.code==='G10_EMI_RECEIPT_AUDIT_MISMATCH');
 await assert.rejects(()=>withShop(shopA,tx=>verifyExchangeEmiReceiptTx(
   tx,shopA,{...receipt,emi:{...committed,replacementEmiPlanId:randomUUID()}},source)),
   (e:any)=>e.code==='G10_EMI_RECEIPT_AUDIT_MISMATCH');
 await assert.rejects(()=>withShop(shopB,tx=>verifyExchangeEmiReceiptTx(
   tx,shopB,receipt,source)),
   (e:any)=>e.code==='G10_EMI_RECEIPT_AUDIT_MISMATCH');
 const final=await withShop(shopA,tx=>readEmiPlan(tx,shopA,plan.planId));
 assert.equal(final.effectiveStatus,'CANCELLED');
 assert.equal(final.finances.netPaidMinor,0);
 assert.equal(final.finances.returnCreditMinor,1000);
 assert.equal(final.finances.refundMinor,200);
 assert.equal(final.reminderEligible,false);
 assert.ok(final.installments.every(x=>x.remainingMinor===0&&x.status==='CANCELLED'));
 assert.equal(await getCount("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='EXCHANGE_EMI_RECONCILED'",[shopA,orig]),1);
 assert.equal(await getCount("SELECT count(*)::int n FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2",[shopA,replacement]),1);
 await assert.rejects(()=>withShop(shopB,tx=>reconcileExchangeEmiInTx(tx,
  {...actor,shopId:shopB},cmd)),(e:any)=>e.code==='EMI_INVOICE_NOT_FOUND');

});
