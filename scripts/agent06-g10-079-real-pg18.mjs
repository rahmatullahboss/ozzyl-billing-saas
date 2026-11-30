/**
 * Agent06 G10/079 real *canonical* PostgreSQL 18 QA (disposable Docker only).
 * Runs the actual returnPartialTrackedOrder, createOrder and stock engine,
 * NOT synthetic writer callbacks. Requires --isolated-only SHA.
 * No GitHub CI and absolutely no production credentials.
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
assert.equal(process.argv[2],'--isolated-only');
assert.match(process.argv[3]??'',/^[a-f0-9]{40}$/);
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
const command=(bin,args,env=process.env)=>
  spawnSync(bin,args,{encoding:'utf8',env,timeout:120000,maxBuffer:8*1024*1024});
const must=(bin,args,env=process.env)=>{
  const result=command(bin,args,env);
  assert.equal(result.status,0,'QA_COMMAND_FAILED '+bin+' '+args[0]+' '+String(result.stderr).slice(-950));
  return result.stdout.trim();
};
assert.equal(must('git',['rev-parse','HEAD']),process.argv[3]);
const token=randomBytes(5).toString('hex'),container='ozzyl-a06-g10-079-'+token;
const password=randomBytes(20).toString('hex'),appPass=randomBytes(20).toString('hex');
const execPass=randomBytes(20).toString('hex'),user='a06_exchange_'+token;
let docker=false,owner=null,appPool=null,exchangePoolCloser=null,reportApp=null,browser=null;
const check=(label,details={})=>{console.log(JSON.stringify({kind:'AGENT06_G10_079_PG18',
  result:'PASS',check:label,...details}));};
const sqlRead=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const failCode=async(p,expected)=>{
  let error;try{await p;}catch(e){error=e;}
  assert.ok(error,'Expected failure '+expected);
  if(expected instanceof RegExp)assert.match(String(error.code??error.message),expected);
  else assert.equal(error.code,expected,String(error.message));
};
try{
  must('docker',['run','-d','--rm','--pull=never','--name',container,
    '--label','ozzyl.qa=agent06-g10-079','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1024m','-e',
    'POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB=ozzyl_billing',
    '-e','POSTGRES_PASSWORD='+password,'postgres:18-alpine']);docker=true;
  const port=/127\.0\.0\.1:(\d+)/.exec(must('docker',['port',container,'5432/tcp']))?.[1];
  assert.ok(port);
  const base='127.0.0.1:'+port+'/ozzyl_billing';
  const ownerUrl='postgres://ozzyl_owner:'+password+'@'+base;
  const appUrl='postgres://ozzyl_app:'+appPass+'@'+base;
  const execUrl='postgres://'+user+':'+execPass+'@'+base;
  const env={...process.env,NODE_ENV:'test',
    DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:appUrl,
    DATABASE_APP_PASSWORD:appPass,G10_EXCHANGE_DATABASE_URL:execUrl,
    G10_EXCHANGE079_LOCAL_ONLY:'YES',OZZYL_G10_EXCHANGE_ENABLED:'true',
    G11_COUPON_LEDGER_PRESENT:'false',G11_COUPON_POSTING_ENABLED:'false',
    AUTH_SESSION_DATABASE_URL:'',AUTH_CONTROL_DATABASE_URL:'',
    CONSENT_WRITER_DATABASE_URL:'',CASH_REFUND_DATABASE_URL:'',
    DEALER_DATABASE_URL:''};
  for(let i=0;i<90;i++){
    try{owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1400});
      await owner.connect();break;}
    catch{await owner?.end().catch(()=>undefined);owner=null;
      await new Promise(ok=>setTimeout(ok,150));}
  }
  assert.ok(owner);
  assert.ok(Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num)>=180000);
  const migration=command(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(migration.status,0,'MIGRATION_FAILED '+String(migration.stderr).slice(-1100));
  const applied=migration.stdout.split('\n').map(v=>{try{return JSON.parse(v);}catch{return null;}})
    .find(v=>v?.status==='MIGRATION_PASS');
  assert.ok(applied?.applied>=55,JSON.stringify(applied));
  // A00 source-reserved 102 is byte-identical to historical 079 proposal.
  // Still staged only inside isolated PG18; never auto-registered in manifest.
  assert.equal(sqlRead('../sql/candidates/102_g10_non_cash_exchange_allocation.sql'),
    sqlRead('../sql/candidates/079_g10_non_cash_exchange_allocation.sql'));
  await owner.query(sqlRead('../sql/candidates/102_g10_non_cash_exchange_allocation.sql'));
  check('PostgreSQL18 canonical baseline + provisional unregistered 079 applied',
    {canonicalMigrations:applied.applied});
  await owner.query('CREATE ROLE '+user+" LOGIN INHERIT PASSWORD '"+execPass+"'");
  await owner.query('GRANT ozzyl_app TO '+user+' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  await owner.query('GRANT ozzyl_exchange_writer TO '+user+' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  const ownerId=randomUUID(),shop=randomUUID(),foreignShop=randomUUID(),buyer=randomUUID();
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
     VALUES($1,$2,'Agent06 synthetic owner','synthetic',now())`,
    [ownerId,token+'-owner@example.invalid']);
  await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
    VALUES($1,$2,'QA Exchange Shop',$3,now()+interval '30 days'),
      ($4,$5,'QA Foreign Shop',$3,now()+interval '30 days')`,
    [shop,'a06-g10-'+token,ownerId,foreignShop,'a06-g10-other-'+token]);
  await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$2,'OWNER',true),($3,$2,'OWNER',true)`,[shop,ownerId,foreignShop]);
  const oldProduct=randomUUID(),newProduct=randomUUID();
  for(const [id,name,price,stock] of [
    [oldProduct,'QA ORIGINAL',5000,12],[newProduct,'QA REPLACEMENT',6000,12]
  ]){
    await owner.query(`INSERT INTO catalog_products
      (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
      VALUES($1,$2,$3,$4,true,true,$5,'PCS')`,[shop,id,name,price,stock]);
  }
  for(const [k,v] of Object.entries(env))process.env[k]=v;
  const db=await import('../src/db.js');appPool=db.pool;
  const {createOrder}=await import('../src/order-delivery-repository.js');
  const stock=await import('../src/order-stock-engine.js');
  const stockPort={reserveTrackedOrderStock:stock.reserveTrackedOrderStock,
    handoverTrackedOrderStock:stock.handoverTrackedOrderStock,
    releaseUnpaidUndeliveredOrderStock:stock.releaseUnpaidUndeliveredOrderStock};
  const {scopedG10ExchangeTx,closeG10ExchangePoolForLocalQa}=
    await import('../src/commerce/exchange-db.js');
  exchangePoolCloser=closeG10ExchangePoolForLocalQa;
  const {executeAtomicExchangeInTx}=await import('../src/commerce/exchange-atomic-workflow.js');
  const {createCanonicalExchangeWriterPorts,readCommittedG10ReceiptTx}=
    await import('../src/commerce/exchange-canonical-writer-ports.js');
  const ports=createCanonicalExchangeWriterPorts();
  const {readG10ExchangeQuoteTx}=await import('../src/commerce/exchange-quote-repository.js');
  const actor={id:ownerId,shopId:shop,role:'OWNER',name:'Synthetic owner',
    email:token+'-owner@example.invalid',shopName:'Synthetic Shop',
    activeUntil:new Date('2099-01-01'),subscriptionMode:'ONGOING',
    subscriptionDisabledAt:null};
  const one=async ({discountMinor=0,paidMinor=10000}={})=>
    db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
      customer:{name:'Synthetic Customer',phone:'+8801712345678'},
      lines:[{description:'QA ORIGINAL',quantity:'2',unitPriceMinor:5000,
        productId:oldProduct,requiresDelivery:true}],
      handoverMethod:'TAKE_NOW',
      ...(discountMinor?{discount:{mode:'FIXED',amountMinor:discountMinor}}:{}),
      initialPayments:[{amountMinor:paidMinor,method:'MANUAL_MOBILE',
        // Keep the original collection inside the tested reporting day.
        // A hard-coded 2026-11-14 made this PG matrix fail after that date.
        receivedOn:new Date(Date.now()+6*3600_000).toISOString().slice(0,10)}]
    },stockPort));
  const invoice=await one(),original=invoice.order.invoiceId;
  const originalLine=invoice.order.lineItems[0].id;
  const payload=(id=original,line=originalLine)=>({
    intent:{originalInvoiceId:id,originalInvoiceLineId:line,
      expectedReturnCreditBeforeMinor:'0',returnedQuantity:'1',
      replacementProductId:newProduct,replacementQuantity:'1',
      expectedReplacementUnitPriceMinor:6000,confirmed:true,
      reason:'Synthetic inspected physical exchange'},
    collectedNowMinor:'1000',collectionMethod:'MANUAL_MOBILE',
    recordedManualRefundNowMinor:'0',returnRestockable:true,
    originalReturnInspected:true
  });
  const quoteInput=(id=original,line=originalLine)=>({
    originalInvoiceId:id,originalInvoiceLineId:line,returnedQuantity:'1',
    replacementProductId:newProduct,replacementQuantity:'1',
    reason:'Synthetic inspected physical exchange',
    originalReturnInspected:true,returnRestockable:true
  });
  const quote=await db.scopedTx(shop,tx=>readG10ExchangeQuoteTx(tx,actor,quoteInput()),
    {isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(quote.verified,true);
  assert.equal(quote.returnedCreditMinor,'5000');
  assert.equal(quote.replacementTotalMinor,'6000');
  assert.equal(quote.additionalCollectionMinor,'1000');
  assert.equal(quote.postingAllowed,true);
  assert.equal(quote.originalCOGSMinor,null);
  await failCode(db.scopedTx(foreignShop,tx=>readG10ExchangeQuoteTx(tx,
    {...actor,shopId:foreignShop},quoteInput()),
    {isolation:'REPEATABLE READ',readOnly:true}),'G10_ORIGINAL_NOT_ELIGIBLE');
  check('real PG18 authenticated read-only legacy quote and cross-shop denial');
  const key='agent06G10'+randomUUID().replace(/-/g,'');
  const invoke=(body=payload(),k=key,who=actor)=>
    scopedG10ExchangeTx(who.shopId,tx=>executeAtomicExchangeInTx(tx,who,body,k,ports));
  // Direct generic role cannot mint internal financial methods.
  await failCode(db.scopedTx(shop,tx=>tx.query(`
    INSERT INTO invoice_payments(shop_id,invoice_id,amount_minor,method)
    VALUES($1,$2,1,'EXCHANGE_CREDIT')`,[shop,original])),'42501');
  await failCode(db.scopedTx(shop,tx=>tx.query('SET ROLE ozzyl_exchange_writer')),'42501');
  check('generic SQL role cannot mint internal credit or SET ROLE executor');
  const [a,b]=await Promise.all([invoke(),invoke()]);
  assert.equal([a,b].filter(x=>x.replayed===false).length,1);
  assert.equal([a,b].filter(x=>x.replayed===true).length,1);
  assert.equal(a.internalCreditAppliedMinor,'5000');
  assert.equal(a.remainingCollectionMinor,'0');
  assert.equal(a.collectionEventIds.length,1);
  assert.deepEqual(b.collectionEventIds,a.collectionEventIds);
  assert.deepEqual(a.refundEventIds,[]);
  const actualCollection=await db.scopedTx(shop,tx=>tx.query(
    'SELECT invoice_id,method,amount_minor::text FROM invoice_payments WHERE shop_id=$1 AND id=$2',
    [shop,a.collectionEventIds[0]]));
  assert.deepEqual(actualCollection.rows,[{invoice_id:a.replacementInvoiceId,method:'MANUAL_MOBILE',amount_minor:'1000'}]);
  const credited=await db.scopedTx(shop,tx=>tx.query(`
    SELECT a.original_invoice_id,a.replacement_invoice_id,a.allocated_minor::text,
      op.method AS payment_method,r.method AS refund_method,
      p.amount_minor AS credited_payment, r.amount_minor AS credited_refund
    FROM g10_exchange_allocations a
      JOIN invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.replacement_payment_id
      JOIN refund_records r ON r.shop_id=a.shop_id AND r.id=a.original_refund_id
      JOIN invoice_payments op ON op.shop_id=a.shop_id AND op.id=a.replacement_payment_id
    WHERE a.shop_id=$1 AND a.original_invoice_id=$2`,[shop,original]));
  assert.equal(credited.rowCount,1);
  assert.equal(credited.rows[0].allocated_minor,'5000');
  assert.equal(credited.rows[0].payment_method,'EXCHANGE_CREDIT');
  assert.equal(credited.rows[0].refund_method,'EXCHANGE_CREDIT');
  const facts=await db.scopedTx(shop,async tx=>{
    const money=await tx.query(`SELECT
      (SELECT COALESCE(sum(amount_minor),0)::bigint FROM invoice_payments
        WHERE shop_id=$1 AND method<>'EXCHANGE_CREDIT') AS physical_receipts,
      (SELECT COALESCE(sum(amount_minor),0)::bigint FROM refund_records
        WHERE shop_id=$1 AND method<>'EXCHANGE_CREDIT') AS physical_refunds,
      (SELECT COALESCE(sum(amount_minor),0)::bigint FROM invoice_payments
        WHERE shop_id=$1 AND method='EXCHANGE_CREDIT') AS noncash_credit`,[shop]);
    const products=await tx.query('SELECT id,stock_on_hand::text FROM catalog_products WHERE shop_id=$1 ORDER BY id',[shop]);
    return {money:money.rows[0],stock:products.rows};
  });
  assert.equal(String(facts.money.physical_receipts),'11000');
  assert.equal(String(facts.money.physical_refunds),'0');
  assert.equal(String(facts.money.noncash_credit),'5000');
  assert.equal(facts.stock.find(x=>x.id===oldProduct).stock_on_hand,'11');
  assert.equal(facts.stock.find(x=>x.id===newProduct).stock_on_hand,'11');
  check('ACTUAL original partial return + stock restore + replacement sale + noncash credit + manual mobile collection exactly once');

  const readModel=await db.scopedTx(shop,tx=>tx.query(`
    SELECT COALESCE(sum(actual_collection_minor),0)::text AS collected,
      COALESCE(sum(actual_refund_recorded_minor),0)::text AS refunded,
      COALESCE(sum(internal_credit_applied_minor),0)::text AS internal_applied,
      COALESCE(sum(internal_credit_released_minor),0)::text AS internal_released
    FROM g10_classified_financial_events WHERE shop_id=$1`,[shop]));
  assert.deepEqual(readModel.rows[0],{
    collected:'11000',refunded:'0',internal_applied:'5000',
    internal_released:'5000'
  });
  const deniedClassification=await db.scopedTx(foreignShop,tx=>tx.query(`
    SELECT count(*)::int AS n FROM g10_classified_financial_events
    WHERE shop_id=$1`,[shop]));
  assert.equal(deniedClassification.rows[0].n,0);
  check('real PG18 invoker-RLS read model separates physical collection from paired internal credit');

  // All seven reporting consumers on one real-PG immutable-event snapshot.
  // Do not substitute source-keyword auditing for actual financial totals.
  const {orderReport}=await import('../src/order-delivery-repository.js');
  const {financialEventsForExport}=await import('../src/report-event-export.js');
  const {getRetailAnalytics}=await import('../src/retail/analytics-service.js');
  const {loadVerifiedMarginPage}=await import('../src/retail/ri06-verified-margin-service.js');
  const verifiedDay=(await db.scopedTx(shop,tx=>tx.query(
    "SELECT to_char((now() AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS day"))).rows[0].day;
  const truth=await db.scopedTx(shop,async tx=>{
    const payments=await tx.query(`
      SELECT method,COALESCE(sum(amount_minor),0)::text AS amount
      FROM invoice_payments WHERE shop_id=$1 GROUP BY method`,[shop]);
    const refunds=await tx.query(`
      SELECT method,COALESCE(sum(amount_minor),0)::text AS amount
      FROM refund_records WHERE shop_id=$1 GROUP BY method`,[shop]);
    const partials=await tx.query(`
      SELECT sum(credit_minor)::text AS credit
      FROM invoice_order_partial_returns WHERE shop_id=$1`,[shop]);
    const originalDue=await tx.query(`
      SELECT i.total_minor-i.paid_minor
        -COALESCE((SELECT sum(credit_minor) FROM invoice_order_partial_returns
          WHERE shop_id=i.shop_id AND invoice_id=i.id),0)
        +COALESCE((SELECT sum(amount_minor) FROM refund_records
          WHERE shop_id=i.shop_id AND invoice_id=i.id),0) AS due
      FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,original]);
    return {payments:payments.rows,refunds:refunds.rows,
      returnCredit:partials.rows[0].credit,originalDue:originalDue.rows[0].due};
  });
  assert.equal(String(truth.originalDue),'0');
  assert.equal(truth.returnCredit,'5000');
  assert.deepEqual(Object.fromEntries(truth.payments.map(x=>[x.method,x.amount])),
    {MANUAL_MOBILE:'11000',EXCHANGE_CREDIT:'5000'});
  assert.deepEqual(Object.fromEntries(truth.refunds.map(x=>[x.method,x.amount])),
    {EXCHANGE_CREDIT:'5000'});
  const drawerEvents=await db.scopedTx(shop,tx=>tx.query(
    'SELECT count(*)::int AS n FROM cash_drawer_events WHERE shop_id=$1',[shop]));
  assert.equal(drawerEvents.rows[0].n,0,'Internal exchange must not create physical CASH drawer events');

  const reconciliation=[];
  const row=(surface,field,expected,actual)=>{
    const a=String(actual),e=String(expected);
    assert.equal(a,e,surface+' '+field+' expected '+e+' actual '+a);
    reconciliation.push({surface,field,expected:e,actual:a,result:'PASS'});
  };
  const orders=await db.scopedTx(shop,tx=>orderReport(tx,shop,verifiedDay,verifiedDay),
    {isolation:'REPEATABLE READ',readOnly:true});
  for(const [field,expected] of Object.entries({
    grossIssuedMinor:16000,receivedMinor:11000,creditAdjustedMinor:5000,
    refundRecordedMinor:0,recordedNetFlowMinor:11000,
    internalCreditAppliedMinor:5000,internalCreditReleasedMinor:5000,
    outstandingMinor:0
  }))row('src/order-delivery-repository.ts',field,expected,orders[field]);
  const events=await db.scopedTx(shop,tx=>
    financialEventsForExport(tx,shop,verifiedDay,verifiedDay,false),
    {isolation:'REPEATABLE READ',readOnly:true});
  const sum=(field)=>events.reduce((total,e)=>total+BigInt(e[field]),0n);
  row('src/report-event-export.ts','collected',11000,sum('collection_minor'));
  row('src/report-event-export.ts','refunded',0,sum('refund_minor'));
  row('src/report-event-export.ts','return_credit_adjustment',5000,sum('credit_minor'));
  row('src/report-event-export.ts','signed_internal_net',0,sum('internal_allocation_minor'));
  row('src/report-event-export.ts','applied_kind',1,
    events.filter(e=>e.kind==='EXCHANGE_CREDIT_APPLIED').length);
  row('src/report-event-export.ts','released_kind',1,
    events.filter(e=>e.kind==='EXCHANGE_CREDIT_RELEASED').length);
  const analytics=await getRetailAnalytics(shop,ownerId,{from:verifiedDay,to:verifiedDay});
  const perProduct=Object.fromEntries(analytics.topProducts.map(p=>[p.productId,p]));
  row('src/retail/analytics-service.ts','original_remaining_quantity','1.000',
    perProduct[oldProduct]?.quantitySold);
  row('src/retail/analytics-service.ts','original_net_revenue',5000,
    perProduct[oldProduct]?.salesMinor);
  row('src/retail/analytics-service.ts','replacement_quantity','1.000',
    perProduct[newProduct]?.quantitySold);
  row('src/retail/analytics-service.ts','replacement_revenue',6000,
    perProduct[newProduct]?.salesMinor);
  row('src/retail/analytics-service.ts','total_net_revenue',11000,
    analytics.dailySales.reduce((a,x)=>a+BigInt(x.salesMinor),0n));
  const margin=await db.scopedTx(shop,tx=>
    loadVerifiedMarginPage(tx,shop,30,1,25),{isolation:'REPEATABLE READ',readOnly:true});
  const originalMargin=margin.invoices.find(x=>x.invoiceId===original);
  assert.ok(originalMargin);
  row('src/retail/ri06-verified-margin-service.ts','internal_refund_offset',5000,
    originalMargin.internalCreditReleasedMinor);
  row('src/retail/ri06-verified-margin-service.ts','actual_refund',0,
    originalMargin.actualRefundRecordedMinor);
  assert.equal(originalMargin.noncashExcludedFromMargin,true);
  if(originalMargin.coverage!=='KNOWN'){
    assert.equal(originalMargin.grossMarginMinor,null);
    row('src/retail/ri06-verified-margin-service.ts','unknown_cost_not_fictitious_zero',
      'UNKNOWN',originalMargin.grossMarginMinor===null?'UNKNOWN':'OVERSTATED');
  }
  check('real PostgreSQL report services reconcile original immutable events and zero noncash double-counting',
    {matrixRows:reconciliation.length});

  // Real Fastify buildApp uses real actorFromRequest()/shopActor(): no
  // injected identity from an untrusted header, and RLS remains enabled.
  const {buildApp}=await import('../src/app.js');
  const ownerBearer=randomBytes(32).toString('base64url');
  const cashierId=randomUUID(),cashierBearer=randomBytes(32).toString('base64url');
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES($1,$2,'A06 private cashier','synthetic',now())`,
    [cashierId,token+'-reportcashier@example.invalid']);
  await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$2,'CASHIER',true)`,[shop,cashierId]);
  for(const [id,bearer] of [[ownerId,ownerBearer],[cashierId,cashierBearer]])
    await owner.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '1 day')`,
      [createHash('sha256').update(bearer).digest('hex'),id]);
  const customerId=(await db.scopedTx(shop,tx=>tx.query(
    "SELECT id FROM customers WHERE shop_id=$1 AND phone='+8801712345678'",[shop])))
    .rows[0].id;
  reportApp=await buildApp();
  // QA-only route registration: A00 owns actual src/app.ts integration.
  const {registerG10AtomicExchangeRoutes}=await import('../src/commerce/exchange-routes.js');
  const {shopActor,activeSubscription}=await import('../src/auth.js');
  registerG10AtomicExchangeRoutes(reportApp,{
    requireShop:async(req,requestedShop)=>{
      const authenticated=await shopActor(req,requestedShop);
      if(!authenticated)throw Object.assign(new Error('Session/shop required'),
        {code:'G10_SHOP_PERMISSION_DENIED',statusCode:403});
      return authenticated;
    },
    requireActive:authenticated=>{
      if(!activeSubscription(authenticated))
        throw Object.assign(new Error('Subscription required'),
          {code:'G10_SUBSCRIPTION_INACTIVE',statusCode:403});
    }
  });
  const route='/api/shops/'+shop;
  const inject=(path,bearer,method='GET')=>reportApp.inject({method,
    url:path,headers:bearer?{cookie:'ozzyl_session='+bearer}:{}});
  const reportResp=await inject(route+'/reports?from='+verifiedDay+'&to='+verifiedDay,ownerBearer);
  assert.equal(reportResp.statusCode,200,reportResp.body);
  const ownerReport=reportResp.json();
  for(const [field,expected] of Object.entries({
    grossIssuedMinor:16000,collectedMinor:11000,refundRecordedMinor:0,
    internalCreditAppliedMinor:5000,internalCreditReleasedMinor:5000,
    outstandingMinor:0,creditAdjustedMinor:5000
  }))row('src/app.ts',field,expected,ownerReport[field]);
  row('src/report-cashflow.ts','actual_net_minor',11000,ownerReport.recordedFlow.netMinor);
  row('src/report-cashflow.ts','internal_applied',5000,
    ownerReport.recordedFlow.internalCreditAppliedMinor);
  row('src/report-cashflow.ts','internal_released',5000,
    ownerReport.recordedFlow.internalCreditReleasedMinor);
  row('src/report-cashflow.ts','physical_method_only','MANUAL_MOBILE',
    ownerReport.byPayment[0]?.method);

  const oldReceipt=await inject(route+'/bills/'+original,ownerBearer);
  const newReceipt=await inject(route+'/bills/'+a.replacementInvoiceId,ownerBearer);
  assert.equal(oldReceipt.statusCode,200,oldReceipt.body);
  assert.equal(newReceipt.statusCode,200,newReceipt.body);
  const oldBill=oldReceipt.json(),newBill=newReceipt.json();
  for(const [field,expected] of Object.entries({
    actualCollectedMinor:10000,refundRecordedMinor:0,
    internalCreditReleasedMinor:5000,internalCreditAppliedMinor:0,
    balanceRefundAllocatedMinor:5000,netReceivedMinor:5000,dueMinor:0
  }))row('src/app.ts receipt original',field,expected,oldBill[field]);
  for(const [field,expected] of Object.entries({
    actualCollectedMinor:1000,refundRecordedMinor:0,
    internalCreditReleasedMinor:0,internalCreditAppliedMinor:5000,
    balanceRefundAllocatedMinor:0,netReceivedMinor:6000,dueMinor:0
  }))row('src/app.ts receipt replacement',field,expected,newBill[field]);
  row('src/app.ts receipt original','no_fake_refund',0,oldBill.refunds.length);
  row('src/app.ts receipt replacement','only_actual_payment',1000,
    newBill.payments.reduce((x,p)=>x+BigInt(p.amountMinor),0n));

  const customerResp=await inject(route+'/customers/'+customerId,ownerBearer);
  assert.equal(customerResp.statusCode,200,customerResp.body);
  const statement=customerResp.json();
  for(const [field,expected] of Object.entries({
    collectedEventMinor:11000,refundedRecordedMinor:0,
    internalCreditAppliedMinor:5000,internalCreditReleasedMinor:5000,
    creditAdjustmentMinor:5000,recordedNetFlowMinor:11000,
    dueMinor:0,adjustedActiveSalesMinor:11000
  }))row('src/customer-routes.ts',field,expected,statement.summary[field]);
  row('src/customer-routes.ts','applied_history',1,
    statement.events.filter(e=>e.kind==='EXCHANGE_CREDIT_APPLIED'&&e.nonCash).length);
  row('src/customer-routes.ts','released_history',1,
    statement.events.filter(e=>e.kind==='EXCHANGE_CREDIT_RELEASED'&&e.nonCash).length);
  const exported=await inject(route+'/reports/events.csv?from='+verifiedDay+
    '&to='+verifiedDay,ownerBearer);
  assert.equal(exported.statusCode,200,exported.body.slice(0,500));
  assert.ok(exported.body.includes('EXCHANGE_CREDIT_APPLIED'));
  assert.ok(exported.body.includes('EXCHANGE_CREDIT_RELEASED'));
  const csv=await inject(route+'/reports/export.csv?from='+verifiedDay+
    '&to='+verifiedDay,ownerBearer);
  assert.equal(csv.statusCode,200,csv.body.slice(0,500));
  assert.ok(csv.body.includes('Signed Internal Exchange Allocation'));
  check('authenticated actual Fastify owner reports, customer, cashflow and both CSV exports',
    {matrixRows:reconciliation.length});
  // Negative: real cashier login cannot read owner finance, customer history,
  // export or analytics; tenant B is inaccessible; expired owner cookie no access.
  for(const suffix of ['/reports?from='+verifiedDay+'&to='+verifiedDay,
    '/reports/events.csv?from='+verifiedDay+'&to='+verifiedDay,
    '/reports/export.csv?from='+verifiedDay+'&to='+verifiedDay,
    '/customers/'+customerId,
    '/retail/analytics/insights?from='+verifiedDay+'&to='+verifiedDay]){
    const unauthorized=await inject(route+suffix,cashierBearer);
    assert.equal(unauthorized.statusCode,403,
      'CASHIER_READ_LEAK '+suffix+' '+unauthorized.body.slice(0,180));
  }
  const cross=await inject('/api/shops/'+foreignShop+
    '/reports?from='+verifiedDay+'&to='+verifiedDay,cashierBearer);
  assert.equal(cross.statusCode,403);
  const missing=await inject(route+'/reports?from='+verifiedDay+'&to='+verifiedDay,null);
  assert.equal(missing.statusCode,401);
  const hashedOwner=createHash('sha256').update(ownerBearer).digest('hex');
  await owner.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",
    [hashedOwner]);
  const expired=await inject(route+'/reports?from='+verifiedDay+'&to='+verifiedDay,ownerBearer);
  assert.equal(expired.statusCode,401);
  await owner.query("UPDATE sessions SET expires_at=now()+interval '1 day' WHERE token_hash=$1",
    [hashedOwner]);
  check('actual authenticated HTTP negative: cashier, wrong-shop, missing and stale session denied');

  // Real Chromium mobile browser, REAL local Fastify+Postgres, not a mocked
  // REST route. No real shop/account or production server is involved.
  const {chromium}=await import('@playwright/test');
  browser=await chromium.launch({channel:'chrome',headless:true});
  const listener=await reportApp.listen({port:0,host:'127.0.0.1'});
  // The disposable browser origin must equal the actual random localhost API
  // listener. Keep the production CSRF Origin rule unchanged.
  const {config:qaOnlyConfig}=await import('../src/config.js');
  assert.equal(qaOnlyConfig.production,false);
  qaOnlyConfig.appOrigin=listener;
  const url=new URL(listener);
  const ownerContext=await browser.newContext({viewport:{width:390,height:844}});
  await ownerContext.addCookies([{name:'ozzyl_session',value:ownerBearer,
    domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const cashContext=await browser.newContext({viewport:{width:390,height:844}});
  await cashContext.addCookies([{name:'ozzyl_session',value:cashierBearer,
    domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const ownerPage=await ownerContext.newPage(),cashPage=await cashContext.newPage();
  await ownerPage.goto(listener+'/api/health');
  await cashPage.goto(listener+'/api/health');
  const browserFetch=async(page,path)=>page.evaluate(async path=>{
    const r=await fetch(path,{credentials:'same-origin'});
    return {status:r.status,body:await r.text()};
  },path);
  const browserOwner=await browserFetch(ownerPage,route+'/reports?from='+
    verifiedDay+'&to='+verifiedDay);
  assert.equal(browserOwner.status,200);
  row('src/app.ts','mobile_browser_actual_collection',11000,
    JSON.parse(browserOwner.body).collectedMinor);
  const browserCash=await browserFetch(cashPage,route+'/reports?from='+
    verifiedDay+'&to='+verifiedDay);
  assert.equal(browserCash.status,403);
  const browserCross=await browserFetch(cashPage,'/api/shops/'+foreignShop+
    '/reports?from='+verifiedDay+'&to='+verifiedDay);
  assert.equal(browserCross.status,403);
  check('real 390x844 Chromium HTTP owner/cashier/tenant roles over local PG18',
    {mockedApi:false,realCookieAuth:true,source:'local_disposable_pg18'});
  console.log(JSON.stringify({kind:'AGENT06_G10_REPORT_RECONCILIATION',result:'PASS',
    sourceSha:process.argv[3],day:verifiedDay,matrix:reconciliation,
    expectedFrom:'canonical invoice_payments/refund_records/partial_returns',
    unregistered079:true,productionDataMutated:false}));


  const readback=await db.scopedTx(shop,tx=>
    readCommittedG10ReceiptTx(tx,actor,original,key));
  assert.equal(readback.committed,true);
  assert.equal(readback.receipt?.replacementInvoiceId,a.replacementInvoiceId);
  check('verified committed receipt readback by original idempotency key');
  // Real restricted SQL reader cannot trust altered idempotency cache JSON.
  // Even a legacy G10 installation WITHOUT optional EMI tables has the new
  // same-transaction atomic receipt: stripping its EMI evidence must fail.
  const originalCache=await owner.query(
    "SELECT response_json FROM idempotency_keys WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2",
    [shop,key]);
  assert.equal(originalCache.rowCount,1);
  assert.ok(originalCache.rows[0].response_json.emi);
  try{
    await owner.query(
      "UPDATE idempotency_keys SET response_json=response_json-'emi' WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2",
      [shop,key]);
    await failCode(db.scopedTx(shop,tx=>readCommittedG10ReceiptTx(tx,actor,original,key)),
      'G10_EMI_RECEIPT_AUDIT_MISMATCH');
    await owner.query(
      "UPDATE idempotency_keys SET response_json=jsonb_set(response_json,'{emi}', $3::jsonb) WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2",
      [shop,key,JSON.stringify({...originalCache.rows[0].response_json.emi,internalCreditMinor:'999999'})]);
    await failCode(db.scopedTx(shop,tx=>readCommittedG10ReceiptTx(tx,actor,original,key)),
      'G10_EMI_RECEIPT_AUDIT_MISMATCH');
  }finally{
    await owner.query(
      "UPDATE idempotency_keys SET response_json=$3::jsonb WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2",
      [shop,key,JSON.stringify(originalCache.rows[0].response_json)]);
  }
  check('actual PG18: erased or altered new EMI receipt in idempotency cache is rejected; original audit and posting unchanged');
  await failCode(invoke(payload(), 'agent06G10'+randomUUID().replace(/-/g,'')),'G10_ALREADY_EXCHANGED');
  await failCode(invoke({...payload(),collectedNowMinor:'900'}), 'IDEMPOTENCY_MISMATCH');
  check('different-key exchange race and changed same-key payload deny duplicate');
  const foreign={...actor,shopId:foreignShop};
  await failCode(invoke(payload(), 'agent06G10'+randomUUID().replace(/-/g,''),foreign),
    'G10_ORIGINAL_NOT_FOUND');
  check('cross-tenant exchange denied');
  // Real FULL-quantity return, with 2x replacement stock debit and no actual
  // refund: both canonical financial rows are explicitly EXCHANGE_CREDIT.
  const full=await one(),fullId=full.order.invoiceId,fullLine=full.order.lineItems[0].id;
  const fullDraft=payload(fullId,fullLine);
  const fullBody={...fullDraft,
    intent:{...fullDraft.intent,returnedQuantity:'2',replacementQuantity:'2'},
    collectedNowMinor:'2000'};
  const fullPosted=await invoke(fullBody,'agent06G10'+randomUUID().replace(/-/g,''));
  const fullStatus=await db.scopedTx(shop,tx=>tx.query(
    'SELECT status FROM invoices WHERE shop_id=$1 AND id=$2',[shop,fullId]));
  assert.equal(fullStatus.rows[0].status,'REFUNDED');
  assert.equal(fullPosted.internalCreditAppliedMinor,'10000');
  assert.equal(fullPosted.remainingCollectionMinor,'0');
  check('FULL quantity exchange: canonical terminal return and replacement; zero manufactured cash refund');
  // One-poysha discount is allocated by FLOOR only: 9,999 / 2 => 4,999
  // (not floating-point rounding to 5,000).
  const discounted=await one({discountMinor:1,paidMinor:9999});
  const dis=payload(discounted.order.invoiceId,discounted.order.lineItems[0].id);
  const discountBody={...dis,collectedNowMinor:'1001'};
  const priceAware=await invoke(discountBody,'agent06G10'+randomUUID().replace(/-/g,''));
  assert.equal(priceAware.internalCreditAppliedMinor,'4999');
  assert.equal(priceAware.remainingCollectionMinor,'0');
  check('exact integer-poisha discounted partial quantity credit, 1-poisha remainder preserved');

  // Historic net sales excludes the fully returned original invoice, and
  // records the discounted surviving piece at EXACT 5000 rather than 5001.
  const soldAfterDiscount=await getRetailAnalytics(shop,ownerId,{
    from:verifiedDay,to:verifiedDay
  });
  const breakdown=Object.fromEntries(soldAfterDiscount.topProducts.map(p=>[p.productId,p]));
  assert.equal(breakdown[oldProduct]?.quantitySold,'2.000');
  assert.equal(breakdown[oldProduct]?.salesMinor,'10000');
  assert.equal(breakdown[newProduct]?.quantitySold,'4.000');
  assert.equal(breakdown[newProduct]?.salesMinor,'24000');
  check('discounted + fully returned exchange products: exact net-of-credit revenue and zero double counting');

  // Fractional warehouse/measured inventory (kg base units): 1.5 KG sale,
  // 0.5 KG physical return, 0.5 KG replacement with exact 2500 extra cash.
  const kgOriginal=randomUUID(),kgReplacement=randomUUID();
  for(const [id,name,unitPrice,stockBase] of [
    [kgOriginal,'QA WEIGHT ORIGINAL',10000,3000],
    [kgReplacement,'QA WEIGHT REPLACEMENT',15000,5000]
  ]){
    await owner.query(`INSERT INTO catalog_products(
      shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
      VALUES($1,$2,$3,$4,true,true,$5,'KG')`,
      [shop,id,name,unitPrice,stockBase]);
  }
  const fractionalOriginal=await db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic Customer',phone:'+8801712345678'},
    lines:[{description:'QA WEIGHT ORIGINAL',quantity:'1.5',
      unitPriceMinor:10000,productId:kgOriginal,requiresDelivery:true}],
    handoverMethod:'TAKE_NOW',
    initialPayments:[{amountMinor:15000,method:'MANUAL_BANK',receivedOn:verifiedDay}]
  },stockPort));
  const fractionalDraft={
    intent:{originalInvoiceId:fractionalOriginal.order.invoiceId,
      originalInvoiceLineId:fractionalOriginal.order.lineItems[0].id,
      expectedReturnCreditBeforeMinor:'0',returnedQuantity:'0.5',
      replacementProductId:kgReplacement,replacementQuantity:'0.5',
      expectedReplacementUnitPriceMinor:15000,confirmed:true,
      reason:'Physical fractional kilogram exchange inspected'},
    collectedNowMinor:'2500',collectionMethod:'MANUAL_BANK',
    recordedManualRefundNowMinor:'0',returnRestockable:true,
    originalReturnInspected:true
  };
  const weightResult=await invoke(fractionalDraft,
    'agent06G10'+randomUUID().replace(/-/g,''));
  assert.equal(weightResult.internalCreditAppliedMinor,'5000');
  assert.equal(weightResult.remainingCollectionMinor,'0');
  const kgStocks=await db.scopedTx(shop,tx=>tx.query(
    'SELECT id,stock_on_hand::text AS n FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[])',
    [shop,[kgOriginal,kgReplacement]]));
  assert.equal(kgStocks.rows.find(r=>r.id===kgOriginal).n,'2000');
  assert.equal(kgStocks.rows.find(r=>r.id===kgReplacement).n,'4500');
  const measured=await getRetailAnalytics(shop,ownerId,{from:verifiedDay,to:verifiedDay});
  const kgs=Object.fromEntries(measured.topProducts.map(p=>[p.productId,p]));
  assert.equal(kgs[kgOriginal]?.quantitySold,'1.000');
  assert.equal(kgs[kgOriginal]?.salesMinor,'10000');
  assert.equal(kgs[kgReplacement]?.quantitySold,'0.500');
  assert.equal(kgs[kgReplacement]?.salesMinor,'7500');
  check('real KG fractional returned/restocked/sold base units and exact net sale in analytics');




  const cheaperOriginal=await one();
  const cheaperDraft=payload(cheaperOriginal.order.invoiceId,
    cheaperOriginal.order.lineItems[0].id);
  const cheaperRequest={...cheaperDraft,
    intent:{...cheaperDraft.intent,returnedQuantity:'2'},
    collectedNowMinor:'0',collectionMethod:undefined};
  await failCode(invoke(cheaperRequest,'agent06G10'+randomUUID().replace(/-/g,'')),
    'G10_CASH_REFUND_AMOUNT_MISMATCH');
  check('cheaper replacement fails closed rather than inventing external partial refund');

  // A00 unnumbered migration QA ONLY: apply restricted split contract in the
  // disposable PostgreSQL container. This never registers a production schema.
  assert.equal(sqlRead('../sql/candidates/103_g10_physical_cash_split_evidence.sql'),
    sqlRead('../docs/commerce/UNNUMBERED_G10_REAL_CASH_SPLIT_A00_PROPOSAL.sql'));
  // Retain the historical 103 bytes, but never execute its self-managed
  // BEGIN/COMMIT under a migration transaction. E's exact QA derivative is
  // unadmitted and removes only those two standalone statements.
  const original103=sqlRead('../sql/candidates/103_g10_physical_cash_split_evidence.sql');
  const atomic103=sqlRead('../docs/coordination/tasks/G10-103-ATOMIC-DERIVATIVE-QA-ONLY-20261121.sql');
  assert.equal(createHash('sha256').update(original103).digest('hex'),'1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96');
  assert.equal(createHash('sha256').update(atomic103).digest('hex'),'47457a0fcdd58611ee49d7496a2a481df6281a2c66132deb848ef3f03b92144f');
  await owner.query('BEGIN');
  try{
    await owner.query(atomic103);
    await failCode(owner.query('SELECT 1/0'),'22012');
    await owner.query('ROLLBACK');
  }catch(error){await owner.query('ROLLBACK');throw error;}
  assert.equal((await owner.query("SELECT to_regclass('public.g10_exchange_cash_refund_links') IS NULL AS absent")).rows[0].absent,true);
  await owner.query('BEGIN');
  try{await owner.query(atomic103);await owner.query('COMMIT');}
  catch(error){await owner.query('ROLLBACK');throw error;}
  check('pinned 103 atomic derivative rolls back on injected failure before retry; no migration admission');
  await owner.query('GRANT ozzyl_cash_refund_executor TO '+user+
    ' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  const cashShift=randomUUID();
  await owner.query(`INSERT INTO cash_shifts
    (id,shop_id,cashier_user_id,opened_by,opening_float_minor)
    VALUES($1,$2,$3,$3,10000)`,[cashShift,shop,ownerId]);
  const downgradeBody={...cheaperRequest,recordedManualRefundNowMinor:'4000',
    physicalCashShiftId:cashShift,ownerConfirmedPhysicalCashHandover:true,
    physicalCashRefundReference:'Owner inspected actual drawer payout'};
  const downgradeKey='agent06G10'+randomUUID().replace(/-/g,'');
  const down=await invoke(downgradeBody,downgradeKey);
  assert.equal(down.internalCreditAppliedMinor,'6000');
  assert.equal(down.physicallyDisbursedCashMinor,'4000');
  assert.equal(down.remainingRefundDueMinor,'0');
  assert.equal(down.recordedOnly,false);
  assert.ok(down.physicalCashPayoutId);
  const downReplay=await invoke(downgradeBody,downgradeKey);
  assert.equal(downReplay.replayed,true);
  await failCode(invoke({...downgradeBody,physicalCashRefundReference:'Forged later'},
    downgradeKey),'IDEMPOTENCY_MISMATCH');
  await failCode(invoke(downgradeBody,'agent06G10'+randomUUID().replace(/-/g,'')),
    'G10_TRACKED_ORIGINAL_REQUIRED');
  const downProof=await db.scopedTx(shop,tx=>tx.query(`
    SELECT a.allocated_minor::text AS applied,
      l.physically_disbursed_minor::text AS physical,
      cr.amount_minor::text AS cash_refund,cp.amount_minor::text AS cash_payout,
      e.amount_minor::text AS cash_drawer,pr.credit_minor::text AS original_credit,
      pr.refund_minor::text AS original_refund
    FROM g10_exchange_allocations a
    JOIN g10_exchange_cash_refund_links l ON l.shop_id=a.shop_id
      AND l.allocation_id=a.id
    JOIN invoice_order_partial_returns pr ON pr.shop_id=a.shop_id
      AND pr.id=a.original_return_id
    JOIN refund_records cr ON cr.shop_id=l.shop_id AND cr.id=l.cash_refund_id
    JOIN cash_refund_payouts cp ON cp.shop_id=l.shop_id AND cp.id=l.physical_payout_id
    JOIN cash_drawer_events e ON e.shop_id=cp.shop_id AND e.id=cp.id
      AND e.event_kind='CASH_REFUND'
    WHERE a.shop_id=$1 AND a.original_invoice_id=$2`,
    [shop,cheaperOriginal.order.invoiceId]));
  assert.deepEqual(downProof.rows[0],{
    applied:'6000',physical:'4000',cash_refund:'4000',cash_payout:'4000',
    cash_drawer:'4000',original_credit:'10000',original_refund:'10000'
  });
  const otherShopProof=await db.scopedTx(foreignShop,tx=>tx.query(
    'SELECT count(*)::int n FROM g10_exchange_cash_refund_links WHERE shop_id=$1',
    [shop]));
  assert.equal(otherShopProof.rows[0].n,0);
  const shiftBalance=await db.scopedTx(shop,tx=>tx.query(`
    SELECT opening_float_minor
      -(SELECT COALESCE(SUM(amount_minor),0) FROM cash_drawer_events
        WHERE shop_id=$1 AND shift_id=$2 AND event_kind='CASH_REFUND') AS balance
    FROM cash_shifts WHERE shop_id=$1 AND id=$2`,[shop,cashShift]));
  assert.equal(String(shiftBalance.rows[0].balance),'6000');
  check('real PG18 physical CASH downgrade: 6000 internal + 4000 immutable drawer payout, replay, wrong-shop RLS');

  const roleProof=await owner.query(`SELECT
    relrowsecurity AND relforcerowsecurity AS forced
    FROM pg_class WHERE oid='public.g10_exchange_cash_refund_links'::regclass`);
  assert.equal(roleProof.rows[0].forced,true);
  await failCode(db.scopedTx(shop,tx=>tx.query(
    `INSERT INTO g10_exchange_cash_refund_links
      (shop_id,allocation_id,original_return_id,cash_refund_id,
       physical_payout_id,physically_disbursed_minor)
      VALUES($1,$2,$3,$4,$5,4000)`,
    [shop,randomUUID(),randomUUID(),randomUUID(),randomUUID()])),
    '42501');
  await failCode(owner.query(
    'DELETE FROM g10_exchange_cash_refund_links WHERE shop_id=$1',
    [shop]),'23514');
  check('real PG18 FORCE RLS and immutable cash split receipt; generic SQL cannot mint settlement');

  // A later malicious plain refund INSERT must not graft CASH onto an already
  // committed same/upgrade internal-only exchange after its allocation trigger.
  const paidInternalReturn=(await db.scopedTx(shop,tx=>tx.query(
    'SELECT original_return_id FROM g10_exchange_allocations WHERE shop_id=$1 AND original_invoice_id=$2',
    [shop,original]))).rows[0].original_return_id;
  await failCode(db.scopedTx(shop,tx=>tx.query(`
    INSERT INTO refund_records
      (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
       partial_return_id,amount_minor,method,reason)
    VALUES($1,$2,$3,$3,$4,1,'CASH','Forged later cash refund')`,
    [shop,original,ownerId,paidInternalReturn])),'23514');
  check('real PG18 deferred split guard denies a later unpaired CASH refund on an earlier exchange');


  const downgradeFinance=await db.scopedTx(shop,tx=>tx.query(`
    SELECT COALESCE(SUM(actual_collection_minor),0)::text AS collection,
      COALESCE(SUM(actual_refund_recorded_minor),0)::text AS physical_recorded,
      COALESCE(SUM(internal_credit_applied_minor),0)::text AS internal_applied,
      COALESCE(SUM(internal_credit_released_minor),0)::text AS internal_released
    FROM g10_classified_financial_events
    WHERE shop_id=$1 AND invoice_id=ANY($2::uuid[])`,
    [shop,[cheaperOriginal.order.invoiceId,down.replacementInvoiceId]]));
  assert.deepEqual(downgradeFinance.rows[0],{
    collection:'10000',physical_recorded:'4000',
    internal_applied:'6000',internal_released:'6000'
  });
  const downgradeCSV=await db.scopedTx(shop,tx=>financialEventsForExport(
    tx,shop,verifiedDay,verifiedDay,false),{isolation:'REPEATABLE READ',readOnly:true});
  const downgradeOriginalNumber=(await db.scopedTx(shop,tx=>tx.query(
    'SELECT invoice_no::text AS no FROM invoices WHERE shop_id=$1 AND id=$2',
    [shop,cheaperOriginal.order.invoiceId]))).rows[0].no;
  const physicalRows=downgradeCSV.filter(e=>e.invoice_no===String(downgradeOriginalNumber)
    &&e.method==='CASH'&&e.kind==='REFUND_RECORDED');
  const internalRows=downgradeCSV.filter(e=>e.invoice_no===String(downgradeOriginalNumber)
    &&e.method==='EXCHANGE_CREDIT'&&e.kind==='EXCHANGE_CREDIT_RELEASED');
  assert.equal(physicalRows.length,1);
  assert.equal(physicalRows[0].refund_minor,'4000');
  assert.equal(internalRows.length,1);
  assert.equal(internalRows[0].internal_allocation_minor,'-6000');
  check('real PG18 downgrade report / financial CSV classifies 4000 cash separately from 6000 internal credit');

  // Rollback after the original RETURN+stock movement attempt: a missing
  // physical shift is not payment and must never leave a refund or replacement.
  const badShiftOriginal=await one();
  const badShiftPayload={...payload(badShiftOriginal.order.invoiceId,
    badShiftOriginal.order.lineItems[0].id),
    intent:{...payload(badShiftOriginal.order.invoiceId,
      badShiftOriginal.order.lineItems[0].id).intent,returnedQuantity:'2'},
    collectedNowMinor:'0',collectionMethod:undefined,
    recordedManualRefundNowMinor:'4000',
    physicalCashShiftId:randomUUID(),
    ownerConfirmedPhysicalCashHandover:true,
    physicalCashRefundReference:'Owner rejected missing drawer'};
  await failCode(invoke(badShiftPayload,'agent06G10'+randomUUID().replace(/-/g,'')),
    '23514');
  const aborted=await db.scopedTx(shop,tx=>tx.query(`
    SELECT
      (SELECT count(*)::int FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS returns,
      (SELECT count(*)::int FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2) AS refunds,
      (SELECT count(*)::int FROM g10_exchange_allocations
        WHERE shop_id=$1 AND original_invoice_id=$2) AS allocations`,
    [shop,badShiftOriginal.order.invoiceId]));
  assert.deepEqual(aborted.rows[0],{returns:0,refunds:0,allocations:0});
  check('real PG18 missing OPEN physical shift fails closed and rolls back return, refund and allocation');

  const raceOriginal=await one();
  const raceDraft={...payload(raceOriginal.order.invoiceId,
    raceOriginal.order.lineItems[0].id),
    intent:{...payload(raceOriginal.order.invoiceId,
      raceOriginal.order.lineItems[0].id).intent,returnedQuantity:'2'},
    collectedNowMinor:'0',collectionMethod:undefined,
    recordedManualRefundNowMinor:'4000',
    physicalCashShiftId:cashShift,
    ownerConfirmedPhysicalCashHandover:true,
    physicalCashRefundReference:'Second physically observed drawer refund'};
  const cashRace=await Promise.allSettled([
    invoke(raceDraft,'agent06G10'+randomUUID().replace(/-/g,'')),
    invoke(raceDraft,'agent06G10'+randomUUID().replace(/-/g,''))
  ]);
  assert.equal(cashRace.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(cashRace.filter(x=>x.status==='rejected').length,1);
  assert.equal(cashRace.find(x=>x.status==='rejected')?.reason?.code,
    'G10_TRACKED_ORIGINAL_REQUIRED');
  const racePayout=await db.scopedTx(shop,tx=>tx.query(`
    SELECT
      (SELECT count(*)::int FROM g10_exchange_allocations
        WHERE shop_id=$1 AND original_invoice_id=$2) AS allocations,
      (SELECT count(*)::int FROM g10_exchange_cash_refund_links l
        JOIN g10_exchange_allocations a ON a.shop_id=l.shop_id
          AND a.id=l.allocation_id
        WHERE a.shop_id=$1 AND a.original_invoice_id=$2) AS payouts`,
    [shop,raceOriginal.order.invoiceId]));
  assert.deepEqual(racePayout.rows[0],{allocations:1,payouts:1});
  check('real PG18 concurrent distinct-key downgrade commits exactly one cash payout and replacement');

  const marginDown=await db.scopedTx(shop,tx=>loadVerifiedMarginPage(
    tx,shop,30,1,25),{isolation:'REPEATABLE READ',readOnly:true});
  const downMargin=marginDown.invoices.find(i=>
    i.invoiceId===cheaperOriginal.order.invoiceId);
  assert.ok(downMargin);
  assert.equal(String(downMargin.actualRefundRecordedMinor),'4000');
  assert.equal(String(downMargin.internalCreditReleasedMinor),'6000');
  assert.equal(downMargin.noncashExcludedFromMargin,true);
  if(downMargin.coverage!=='KNOWN')assert.equal(downMargin.grossMarginMinor,null);
  check('real PG18 verified-margin distinguishes 4000 physical refund from 6000 noncash released credit');




  const untrackedSeq=await owner.query(`INSERT INTO invoice_sequences(shop_id,last_number)
    VALUES($1,1) ON CONFLICT(shop_id) DO UPDATE
    SET last_number=invoice_sequences.last_number+1 RETURNING last_number`,[shop]);
  const untracked=await owner.query(`INSERT INTO invoices
    (shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order)
    VALUES($1,$2,$3,1000,1000,false) RETURNING id`,
    [shop,untrackedSeq.rows[0].last_number,ownerId]);
  await failCode(invoke(payload(untracked.rows[0].id,randomUUID()),
    'agent06G10'+randomUUID().replace(/-/g,'')),'G10_TRACKED_ORIGINAL_REQUIRED');
  check('ordinary untracked retail invoice cannot use tracked G10 exchange writer');

  // Two DIFFERENT idempotency identities race the same original invoice.
  // Invoice FOR UPDATE and unique allocation together must allow one COMMIT.
  const raced=await one(),racedId=raced.order.invoiceId,
    racedLine=raced.order.lineItems[0].id;
  const sameOriginal=payload(racedId,racedLine);
  const keys=[randomUUID(),randomUUID()].map(id=>'agent06G10'+id.replace(/-/g,''));
  const settled=await Promise.allSettled([
    invoke(sameOriginal,keys[0]),invoke(sameOriginal,keys[1])
  ]);
  assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(settled.filter(x=>x.status==='rejected').length,1);
  assert.equal(settled.find(x=>x.status==='rejected')?.reason?.code,'G10_ALREADY_EXCHANGED');
  const raceReceipts=await db.scopedTx(shop,tx=>tx.query(
    'SELECT count(*)::int AS n FROM g10_exchange_allocations WHERE shop_id=$1 AND original_invoice_id=$2',
    [shop,racedId]));
  assert.equal(raceReceipts.rows[0].n,1);
  check('two concurrent distinct keys against same original: exactly one financial/stock commit');

  // Next invoice for testing compensation rollback under actual stock writer.
  const next=await one(),nextId=next.order.invoiceId,nextLine=next.order.lineItems[0].id;
  const httpQuote=await reportApp.inject({
    method:'POST',url:route+'/exchanges/quote',
    headers:{cookie:'ozzyl_session='+ownerBearer,'x-ozzyl-client':'1'},
    payload:quoteInput(nextId,nextLine)});
  assert.equal(httpQuote.statusCode,200,httpQuote.body);
  assert.equal(httpQuote.json().returnedCreditMinor,'5000');
  assert.equal(httpQuote.json().replacementTotalMinor,'6000');
  const chromeQuote=await ownerPage.evaluate(async input=>{
    const result=await fetch('/api/shops/'+input.shopId+'/exchanges/quote',{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'content-type':'application/json','x-ozzyl-client':'1'},
      body:JSON.stringify(input.body)
    });
    return {status:result.status,body:await result.json()};
  },{shopId:shop,body:quoteInput(nextId,nextLine)});
  assert.equal(chromeQuote.status,200,JSON.stringify(chromeQuote.body));
  assert.equal(chromeQuote.body.returnedCreditMinor,'5000');
  const chromeCashierQuote=await cashPage.evaluate(async input=>{
    const result=await fetch('/api/shops/'+input.shopId+'/exchanges/quote',{
      method:'POST',credentials:'same-origin',
      headers:{'content-type':'application/json','x-ozzyl-client':'1'},
      body:JSON.stringify(input.body)
    });
    return {status:result.status,body:await result.json()};
  },{shopId:shop,body:quoteInput(nextId,nextLine)});
  assert.equal(chromeCashierQuote.status,403);
  check('real mobile Chromium authenticated POST quote over live local Fastify and PG18; owner allowed, cashier denied');

  const notAllowed=await reportApp.inject({
    method:'POST',url:route+'/exchanges/quote',
    headers:{cookie:'ozzyl_session='+cashierBearer,'x-ozzyl-client':'1'},
    payload:quoteInput(nextId,nextLine)});
  assert.equal(notAllowed.statusCode,403,notAllowed.body);
  const unknownShop=await reportApp.inject({
    method:'POST',url:'/api/shops/'+foreignShop+'/exchanges/quote',
    headers:{cookie:'ozzyl_session='+ownerBearer,'x-ozzyl-client':'1'},
    payload:quoteInput(nextId,nextLine)});
  assert.equal(unknownShop.statusCode,404,unknownShop.body);
  const anonQuote=await reportApp.inject({
    method:'POST',url:route+'/exchanges/quote',
    headers:{'x-ozzyl-client':'1'},
    payload:quoteInput(nextId,nextLine)});
  assert.equal(anonQuote.statusCode,403,anonQuote.body);
  const realBrowserQuote=await browserFetch(ownerPage,route+'/exchanges/quote');
  assert.equal(realBrowserQuote.status,404); // quote never reads from an anonymous GET
  check('real cookie-authenticated Fastify G10 read-only quote: owner OK, cashier/cross-shop/anonymous denied');

  // Real cashier handoff is audit-only: no authorization to post money.
  const handoffStock=randomUUID();
  await owner.query(`INSERT INTO catalog_products
    (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
    VALUES($1,$2,'QA CASHIER HANDOFF',5000,true,true,20,'PCS')`,[shop,handoffStock]);
  const cashierOrder=await db.scopedTx(shop,tx=>createOrder(tx,shop,cashierId,{
    customer:{name:'Synthetic Customer',phone:'+8801712345678'},
    lines:[{description:'QA CASHIER HANDOFF',quantity:'2',unitPriceMinor:5000,
      productId:handoffStock,requiresDelivery:true}],
    handoverMethod:'TAKE_NOW',
    initialPayments:[{amountMinor:10000,method:'MANUAL_MOBILE',
      receivedOn:new Date(Date.now()+6*3600_000).toISOString().slice(0,10)}]
  },stockPort));
  const cashierBody=quoteInput(cashierOrder.order.invoiceId,
    cashierOrder.order.lineItems[0].id);
  const handoffKey='g10_handoff_'+randomUUID().replace(/-/g,'');
  const handoffSubmit=(bearer,key,body=cashierBody)=>reportApp.inject({
    method:'POST',url:route+'/exchanges/handoffs',
    headers:{cookie:'ozzyl_session='+bearer,
      'idempotency-key':key,'x-ozzyl-client':'1'},
    payload:body});
  const handoffFirst=await handoffSubmit(cashierBearer,handoffKey);
  assert.equal(handoffFirst.statusCode,201,handoffFirst.body);
  assert.equal(handoffFirst.json().approvalGranted,false);
  assert.equal(handoffFirst.json().exchangePosted,false);
  const handoffReplay=await handoffSubmit(cashierBearer,handoffKey);
  assert.equal(handoffReplay.statusCode,200,handoffReplay.body);
  assert.equal(handoffReplay.json().replayed,true);
  assert.equal(handoffReplay.json().requestId,handoffFirst.json().requestId);
  const handoffChanged=await handoffSubmit(cashierBearer,handoffKey,{
    ...cashierBody,replacementQuantity:'2'
  });
  assert.equal(handoffChanged.statusCode,409,handoffChanged.body);
  const ownerHandoffs=await inject(route+'/exchanges/handoffs',ownerBearer);
  assert.equal(ownerHandoffs.statusCode,200,ownerHandoffs.body);
  assert.equal(ownerHandoffs.json().requests.length,1);
  assert.equal(ownerHandoffs.json().requests[0].payload.approval,'NONE');
  assert.equal(ownerHandoffs.json().requests[0].payload.requiresFreshOwnerQuote,true);
  const cashierInbox=await inject(route+'/exchanges/handoffs',cashierBearer);
  assert.equal(cashierInbox.statusCode,403,cashierInbox.body);
  const ownerRequest=await handoffSubmit(ownerBearer,
    'g10_handoff_'+randomUUID().replace(/-/g,''));
  assert.equal(ownerRequest.statusCode,403,ownerRequest.body);
  const auditCount=await db.scopedTx(shop,tx=>tx.query(`
    SELECT count(*)::int AS n FROM audit_events WHERE shop_id=$1 AND
      action='G10_CASHIER_HANDOFF_REQUESTED' AND target_id=$2`,
    [shop,cashierOrder.order.invoiceId]));
  assert.equal(auditCount.rows[0].n,1);
  const noFinanceHandoff=await db.scopedTx(shop,tx=>tx.query(`
    SELECT (SELECT count(*)::int FROM invoice_order_partial_returns
      WHERE shop_id=$1 AND invoice_id=$2) AS returns,
      (SELECT count(*)::int FROM refund_records
      WHERE shop_id=$1 AND invoice_id=$2) AS refunds`,
    [shop,cashierOrder.order.invoiceId]));
  assert.equal(noFinanceHandoff.rows[0].returns,0);
  assert.equal(noFinanceHandoff.rows[0].refunds,0);
  check('real PG18 cashier handoff append-only audit + replay-safe request, owner-only inbox, zero financial writes');

  await owner.query(`CREATE FUNCTION a06_g10_reject_refund() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN IF NEW.method='EXCHANGE_CREDIT' THEN
      RAISE EXCEPTION 'A06_REFUND_FAIL' USING ERRCODE='23514'; END IF;
      RETURN NEW; END $$`);
  await owner.query(`CREATE TRIGGER a06_g10_refund_failure
    BEFORE INSERT ON refund_records
    FOR EACH ROW EXECUTE FUNCTION a06_g10_reject_refund()`);
  await failCode(invoke(payload(nextId,nextLine),
    'agent06G10'+randomUUID().replace(/-/g,'')),'23514');
  const still=await db.scopedTx(shop,async tx=>{
    const ret=await tx.query('SELECT count(*)::int AS n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',[shop,nextId]);
    const refund=await tx.query('SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[shop,nextId]);
    const bill=await tx.query('SELECT status FROM invoices WHERE shop_id=$1 AND id=$2',[shop,nextId]);
    return {returns:ret.rows[0].n,refunds:refund.rows[0].n,status:bill.rows[0].status};
  });
  assert.deepEqual(still,{returns:0,refunds:0,status:'POSTED'});
  check('real refund failure rolls back return event and stock before checkout');
  await owner.query('DROP TRIGGER a06_g10_refund_failure ON refund_records');
  await owner.query('DROP FUNCTION a06_g10_reject_refund()');
  // Fail ACTUAL canonical replacement writer AFTER return and stock restore.
  // The entire original refund, return quantity and restored stock must rollback.
  await owner.query(`CREATE FUNCTION a06_g10_reject_replacement() RETURNS trigger
    LANGUAGE plpgsql AS $g10_replace$
    BEGIN IF NEW.tracked_order=true AND NEW.customer_id IS NOT NULL THEN
      RAISE EXCEPTION 'A06_REPLACEMENT_INSERT_FAILED'
        USING ERRCODE='23514'; END IF;
      RETURN NEW; END $g10_replace$`);
  await owner.query(`CREATE TRIGGER a06_g10_replacement_failure
    BEFORE INSERT ON invoices
    FOR EACH ROW EXECUTE FUNCTION a06_g10_reject_replacement()`);
  const beforeRollback=await db.scopedTx(shop,tx=>tx.query(
    'SELECT stock_on_hand::text AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [shop,oldProduct]));
  await failCode(invoke(payload(nextId,nextLine),
    'agent06G10'+randomUUID().replace(/-/g,'')),'23514');
  const afterRollback=await db.scopedTx(shop,async tx=>{
    const events=await tx.query(
      'SELECT count(*)::int AS n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
      [shop,nextId]);
    const stock=await tx.query(
      'SELECT stock_on_hand::text AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shop,oldProduct]);
    return {events:events.rows[0].n,stock:stock.rows[0].stock};
  });
  assert.equal(afterRollback.events,0);
  assert.equal(afterRollback.stock,beforeRollback.rows[0].stock);
  check('actual replacement INSERT failure rolls back already-staged original refund AND stock');
  await owner.query('DROP TRIGGER a06_g10_replacement_failure ON invoices');
  await owner.query('DROP FUNCTION a06_g10_reject_replacement()');
  // Explicit blocked stock path: no changed financial event before revalidation.
  await owner.query('UPDATE catalog_products SET stock_on_hand=0 WHERE shop_id=$1 AND id=$2',[shop,newProduct]);
  await failCode(invoke(payload(nextId,nextLine),
    'agent06G10'+randomUUID().replace(/-/g,'')),'EXCHANGE_STOCK_SHORTAGE');
  const afterStockFail=await db.scopedTx(shop,tx=>tx.query(
    'SELECT count(*)::int AS n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',[shop,nextId]));
  assert.equal(afterStockFail.rows[0].n,0);
  check('insufficient replacement stock rejects before return/financial mutation');
  await owner.query('UPDATE catalog_products SET stock_on_hand=11 WHERE shop_id=$1 AND id=$2',[shop,newProduct]);

  // Test the actual mounted HTTP financial route, not just the canonical
  // function. Use independent disposable fixture stock so later tests stay stable.
  const httpOld=randomUUID(),httpNew=randomUUID();
  for(const [id,name,price] of [[httpOld,'HTTP ORIGINAL',5000],[httpNew,'HTTP REPLACEMENT',6000]])
    await owner.query(`INSERT INTO catalog_products
      (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
      VALUES($1,$2,$3,$4,true,true,10,'PCS')`,[shop,id,name,price]);
  const httpOriginal=await db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic Customer',phone:'+8801712345678'},
    lines:[{description:'HTTP ORIGINAL',quantity:'2',unitPriceMinor:5000,
      productId:httpOld,requiresDelivery:true}],
    handoverMethod:'TAKE_NOW',
    initialPayments:[{amountMinor:10000,method:'MANUAL_BANK',receivedOn:verifiedDay}]
  },stockPort));
  const httpOrigId=httpOriginal.order.invoiceId;
  const httpBody=payload(httpOrigId,httpOriginal.order.lineItems[0].id);
  httpBody.intent.replacementProductId=httpNew;
  httpBody.collectionMethod='MANUAL_BANK';
  const httpKey='g10_http_'+randomUUID().replace(/-/g,'');
  const httpPost=(bearer,k=httpKey,body=httpBody)=>reportApp.inject({
    method:'POST',url:route+'/exchanges',
    headers:{cookie:'ozzyl_session='+bearer,'x-ozzyl-client':'1','idempotency-key':k},
    payload:body
  });
  assert.equal((await httpPost(cashierBearer)).statusCode,403);
  const httpPair=await Promise.all([httpPost(ownerBearer),httpPost(ownerBearer)]);
  assert.deepEqual(httpPair.map(r=>r.statusCode).sort(),[200,201],httpPair.map(r=>r.body).join('\n'));
  const httpReceipt=httpPair.find(r=>r.statusCode===201).json();
  const httpReplay=httpPair.find(r=>r.statusCode===200).json();
  assert.equal(httpReplay.replayed,true);
  assert.deepEqual(httpReplay.collectionEventIds,httpReceipt.collectionEventIds);
  assert.equal(httpReceipt.collectionEventIds.length,1);
  assert.deepEqual(httpReceipt.refundEventIds,[]);
  const httpMoney=await db.scopedTx(shop,tx=>tx.query(
    'SELECT invoice_id,method,amount_minor::text FROM invoice_payments WHERE shop_id=$1 AND id=$2',
    [shop,httpReceipt.collectionEventIds[0]]));
  assert.deepEqual(httpMoney.rows,[{invoice_id:httpReceipt.replacementInvoiceId,method:'MANUAL_BANK',amount_minor:'1000'}]);
  assert.equal((await httpPost(ownerBearer,'g10_http_'+randomUUID().replace(/-/g,''))).statusCode,409);
  const httpLookup=await inject(route+'/exchanges/'+httpOrigId+'/receipts/'+httpKey,ownerBearer);
  assert.equal(httpLookup.statusCode,200,httpLookup.body);
  assert.deepEqual(httpLookup.json().receipt.collectionEventIds,httpReceipt.collectionEventIds);
  const httpAllocation=await db.scopedTx(shop,tx=>tx.query(
    'SELECT count(*)::int AS n FROM g10_exchange_allocations WHERE shop_id=$1 AND original_invoice_id=$2',
    [shop,httpOrigId]));
  assert.equal(httpAllocation.rows[0].n,1);
  check('actual authenticated Fastify POST canonical settlement, same-key race, bank method evidence, cashier/distinct-key denial and committed receipt recovery');

  // Two historical partial batches, each with original discounted credit.
  // The third batch is the exchange, and must preserve both old refund events.
  const {returnPartialTrackedOrder}=await import('../src/order-partial-return-repository.js');
  const historic=await db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic Customer',phone:'+8801712345678'},
    lines:[{description:'QA ORIGINAL',quantity:'3',unitPriceMinor:5000,
      productId:oldProduct,requiresDelivery:true}],
    discount:{mode:'FIXED',amountMinor:1},
    handoverMethod:'TAKE_NOW',
    initialPayments:[{amountMinor:14999,method:'MANUAL_MOBILE',receivedOn:verifiedDay}]
  },stockPort));
  const historicId=historic.order.invoiceId,historicLine=historic.order.lineItems[0].id;
  for(const [before,credit,expectedCumulative] of [
    [0,4999,4999],[4999,5000,9999]
  ]){
    const batch=await db.scopedTx(shop,tx=>returnPartialTrackedOrder(
      tx,actor,historicId,{
        scope:'PARTIAL_ITEMS',confirmed:true,reason:'Inspected prior genuine return',
        expectedCreditBeforeMinor:before,expectedCreditMinor:credit,refundAmountMinor:credit,
        method:'MANUAL_MOBILE',
        items:[{invoiceLineId:historicLine,quantity:'1',receivedQuantity:'1',
          inspected:true,restockable:true}]
      }));
    assert.equal(batch.creditMinor,credit);
    assert.equal(batch.cumulativeCreditMinor,expectedCumulative);
  }
  const remaining=await db.scopedTx(shop,tx=>readG10ExchangeQuoteTx(
    tx,actor,quoteInput(historicId,historicLine)),
    {isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(remaining.expectedReturnCreditBeforeMinor,'9999');
  assert.equal(remaining.returnedCreditMinor,'5000');
  assert.equal(remaining.returnedBaseUnits,'1');
  const historyBody=payload(historicId,historicLine);
  await failCode(invoke(historyBody,'agent06G10'+randomUUID().replace(/-/g,'')),
    'G10_STALE_RETURN_VERSION');
  const afterHistory={...historyBody,intent:{
    ...historyBody.intent,expectedReturnCreditBeforeMinor:'9999'}};
  const historicKey='agent06G10'+randomUUID().replace(/-/g,'');
  const settledHistory=await invoke(afterHistory,historicKey);
  assert.equal(settledHistory.internalCreditAppliedMinor,'5000');
  assert.equal((await invoke(afterHistory,historicKey)).replayed,true);
  const historicEvidence=await db.scopedTx(shop,tx=>tx.query(`
    SELECT i.status,
      (SELECT count(*)::int FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS batches,
      (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS cumulative_credit,
      (SELECT count(*)::int FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2 AND method='MANUAL_MOBILE') AS prior_refunds,
      (SELECT count(*)::int FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2 AND method='EXCHANGE_CREDIT') AS exchange_refunds,
      (SELECT count(*)::int FROM g10_exchange_allocations
        WHERE shop_id=$1 AND original_invoice_id=$2) AS allocations
    FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,historicId]));
  assert.deepEqual(historicEvidence.rows[0],{
    status:'REFUNDED',batches:3,cumulative_credit:'14999',
    prior_refunds:2,exchange_refunds:1,allocations:1});
  check('real PG18: TWO historical partial returns + discounted cumulative floor, stale-key denial, final exchange and replay');
  
  // Same-value legacy exchange is an internal offset, not physical cash.
  const equalSku=randomUUID();
  await owner.query(`INSERT INTO catalog_products(
    shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
    VALUES($1,$2,'G10 EQUAL PRICE QA',5000,true,true,8,'PCS')`,
    [shop,equalSku]);
  const equal=await one(),equalId=equal.order.invoiceId,
    equalLine=equal.order.lineItems[0].id;
  const equalDraft=payload(equalId,equalLine);
  const sameValue={...equalDraft,intent:{...equalDraft.intent,
    replacementProductId:equalSku,expectedReplacementUnitPriceMinor:5000},
    collectedNowMinor:'0',collectionMethod:undefined};
  const samePosted=await invoke(sameValue,'agent06G10'+randomUUID().replace(/-/g,''));
  assert.equal(samePosted.internalCreditAppliedMinor,'5000');
  assert.equal(samePosted.remainingCollectionMinor,'0');
  assert.equal(samePosted.remainingRefundDueMinor,'0');
  const equalMoney=await db.scopedTx(shop,tx=>tx.query(`
    SELECT (SELECT COUNT(*)::int FROM refund_records
       WHERE shop_id=$1 AND invoice_id=$2 AND method='EXCHANGE_CREDIT') AS internal_refund,
      (SELECT COUNT(*)::int FROM refund_records
       WHERE shop_id=$1 AND invoice_id=$2 AND method<>'EXCHANGE_CREDIT') AS cash_refund,
      (SELECT COUNT(*)::int FROM invoice_payments
       WHERE shop_id=$1 AND invoice_id=$3 AND method='EXCHANGE_CREDIT') AS internal_collection,
      (SELECT COUNT(*)::int FROM invoice_payments
       WHERE shop_id=$1 AND invoice_id=$3 AND method<>'EXCHANGE_CREDIT') AS cash_collection`,
    [shop,equalId,samePosted.replacementInvoiceId]));
  assert.deepEqual(equalMoney.rows[0],{
    internal_refund:1,cash_refund:0,internal_collection:1,cash_collection:0});
  check('real PG18 same-value exchange: paired noncash credit with ZERO fabricated collection/refund');

  // Credit/due invoices are not certified for exchange posting; financial
  // locks must reject before replacing stock, payment or return evidence.
  const creditOriginal=await one({paidMinor:5000});
  const creditId=creditOriginal.order.invoiceId,
    creditLine=creditOriginal.order.lineItems[0].id;
  await failCode(invoke(payload(creditId,creditLine),
    'agent06G10'+randomUUID().replace(/-/g,'')),'G10_ORIGINAL_FINANCIAL_UNSAFE');
  const creditEvents=await db.scopedTx(shop,tx=>tx.query(
    'SELECT COUNT(*)::int AS n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
    [shop,creditId]));
  assert.equal(creditEvents.rows[0].n,0);
  check('real PG18 partially-paid original cannot exchange until approved credit settlement');

  // A QA-only coupon ledger with an immutable redemption linked to a
  // real tracked original must BLOCK exchange; no fake coupon reversal.
  // 065 is applied ONLY inside disposable PG18 if not in A00 manifest.
  const couponTable=await owner.query(
    "SELECT to_regclass('public.g11_coupon_redemptions') AS present");
  if(couponTable.rows[0].present===null)
    await owner.query(sqlRead('../sql/065_g11_coupon_financial_ledger.sql'));
  const couponInvoice=await one({discountMinor:1,paidMinor:9999});
  const discountedQuote=await db.scopedTx(shop,tx=>readG10ExchangeQuoteTx(
    tx,actor,quoteInput(couponInvoice.order.invoiceId,couponInvoice.order.lineItems[0].id)),
    {isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(discountedQuote.returnedCreditMinor,'4999');
  check('quote uses original immutable discounted line amount, not current product price');
  const couponCustomer=(await owner.query(
    "SELECT customer_id FROM invoices WHERE shop_id=$1 AND id=$2",
    [shop,couponInvoice.order.invoiceId])).rows[0].customer_id;
  const couponInserted=await owner.query(`INSERT INTO g11_coupon_offers
    (shop_id,code,created_by,discount_mode,discount_value,
      starts_at,ends_at,campaign_use_limit,customer_use_limit)
    VALUES($1,'A06_COUPON',$2,'FIXED_MINOR',1,
      now()-interval '1 day',now()+interval '1 day',100,10) RETURNING id`,
    [shop,ownerId]);
  const couponOffer=couponInserted.rows[0].id;
  await owner.query("UPDATE g11_coupon_offers SET active=true WHERE shop_id=$1 AND id=$2",
    [shop,couponOffer]);
  await owner.query(`INSERT INTO g11_coupon_redemptions
    (shop_id,offer_id,customer_id,invoice_id,actor_user_id,idem_key,
      request_fingerprint,code_snapshot,discount_minor)
    VALUES($1,$2,$3,$4,$5,$6,$7,'A06_COUPON',1)`,
    [shop,couponOffer,couponCustomer,couponInvoice.order.invoiceId,
      ownerId,'agent06G10'+randomUUID().replace(/-/g,''),
      createHash('sha256').update('synthetic-coupon').digest('hex')]);
  process.env.G11_COUPON_LEDGER_PRESENT='true';
  try{
    await failCode(invoke(payload(couponInvoice.order.invoiceId,
      couponInvoice.order.lineItems[0].id),
      'agent06G10'+randomUUID().replace(/-/g,'')),
    'G10_COUPON_REVERSAL_NOT_CERTIFIED');
  }finally{process.env.G11_COUPON_LEDGER_PRESENT='false';}
  const couponReturn=await db.scopedTx(shop,tx=>tx.query(
    'SELECT count(*)::int AS n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
    [shop,couponInvoice.order.invoiceId]));
  assert.equal(couponReturn.rows[0].n,0);
  check('original coupon redemption fails closed with no return/payment/stock event');

  // Current tax-on blocks tracked replacements; this is NOT a tax calculation.
  await owner.query(`UPDATE shop_tax_policies SET enabled=true
    WHERE shop_id=$1`,[shop]);
  await failCode(invoke(payload(nextId,nextLine),
    'agent06G10'+randomUUID().replace(/-/g,'')),'G10_TAX_POLICY_NOT_SUPPORTED');
  await owner.query('UPDATE shop_tax_policies SET enabled=false WHERE shop_id=$1',[shop]);
  check('tax-enabled shop fails closed before credit/refund/stock mutation');
  const revokedCashier=randomUUID();
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES($1,$2,'Revoked test cashier','synthetic',now())`,
    [revokedCashier,token+'-cashier@example.invalid']);
  await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$2,'CASHIER',false)`,[shop,revokedCashier]);
  await failCode(invoke(payload(nextId,nextLine),
    'agent06G10'+randomUUID().replace(/-/g,''),{
      ...actor,id:revokedCashier,role:'CASHIER'}),'FORBIDDEN');
  check('inactive/revoked cashier actor cannot exchange even with stale cached shop');

  // A00 MUS087/088 are NOT on source main. Read and apply them ONLY inside
  // this disposable PG18 to prove the quote's optional profile adapter.
  // Never mount a G10 MUS POST writer until canonical MUS checkout integrates.
  const musRef='origin/integration/a00-mus-release-review-20261115:sql/';
  await owner.query(must('git',['show',musRef+'087_product_selling_unit_profiles.sql']));
  await owner.query(must('git',['show',musRef+'088_invoice_selling_unit_snapshots.sql']));
  const musReplacement=randomUUID();
  await owner.query(`INSERT INTO catalog_products
    (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
    VALUES($1,$2,'G10 QA MUS PROFILE',900,true,true,240,'PCS')`,
    [shop,musReplacement]);
  for(const [code,factor,unitPrice] of [
    ['PACK',6,3300],['BOX',12,6300],['CARTON',120,62000]
  ]){
    await owner.query(`INSERT INTO product_selling_units
      (shop_id,product_id,code,label,base_units_per_unit,retail_price_minor)
      VALUES($1,$2,$3,$3,$4,$5)`,
      [shop,musReplacement,code,factor,unitPrice]);
  }
  // Dedicated MUS original stock: prior canonical exchange races consumed
  // the legacy fixture and we must never bypass stock checks to fake a PASS.
  const musOriginal=randomUUID();
  await owner.query(`INSERT INTO catalog_products
    (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
    VALUES($1,$2,'G10 QA MUS ORIGINAL',5000,true,true,30,'PCS')`,
    [shop,musOriginal]);
  const oneMus=()=>db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic Customer',phone:'+8801712345678'},
    lines:[{description:'G10 QA MUS ORIGINAL',quantity:'2',unitPriceMinor:5000,
      productId:musOriginal,requiresDelivery:true}],
    handoverMethod:'TAKE_NOW',
    initialPayments:[{amountMinor:10000,method:'MANUAL_MOBILE',
      receivedOn:new Date(Date.now()+6*3600_000).toISOString().slice(0,10)}]
  },stockPort));
  for(const [code,expectedBase,expectedTotal] of [
    ['PACK','6','3300'],['BOX','12','6300'],['CARTON','120','62000']
  ]){
    const fresh=await oneMus(),originalId=fresh.order.invoiceId;
    const lineId=fresh.order.lineItems[0].id;
    const profile=(await db.scopedTx(shop,tx=>tx.query(`
      SELECT id FROM product_selling_units
      WHERE shop_id=$1 AND product_id=$2 AND code=$3`,
      [shop,musReplacement,code]))).rows[0].id;
    const selected=await db.scopedTx(shop,tx=>readG10ExchangeQuoteTx(
      tx,actor,{...quoteInput(originalId,lineId),replacementProductId:musReplacement,
        replacementSellingUnitId:profile}),
      {isolation:'REPEATABLE READ',readOnly:true});
    assert.equal(selected.replacementSellingUnitCode,code);
    assert.equal(selected.replacementBaseUnits,expectedBase);
    assert.equal(selected.replacementTotalMinor,expectedTotal);
    assert.equal(selected.postingAllowed,false);
    assert.equal(selected.reason,'G10_MUS_OR_SPLIT_WRITER_A00_PENDING');
    await failCode(db.scopedTx(foreignShop,tx=>readG10ExchangeQuoteTx(tx,
      {...actor,shopId:foreignShop},{
        ...quoteInput(originalId,lineId),replacementProductId:musReplacement,
        replacementSellingUnitId:profile
      }),{isolation:'REPEATABLE READ',readOnly:true}),'G10_ORIGINAL_NOT_ELIGIBLE');
  }
  check('real PG18 optional A00 087/088 PACK BOX CARTON snapshot quote factors and cross-shop denial; posting blocked');

  {
  // Exact serial exchange through original purchase, checkout, return and settlement writers.
  process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
  const serialOld=randomUUID(),serialNew=randomUUID(),serialSupplier=randomUUID(),serialPO=randomUUID(),oldPOLine=randomUUID(),newPOLine=randomUUID();
  const oldKey='OLD-EXACT-'+token.toUpperCase(),newKey='NEW-EXACT-'+token.toUpperCase(),spareKey='SPARE-EXACT-'+token.toUpperCase(),carryKey='CARRY-EXACT-'+token.toUpperCase(),upgradeOldKey='UPGRADE-OLD-'+token.toUpperCase(),upgradeNewKey='UPGRADE-NEW-'+token.toUpperCase(),lowerKey='LOWER-EXACT-'+token.toUpperCase(),raceOld1='RACE-OLD1-'+token.toUpperCase(),raceOld2='RACE-OLD2-'+token.toUpperCase(),raceNew='RACE-NEW-'+token.toUpperCase();
  await owner.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'SERIAL_TRACKING',true,1,$2,'Synthetic acceptance only')",[shop,ownerId]);
  for(const [p,name,price] of [[serialOld,'SERIAL ORIGINAL',5000],[serialNew,'SERIAL REPLACEMENT',6000]]){
    await owner.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,$4,true,true,0,'PCS')",[shop,p,name,price]);
    await owner.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)",[shop,p,ownerId]);
  }
  await owner.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Synthetic serial supplier',$3)",[shop,serialSupplier,ownerId]);
  await owner.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',1000,$4,$4,now())",[shop,serialPO,serialSupplier,ownerId]);
  for(const [line,p,qty,lineNo] of [[oldPOLine,serialOld,8,1],[newPOLine,serialNew,2,2]])
    await owner.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,$5,'Synthetic serial','PCS','Piece',1,$6::integer,$6::integer,100,$7)",[shop,line,serialPO,p,lineNo,qty,qty*100]);
  // An existing serialized profile remains authoritative when the feature is disabled.
  process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='0';
  const deniedReceipt=await reportApp.inject({method:'POST',url:route+'/purchases/'+serialPO+'/receipts',
    headers:{cookie:'ozzyl_session='+ownerBearer,'x-ozzyl-client':'1','idempotency-key':'serial_grn_'+randomUUID().replace(/-/g,'')},
    payload:{reference:'Synthetic count-only GRN',lines:[{purchaseOrderLineId:oldPOLine,receivePacks:'1'}]}});
  assert.equal(deniedReceipt.statusCode,409,deniedReceipt.body);assert.equal(deniedReceipt.json().code,'SERIAL_FEATURE_DISABLED');
  const deniedReceiptProof=await db.scopedTx(shop,tx=>tx.query("SELECT (SELECT count(*)::int FROM purchase_receipt_lines WHERE shop_id=$1 AND order_id=$2) receipts,(SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$3) stock",[shop,serialPO,serialOld]));
  assert.deepEqual(deniedReceiptProof.rows,[{receipts:0,stock:'0'}]);
  process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
  const receipt=await reportApp.inject({method:'POST',url:route+'/purchases/'+serialPO+'/receipts',
    headers:{cookie:'ozzyl_session='+ownerBearer,'x-ozzyl-client':'1','idempotency-key':'serial_grn_'+randomUUID().replace(/-/g,'')},
    payload:{reference:'Synthetic original GRN',lines:[{purchaseOrderLineId:oldPOLine,receivePacks:'8',serialNumbers:[oldKey,spareKey,carryKey,upgradeOldKey,lowerKey,raceOld1,raceOld2,raceNew]},{purchaseOrderLineId:newPOLine,receivePacks:'2',serialNumbers:[newKey,upgradeNewKey]}]}});
  assert.equal(receipt.statusCode,201,receipt.body);
  const serialSale=await db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic Customer',phone:'+8801712345678'},
    lines:[{description:'SERIAL ORIGINAL',quantity:'1',unitPriceMinor:5000,productId:serialOld,requiresDelivery:true,serialNumbers:[oldKey]}],
    handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:5000,method:'MANUAL_BANK',receivedOn:verifiedDay}]
  },stockPort));
  // Disabled runtime must never turn historical serials into count-only returns.
  process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='0';
  const protectedInvoice=serialSale.order.invoiceId,protectedLine=serialSale.order.lineItems[0].id;
  const readGuardState=()=>db.scopedTx(shop,tx=>tx.query("SELECT (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) state,(SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns,(SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds,(SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$4) stock",[shop,oldKey,protectedInvoice,serialOld]));
  const protectedBefore=await readGuardState();
  await failCode(db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic disabled-mode customer',phone:'+8801712345678'},
    lines:[{description:'SERIAL ORIGINAL',quantity:'1',unitPriceMinor:5000,productId:serialOld,requiresDelivery:true}],
    handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:5000,method:'MANUAL_BANK',receivedOn:verifiedDay}]
  },stockPort)),'SERIAL_FEATURE_DISABLED');
  assert.deepEqual((await readGuardState()).rows,protectedBefore.rows);
  check('runtime-disabled serialized product: count-only GRN and new sale refused; original stock and receipt state unchanged');
  await failCode(db.scopedTx(shop,tx=>returnPartialTrackedOrder(tx,actor,protectedInvoice,{
    scope:'PARTIAL_ITEMS',confirmed:true,reason:'Historical serial disabled guard',
    expectedCreditBeforeMinor:0,expectedCreditMinor:5000,refundAmountMinor:5000,method:'MANUAL_BANK',
    items:[{invoiceLineId:protectedLine,quantity:'1',receivedQuantity:'1',inspected:true,restockable:false}]
  })),'SERIAL_HISTORICAL_CUSTODY_FEATURE_REQUIRED');
  const serialAdapter=await import('../src/electronics-serial-canonical.js');
  await failCode(db.scopedTx(shop,tx=>serialAdapter.applyCanonicalFullReturnedSerials(tx,shop,protectedInvoice,ownerId,[])),'SERIAL_HISTORICAL_CUSTODY_FEATURE_REQUIRED');
  assert.deepEqual((await readGuardState()).rows,protectedBefore.rows);
  process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
  check('runtime-disabled historical serial return: actual nonstock partial return and full return adapter fail closed with original custody, stock and financial rows unchanged');
  const serialBody=payload(serialSale.order.invoiceId,serialSale.order.lineItems[0].id);
  serialBody.intent.replacementProductId=serialNew;
  serialBody.intent.originalSerialNumbers=[oldKey];serialBody.intent.replacementSerialNumbers=[newKey];
  const serialQuote=await db.scopedTx(shop,tx=>readG10ExchangeQuoteTx(tx,actor,{...quoteInput(serialSale.order.invoiceId,serialSale.order.lineItems[0].id),replacementProductId:serialNew}),{isolation:'REPEATABLE READ',readOnly:true});
  assert.deepEqual(serialQuote.serialRequirements,{original:true,replacement:true});assert.equal(serialQuote.postingAllowed,true);
   const exactQuoteBody={...quoteInput(serialSale.order.invoiceId,serialSale.order.lineItems[0].id),replacementProductId:serialNew,originalSerialNumbers:[oldKey],replacementSerialNumbers:[newKey]};
   const exactQuote=async(body,bearer=ownerBearer)=>reportApp.inject({method:'POST',url:route+'/exchanges/quote',headers:{cookie:'ozzyl_session='+bearer,'x-ozzyl-client':'1'},payload:body});
   const selectedQuote=await exactQuote(exactQuoteBody);
   assert.equal(selectedQuote.statusCode,200,selectedQuote.body);assert.equal(selectedQuote.json().serialSelectionVerified,true);
   const badQuote=await exactQuote({...exactQuoteBody,replacementSerialNumbers:[spareKey]});
   assert.equal(badQuote.statusCode,409,badQuote.body);assert.equal(badQuote.json().code,'G10_SERIAL_REPLACEMENT_UNAVAILABLE');
   assert.equal((await exactQuote({...exactQuoteBody,originalSerialNumbers:[]})).statusCode,409);
   check('owner exact serial quote uses immutable original delivery and current availability, rejects wrong product and missing original before posting');
  const serialRequestKey=()=> 'serial_ex_'+randomUUID().replace(/-/g,'');
  const same=structuredClone(serialBody);
  same.intent.replacementSerialNumbers=[oldKey.toLowerCase()];same.intent.replacementProductId=serialOld;same.intent.expectedReplacementUnitPriceMinor=5000;
  same.collectedNowMinor='0';delete same.collectionMethod;
  const deniedSame=await httpPost(ownerBearer,serialRequestKey(),same);
  assert.equal(deniedSame.statusCode,409,deniedSame.body);
  assert.equal(deniedSame.json().code,'G10_SERIAL_REPLACEMENT_REQUIRES_DIFFERENT_UNIT');
  const wrong=structuredClone(serialBody);wrong.intent.replacementSerialNumbers=[spareKey];
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),wrong)).json().code,'G10_SERIAL_REPLACEMENT_UNAVAILABLE');
  const missing=structuredClone(serialBody);delete missing.intent.originalSerialNumbers;
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),missing)).json().code,'G10_SERIAL_EXACT_QUANTITY_REQUIRED');
  const beforeSerial=await db.scopedTx(shop,tx=>tx.query("SELECT id,serial_number,state,receipt_line_id FROM electronics_serial_units WHERE shop_id=$1 AND serial_number=ANY($2::text[]) ORDER BY serial_number",[shop,[oldKey,newKey]]));
  const oldUnit=beforeSerial.rows.find(x=>x.serial_number===oldKey),newUnit=beforeSerial.rows.find(x=>x.serial_number===newKey);
  assert.equal(oldUnit.state,'DELIVERED');assert.equal(newUnit.state,'AVAILABLE');
  // Force a failure after both physical writers, before exchange allocation:
  // no old/new serial, warranty, money or return event may survive.
  await owner.query("CREATE FUNCTION a06_serial_exchange_fail() RETURNS trigger LANGUAGE plpgsql AS $serial_fail$ BEGIN IF NEW.original_invoice_id='"+serialSale.order.invoiceId+"'::uuid THEN RAISE EXCEPTION 'SYNTHETIC_SERIAL_ALLOCATION_FAILURE' USING ERRCODE='23514'; END IF; RETURN NEW; END $serial_fail$");
  await owner.query("CREATE TRIGGER a06_serial_exchange_fail BEFORE INSERT ON g10_exchange_allocations FOR EACH ROW EXECUTE FUNCTION a06_serial_exchange_fail()");
  await failCode(invoke(serialBody,serialRequestKey()),'23514');
  await owner.query('DROP TRIGGER a06_serial_exchange_fail ON g10_exchange_allocations');
  await owner.query('DROP FUNCTION a06_serial_exchange_fail()');
  const afterFail=await db.scopedTx(shop,tx=>tx.query("SELECT id,serial_number,state,receipt_line_id FROM electronics_serial_units WHERE shop_id=$1 AND serial_number=ANY($2::text[]) ORDER BY serial_number",[shop,[oldKey,newKey]]));
  assert.deepEqual(afterFail.rows,beforeSerial.rows);
  const serialIdem=serialRequestKey(),pair=await Promise.all([httpPost(ownerBearer,serialIdem,serialBody),httpPost(ownerBearer,serialIdem,serialBody)]);
  assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join('\n'));
  const posted=pair.find(r=>r.statusCode===201).json(),replay=pair.find(r=>r.statusCode===200).json();
  assert.deepEqual(posted.serialEvidence,replay.serialEvidence);
  assert.equal(posted.serialEvidence.returned[0].unitId,oldUnit.id);assert.equal(posted.serialEvidence.replacement[0].unitId,newUnit.id);
  assert.equal(posted.serialEvidence.returned[0].receiptLineId,oldUnit.receipt_line_id);assert.equal(posted.serialEvidence.replacement[0].receiptLineId,newUnit.receipt_line_id);
  const persisted=await db.scopedTx(shop,tx=>tx.query("SELECT detail FROM audit_events WHERE shop_id=$1 AND action='EXCHANGE_ATOMIC_POSTED' AND target_id=$2",[shop,serialSale.order.invoiceId]));
  assert.equal(persisted.rowCount,1);assert.deepEqual(persisted.rows[0].detail.serialEvidence,posted.serialEvidence);
  const readback=await inject(route+'/exchanges/'+serialSale.order.invoiceId+'/receipts/'+serialIdem,ownerBearer);
  assert.equal(readback.statusCode,200,readback.body);assert.deepEqual(readback.json().receipt.serialEvidence,posted.serialEvidence);
  const savedCache=await owner.query("SELECT response_json FROM idempotency_keys WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2",[shop,serialIdem]);
  await owner.query("UPDATE idempotency_keys SET response_json=response_json-'serialEvidence' WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2",[shop,serialIdem]);
  const forged=await inject(route+'/exchanges/'+serialSale.order.invoiceId+'/receipts/'+serialIdem,ownerBearer);
  assert.equal(forged.statusCode,409,forged.body);assert.equal(forged.json().code,'G10_SERIAL_RECEIPT_AUDIT_MISMATCH');
  const forgedReplay=await httpPost(ownerBearer,serialIdem,serialBody);
  assert.equal(forgedReplay.statusCode,409,forgedReplay.body);assert.equal(forgedReplay.json().code,'G10_SERIAL_RECEIPT_AUDIT_MISMATCH');
  await owner.query("UPDATE idempotency_keys SET response_json=$3::jsonb WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2",[shop,serialIdem,JSON.stringify(savedCache.rows[0].response_json)]);
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),serialBody)).statusCode,409);
  check('exact serial HTTP exchange: normalized same-unit, wrong-product and missing serial denial; canonical old/new event attribution, failure rollback and same-key concurrency; immutable GRN');
  // Approved exact same-product, equal-value warranty replacement, no cash.
  const warrantySale=await db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic Warranty Customer',phone:'+8801712345678'},
    lines:[{description:'SERIAL ORIGINAL',quantity:'1',unitPriceMinor:5000,productId:serialOld,requiresDelivery:true,serialNumbers:[oldKey]}],
    handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:5000,method:'MANUAL_BANK',receivedOn:verifiedDay}]
  },stockPort));
  const warrantyInvoice=warrantySale.order.invoiceId,warrantyLine=warrantySale.order.lineItems[0].id;
  const warrantyPost=(path,body,bearer=ownerBearer,cmdKey=serialRequestKey())=>reportApp.inject({method:'POST',url:route+'/warranty/'+path,headers:{cookie:'ozzyl_session='+bearer,'x-ozzyl-client':'1','idempotency-key':cmdKey},payload:body});
  const openBody={serialUnitId:oldUnit.id,complaint:'Synthetic warranty manufacturing defect'},openKey=serialRequestKey();
  const opens=await Promise.all([warrantyPost('serial-claims',openBody,ownerBearer,openKey),warrantyPost('serial-claims',openBody,ownerBearer,openKey)]);
  assert.deepEqual(opens.map(r=>r.statusCode).sort(),[200,201],opens.map(r=>r.body).join(' '));
  const claimOpen=opens.find(r=>r.statusCode===201);
  const claimId=claimOpen.json().id;
  assert.equal(opens.find(r=>r.statusCode===200).json().id,claimId);
  const getOpening=(key,bearer=ownerBearer)=>reportApp.inject({method:'GET',url:route+'/warranty/claim-opening-receipt',headers:{cookie:'ozzyl_session='+bearer,'x-ozzyl-client':'1','idempotency-key':key}});
  const openReceipt=await getOpening(openKey);assert.equal(openReceipt.statusCode,200,openReceipt.body);assert.equal(openReceipt.json().id,claimId);assert.equal(openReceipt.json().eventId,claimOpen.json().eventId);
  assert.equal((await getOpening(openKey,cashierBearer)).statusCode,403);
  const changedOpening=await warrantyPost('serial-claims',{...openBody,complaint:'Changed complaint'},ownerBearer,openKey);assert.equal(changedOpening.statusCode,409,changedOpening.body);
  await owner.query("UPDATE idempotency_keys SET response_json=NULL WHERE shop_id=$1 AND action='WARRANTY_LEGACY_OPEN' AND idem_key=$2",[shop,openKey]);
  const openRecovered=await warrantyPost('serial-claims',openBody,ownerBearer,openKey);assert.equal(openRecovered.statusCode,200,openRecovered.body);assert.equal(openRecovered.json().id,claimId);
  await owner.query("UPDATE idempotency_keys SET response_json=$3::jsonb WHERE shop_id=$1 AND action='WARRANTY_LEGACY_OPEN' AND idem_key=$2",[shop,openKey,JSON.stringify({id:randomUUID()})]);
  const openForged=await warrantyPost('serial-claims',openBody,ownerBearer,openKey);assert.equal(openForged.statusCode,409,openForged.body);
  assert.equal((await getOpening(openKey)).json().id,claimId);
  await owner.query("UPDATE idempotency_keys SET response_json=NULL WHERE shop_id=$1 AND action='WARRANTY_LEGACY_OPEN' AND idem_key=$2",[shop,openKey]);
  check('legacy exact warranty OPEN: same-key concurrent replay, immutable original event readback, altered payload and cashier denial, missing or forged cache protection');
  const ordinaryClaimReturn=()=>db.scopedTx(shop,tx=>returnPartialTrackedOrder(tx,actor,warrantyInvoice,{
    scope:'PARTIAL_ITEMS',confirmed:true,reason:'Ordinary refund of unit with pending claim',
    expectedCreditBeforeMinor:0,expectedCreditMinor:5000,refundAmountMinor:5000,method:'MANUAL_BANK',
    items:[{invoiceLineId:warrantyLine,quantity:'1',receivedQuantity:'1',inspected:true,restockable:false,serialNumbers:[oldKey]}]
  }));
  const pendingState=()=>db.scopedTx(shop,tx=>tx.query("SELECT (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$2) state,(SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns,(SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds,(SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$4) stock",[shop,oldUnit.id,warrantyInvoice,serialOld]));
  const beforeClaimReturn=await pendingState();
  await failCode(ordinaryClaimReturn(),'SERIAL_OPEN_WARRANTY_CLAIM');
  await failCode(db.scopedTx(shop,tx=>serialAdapter.applyCanonicalFullReturnedSerials(tx,shop,warrantyInvoice,ownerId,[{invoiceLineId:warrantyLine,quantity:'1',serialNumbers:[oldKey]}])),'SERIAL_OPEN_WARRANTY_CLAIM');
  assert.deepEqual((await pendingState()).rows,beforeClaimReturn.rows);
  const wBody=payload(warrantyInvoice,warrantyLine);
  wBody.intent.replacementProductId=serialOld;wBody.intent.expectedReplacementUnitPriceMinor=5000;
  wBody.intent.originalSerialNumbers=[oldKey];wBody.intent.replacementSerialNumbers=[spareKey];
  wBody.intent.warrantyReplacement={claimId,coveragePolicy:'NEW_SALE_TERMS'};
  wBody.collectedNowMinor='0';delete wBody.collectionMethod;wBody.returnRestockable=false;
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),wBody)).json().code,'G10_WARRANTY_APPROVED_CLAIM_REQUIRED');
  const approveBody={status:'REPLACEMENT_APPROVED',note:'Inspected defect; replacement approved'},approveKey=serialRequestKey();
  const approvePair=await Promise.all([warrantyPost('claims/'+claimId+'/status',approveBody,ownerBearer,approveKey),warrantyPost('claims/'+claimId+'/status',approveBody,ownerBearer,approveKey)]);
  assert.deepEqual(approvePair.map(r=>r.statusCode),[200,200],approvePair.map(r=>r.body).join(' '));
  assert.equal(approvePair.filter(r=>r.json().replayed===false).length,1);
  assert.equal(approvePair[0].json().eventId,approvePair[1].json().eventId);
  const serviceReceipt=await reportApp.inject({method:'GET',url:route+'/warranty/claims/'+claimId+'/receipt',headers:{cookie:'ozzyl_session='+ownerBearer,'idempotency-key':approveKey}});
  assert.equal(serviceReceipt.statusCode,200,serviceReceipt.body);assert.equal(serviceReceipt.json().committed,true);assert.equal(serviceReceipt.json().eventId,approvePair[0].json().eventId);
  const approvedQuote=await exactQuote({...quoteInput(warrantyInvoice,warrantyLine),replacementProductId:serialOld,returnRestockable:false,originalSerialNumbers:[oldKey],replacementSerialNumbers:[spareKey],warrantyReplacement:wBody.intent.warrantyReplacement});
   assert.equal(approvedQuote.statusCode,200,approvedQuote.body);assert.equal(approvedQuote.json().serialSelectionVerified,true);
   const wrongClaimQuote=await exactQuote({...quoteInput(warrantyInvoice,warrantyLine),replacementProductId:serialOld,returnRestockable:false,originalSerialNumbers:[oldKey],replacementSerialNumbers:[spareKey],warrantyReplacement:{claimId:randomUUID(),coveragePolicy:'NEW_SALE_TERMS'}});
   assert.equal(wrongClaimQuote.statusCode,409,wrongClaimQuote.body);assert.equal(wrongClaimQuote.json().code,'G10_WARRANTY_APPROVED_CLAIM_REQUIRED');
   const alteredApproval=await warrantyPost('claims/'+claimId+'/status',{...approveBody,note:'Another approval note'},ownerBearer,approveKey);
  assert.equal(alteredApproval.statusCode,409,alteredApproval.body);
  check('legacy service status: concurrent same-key approval preserves one original event, receipt readback and changed payload denial');
  await failCode(ordinaryClaimReturn(),'SERIAL_OPEN_WARRANTY_CLAIM');
  assert.deepEqual((await pendingState()).rows,beforeClaimReturn.rows);
  check('ordinary legacy partial/full return with open or approved exact claim denied; stock, return and refund state unchanged');
  const fakeClose=await warrantyPost('claims/'+claimId+'/status',{status:'RESOLVED',note:'No actual replacement'});
  assert.equal(fakeClose.statusCode,409,fakeClose.body);assert.equal(fakeClose.json().code,'WARRANTY_REPLACEMENT_POST_REQUIRED');
  const normal=structuredClone(wBody);delete normal.intent.warrantyReplacement;
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),normal)).json().code,'G10_SERIAL_OPEN_WARRANTY_CLAIM');
  const wrongClaim=structuredClone(wBody);wrongClaim.intent.warrantyReplacement.claimId=randomUUID();
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),wrongClaim)).json().code,'G10_WARRANTY_APPROVED_CLAIM_REQUIRED');
  const restock=structuredClone(wBody);restock.returnRestockable=true;
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),restock)).json().code,'G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED');
  assert.equal((await httpPost(cashierBearer,serialRequestKey(),wBody)).statusCode,403);
  const originalTerms=await db.scopedTx(shop,tx=>tx.query("SELECT * FROM electronics_serial_warranties WHERE shop_id=$1 AND unit_id=$2 AND invoice_line_id=$3",[shop,oldUnit.id,warrantyLine]));
  // Failure of the final claim event rolls back the already staged return, stock, invoice and settlement.
  await owner.query("CREATE FUNCTION a06_warranty_resolve_fail() RETURNS trigger LANGUAGE plpgsql AS $wfail$ BEGIN IF NEW.claim_id='"+claimId+"'::uuid AND NEW.status='RESOLVED' THEN RAISE EXCEPTION 'SYNTHETIC_WARRANTY_RESOLVE_FAILURE' USING ERRCODE='23514'; END IF; RETURN NEW; END $wfail$");
  await owner.query("CREATE TRIGGER a06_warranty_resolve_fail BEFORE INSERT ON warranty_claim_events FOR EACH ROW EXECUTE FUNCTION a06_warranty_resolve_fail()");
  await failCode(invoke(wBody,serialRequestKey()),'23514');
  await owner.query("DROP TRIGGER a06_warranty_resolve_fail ON warranty_claim_events");
  await owner.query("DROP FUNCTION a06_warranty_resolve_fail()");
  const stateAfterFailure=await db.scopedTx(shop,tx=>tx.query("SELECT (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) claim_status,(SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$3) old_state,(SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$4) new_state,(SELECT count(*)::int FROM g10_exchange_allocations WHERE shop_id=$1 AND original_invoice_id=$5) allocations",[shop,claimId,oldUnit.id,spareKey,warrantyInvoice]));
  assert.deepEqual(stateAfterFailure.rows[0],{claim_status:'REPLACEMENT_APPROVED',old_state:'DELIVERED',new_state:'AVAILABLE',allocations:0});
  const wKey=serialRequestKey(),wPair=await Promise.all([httpPost(ownerBearer,wKey,wBody),httpPost(ownerBearer,wKey,wBody)]);
  assert.deepEqual(wPair.map(r=>r.statusCode).sort(),[200,201],wPair.map(r=>r.body).join('\n'));
  const wReceipt=wPair.find(r=>r.statusCode===201).json(),wEvidence=wReceipt.serialEvidence.warrantyReplacement;
  assert.equal(wEvidence.claimId,claimId);assert.equal(wEvidence.originalWarrantyId,originalTerms.rows[0].id);assert.equal(wEvidence.coveragePolicy,'NEW_SALE_TERMS');
  assert.equal(wEvidence.replacementWarrantyId,wReceipt.serialEvidence.replacement[0].warrantyId);
  assert.deepEqual(wReceipt.collectionEventIds,[]);assert.deepEqual(wReceipt.refundEventIds,[]);
  const finalState=await db.scopedTx(shop,tx=>tx.query("SELECT (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) claim_status,(SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$3) old_state,(SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$4) new_state,(SELECT count(*)::int FROM warranty_claim_events WHERE shop_id=$1 AND claim_id=$2 AND status='RESOLVED') resolutions",[shop,claimId,oldUnit.id,spareKey]));
  assert.deepEqual(finalState.rows[0],{claim_status:'RESOLVED',old_state:'RETURN_NONSTOCK',new_state:'DELIVERED',resolutions:1});
  assert.deepEqual((await db.scopedTx(shop,tx=>tx.query("SELECT * FROM electronics_serial_warranties WHERE shop_id=$1 AND unit_id=$2 AND invoice_line_id=$3",[shop,oldUnit.id,warrantyLine]))).rows,originalTerms.rows);
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),wBody)).statusCode,409);
  const wRead=await inject(route+'/exchanges/'+warrantyInvoice+'/receipts/'+wKey,ownerBearer);
  assert.equal(wRead.statusCode,200,wRead.body);assert.deepEqual(wRead.json().receipt.serialEvidence.warrantyReplacement,wEvidence);
  check('approved equal-value exact warranty replacement: no physical cash, old nonstock and new delivered serial, explicit new-sale warranty, terminal claim event, immutable original entitlement, duplicate and rollback protection');
  // Carryover from the exact replacement sale: new catalog policy MUST NOT extend the original expiry.
  const cUnit=await db.scopedTx(shop,tx=>tx.query("SELECT id,invoice_line_id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2",[shop,spareKey]));
  const cOpen=await warrantyPost('serial-claims',{serialUnitId:cUnit.rows[0].id,complaint:'Synthetic subsequent defect; original terms retained'});
  assert.equal(cOpen.statusCode,201,cOpen.body);
  const cClaim=cOpen.json().id;
  const cApprove=await warrantyPost('claims/'+cClaim+'/status',{status:'REPLACEMENT_APPROVED',note:'Exact same product replacement approved'});
  assert.equal(cApprove.statusCode,200,cApprove.body);
  const cBody=payload(wReceipt.replacementInvoiceId,cUnit.rows[0].invoice_line_id);
  cBody.intent.replacementProductId=serialOld;cBody.intent.expectedReplacementUnitPriceMinor=5000;
  cBody.intent.originalSerialNumbers=[spareKey];cBody.intent.replacementSerialNumbers=[carryKey];
  cBody.intent.warrantyReplacement={claimId:cClaim,coveragePolicy:'REMAINING_ORIGINAL_TERMS'};
  cBody.collectedNowMinor='0';delete cBody.collectionMethod;cBody.returnRestockable=false;
  const notInstalled=await httpPost(ownerBearer,serialRequestKey(),cBody);
  assert.equal(notInstalled.statusCode,409,notInstalled.body);assert.equal(notInstalled.json().code,'G10_WARRANTY_CARRYOVER_SCHEMA_PENDING');
  await owner.query(sqlRead('../sql/candidates/serial_p0_warranty_carryover_UNNUMBERED.sql'));
  await owner.query("UPDATE electronics_product_profiles SET brand_warranty_months=24,shop_warranty_months=18,brand_terms='Changed brand terms',shop_terms='Changed shop terms' WHERE shop_id=$1 AND product_id=$2",[shop,serialOld]);
  const cOriginal=await db.scopedTx(shop,tx=>tx.query("SELECT * FROM electronics_serial_warranties WHERE shop_id=$1 AND id=$2",[shop,wEvidence.replacementWarrantyId]));
  assert.equal(cOriginal.rows[0].brand_warranty_months,12);assert.equal(cOriginal.rows[0].shop_warranty_months,6);
  // The generic app cannot mint carryover; even the dedicated executor cannot
  // commit an invented link without the actual old return, new delivery and allocation.
  const carryUnit=await db.scopedTx(shop,tx=>tx.query("SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2",[shop,carryKey]));
  const forgedCarry=tx=>tx.query(`INSERT INTO electronics_serial_warranties(shop_id,unit_id,invoice_line_id,brand,model,brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,carryover_from_warranty_id,carryover_claim_id)
     SELECT shop_id,$2,$3,brand,model,brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,id,$5 FROM electronics_serial_warranties WHERE shop_id=$1 AND id=$4`,[shop,carryUnit.rows[0].id,warrantyLine,cOriginal.rows[0].id,cClaim]);
  await failCode(db.scopedTx(shop,forgedCarry),'42501');
  await failCode(scopedG10ExchangeTx(shop,forgedCarry),'23514');
  const cQuote=await db.scopedTx(shop,tx=>readG10ExchangeQuoteTx(tx,actor,{...quoteInput(wReceipt.replacementInvoiceId,cUnit.rows[0].invoice_line_id),replacementProductId:serialOld,returnRestockable:false}),{isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(cQuote.warrantyCarryoverReady,true);
  const cKey=serialRequestKey(),cResult=await httpPost(ownerBearer,cKey,cBody);
  assert.equal(cResult.statusCode,201,cResult.body);
  const cEvidence=cResult.json().serialEvidence.warrantyReplacement;
  assert.equal(cEvidence.coveragePolicy,'REMAINING_ORIGINAL_TERMS');
  assert.equal(cEvidence.originalWarrantyId,cOriginal.rows[0].id);
  const cNew=await db.scopedTx(shop,tx=>tx.query("SELECT * FROM electronics_serial_warranties WHERE shop_id=$1 AND id=$2",[shop,cEvidence.replacementWarrantyId]));
  assert.equal(cNew.rows[0].carryover_from_warranty_id,cOriginal.rows[0].id);assert.equal(cNew.rows[0].carryover_claim_id,cClaim);
  for(const field of ['brand','model','brand_warranty_months','shop_warranty_months','brand_terms','shop_terms','started_at','brand_expires_at','shop_expires_at'])assert.deepEqual(cNew.rows[0][field],cOriginal.rows[0][field],field);
  assert.deepEqual((await db.scopedTx(shop,tx=>tx.query("SELECT * FROM electronics_serial_warranties WHERE shop_id=$1 AND id=$2",[shop,cEvidence.originalWarrantyId]))).rows,cOriginal.rows);
  const cRecovered=await inject(route+'/exchanges/'+wReceipt.replacementInvoiceId+'/receipts/'+cKey,ownerBearer);
  assert.equal(cRecovered.statusCode,200,cRecovered.body);assert.deepEqual(cRecovered.json().receipt.serialEvidence.warrantyReplacement,cEvidence);
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),cBody)).statusCode,409);
  await assert.rejects(db.scopedTx(shop,tx=>tx.query("UPDATE electronics_serial_warranties SET started_at=started_at+interval '1 month' WHERE shop_id=$1 AND id=$2",[shop,cEvidence.replacementWarrantyId])),/SERIAL_WARRANTY/);
  check('exact remaining-original warranty terms: staged schema denial, actual carryover on subsequent replacement, changed catalog terms ignored, immutable original dates, duplicate protection and receipt');
  const carryReceipt=cResult.json(),carryInvoice=carryReceipt.replacementInvoiceId;
  const carryBill=await inject(route+'/bills/'+carryInvoice+'/receipt',ownerBearer);
  assert.equal(carryBill.statusCode,200,carryBill.body);
  const carryPrint=carryBill.json().lines.flatMap(l=>l.originalSerials??[]).find(s=>s.warrantyId===cEvidence.replacementWarrantyId);
  assert.ok(carryPrint);assert.equal(carryPrint.serialNumber,carryKey);assert.equal(carryPrint.carryoverSerialNumber,spareKey);
  assert.equal(carryPrint.carryoverFromWarrantyId,cEvidence.originalWarrantyId);assert.equal(carryPrint.carryoverClaimId,cClaim);
  assert.ok(carryPrint.handedOverOn);assert.ok(carryPrint.deliveredRecordedAt);assert.ok(carryPrint.carryoverInvoiceNumber);
  const {originalSerialPrintLines}=await import('../shared/serial-invoice-print.ts');
  const en=originalSerialPrintLines([carryPrint],'en').join('\n'),bn=originalSerialPrintLines([carryPrint],'bn').join('\n');
  assert.match(en,/Physical handover:/);assert.match(en,/remaining original warranty \(no restart\)/);assert.ok(en.includes(spareKey));assert.match(bn,/মেয়াদ পুনরায় শুরু হয়নি/);
  assert.deepEqual(originalSerialPrintLines([carryPrint],'en',randomUUID()),[]);
  const h=await inject(route+'/warranty/serials/'+carryPrint.unitId+'/history',ownerBearer);
  assert.equal(h.statusCode,200,h.body);assert.equal(h.json().warranties[0].carryoverFromWarrantyId,cEvidence.originalWarrantyId);
  assert.equal((await inject(route+'/warranty/serials/'+carryPrint.unitId+'/history',cashierBearer)).statusCode,403);
  const {verifyHistoricalExchangeSerials}=await import('../src/commerce/exchange-serial-evidence.ts');
  const inspect=raw=>db.scopedTx(shop,tx=>verifyHistoricalExchangeSerials(tx,shop,ownerId,carryReceipt.originalInvoiceId,carryReceipt.originalReturnEventId,carryInvoice,raw));
  await inspect(carryReceipt.serialEvidence);
  const fake=structuredClone(carryReceipt.serialEvidence);fake.replacement[0].deliveryEventId=randomUUID();
  await failCode(inspect(fake),'G10_SERIAL_RECEIPT_ORIGINAL_PROOF_REQUIRED');
  const badPolicy=structuredClone(carryReceipt.serialEvidence);badPolicy.warrantyReplacement.coveragePolicy='NEW_SALE_TERMS';
  await failCode(inspect(badPolicy),'G10_SERIAL_RECEIPT_ORIGINAL_PROOF_REQUIRED');
  check('historical carryover invoice and certificate: actual handover and original effective dates, previous serial/invoice, BN/EN print, owner-only history, original event proof rejects invented ID and wrong policy');
  const raceReturn={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Concurrent normal return against exact claim opening',expectedCreditBeforeMinor:0,expectedCreditMinor:5000,refundAmountMinor:5000,method:'MANUAL_BANK',items:[{invoiceLineId:carryPrint.invoiceLineId??carryReceipt.serialEvidence.replacement[0].invoiceLineId,quantity:'1',receivedQuantity:'1',inspected:true,restockable:false,serialNumbers:[carryKey]}]};
  const [claimRace,returnRace]=await Promise.all([warrantyPost('serial-claims',{serialUnitId:carryPrint.unitId,complaint:'Concurrent synthetic warranty claim'}),reportApp.inject({method:'POST',url:route+'/orders/'+carryInvoice+'/returns',headers:{cookie:'ozzyl_session='+ownerBearer,'x-ozzyl-client':'1','idempotency-key':serialRequestKey()},payload:raceReturn})]);
  assert.equal(Number(claimRace.statusCode===201)+Number(returnRace.statusCode===201),1,claimRace.body+' '+returnRace.body);
  assert.ok([201,404,409].includes(claimRace.statusCode),claimRace.body);
  assert.ok([201,409].includes(returnRace.statusCode),returnRace.body);
  const raceState=(await db.scopedTx(shop,tx=>tx.query("SELECT (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$2) state,(SELECT count(*)::int FROM warranty_claims WHERE shop_id=$1 AND serial_unit_id=$2 AND status='OPEN') open_claims,(SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns",[shop,carryPrint.unitId,carryInvoice]))).rows[0];
  assert.deepEqual(raceState,claimRace.statusCode===201?{state:'DELIVERED',open_claims:1,returns:0}:{state:'RETURN_NONSTOCK',open_claims:0,returns:1});
  check('concurrent real authenticated claim opening versus ordinary return serializes exact historical entitlement; only one commits');
  const upgradeSale=await db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
    customer:{name:'Synthetic substitute warranty customer',phone:'+8801712345678'},
    lines:[{description:'SERIAL ORIGINAL',quantity:'1',unitPriceMinor:5000,productId:serialOld,requiresDelivery:true,serialNumbers:[upgradeOldKey]}],
    handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:5000,method:'MANUAL_BANK',receivedOn:verifiedDay}]
  },stockPort));
  const upgradeInvoice=upgradeSale.order.invoiceId,upgradeLine=upgradeSale.order.lineItems[0].id;
  const upgradeUnit=(await db.scopedTx(shop,tx=>tx.query("SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2",[shop,upgradeOldKey]))).rows[0];
  const upgradeClaimOpen=await warrantyPost('serial-claims',{serialUnitId:upgradeUnit.id,complaint:'Synthetic customer agreed alternative model'});
  assert.equal(upgradeClaimOpen.statusCode,201,upgradeClaimOpen.body);
  const upgradeClaim=upgradeClaimOpen.json().id;
  assert.equal((await warrantyPost('claims/'+upgradeClaim+'/status',{status:'REPLACEMENT_APPROVED',note:'Approved customer agreed alternative model'})).statusCode,200);
  const upgrade=payload(upgradeInvoice,upgradeLine);
  upgrade.intent.replacementProductId=serialNew;upgrade.intent.expectedReplacementUnitPriceMinor=6000;
  upgrade.intent.originalSerialNumbers=[upgradeOldKey];upgrade.intent.replacementSerialNumbers=[upgradeNewKey];
  upgrade.intent.warrantyReplacement={claimId:upgradeClaim,coveragePolicy:'NEW_SALE_TERMS'};
  upgrade.returnRestockable=false;upgrade.collectedNowMinor='1000';upgrade.collectionMethod='MANUAL_BANK';
  const consentAbsent=await httpPost(ownerBearer,serialRequestKey(),upgrade);assert.equal(consentAbsent.statusCode,409,consentAbsent.body);
  upgrade.intent.warrantyReplacement.customerAgreedSubstituteOrUpgrade=true;
  const underpaid=structuredClone(upgrade);underpaid.collectedNowMinor='999';
  const deniedUnderpaid=await httpPost(ownerBearer,serialRequestKey(),underpaid);assert.equal(deniedUnderpaid.statusCode,409,deniedUnderpaid.body);assert.equal(deniedUnderpaid.json().code,'G10_WARRANTY_SUBSTITUTION_FULL_DIFFERENCE_REQUIRED');
  const wrongTerms=structuredClone(upgrade);wrongTerms.intent.warrantyReplacement.coveragePolicy='REMAINING_ORIGINAL_TERMS';
  const deniedTerms=await httpPost(ownerBearer,serialRequestKey(),wrongTerms);assert.equal(deniedTerms.statusCode,409,deniedTerms.body);
  const upgradeKey=serialRequestKey(),upgradeResult=await httpPost(ownerBearer,upgradeKey,upgrade);assert.equal(upgradeResult.statusCode,201,upgradeResult.body);
  const upgradeReceipt=upgradeResult.json();assert.equal(upgradeReceipt.serialEvidence.warrantyReplacement.customerAgreedSubstituteOrUpgrade,true);assert.equal(upgradeReceipt.remainingCollectionMinor,'0');assert.equal(upgradeReceipt.internalCreditAppliedMinor,'5000');assert.equal(upgradeReceipt.collectionEventIds.length,1);assert.equal(upgradeReceipt.refundEventIds.length,0);
  const upgradeProof=(await db.scopedTx(shop,tx=>tx.query("SELECT (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) status,(SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$3) old_state,(SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$4) new_state,(SELECT amount_minor::text FROM invoice_payments WHERE shop_id=$1 AND id=$5 AND method='MANUAL_BANK') collected",[shop,upgradeClaim,upgradeOldKey,upgradeNewKey,upgradeReceipt.collectionEventIds[0]]))).rows[0];
  assert.deepEqual(upgradeProof,{status:'RESOLVED',old_state:'RETURN_NONSTOCK',new_state:'DELIVERED',collected:'1000'});
  const upgradeRead=await inject(route+'/exchanges/'+upgradeInvoice+'/receipts/'+upgradeKey,ownerBearer);assert.equal(upgradeRead.statusCode,200,upgradeRead.body);assert.deepEqual(upgradeRead.json().receipt.serialEvidence,upgradeReceipt.serialEvidence);
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),upgrade)).statusCode,409);
  check('customer-agreed exact warranty substitute/upgrade: different model, actual full additional collection, old nonstock, new warranty terms, consent/underpayment/wrong-policy denial and committed readback');
  const lowerOriginal=upgradeReceipt.replacementInvoiceId,lowerLine=upgradeReceipt.serialEvidence.replacement[0].invoiceLineId;
  const lowerOpen=await warrantyPost('serial-claims',{serialUnitId:upgradeReceipt.serialEvidence.replacement[0].unitId,complaint:'Synthetic customer agreed lower value alternative'});
  assert.equal(lowerOpen.statusCode,201,lowerOpen.body);
  const lowerClaim=lowerOpen.json().id;
  const lowerApproval=await warrantyPost('claims/'+lowerClaim+'/status',{status:'REPLACEMENT_APPROVED',note:'Approved customer chosen lower value substitute'});
  assert.equal(lowerApproval.statusCode,200,lowerApproval.body);
  const lower=payload(lowerOriginal,lowerLine);
  lower.intent.replacementProductId=serialOld;lower.intent.expectedReplacementUnitPriceMinor=5000;
  lower.intent.originalSerialNumbers=[upgradeNewKey];lower.intent.replacementSerialNumbers=[lowerKey];
  lower.intent.warrantyReplacement={claimId:lowerClaim,coveragePolicy:'NEW_SALE_TERMS',customerAgreedSubstituteOrUpgrade:true};
  lower.returnRestockable=false;lower.collectedNowMinor='0';delete lower.collectionMethod;
  lower.recordedManualRefundNowMinor='1000';lower.physicalCashShiftId=cashShift;lower.ownerConfirmedPhysicalCashHandover=true;lower.physicalCashRefundReference='Synthetic witnessed lower value difference';
  const noAgreement=structuredClone(lower);delete noAgreement.intent.warrantyReplacement.customerAgreedSubstituteOrUpgrade;
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),noAgreement)).statusCode,409);
  const wrongAmount=structuredClone(lower);wrongAmount.recordedManualRefundNowMinor='999';
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),wrongAmount)).statusCode,409);
  const noConfirmation=structuredClone(lower);delete noConfirmation.ownerConfirmedPhysicalCashHandover;
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),noConfirmation)).statusCode,422);
  const lowerRequestKey=serialRequestKey(),lowerResult=await httpPost(ownerBearer,lowerRequestKey,lower);
  assert.equal(lowerResult.statusCode,201,lowerResult.body);
  const lowerReceipt=lowerResult.json();assert.equal(lowerReceipt.internalCreditAppliedMinor,'5000');assert.equal(lowerReceipt.physicallyDisbursedCashMinor,'1000');assert.equal(lowerReceipt.remainingRefundDueMinor,'0');assert.equal(lowerReceipt.collectionEventIds.length,0);assert.equal(lowerReceipt.refundEventIds.length,1);assert.ok(lowerReceipt.physicalCashPayoutId);
  const lowerProof=await db.scopedTx(shop,tx=>tx.query(`SELECT a.allocated_minor::text AS applied,l.physically_disbursed_minor::text AS physical,cp.amount_minor::text AS payout,c.status AS claim_status
    FROM g10_exchange_allocations a JOIN g10_exchange_cash_refund_links l ON l.shop_id=a.shop_id AND l.allocation_id=a.id
    JOIN cash_refund_payouts cp ON cp.shop_id=l.shop_id AND cp.id=l.physical_payout_id
    JOIN warranty_claims c ON c.shop_id=a.shop_id AND c.id=$3
    WHERE a.shop_id=$1 AND a.original_invoice_id=$2`,[shop,lowerOriginal,lowerClaim]));
  assert.deepEqual(lowerProof.rows,[{applied:'5000',physical:'1000',payout:'1000',claim_status:'RESOLVED'}]);
  const lowerLookup=await inject(route+'/exchanges/'+lowerOriginal+'/receipts/'+lowerRequestKey,ownerBearer);
  assert.equal(lowerLookup.statusCode,200,lowerLookup.body);assert.deepEqual(lowerLookup.json().receipt.serialEvidence,lowerReceipt.serialEvidence);
  const lowerReplay=await httpPost(ownerBearer,lowerRequestKey,lower);assert.equal(lowerReplay.statusCode,200,lowerReplay.body);assert.equal(lowerReplay.json().physicalCashPayoutId,lowerReceipt.physicalCashPayoutId);
  assert.equal((await httpPost(ownerBearer,serialRequestKey(),lower)).statusCode,409);
  check('legacy lower-value warranty substitute: explicit agreement, exact original serial return and new delivery, full canonical physical cash payout, immutable receipt and duplicate denial');
  // Two independent paid customer invoices, each approved for replacement,
  // must compete for one actual physical serial without duplicate settlement.
  const coveragePolicy=await reportApp.inject({method:'PUT',url:route+'/warranty/policies/'+serialOld,headers:{cookie:'ozzyl_session='+ownerBearer,'x-ozzyl-client':'1'},payload:{durationMonths:12,provider:'SHOP',terms:'Synthetic dual claim warranty'}});
  assert.equal(coveragePolicy.statusCode,200,coveragePolicy.body);
  const racers=[];
  for(const serial of [raceOld1,raceOld2]){
    const sale=await db.scopedTx(shop,tx=>createOrder(tx,shop,ownerId,{
      customer:{name:'Synthetic independent claim customer',phone:'+8801712345678'},
      lines:[{description:'SERIAL ORIGINAL',quantity:'1',unitPriceMinor:5000,productId:serialOld,requiresDelivery:true,serialNumbers:[serial]}],
      handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:5000,method:'MANUAL_BANK',receivedOn:verifiedDay}]
    },stockPort));
    const invoice=sale.order.invoiceId,line=sale.order.lineItems[0].id;
    const coverage=(await db.scopedTx(shop,tx=>tx.query('SELECT id FROM warranty_coverages WHERE shop_id=$1 AND invoice_line_id=$2',[shop,line]))).rows[0];
    assert.ok(coverage?.id);
    const opening={coverageId:coverage.id,serialNumber:serial,complaint:'Synthetic exact warranty replacement'};
    const openingKey=serialRequestKey();
    const missing=await warrantyPost('claims',{coverageId:coverage.id,complaint:opening.complaint});
    assert.equal(missing.statusCode,422,missing.body);
    const opened=await warrantyPost('claims',opening,ownerBearer,openingKey);assert.equal(opened.statusCode,201,opened.body);
    assert.ok(opened.json().serialUnitId);
    const claim=opened.json().id;
    const approve=await warrantyPost('claims/'+claim+'/status',{status:'REPLACEMENT_APPROVED',note:'Approved original serial replacement'});assert.equal(approve.statusCode,200,approve.body);
    const body=payload(invoice,line);
    body.intent.replacementProductId=serialOld;body.intent.expectedReplacementUnitPriceMinor=5000;
    body.intent.originalSerialNumbers=[serial];body.intent.replacementSerialNumbers=[raceNew];
    body.intent.warrantyReplacement={claimId:claim,coveragePolicy:'NEW_SALE_TERMS'};
    body.returnRestockable=false;body.collectedNowMinor='0';delete body.collectionMethod;
    racers.push({serial,invoice,line,claim,body,opening,openingKey,openingEvent:opened.json().eventId,key:serialRequestKey()});
  }
  const competing=await Promise.all(racers.map(r=>httpPost(ownerBearer,r.key,r.body)));
  assert.deepEqual(competing.map(r=>r.statusCode).sort(),[201,409],competing.map(r=>r.body).join(' '));
  const loser=racers[competing.findIndex(r=>r.statusCode===409)],winner=racers[competing.findIndex(r=>r.statusCode===201)];
  const competingFacts=await db.scopedTx(shop,tx=>tx.query(`SELECT c.status,i.status AS invoice_status,u.state,
    (SELECT count(*)::int FROM g10_exchange_allocations a WHERE a.shop_id=c.shop_id AND a.original_invoice_id=i.id) allocations,
    (SELECT count(*)::int FROM refund_records f WHERE f.shop_id=c.shop_id AND f.invoice_id=i.id) refunds
    FROM warranty_claims c JOIN electronics_serial_units u ON u.shop_id=c.shop_id AND u.id=c.serial_unit_id
    JOIN invoice_lines l ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
    WHERE c.shop_id=$1 AND c.id=ANY($2::uuid[]) ORDER BY c.id`,[shop,[winner.claim,loser.claim]]));
  assert.deepEqual(competingFacts.rows.find(r=>r.status==='RESOLVED'),{status:'RESOLVED',invoice_status:'REFUNDED',state:'RETURN_NONSTOCK',allocations:1,refunds:1});
  assert.deepEqual(competingFacts.rows.find(r=>r.status==='REPLACEMENT_APPROVED'),{status:'REPLACEMENT_APPROVED',invoice_status:'POSTED',state:'DELIVERED',allocations:0,refunds:0});
  const replayOpening=await warrantyPost('claims',winner.opening,ownerBearer,winner.openingKey);assert.equal(replayOpening.statusCode,200,replayOpening.body);assert.equal(replayOpening.json().eventId,winner.openingEvent);
  assert.equal((await warrantyPost('claims',winner.opening)).statusCode,409);
  check('independent approved legacy claims compete for one exact replacement: one delivery and one allocation, losing invoice/claim/stock intact; old coverage opening recoverable after replacement');
  process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='0';
  }
  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shop,ownerId]);
  await failCode(invoke(payload(nextId,nextLine),
    'agent06G10'+randomUUID().replace(/-/g,'')),'FORBIDDEN');
  check('revoked owner session cannot execute G10 financial work');
  await failCode(db.scopedTx(shop,tx=>
    readCommittedG10ReceiptTx(tx,actor,original,key)),'FORBIDDEN');
  check('revoked owner cannot read committed exchange receipt');

  console.log(JSON.stringify({kind:'AGENT06_G10_079_COMPLETE',
    result:'PASS',originalProposal:'079',stagedReviewCandidates:['102','103'],
    realCanonicalWriters:true,
    unregistered:true,productionDatabaseMutated:false}));
} catch(error){
  console.error(JSON.stringify({kind:'AGENT06_G10_079_COMPLETE',result:'FAIL',
    message:String(error?.message??error).slice(0,1800),
    code:error?.code??null,position:error?.position??null,
    where:error?.where??null,internalQuery:error?.internalQuery??null,
    productionDatabaseMutated:false}));
  process.exitCode=1;
}finally{
  if(browser)await browser.close().catch(()=>undefined);
  if(reportApp)await reportApp.close().catch(()=>undefined);
  if(exchangePoolCloser)await exchangePoolCloser().catch(()=>undefined);
  if(appPool)await appPool.end().catch(()=>undefined);
  if(owner)await owner.end().catch(()=>undefined);
  if(docker){
    const found=command('docker',['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',container]);
    if(found.status===0&&found.stdout.trim()==='agent06-g10-079'){
      const removed=command('docker',['rm','-f',container]);
      if(removed.status!==0)process.exitCode=1;
    }else{console.error('QA_CONTAINER_MANUAL_CLEANUP_REQUIRED '+container);process.exitCode=1;}
  }
}
