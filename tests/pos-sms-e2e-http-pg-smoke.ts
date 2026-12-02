/** Real Fastify + canonical tracked checkout/EMI/payments + POS SMS outbox.
 * Child process uses ONLY an approved disposable PG18 QA database.
 * No gateway, no actual notification. Called by pos-sms-e2e-pg.test.ts.
 */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

const {config}=await import('../src/config.js');
const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV!=='test'||
  ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||
  appUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'||
  !/^\/ozzyl_sms_qa_[a-f0-9]{14}$/.test(ownerUrl.pathname)||
  ownerUrl.pathname!==appUrl.pathname||
  process.env.POS_SMS_HTTP_TEST!=='YES'||
  process.env.OZZYL_POS_SMS_OUTBOX_ENABLED!=='true'||
  process.env.OZZYL_SHOWROOM_EMI_ENABLED!=='true')
  throw Error('POS_SMS_HTTP_REQUIRES_DISPOSABLE_QA');
const {buildApp}=await import('../src/app.js');
const {pool}=await import('../src/db.js');
const {cookieName}=await import('../src/auth.js');
const admin=new pg.Client({connectionString:config.ownerUrl});
await admin.connect();
const api=await buildApp();
const providerHold=process.env.POS_SMS_HTTP_EXPECT_PROVIDER_HOLD==='YES';
assert.equal(process.env.POS_SMS_LIVE_ENABLED,'false','Never allow outbound SMS in this harness');
try{
  await api.ready();
  const id=randomUUID(),shopId=randomUUID(),customerId=randomUUID();
  const token=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
  await admin.query(
    "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'SMS HTTP QA','NOT_REAL',now())",
    [id,id+'@example.invalid']);
  await admin.query(
    "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'SMS QA Store',$3,now()+interval '30 days')",
    [shopId,'sms-http-'+shopId.slice(0,8),id]);
  await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shopId,id]);
  await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [createHash('sha256').update(token).digest('hex'),id]);
  await admin.query(
    "INSERT INTO customers(id,shop_id,name,phone) VALUES($1,$2,'HTTP Customer','+8801712345678')",
    [customerId,shopId]);
  await admin.query(
    "INSERT INTO pos_sms_settings(shop_id,enabled,approved_provider,approved_provider_account,"+
    "sender_identity,provider_approved_at,sender_approved_at,shop_authorized_at,monthly_cost_cap_minor) "+
    "VALUES($1,true,'SANDBOX',$2,'HTTP QA',now(),now(),now(),100000)",
    [shopId,'fake-http-'+shopId]);
  await admin.query(
    "INSERT INTO pos_sms_suppressions(shop_id,customer_id,suppressed,consent_granted,"+
    "consent_evidence_ref,consent_recorded_at,reason) "+
    "VALUES($1,$2,false,true,'DISPOSABLE_HTTP_QA_OPTIN',now(),'HTTP QA sandbox')",
    [shopId,customerId]);
  // Synthetic enrollment fixture only on this disposable database. The
  // restricted installment enrollment writer is independently tested.
  await admin.query('BEGIN');
  try{
    await admin.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const reason='Synthetic installment QA enrollment';
    await admin.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'INSTALLMENTS',true,1,$2,$3)",[shopId,id,reason]);
    await admin.query("INSERT INTO commerce_capability_events(shop_id,capability,version,enabled,actor_id,reason) VALUES($1,'INSTALLMENTS',1,true,$2,$3)",[shopId,id,reason]);
    await admin.query('COMMIT');
  }catch(error){await admin.query('ROLLBACK');throw error;}
  const headers={'x-ozzyl-client':'1',cookie:cookieName+'='+token};
  const date=new Date(Date.now()+6*3_600_000).toISOString().slice(0,10);
  const future=new Date(Date.now()+3*86_400_000).toISOString().slice(0,10);
  const key=()=>randomUUID().replaceAll('-','');
  const req=(method:'POST'|'GET',url:string,payload?:object,keyValue?:string)=>
    api.inject({method,url,payload,headers:{...headers,
      ...(keyValue?{'idempotency-key':keyValue}:{})}});
  const base='/api/shops/'+shopId;
  const sale=await req('POST',base+'/orders',{
    customer:{name:'HTTP Customer',phone:'01712345678'},
    lines:[{description:'TV and warranty',quantity:'1',unitPriceMinor:50000,requiresDelivery:false}],
    handoverMethod:'TAKE_NOW',initialPayments:[
      {amountMinor:10000,method:'CASH',receivedOn:date}]
  },key());
  assert.equal(sale.statusCode,201,'Canonical tracked sale: '+sale.body);
  const invoiceId=sale.json().order.invoiceId;
  let counts=await admin.query(
    'SELECT event_type,count(*)::int AS n FROM pos_sms_outbox '+
    'WHERE shop_id=$1 AND invoice_id=$2 GROUP BY event_type',
    [shopId,invoiceId]);
  if(providerHold)assert.equal(counts.rowCount,0,'Uncommissioned provider must not enqueue at canonical sale');
  else assert.equal(counts.rows.find(x=>x.event_type==='SALE_CONFIRMED')?.n,1);
  const paymentKey=key();
  const paid=await req('POST',base+'/orders/'+invoiceId+'/payments',
    {amountMinor:5000,method:'CASH',receivedOn:date},paymentKey);
  assert.equal(paid.statusCode,200,'Canonical collection: '+paid.body);
  const replay=await req('POST',base+'/orders/'+invoiceId+'/payments',
    {amountMinor:5000,method:'CASH',receivedOn:date},paymentKey);
  assert.equal(replay.statusCode,200,'Replay must return same canonical result');
  const plan=await req('POST',base+'/invoices/'+invoiceId+'/showroom-emi',{
    frequency:'MONTHLY',firstDueOn:future,installmentCount:2},key());
  assert.equal(plan.statusCode,201,'EMI creation: '+plan.body);
  const planId=plan.json().planId;
  const last=await req('POST',base+'/showroom-emi/'+planId+'/collections',
    {amountMinor:35000,method:'CASH',receivedOn:date},key());
  assert.equal(last.statusCode,200,'Final EMI installment: '+last.body);
  assert.equal(last.json().emi.effectiveStatus,'SETTLED');
  counts=await admin.query(
    'SELECT event_type,count(*)::int AS n FROM pos_sms_outbox '+
    'WHERE shop_id=$1 AND invoice_id=$2 GROUP BY event_type',
    [shopId,invoiceId]);
  const find=(type:string)=>counts.rows.find(x=>x.event_type===type)?.n??0;
  if(providerHold){
    assert.equal(counts.rowCount,0,'No canonical sale/payment/EMI outbox enqueue before provider commissioning');
    // Exercise the real repository outbox engine independently, using
    // canonical persisted payment IDs. This is NOT enabled-route evidence.
    const sms=await import('../src/pos-transactional-sms.js');
    const {scopedTx}=await import('../src/db.js');
    const payments=await admin.query("SELECT id,amount_minor::text FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2 AND amount_minor IN(5000,35000)",[shopId,invoiceId]);
    assert.equal(payments.rowCount,2);
    await scopedTx(shopId,async tx=>{
      assert.equal(await sms.enqueueSaleConfirmation(tx,shopId,invoiceId),true);
      assert.equal(await sms.enqueueSaleConfirmation(tx,shopId,invoiceId),false);
      for(const payment of payments.rows){
        assert.equal(await sms.enqueuePaymentReceipt(tx,shopId,invoiceId,payment.id),true);
        assert.equal(await sms.enqueuePaymentReceipt(tx,shopId,invoiceId,payment.id),false);
      }
      const completion=await sms.enqueuePostCollectionNotifications(tx,shopId,invoiceId,payments.rows[0].id);
      assert.deepEqual(completion,{paymentQueued:false,completionQueued:true});
      assert.deepEqual(await sms.enqueuePostCollectionNotifications(tx,shopId,invoiceId,payments.rows[0].id),{paymentQueued:false,completionQueued:false});
    });
    counts=await admin.query('SELECT event_type,count(*)::int AS n FROM pos_sms_outbox WHERE shop_id=$1 AND invoice_id=$2 GROUP BY event_type',[shopId,invoiceId]);
  }
  assert.equal(find('SALE_CONFIRMED'),1);
  assert.equal(find('PAYMENT_RECEIVED'),2);
  assert.equal(find('EMI_COMPLETED'),1);
  const {schedulePosEmiReminders}=await import('../src/pos-transactional-sms.js');
  const {readEmiPlan}=await import('../src/showroom-emi-repository.js');
  const {scopedTx}=await import('../src/db.js');
  assert.equal(await scopedTx(shopId,tx=>
    schedulePosEmiReminders(tx,shopId,readEmiPlan,new Date())),0,
  'Settled EMI must not receive a new reminder');
  console.log(providerHold?'POS_SMS_HTTP_PROVIDER_HOLD_AND_REPOSITORY_ENGINE_PASS':'POS_SMS_REAL_FASTIFY_CANONICAL_SALE_PAYMENT_EMI_COMPLETION_PASS');
}finally{
  await api.close();
  await admin.end();
  await pool.end();
}
