import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

const {config}=await import('../src/config.js');
const url=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV!=='test'||
  url.hostname!=='127.0.0.1'||url.port!=='55492'||
  appUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'||
  !/^\/ozzyl_a00_elec_[a-f0-9]{14}$/.test(url.pathname)||
  url.pathname!==appUrl.pathname||
  process.env.OZZYL_A00_HTTP_SMOKE!=='YES'||
  process.env.OZZYL_SHOWROOM_EMI_ENABLED!=='true'||
  process.env.OZZYL_CUSTOMER_INVOICE_ENABLED!=='true')
  throw new Error('A00 refuses any non-disposable, non-loopback HTTP QA target');

const {buildApp}=await import('../src/app.js');
const {pool}=await import('../src/db.js');
const {cookieName}=await import('../src/auth.js');
const admin=new pg.Client({connectionString:config.ownerUrl});
await admin.connect();
const app=await buildApp();
try {
  await app.ready();
  async function actor(label:string,role:'OWNER'|'CASHIER',existingShop?:string){
    const id=randomUUID(),token=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
    const hash=createHash('sha256').update(token).digest('hex');
    await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'QA_ONLY',now())",
      [id,'a00-'+label+'@example.invalid',label]);
    const shopId=existingShop??randomUUID();
    if(!existingShop)await admin.query(
      "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
      [shopId,'a00-'+label,label,id]);
    await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)",[shopId,id,role]);
    await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash,id]);
    return {id,shopId,cookie:cookieName+'='+token};
  }
  const a=await actor('ownerA','OWNER');
  const b=await actor('ownerB','OWNER');
  const c=await actor('cashierA','CASHIER',a.shopId);
  const key=()=>randomUUID().replaceAll('-','');
  const send=(method:'GET'|'POST',path:string,who:{cookie:string}|null,payload?:object,k?:string)=>
    app.inject({method,url:path,payload,headers:{
      'x-ozzyl-client':'1',...(who?{cookie:who.cookie}:{}),
      ...(k?{'idempotency-key':k}:{})
    }});
  const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
  const future=new Date(Date.now()+15*86_400_000).toISOString().slice(0,10);
  const base='/api/shops/'+a.shopId;
  const purchase=await send('POST',base+'/orders',a,{
    customer:{name:'A00 Electronics Buyer',phone:'01712345678'},
    lines:[{description:'Appliance installation + warranty',quantity:'1',unitPriceMinor:500000,requiresDelivery:false}],
    handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:100000,method:'CASH',receivedOn:today}]
  },key());
  assert.equal(purchase.statusCode,201,'Canonical tracked checkout: '+purchase.body);
  const invoiceId=purchase.json().order.invoiceId;
  const emiRoute=base+'/invoices/'+invoiceId+'/showroom-emi';
  const terms={frequency:'MONTHLY',firstDueOn:future,installmentCount:4};
  const cashierAttempt=await send('POST',emiRoute,c,terms,key());
  assert.equal(cashierAttempt.statusCode,403,'Cashier cannot create EMI');
  const crossShop=await send('POST','/api/shops/'+b.shopId+'/invoices/'+invoiceId+'/showroom-emi',b,terms,key());
  assert.ok([403,404].includes(crossShop.statusCode),'No cross-shop EMI');
  const notEnrolled=await send('POST',emiRoute,a,terms,key());
  assert.equal(notEnrolled.statusCode,403,
    'Even the shop owner cannot create new EMI before shop opt-in: '+notEnrolled.body);
  // Synthetic migration-owner fixture enrollment only in the disposable test.
  // Restricted HTTP owner writer is certified separately by the 101 PG18 suite.
  await admin.query('BEGIN');
  try{
    await admin.query("SELECT set_config('app.shop_id',$1,true)",[a.shopId]);
    for(const cap of ['INSTALLMENTS','DIGITAL_INVOICE']){
      const reason='Synthetic reviewed A00 ecommerce QA enrollment';
      await admin.query(`INSERT INTO commerce_shop_capabilities
        (shop_id,capability,enabled,version,changed_by,change_reason)
        VALUES($1,$2,true,1,$3,$4)`,[a.shopId,cap,a.id,reason]);
      await admin.query(`INSERT INTO commerce_capability_events
        (shop_id,capability,version,enabled,actor_id,reason)
        VALUES($1,$2,1,true,$3,$4)`,[a.shopId,cap,a.id,reason]);
    }
    await admin.query('COMMIT');
  }catch(error){await admin.query('ROLLBACK');throw error;}
  const plan=await send('POST',emiRoute,a,terms,key());
  assert.equal(plan.statusCode,201,'EMI agreement: '+plan.body);
  assert.equal(plan.json().finances?.remainingDueMinor??plan.json().original?.financedMinor,400000);
  const planId=plan.json().planId;
  assert.ok(planId);
  const list=await send('GET',base+'/showroom-emi',a);
  assert.equal(list.statusCode,200,list.body);
  assert.equal(list.json().items.length,1);
  // A shop can STOP creating new plans without escaping the obligation to
  // collect/settle an existing financed invoice. Synthetic fixture only:
  // the dedicated restricted command's audit/revocation is tested elsewhere.
  await admin.query('BEGIN');
  try{
    await admin.query("SELECT set_config('app.shop_id',$1,true)",[a.shopId]);
    await admin.query("UPDATE commerce_shop_capabilities SET enabled=false "+
      "WHERE shop_id=$1 AND capability='INSTALLMENTS'",[a.shopId]);
    await admin.query('COMMIT');
  }catch(error){await admin.query('ROLLBACK');throw error;}
  const receipt=await send('POST',base+'/showroom-emi/'+planId+'/collections',a,
    {amountMinor:10000,method:'CASH',receivedOn:today},key());
  assert.equal(receipt.statusCode,200,'Canonical payment: '+receipt.body);
  const money=await admin.query(
    'SELECT total_minor::text,paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$2',
    [a.shopId,invoiceId]);
  assert.equal(Number(money.rows[0].total_minor),500000);
  assert.equal(Number(money.rows[0].paid_minor),110000);
  const conflictBody={amountMinor:390000,method:'CASH',receivedOn:today};
  const conflicting=await Promise.all([
    send('POST',base+'/showroom-emi/'+planId+'/collections',a,conflictBody,key()),
    send('POST',base+'/showroom-emi/'+planId+'/collections',a,conflictBody,key())
  ]);
  assert.deepEqual(conflicting.map(r=>r.statusCode).sort(),[200,409],
    'Only one concurrent full-remaining collection may commit');
  const report=await send('GET',base+'/showroom-emi/report',a);
  assert.equal(report.statusCode,200,report.body);

  const issue=await send('POST',base+'/bills/'+invoiceId+'/customer-link',a,{ttlDays:1});
  assert.equal(issue.statusCode,201,'Share link: '+issue.body);
  const link=new URL(issue.json().url),token=link.hash.slice(1);
  assert.equal(link.pathname,'/invoice/'+a.shopId);
  assert.equal(token.length,43);
  const publicPath='/api/public/customer-invoices/';
  const view=await send('POST',publicPath+a.shopId+'/view',null,{token});
  assert.equal(view.statusCode,200,'Public invoice: '+view.body);
  assert.ok(view.json().invoice.number);
  assert.equal(view.json().current.outstandingMinor,0);
  assert.equal(view.json().installments.length,4,'EMI schedule must project into public invoice');
  const crossView=await send('POST',publicPath+b.shopId+'/view',null,{token});
  assert.equal(crossView.statusCode,404,'Public link cannot cross shops');
  const revoke=await send('POST',base+'/bills/'+invoiceId+'/customer-link/revoke',a,{});
  assert.equal(revoke.statusCode,200,revoke.body);
  assert.equal((await send('POST',publicPath+a.shopId+'/view',null,{token})).statusCode,404);
  const second=await send('POST',base+'/bills/'+invoiceId+'/customer-link',a,{ttlDays:1});
  assert.equal(second.statusCode,201,second.body);
  const token2=new URL(second.json().url).hash.slice(1);
  // QA expiry fixture preserves the SQL invariant expires_at > created_at.
  await admin.query("UPDATE customer_invoice_shares SET created_at=clock_timestamp()-interval '3 days', expires_at=clock_timestamp()-interval '1 second' WHERE shop_id=$1 AND invoice_id=$2",
    [a.shopId,invoiceId]);
  assert.equal((await send('POST',publicPath+a.shopId+'/view',null,{token:token2})).statusCode,404);
  console.log('A00_REAL_FASTIFY_PG18_EMI_PAYMENT_CONCURRENCY_INVOICE_PUBLIC_RLS_PASS');
}finally{
  await app.close();
  await admin.end();
  await pool.end();
}
