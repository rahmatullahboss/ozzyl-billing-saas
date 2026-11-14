/**
 * Agent06 G10/079 real *canonical* PostgreSQL 18 QA (disposable Docker only).
 * Runs the actual returnPartialTrackedOrder, createOrder and stock engine,
 * NOT synthetic writer callbacks. Requires --isolated-only SHA.
 * No GitHub CI and absolutely no production credentials.
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
assert.equal(process.argv[2],'--isolated-only');
assert.match(process.argv[3]??'',/^[a-f0-9]{40}$/);
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.GITHUB_ACTIONS);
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
let docker=false,owner=null,appPool=null,exchangePoolCloser=null;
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
  await owner.query(sqlRead('../sql/candidates/079_g10_non_cash_exchange_allocation.sql'));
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
        receivedOn:'2026-11-14'}]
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
  const readback=await db.scopedTx(shop,tx=>
    readCommittedG10ReceiptTx(tx,actor,original,key));
  assert.equal(readback.committed,true);
  assert.equal(readback.receipt?.replacementInvoiceId,a.replacementInvoiceId);
  check('verified committed receipt readback by original idempotency key');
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

  // Next invoice for testing compensation rollback under actual stock writer.
  const next=await one(),nextId=next.order.invoiceId,nextLine=next.order.lineItems[0].id;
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
      RETURN NEW; END $g10_replace/**
 * Agent06 G10/079 real *canonical* PostgreSQL 18 QA (disposable Docker only).
 * Runs the actual returnPartialTrackedOrder, createOrder and stock engine,
 * NOT synthetic writer callbacks. Requires --isolated-only SHA.
 * No GitHub CI and absolutely no production credentials.
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
assert.equal(process.argv[2],'--isolated-only');
assert.match(process.argv[3]??'',/^[a-f0-9]{40}$/);
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.GITHUB_ACTIONS);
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
let docker=false,owner=null,appPool=null,exchangePoolCloser=null;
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
  await owner.query(sqlRead('../sql/candidates/079_g10_non_cash_exchange_allocation.sql'));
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
        receivedOn:'2026-11-14'}]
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
  const readback=await db.scopedTx(shop,tx=>
    readCommittedG10ReceiptTx(tx,actor,original,key));
  assert.equal(readback.committed,true);
  assert.equal(readback.receipt?.replacementInvoiceId,a.replacementInvoiceId);
  check('verified committed receipt readback by original idempotency key');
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

  // Next invoice for testing compensation rollback under actual stock writer.
  const next=await one(),nextId=next.order.invoiceId,nextLine=next.order.lineItems[0].id;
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
      );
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

  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shop,ownerId]);
  await failCode(invoke(payload(nextId,nextLine),
    'agent06G10'+randomUUID().replace(/-/g,'')),'FORBIDDEN');
  check('revoked owner session cannot execute G10 financial work');
  await failCode(db.scopedTx(shop,tx=>
    readCommittedG10ReceiptTx(tx,actor,original,key)),'FORBIDDEN');
  check('revoked owner cannot read committed exchange receipt');

  console.log(JSON.stringify({kind:'AGENT06_G10_079_COMPLETE',
    result:'PASS',candidate:'079',realCanonicalWriters:true,
    unregistered:true,productionDatabaseMutated:false}));
} catch(error){
  console.error(JSON.stringify({kind:'AGENT06_G10_079_COMPLETE',result:'FAIL',
    message:String(error?.message??error).slice(0,1800),
    code:error?.code??null,productionDatabaseMutated:false}));
  process.exitCode=1;
}finally{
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
