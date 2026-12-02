import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {ZodError} from 'zod';
import type {OrderStockPort} from '../src/order-delivery-repository.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

/** REAL PostgreSQL in a separate disposable local container, never shared/production DB. */
test('Order credit V1: isolated PostgreSQL 18 migration, payment/stock/delivery/RLS/roles',async t=>{
  const {config}=await import('../src/config.js');
  const port=process.env.ORDER_AGENT01_QA_PORT??'55502';
  for(const field of ['databaseUrl','ownerUrl'] as const){
    const url=new URL(config[field]);
    if(!['127.0.0.1','localhost'].includes(url.hostname)||!/^\d{4,5}$/.test(port))
      throw Error('Order tests MUST use a loopback disposable PostgreSQL');
    url.port=port;
    config[field]=url.toString();
  }
  if(process.env.NODE_ENV==='production')throw Error('NEVER run on production');
  const {migrate}=await import('../src/migrate.js');
  await migrate();
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  const history=await owner.query("SELECT filename,checksum,baselined FROM schema_migrations ORDER BY filename");
  assert.equal(history.rowCount,MIGRATION_FILES.length,'All canonical migrations must be recorded');
  await Promise.all([migrate(),migrate()]); // competing migration processes serialize
  const savedHash=String(history.rows.find(row=>row.filename==='023_order_delivery_credit.sql').checksum);
  try{
    await owner.query("UPDATE schema_migrations SET checksum=$1 WHERE filename='023_order_delivery_credit.sql'",
      ['0'.repeat(64)]);
    await assert.rejects(()=>migrate(),/Previously recorded SQL was modified/);
  }finally{
    await owner.query("UPDATE schema_migrations SET checksum=$1 WHERE filename='023_order_delivery_credit.sql'",
      [savedHash]);
  }
  await migrate(); // failed checksum never leaves partial schema/ledger mutations
  const sql=await readFile(new URL('../sql/023_order_delivery_credit.sql',import.meta.url),'utf8');
  await owner.query(sql);
  await owner.query(sql); // additive migration re-run is safe
  const {pool,scopedTx}=await import('../src/db.js');
  const {HttpError}=await import('../src/app.js');
  const {registerOrderDeliveryRoutes}=await import('../src/order-delivery-routes.js');
  const {actorFromRequest,shopActor,activeSubscription,sessionTokenHash}=await import('../src/auth.js');
  const {StockError}=await import('../src/stock.js');
  const shops:string[]=[],users:string[]=[],tokens:string[]=[];
  // When the A00 full-suite harness owns an entire disposable database, its
  // DROP DATABASE (FORCE) is the only safe teardown for immutable COGS history.
  // Never punch holes in stock/COGS foreign keys just to DELETE audited rows.
  const cp88Disposable=process.env.CP88_ISOLATED_PG18==='1'&&
    process.env.NODE_ENV==='test'&&
    new URL(config.ownerUrl).hostname==='127.0.0.1'&&
    new URL(config.ownerUrl).pathname==='/ozzyl_billing_cp88'&&
    new URL(config.ownerUrl).port===port&&
    port!=='55492';
  const auth063Disposable=process.env.AUTH063_FULL_REGRESSION==='YES'&&
    process.env.CONSENT063_LOCAL_ONLY==='YES'&&
    process.env.NODE_ENV==='test'&&
    new URL(config.ownerUrl).hostname==='127.0.0.1'&&
    new URL(config.ownerUrl).port===port&&
    new URL(config.ownerUrl).pathname==='/ozzyl_billing'&&
    port!=='55492';
  const a00Disposable=(process.env.OZZYL_INTEGRATION_QA==='1'&&
    /^\/ozzyl_r08_qa_[0-9a-f]{16}$/.test(new URL(config.ownerUrl).pathname)&&
    port==='55492')||cp88Disposable||auth063Disposable;
  const tag=randomUUID().replaceAll('-','').slice(0,16);
  const app=Fastify();
  await app.register(cookie);
  app.setErrorHandler((e,req,reply)=>{
    if(e instanceof ZodError)return reply.code(422).send({code:'VALIDATION_ERROR'});
    if(e instanceof HttpError||e instanceof StockError)return reply.code(e.statusCode).send({code:e.code});
    if(e && typeof e==='object'&&'statusCode' in e && typeof e.statusCode==='number' && e.statusCode<500)
      return reply.code(e.statusCode).send({code:'INVALID_REQUEST'});
    req.log.error(e);
    return reply.code(500).send({code:'INTERNAL_ERROR',message:String(e)});
  });

  // Exercise Agent 02's REAL stock engine on native PostgreSQL (never a mock writer).
  // In the isolated branch use Agent 02's read-only sibling source; in integration
  // the same imports resolve to the merged local implementation.
  const localEngine=new URL('../src/order-stock-engine.ts',import.meta.url);
  const agent02Engine=new URL('../../ozzyl-billing-order-stock/src/order-stock-engine.ts',import.meta.url);
  const engineUrl=existsSync(fileURLToPath(localEngine))?localEngine:agent02Engine;
  if(!existsSync(fileURLToPath(engineUrl)))throw Error('Agent 02 stock engine missing for real DB test');
  const engine=await import(engineUrl.href) as OrderStockPort & {
    applyReservationAwareImmediateSale:(tx:import('pg').PoolClient,shop:string,actor:string,lines:Array<{productId:string;description:string;quantity:string;invoiceLineId:string}>)=>Promise<void>;
    assertPhysicalStockAdjustmentAllowed:(tx:import('pg').PoolClient,shop:string,product:string,nextPieces:number)=>Promise<unknown>;
  };
  const stock:OrderStockPort={
    reserveTrackedOrderStock:engine.reserveTrackedOrderStock,
    handoverTrackedOrderStock:engine.handoverTrackedOrderStock,
    releaseUnpaidUndeliveredOrderStock:engine.releaseUnpaidUndeliveredOrderStock
  };
  registerOrderDeliveryRoutes(app,{
    requireShop:async(req,shopId,ownerOnly=false)=>{
      const session=await actorFromRequest(req);
      if(!session)throw new HttpError(401,'NOT_AUTHENTICATED','Login');
      const actor=await shopActor(req,shopId);
      if(!actor||(ownerOnly&&actor.role!=='OWNER'))throw new HttpError(403,'FORBIDDEN','No access');
      return actor;
    },
    requireActive:actor=>{if(!activeSubscription(actor))throw new HttpError(403,'SUBSCRIPTION_EXPIRED','Expired');},
    stock
  });
  await app.ready();
  t.after(async()=>{
    await app.close();
    if(shops.length&&!a00Disposable){
      // Synthetic tenants ONLY, in the isolated QA container.
      for(const table of ['stock_movements','invoice_handover_lines','invoice_handovers','invoice_payments',
        'invoice_lines','invoices','invoice_sequences','catalog_products','audit_events','idempotency_keys','shop_tax_policies','customers']){
        await owner.query('DELETE FROM '+table+' WHERE shop_id=ANY($1::uuid[])',[shops]);
      }
      await owner.query('DELETE FROM memberships WHERE shop_id=ANY($1::uuid[])',[shops]);
      await owner.query('DELETE FROM shops WHERE id=ANY($1::uuid[])',[shops]);
    }
    if(!a00Disposable){
      if(tokens.length)await owner.query('DELETE FROM sessions WHERE token_hash=ANY($1::text[])',[tokens]);
      if(users.length)await owner.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users]);
    }
    await owner.end();
    await pool.end();
  });
  async function makeUser(name:string){
    const id=randomUUID();users.push(id);
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
      [id,'credit-'+tag+'-'+name+'@example.invalid',name]);
    const session=randomUUID()+randomUUID(),hash=sessionTokenHash(session);tokens.push(hash);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash,id]);
    return {id,cookie:'ozzyl_session='+session};
  }
  async function makeShop(name:string,user:string){
    const id=randomUUID();shops.push(id);
    await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '10 days')",
      [id,'order-'+tag+'-'+name,name,user]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,user]);
    return id;
  }
  const A=await makeUser('OwnerA'),B=await makeUser('OwnerB'),C=await makeUser('Cashier');
  const shopA=await makeShop('a',A.id),shopB=await makeShop('b',B.id);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shopA,C.id]);
  async function createProduct(shop:string,name:string,stockPieces=5){
    const r=await owner.query("INSERT INTO catalog_products(shop_id,name,unit_price_minor,track_stock,stock_on_hand) VALUES($1,$2,200000,true,$3) RETURNING id",[shop,name,stockPieces]);
    return r.rows[0].id as string;
  }
  const prod=await createProduct(shopA,'Tracked Rice',5),foreign=await createProduct(shopB,'Other Rice',5);
  const root=(shop:string)=>'/api/shops/'+shop;
  const newKey=()=>randomUUID().replaceAll('-','')+randomUUID().slice(0,10);
  const request=(method:'GET'|'POST',url:string,user=A,payload?:unknown,key?:string)=>app.inject({
    method,url,headers:{cookie:user.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
    payload:payload as object|undefined
  });
  const base={customer:{name:'Customer One',phone:'01712345678'},
    lines:[{description:'Tracked Rice',quantity:'5',unitPriceMinor:200000,productId:prod,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER' as const,expectedDeliveryOn:'2026-11-16',
    initialPayments:[{amountMinor:300000,method:'CASH',receivedOn:'2026-11-06'}]};
  const createdKey=newKey(),created=await request('POST',root(shopA)+'/orders',C,base,createdKey);
  assert.equal(created.statusCode,201,created.body);
  const order=created.json().order,id=order.invoiceId,lineId=order.lineItems[0].id;
  assert.equal(order.invoiceNumber,'000001');
  assert.equal(order.paymentStatus,'PARTIAL');assert.equal(order.deliveryStatus,'NOT_DELIVERED');
  assert.equal(order.receivedMinor,300000);assert.equal(order.dueMinor,700000);
  assert.equal(order.lineItems[0].reservedPieces,5);
  assert.equal(order.customerPhone,'+8801712345678');
  assert.equal((await request('GET',root(shopA)+'/orders/'+id,C)).statusCode,200);
  const repeated=await request('POST',root(shopA)+'/orders',C,base,createdKey);
  assert.equal(repeated.statusCode,200);assert.equal(repeated.json().replayed,true);
  assert.equal(repeated.json().order.invoiceId,id);
  assert.equal((await request('POST',root(shopA)+'/orders',C,{...base,expectedDeliveryOn:'2026-11-20'},createdKey)).statusCode,409);
  const counts=async()=> (await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopA,prod])).rows[0];
  assert.deepEqual([Number((await counts()).stock_on_hand),Number((await counts()).reserved_pieces)],[5,5]);
  assert.equal((await request('POST',root(shopA)+'/orders',C,{...base,initialPayments:[]},newKey())).statusCode,409);
  assert.equal((await request('GET',root(shopA)+'/orders',C)).statusCode,403);
  assert.equal((await request('POST',root(shopA)+'/orders/'+id+'/payments',C,
    {amountMinor:100,method:'CASH',receivedOn:'2026-11-07'},newKey())).statusCode,403);
  assert.equal((await request('GET',root(shopB)+'/orders/'+id,B)).statusCode,404);
  assert.equal((await request('GET',root(shopA)+'/orders/'+id,B)).statusCode,403);
  const foreignProd=await request('POST',root(shopA)+'/orders',C,{...base,
    lines:[{description:'Other Rice',quantity:'1',unitPriceMinor:200000,productId:foreign,requiresDelivery:true}]},newKey());
  assert.equal(foreignProd.statusCode,422,foreignProd.body);

  // Advanced checkout must use the same immutable invoice-level discount as
  // regular POS; later money collection and the receipt reconcile to NET total.
  const reduced={...base,lines:[{description:'Discounted service',quantity:'1',unitPriceMinor:500000,requiresDelivery:false}],
    handoverMethod:'TAKE_NOW' as const,expectedDeliveryOn:undefined,
    discount:{mode:'FIXED' as const,amountMinor:50000},
    initialPayments:[{amountMinor:100000,method:'CASH' as const,receivedOn:'2026-11-06'}]};
  const discounted=await request('POST',root(shopB)+'/orders',B,reduced,newKey());
  assert.equal(discounted.statusCode,201,discounted.body);
  assert.equal(discounted.json().order.totalMinor,450000);
  assert.equal(discounted.json().order.discountMinor,50000);
  assert.equal(discounted.json().order.dueMinor,350000);
  const savedDiscount=await owner.query('SELECT discount_mode,discount_minor,total_minor,paid_minor FROM invoices WHERE shop_id=$1 AND id=$2',
    [shopB,discounted.json().order.invoiceId]);
  assert.deepEqual([savedDiscount.rows[0].discount_mode,Number(savedDiscount.rows[0].discount_minor),
    Number(savedDiscount.rows[0].total_minor),Number(savedDiscount.rows[0].paid_minor)],
    ['FIXED',50000,450000,100000]);
  const overDiscount=await request('POST',root(shopB)+'/orders',B,
    {...reduced,discount:{mode:'FIXED',amountMinor:500001}},newKey());
  assert.equal(overDiscount.statusCode,422,overDiscount.body);
  const percentage=await request('POST',root(shopB)+'/orders',B,
    {...reduced,discount:{mode:'PERCENT',rateBps:1250},
      initialPayments:[{amountMinor:437500,method:'CASH',receivedOn:'2026-11-06'}]},newKey());
  assert.equal(percentage.statusCode,201,percentage.body);
  assert.deepEqual([percentage.json().order.totalMinor,percentage.json().order.discountMinor,
    percentage.json().order.discountRateBps],[437500,62500,1250]);

  const pay={amountMinor:200000,method:'MANUAL_BANK',receivedOn:'2026-11-07',reference:'BANK-QA'};
  const pay1Key=newKey(),pay1=await request('POST',root(shopA)+'/orders/'+id+'/payments',A,pay,pay1Key);
  assert.equal(pay1.statusCode,200,pay1.body);assert.equal(pay1.json().order.dueMinor,500000);
  assert.match(pay1.json().newPaymentId,/^[0-9a-f-]{36}$/i);
  const replayPay=await request('POST',root(shopA)+'/orders/'+id+'/payments',A,pay,pay1Key);
  assert.equal(replayPay.json().replayed,true);
  assert.equal(replayPay.json().newPaymentId,pay1.json().newPaymentId);
  const [payFinalA,payFinalB]=await Promise.all([
    request('POST',root(shopA)+'/orders/'+id+'/payments',A,{...pay,amountMinor:500000},newKey()),
    request('POST',root(shopA)+'/orders/'+id+'/payments',A,{...pay,amountMinor:500000},newKey())
  ]);
  assert.deepEqual([payFinalA.statusCode,payFinalB.statusCode].sort(),[200,409]);
  const afterPay=(await request('GET',root(shopA)+'/orders/'+id,A)).json();
  assert.equal(afterPay.order.paymentStatus,'PAID');assert.equal(afterPay.order.deliveryStatus,'NOT_DELIVERED');
  assert.equal(afterPay.payments.length,3);
  assert.equal((await request('POST',root(shopA)+'/orders/'+id+'/payments',A,
    {amountMinor:1,method:'CASH',receivedOn:'2026-11-09'},newKey())).statusCode,409);
  const hand={items:[{invoiceLineId:lineId,quantity:'2'}],handedOverOn:'2026-11-16',recipientName:'Receiver'};
  const handKey=newKey(),hand1=await request('POST',root(shopA)+'/orders/'+id+'/handovers',A,hand,handKey);
  assert.equal(hand1.statusCode,200,hand1.body);
  assert.match(hand1.json().newHandoverId,/^[0-9a-f-]{36}$/i);
  assert.equal(hand1.json().order.deliveryStatus,'PARTIAL');
  assert.equal(hand1.json().order.lineItems[0].reservedPieces,3);
  const replayHand=await request('POST',root(shopA)+'/orders/'+id+'/handovers',A,hand,handKey);
  assert.equal(replayHand.json().replayed,true);
  assert.equal(replayHand.json().newHandoverId,hand1.json().newHandoverId);
  assert.deepEqual([Number((await counts()).stock_on_hand),Number((await counts()).reserved_pieces)],[3,3]);
  const over=await request('POST',root(shopA)+'/orders/'+id+'/handovers',A,{...hand,items:[{invoiceLineId:lineId,quantity:'4'}]},newKey());
  assert.equal(over.statusCode,409);
  const hand2=await request('POST',root(shopA)+'/orders/'+id+'/handovers',A,
    {...hand,items:[{invoiceLineId:lineId,quantity:'3'}]},newKey());
  assert.equal(hand2.statusCode,200,hand2.body);
  assert.equal(hand2.json().order.deliveryStatus,'DELIVERED');
  assert.deepEqual([Number((await counts()).stock_on_hand),Number((await counts()).reserved_pieces)],[0,0]);
  const saleRows=await owner.query(
    "SELECT m.handover_line_id,m.before_pieces,m.after_pieces,h.handover_id FROM stock_movements m JOIN invoice_handover_lines h ON h.shop_id=m.shop_id AND h.id=m.handover_line_id WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='SALE' ORDER BY m.before_pieces DESC",
    [shopA,lineId]);
  assert.equal(saleRows.rowCount,2);
  assert.notEqual(saleRows.rows[0].handover_line_id,saleRows.rows[1].handover_line_id);
  assert.notEqual(saleRows.rows[0].handover_id,saleRows.rows[1].handover_id);
  assert.deepEqual(saleRows.rows.map((r:any)=>[Number(r.before_pieces),Number(r.after_pieces)]),[[5,3],[3,0]]);
  // The same handover line can never produce a second physical SALE.
  await assert.rejects(owner.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,handover_line_id) SELECT shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,handover_line_id FROM stock_movements WHERE shop_id=$1 AND handover_line_id=$2",
    [shopA,saleRows.rows[0].handover_line_id]),(e:any)=>e.code==='23505');
  const handoverLines=await owner.query('SELECT id,invoice_id,invoice_line_id FROM invoice_handover_lines WHERE shop_id=$1 AND invoice_line_id=$2',[shopA,lineId]);
  assert.equal(handoverLines.rowCount,2);
  assert.ok(handoverLines.rows.every((r:any)=>r.invoice_id===id));
  assert.equal((await request('POST',root(shopA)+'/orders/'+id+'/cancel',A,{reason:'Paid order cannot cancel'},newKey())).statusCode,409);

  const prod2=await createProduct(shopA,'Product Two',3);
  const unpaid={customer:{name:'=HACK',phone:'01722222222'},
    lines:[{description:'Product Two',quantity:'2',unitPriceMinor:100000,productId:prod2,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER' as const,expectedDeliveryOn:'2026-11-16',initialPayments:[]};
  const canceled=await request('POST',root(shopA)+'/orders',C,unpaid,newKey());
  assert.equal(canceled.statusCode,201,canceled.body);
  const cancelId=canceled.json().order.invoiceId;
  await assert.rejects(owner.query("UPDATE invoices SET status='VOIDED' WHERE shop_id=$1 AND id=$2",[shopA,cancelId]),(e:any)=>e.code==='23514');
  assert.equal((await request('POST',root(shopA)+'/orders/'+cancelId+'/ready',A,{},newKey())).json().order.deliveryStage,'READY');
  const cancel=await request('POST',root(shopA)+'/orders/'+cancelId+'/cancel',A,{reason:'Customer changed mind'},newKey());
  assert.equal(cancel.statusCode,200,cancel.body);assert.equal(cancel.json().order.deliveryStage,'CANCELLED');
  assert.equal(cancel.json().order.dueMinor,0,'voided no-payment memo has no collectible due');
  assert.equal(cancel.json().order.totalMinor,200000,'original historical total remains auditable');
  const orderHistory=await request('GET',root(shopA)+'/orders',A);
  assert.equal(orderHistory.statusCode,200,orderHistory.body);
  assert.ok(orderHistory.json().items.some((x:{invoiceId:string})=>x.invoiceId===cancelId));
  const dues=await request('GET',root(shopA)+'/orders?paymentStatus=UNPAID',A);
  assert.equal(dues.statusCode,200,dues.body);
  assert.ok(!dues.json().items.some((x:{invoiceId:string})=>x.invoiceId===cancelId));
  const waiting=await request('GET',root(shopA)+'/orders?deliveryStatus=NOT_DELIVERED',A);
  assert.equal(waiting.statusCode,200,waiting.body);
  assert.ok(!waiting.json().items.some((x:{invoiceId:string})=>x.invoiceId===cancelId));
  const reserveAfter=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE id=$1',[prod2]);
  assert.deepEqual([Number(reserveAfter.rows[0].stock_on_hand),Number(reserveAfter.rows[0].reserved_pieces)],[3,0]);
  const instant=await request('POST',root(shopA)+'/orders',C,{
    ...unpaid,handoverMethod:'TAKE_NOW',expectedDeliveryOn:null,
    customer:{name:'Instant',phone:'01733333333'}
  },newKey());
  assert.equal(instant.statusCode,201,instant.body);
  assert.equal(instant.json().order.deliveryStatus,'DELIVERED');
  assert.equal(instant.json().order.paymentStatus,'UNPAID');
  assert.equal((await request('POST',root(shopA)+'/orders/'+instant.json().order.invoiceId+'/cancel',A,
    {reason:'Delivered goods cannot cancel'},newKey())).statusCode,409);
  // Invoice issue date is from the real DB clock; fixed November 6 assumptions
  // fail when tests run after Bangladesh midnight. Payment events stay fixed
  // so this still validates separate issue and collection dates.
  const issuedAt=(await owner.query('SELECT created_at FROM invoices WHERE shop_id=$1 AND id=$2',
    [shopA,id])).rows[0].created_at as Date;
  const issueDate=new Date(issuedAt.getTime()+6*3600_000).toISOString().slice(0,10);
  const report=await request('GET',root(shopA)+'/order-tracking/report?from='+issueDate+'&to='+issueDate,A);
  assert.equal(report.statusCode,200,report.body);
  assert.equal(report.json().invoicedMinor,1200000);
  const reportNov6=await request('GET',root(shopA)+'/order-tracking/report?from=2026-11-06&to=2026-11-06',A);
  assert.equal(reportNov6.statusCode,200,reportNov6.body);
  assert.equal(reportNov6.json().receivedMinor,300000);
  const reportNov7=await request('GET',root(shopA)+'/order-tracking/report?from=2026-11-07&to=2026-11-07',A);
  assert.equal(reportNov7.statusCode,200,reportNov7.body);
  assert.equal(reportNov7.json().receivedMinor,700000);
  const exportCsv=await request('GET',root(shopA)+'/order-tracking/export.csv',A);
  assert.equal(exportCsv.statusCode,200);assert.ok(exportCsv.body.includes("'=HACK"));
  assert.equal((await request('GET',root(shopA)+'/order-tracking/export.csv',C)).statusCode,403);
  const sqlIsolation=await pool.query('SELECT id FROM invoice_handovers WHERE shop_id=$1',[shopA]);
  assert.equal(sqlIsolation.rowCount,0);
  const rls=await owner.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1::text[])",[
    ['invoice_handovers','invoice_handover_lines']]);
  assert.ok(rls.rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
  const noMutation=await pool.query("SELECT has_table_privilege('ozzyl_app','invoice_handovers','DELETE') AS d,has_table_privilege('ozzyl_app','invoice_payments','UPDATE') AS u");
  assert.equal(noMutation.rows[0].d,false);assert.equal(noMutation.rows[0].u,false);
  const legacy=await owner.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,99,$2,100,100) RETURNING id",[shopA,A.id]);
  const legacyRow=await owner.query('SELECT total_minor,paid_minor,tracked_order,delivery_stage FROM invoices WHERE id=$1',[legacy.rows[0].id]);
  assert.equal(Number(legacyRow.rows[0].paid_minor),100);
  assert.equal(legacyRow.rows[0].tracked_order,false);
  assert.equal(legacyRow.rows[0].delivery_stage,'FULFILLED');

  // Distinct payment deadline: an explicitly recorded payment due date affects
  // overdue receivables; a scheduled delivery date NEVER does.
  const dueOnly=await request('POST',root(shopA)+'/orders',C,{
    customer:{name:'Explicit due customer',phone:'01744444444'},
    lines:[{description:'Consultancy',quantity:'1',unitPriceMinor:12345,requiresDelivery:false}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-16',
    paymentDueOn:'2026-11-01',initialPayments:[]
  },newKey());
  assert.equal(dueOnly.statusCode,201,dueOnly.body);
  assert.equal(dueOnly.json().order.deliveryStatus,'NOT_REQUIRED');
  const deliveryOnly=await request('POST',root(shopA)+'/orders',C,{
    customer:{name:'Delivery date only',phone:'01755555555'},
    lines:[{description:'Untracked pickup',quantity:'1',unitPriceMinor:5678,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-01',
    initialPayments:[]
  },newKey());
  assert.equal(deliveryOnly.statusCode,201,deliveryOnly.body);
  const separated=await request('GET',root(shopA)+'/order-tracking/report?from='+issueDate+'&to='+issueDate,A);
  assert.equal(separated.statusCode,200,separated.body);
  assert.equal(separated.json().overdueOutstandingMinor,12345);
  assert.ok(separated.json().overdueDeliveryCount>=1);

  // Last piece: two concurrent PostgreSQL transactions may reserve only once.
  const contest=await createProduct(shopA,'Last Piece',1);
  const contestBody={customer:{name:'Contest',phone:'01766666666'},
    lines:[{description:'Last Piece',quantity:'1',unitPriceMinor:200000,productId:contest,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-16',initialPayments:[]};
  const [contestA,contestB]=await Promise.all([
    request('POST',root(shopA)+'/orders',C,contestBody,newKey()),
    request('POST',root(shopA)+'/orders',C,contestBody,newKey())
  ]);
  assert.deepEqual([contestA.statusCode,contestB.statusCode].sort(),[201,409]);
  const contestCount=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE id=$1',[contest]);
  assert.deepEqual([Number(contestCount.rows[0].stock_on_hand),Number(contestCount.rows[0].reserved_pieces)],[1,1]);
  await assert.rejects(scopedTx(shopA,tx=>engine.assertPhysicalStockAdjustmentAllowed(tx,shopA,contest,0)),
    (e:any)=>e.code==='STOCK_RESERVED');
  await assert.rejects(scopedTx(shopA,tx=>engine.applyReservationAwareImmediateSale(
    tx,shopA,A.id,[{productId:contest,description:'Last Piece',quantity:'1',invoiceLineId:lineId}])),
    (e:any)=>e.code==='INSUFFICIENT_STOCK');

  // Truly concurrent reserve vs legacy immediate sale, over independent pool clients.
  const raceProduct=await createProduct(shopA,'Race Product',1);
  const raceBody={customer:{name:'Race',phone:'01777777777'},
    lines:[{description:'Race Product',quantity:'1',unitPriceMinor:200000,productId:raceProduct,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-16',initialPayments:[]};
  const legacySale=async()=>scopedTx(shopA,async tx=>{
    const inv=await tx.query('INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,400,$2,200000,200000) RETURNING id',[shopA,A.id]);
    const line=await tx.query('INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,1,$3,1,200000,200000,$4) RETURNING id',
      [shopA,inv.rows[0].id,'Race Product',raceProduct]);
    await engine.applyReservationAwareImmediateSale(tx,shopA,A.id,[{
      invoiceLineId:line.rows[0].id,productId:raceProduct,description:'Race Product',quantity:'1'
    }]);
  });
  const [trackedRace,legacyRace]=await Promise.allSettled([
    request('POST',root(shopA)+'/orders',C,raceBody,newKey()),legacySale()
  ]);
  const trackedWon=trackedRace.status==='fulfilled'&&trackedRace.value.statusCode===201;
  const legacyWon=legacyRace.status==='fulfilled';
  assert.equal(Number(trackedWon)+Number(legacyWon),1,
    'Only the reservation or the legacy immediate sale can take the last unit');
  const raceCount=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE id=$1',[raceProduct]);
  assert.deepEqual([Number(raceCount.rows[0].stock_on_hand),Number(raceCount.rows[0].reserved_pieces)],
    trackedWon?[1,1]:[0,0]);

  // Legacy fully-paid checkout + stock reversal remain compatible with the
  // conditional SALE/VOID unique index; historic movement IDs are never rewritten.
  const legacyProduct=await createProduct(shopA,'Legacy Unique',2);
  const legacyPosted=await scopedTx(shopA,async tx=>{
    const inv=await tx.query('INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,401,$2,100000,100000) RETURNING id',[shopA,A.id]);
    const line=await tx.query('INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,1,$3,1,100000,100000,$4) RETURNING id',
      [shopA,inv.rows[0].id,'Legacy Unique',legacyProduct]);
    await engine.applyReservationAwareImmediateSale(tx,shopA,A.id,[{
      invoiceLineId:line.rows[0].id,productId:legacyProduct,description:'Legacy Unique',quantity:'1'
    }]);
    return {invoiceId:inv.rows[0].id,lineId:line.rows[0].id};
  });
  const legacySaleMovement=await owner.query("SELECT id,handover_line_id FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$2 AND kind='SALE'",
    [shopA,legacyPosted.lineId]);
  assert.equal(legacySaleMovement.rowCount,1);
  assert.equal(legacySaleMovement.rows[0].handover_line_id,null);
  await assert.rejects(owner.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) SELECT shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id FROM stock_movements WHERE id=$1",
    [legacySaleMovement.rows[0].id]),(e:any)=>e.code==='23505');
  const {reverseInvoiceStock}=await import('../src/stock.js');
  await scopedTx(shopA,async tx=>{
    await tx.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopA,legacyPosted.invoiceId]);
    await reverseInvoiceStock(tx,shopA,A.id,legacyPosted.invoiceId);
    await tx.query("UPDATE invoices SET status='VOIDED',voided_at=now(),voided_by=$3,void_reason='Legacy QA void' WHERE shop_id=$1 AND id=$2",
      [shopA,legacyPosted.invoiceId,A.id]);
  });
  const legacyMovements=await owner.query(
    'SELECT kind,handover_line_id FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$2 ORDER BY kind',[shopA,legacyPosted.lineId]);
  assert.deepEqual(legacyMovements.rows.map((x:any)=>[x.kind,x.handover_line_id]),[['SALE',null],['VOID',null]]);
  const legacyStock=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE id=$1',[legacyProduct]);
  assert.deepEqual([Number(legacyStock.rows[0].stock_on_hand),Number(legacyStock.rows[0].reserved_pieces)],[2,0]);

  // A movement must match its tenant, handover line, invoice line and product.
  await assert.rejects(owner.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,handover_line_id) VALUES($1,$2,$3,'SALE',-1,1,0,'Wrong product probe',$4,$5)",
    [shopA,prod2,A.id,lineId,saleRows.rows[0].handover_line_id]),(e:any)=>e.code==='23514');
  await assert.rejects(owner.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,handover_line_id) VALUES($1,$2,$3,'SALE',-1,1,0,'Cross shop probe',$4,$5)",
    [shopB,foreign,B.id,lineId,saleRows.rows[0].handover_line_id]),(e:any)=>['23503','23514'].includes(e.code));

  // Master Agent 00: exercise the ACTUAL Fastify buildApp integration, not just
  // the Agent 01 isolated route module. Verify all existing POS write paths.
  const {buildApp}=await import('../src/app.js');
  const liveApp=await buildApp();
  await liveApp.ready();
  try{
    const live=(method:'GET'|'POST'|'PATCH',url:string,user=A,payload?:unknown,key?:string)=>
      liveApp.inject({method,url,headers:{cookie:user.cookie,'x-ozzyl-client':'1',
        ...(key?{'idempotency-key':key}:{})},payload:payload as object|undefined});
    const products=await live('GET',root(shopA)+'/products');
    assert.equal(products.statusCode,200,products.body);
    const lockedProduct=products.json().products.find((p:{id:string})=>p.id===contest);
    assert.deepEqual([lockedProduct.stockOnHand,lockedProduct.reservedPieces,lockedProduct.availablePieces],[1,1,0]);
    const scanner=(await owner.query('SELECT barcode_code FROM catalog_products WHERE id=$1',[contest])).rows[0].barcode_code;
    const scanned=await live('GET',root(shopA)+'/products/scan/'+scanner);
    assert.equal(scanned.statusCode,200,scanned.body);
    assert.deepEqual([scanned.json().product.stockOnHand,scanned.json().product.availablePieces],[1,0]);

    const immediate=await live('POST',root(shopA)+'/bills',C,{
      customer:{name:'Immediate QA',phone:'01788888888'},lines:[{description:'Last Piece',quantity:'1',unitPriceMinor:200000,productId:contest}],
      payments:[{method:'CASH',amountMinor:200000}]
    },newKey());
    assert.equal(immediate.statusCode,409,immediate.body);
    assert.equal(immediate.json().code,'INSUFFICIENT_STOCK');
    const adjust=await live('POST',root(shopA)+'/products/'+contest+'/stock',A,{
      kind:'OUT',quantity:1,reason:'master reservation safety test'
    },newKey());
    assert.equal(adjust.statusCode,409,adjust.body);
    assert.equal(adjust.json().code,'STOCK_RESERVED');
    const toggle=await live('PATCH',root(shopA)+'/products/'+contest,A,{
      name:'Last Piece',sku:'',unitPriceMinor:200000,active:true,trackStock:false
    });
    assert.equal(toggle.statusCode,409,toggle.body);
    assert.equal(toggle.json().code,'PENDING_ORDER_STOCK_TRACKING');
    const voidTracked=await live('POST',root(shopA)+'/bills/'+id+'/void',A,{
      reason:'Wrong historical void route'
    });
    assert.equal(voidTracked.statusCode,409,voidTracked.body);
    assert.equal(voidTracked.json().code,'TRACKED_ORDER_CANCELLATION_REQUIRED');
    const fullOrderList=await live('GET',root(shopA)+'/orders',A);
    assert.equal(fullOrderList.statusCode,200,fullOrderList.body);
    assert.equal((await live('GET',root(shopA)+'/orders',C)).statusCode,403);
    // Legacy sales reports retain issue-day sales, but payment mix follows
    // ACTUAL money receipt date even when the original invoice was issued earlier.
    const nov6Sales=await live('GET',root(shopA)+'/reports?from=2026-11-06&to=2026-11-06',A);
    const nov7Sales=await live('GET',root(shopA)+'/reports?from=2026-11-07&to=2026-11-07',A);
    assert.equal(nov6Sales.statusCode,200,nov6Sales.body);
    assert.equal(nov7Sales.statusCode,200,nov7Sales.body);
    assert.equal(nov6Sales.json().byPayment.find((p:{method:string})=>p.method==='CASH')?.totalMinor,300000);
    assert.equal(nov6Sales.json().byPayment.some((p:{method:string})=>p.method==='MANUAL_BANK'),false);
    if(issueDate!=='2026-11-07')assert.equal(nov7Sales.json().totalMinor,0);
    else assert.ok(nov7Sales.json().totalMinor>=1200000,'issued-day totals must not be mistaken for payment-day totals');
    assert.equal(nov7Sales.json().byPayment.find((p:{method:string})=>p.method==='MANUAL_BANK')?.totalMinor,700000);
    const booked=(await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE id=$1',[contest])).rows[0];
    assert.deepEqual([Number(booked.stock_on_hand),Number(booked.reserved_pieces)],[1,1]);

    // A fully paid but NOT YET delivered order still owns its original stock
    // reservation. Retail full refund only reverses SALE movements, so it
    // must never be allowed to touch a tracked-order invoice.
    const reservedProduct=await createProduct(shopA,'Refund Fence QA',2);
    const prepaid=await live('POST',root(shopA)+'/orders',A,{
      customer:{name:'Prepaid But Undelivered',phone:'01744444444'},
      lines:[{description:'Refund Fence QA',quantity:'1',unitPriceMinor:200000,
        productId:reservedProduct,requiresDelivery:true}],
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-16',
      initialPayments:[{amountMinor:200000,method:'CASH',receivedOn:'2026-11-06'}]
    },newKey());
    assert.equal(prepaid.statusCode,201,prepaid.body);
    const prepaidId=prepaid.json().order.invoiceId;
    assert.equal(prepaid.json().order.deliveryStatus,'NOT_DELIVERED');
    assert.equal(prepaid.json().order.paymentStatus,'PAID');
    const prepaidReceipt=await live('GET',root(shopA)+'/bills/'+prepaidId+'/receipt',A);
    assert.equal(prepaidReceipt.statusCode,200,prepaidReceipt.body);
    assert.equal(prepaidReceipt.json().refundAllowed,false,'tracked-order receipt cannot advertise Retail refund');
    assert.equal(prepaidReceipt.json().trackedOrder,true);
    assert.equal(prepaidReceipt.json().deliveryStage,'PENDING');
    assert.equal(prepaidReceipt.json().dueMinor,0);
    const forbiddenRefund=await live('POST',root(shopA)+'/bills/'+prepaidId+'/refund',A,{
      confirmed:true,reason:'Reserved goods must not be refunded through sale-only reversal',
      method:'CASH',expectedAmountMinor:200000
    },randomUUID());
    assert.equal(forbiddenRefund.statusCode,409,forbiddenRefund.body);
    assert.equal(forbiddenRefund.json().code,'TRACKED_ORDER_REFUND_NOT_SUPPORTED');
    const afterForbiddenRefund=await owner.query(
      'SELECT status,paid_minor FROM invoices WHERE shop_id=$1 AND id=$2',[shopA,prepaidId]);
    assert.equal(afterForbiddenRefund.rows[0].status,'POSTED');
    assert.equal(Number(afterForbiddenRefund.rows[0].paid_minor),200000);
    const afterReserved=await owner.query(
      'SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE id=$1',[reservedProduct]);
    assert.deepEqual([Number(afterReserved.rows[0].stock_on_hand),
      Number(afterReserved.rows[0].reserved_pieces)],[2,1]);
    const refundRows=await owner.query(
      'SELECT id FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[shopA,prepaidId]);
    assert.equal(refundRows.rowCount,0);

    // A concurrent/active tax policy must not create an untaxed special memo.
    await owner.query('UPDATE shop_tax_policies SET enabled=true WHERE shop_id=$1',[shopA]);
    const beforeTaxBlocked=(await owner.query('SELECT count(*)::int AS n FROM invoices WHERE shop_id=$1',[shopA])).rows[0].n;
    const taxedTracked=await live('POST',root(shopA)+'/orders',A,{
      customer:{name:'Tax QA Customer',phone:'01755555555'},
      lines:[{description:'Unposted tax-on memo',quantity:'1',unitPriceMinor:200000,requiresDelivery:false}],
      handoverMethod:'TAKE_NOW',initialPayments:[]
    },newKey());
    assert.equal(taxedTracked.statusCode,409,taxedTracked.body);
    assert.equal(taxedTracked.json().code,'TRACKED_ORDER_TAX_UNSUPPORTED');
    const afterTaxBlocked=(await owner.query('SELECT count(*)::int AS n FROM invoices WHERE shop_id=$1',[shopA])).rows[0].n;
    assert.equal(afterTaxBlocked,beforeTaxBlocked);
    await owner.query('UPDATE shop_tax_policies SET enabled=false WHERE shop_id=$1',[shopA]);
  }finally{await liveApp.close();}
});
