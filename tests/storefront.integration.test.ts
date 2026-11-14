import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import pg from 'pg';
import {buildApp} from '../src/app.js';
import {pool} from '../src/db.js';
import {config} from '../src/config.js';

test('PostgreSQL 18 isolated storefront: tenant, publication, idempotent request and canonical stock reservation',async t=>{
  const appUrl=new URL(config.databaseUrl);
  const ownerUrl=new URL(config.ownerUrl);
  const dbName=decodeURIComponent(appUrl.pathname.slice(1));
  if(process.env.NODE_ENV==='production'||!dbName.startsWith('ozzyl_billing_storefront_')||
    appUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'||
    ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||
    appUrl.pathname!==ownerUrl.pathname){
    t.skip('Requires an explicitly provisioned disposable local storefront PostgreSQL database; shared and production DBs are prohibited');
    return;
  }
  const app=await buildApp();
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  t.after(async()=>{await app.close();await pool.end();await db.end();});
  const suffix=randomUUID().replaceAll('-','').slice(0,12);
  const shopA=randomUUID(),shopB=randomUUID();
  const userA=randomUUID(),userB=randomUUID();
  const tokenA='qa-token-'+randomUUID(),tokenB='qa-token-'+randomUUID();
  const slugA='qa-store-'+suffix+'-a',slugB='qa-store-'+suffix+'-b';
  for(const [user,shop,slug,token,part] of [
    [userA,shopA,slugA,tokenA,'a'],[userB,shopB,slugB,tokenB,'b']
  ] as const){
    await db.query(
      "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA_ONLY!',now())",
      [user,'storefront-'+suffix+'-'+part+'@example.invalid','Test Merchant '+part]
    );
    await db.query(
      "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
      [shop,slug,'QA Store '+part,user]
    );
    await db.query(
      "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
      [shop,user]
    );
    const digest=createHash('sha256').update(token).digest('hex');
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
      [digest,user]
    );
  }
  // Simulated courier only: no live shipping requests or production keys.
  const oldKey=process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64;
  const oldFetch=globalThis.fetch;
  process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64=randomBytes(32).toString('base64');
  let bookingCalls=0;
  let outboundAmounts:number[]=[];
  const sentMerchantCredentials:Array<{apiKey:string|null;secretKey:string|null;invoice:string}>=[];
  let courierFails=false;
  let courierLookupStatus='in_review';
  let pathaoTokenCalls=0,pathaoBookingCalls=0,pathaoStoreCalls=0;
  let pathaoWirePayload:Record<string,unknown>|null=null;
  globalThis.fetch=async(input,init)=>{
    const url=String(input);
    if(url==='https://courier-api-sandbox.pathao.com/aladdin/api/v1/issue-token'){
      const body=JSON.parse(String(init?.body)) as Record<string,unknown>;
      assert.equal(body.client_id,'synthetic-pathao-id');
      assert.equal(body.client_secret,'synthetic-pathao-secret');
      assert.equal(body.username,'merchant-b@example.invalid');
      assert.equal(body.password,'synthetic-pathao-password');
      pathaoTokenCalls++;
      return new Response(JSON.stringify({access_token:'synthetic-pathao-access-token'}),{status:200});
    }
    if(url==='https://courier-api-sandbox.pathao.com/aladdin/api/v1/stores'){
      pathaoStoreCalls++;
      assert.equal(init?.method,'GET');
      assert.equal(new Headers(init?.headers).get('authorization'),
        'Bearer synthetic-pathao-access-token');
      return new Response(JSON.stringify({code:200,data:{data:[
        {store_id:13455,is_active:1},
        {store_id:98765,is_active:0}
      ]}}),{status:200});
    }
    if(url==='https://courier-api-sandbox.pathao.com/aladdin/api/v1/orders/PTH_QA_5001/info'){
      assert.equal(init?.method,'GET');
      return new Response(JSON.stringify({code:200,data:{order_status:'In Transit'}}),{status:200});
    }
    if(url==='https://courier-api-sandbox.pathao.com/aladdin/api/v1/orders'){
      pathaoBookingCalls++;
      assert.equal(new Headers(init?.headers).get('authorization'),'Bearer synthetic-pathao-access-token');
      pathaoWirePayload=JSON.parse(String(init?.body)) as Record<string,unknown>;
      return new Response(JSON.stringify({code:200,data:{consignment_id:'PTH_QA_5001'}}),{status:200});
    }
    if(String(input).startsWith('https://portal.packzy.com/api/v1/status_by_invoice/'))
      return new Response(JSON.stringify({status:200,delivery_status:courierLookupStatus}),{
        status:200,headers:{'content-type':'application/json'}});
    assert.equal(String(input),'https://portal.packzy.com/api/v1/create_order');
    bookingCalls++;
    const payload=JSON.parse(String(init?.body)) as {cod_amount:number;invoice:string};
    outboundAmounts.push(payload.cod_amount);
    assert.match(payload.invoice,/^OZZ-[0-9a-f-]{36}$/);
    const authorization=new Headers(init?.headers);
    sentMerchantCredentials.push({
      apiKey:authorization.get('api-key'),secretKey:authorization.get('secret-key'),
      invoice:payload.invoice
    });
    if(courierFails)throw Error('simulated uncertain courier network response');
    return new Response(JSON.stringify({
      status:200,consignment:{consignment_id:100000+bookingCalls,tracking_code:'QA_TRACK_'+bookingCalls}
    }),{status:200,headers:{'content-type':'application/json'}});
  };
  t.after(()=>{
    globalThis.fetch=oldFetch;
    if(oldKey===undefined)delete process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64;
    else process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64=oldKey;
  });
  const cookieA='ozzyl_session='+tokenA,cookieB='ozzyl_session='+tokenB;
  const baseHeaders={'x-ozzyl-client':'1','content-type':'application/json'};
  const send=(method:'GET'|'POST'|'PATCH'|'PUT',url:string,payload?:object,cookie?:string,extra?:Record<string,string>)=>
    app.inject({method,url,payload,
      // Independent merchant buyers do not share a physical source IP. Use
      // Fastify's test-only remoteAddress, never an untrusted X-Forwarded-For.
      remoteAddress:url.startsWith('/api/storefront/'+slugB+'/orders')?'198.51.100.44':'127.0.0.1',
      headers:{...baseHeaders,...(cookie?{cookie}:{}),...extra}});
  const prefix='/api/shops/'+shopA;
  const publicUrl='/api/storefront/'+slugA;
  const unavailable=await send('GET',publicUrl);
  assert.equal(unavailable.statusCode,404,unavailable.body);
  const otherUpdate=await send('PUT',prefix+'/storefront/settings',{enabled:true,tagline:'Other owner'},cookieB);
  assert.equal(otherUpdate.statusCode,403,otherUpdate.body);
  const categoryCreated=await send('POST',prefix+'/retail/categories',{name:'QA Grocery'},cookieA);
  assert.equal(categoryCreated.statusCode,201,categoryCreated.body);
  const categoryId=categoryCreated.json().category.id as string;
  const product=await send('POST',prefix+'/products',{
    name:'Online QA tea',sku:'STORE-'+suffix,categoryId,
    unitPriceMinor:1599,active:true,trackStock:true,initialStockPieces:4
  },cookieA);
  assert.equal(product.statusCode,201,product.body);
  const productId=product.json().id as string;
  const badCourier=await send('PUT',prefix+'/storefront/courier',
    {autoBook:true,apiKey:'example-api-key',secretKey:'example-secret-key'},cookieB);
  assert.equal(badCourier.statusCode,403,badCourier.body);
  const configured=await send('PUT',prefix+'/storefront/courier',
    {autoBook:true,apiKey:'example-api-key',secretKey:'example-secret-key'},cookieA);
  assert.equal(configured.statusCode,200,configured.body);
  assert.equal(configured.json().configured,true);
  const safeConfig=await send('GET',prefix+'/storefront/courier',undefined,cookieA);
  assert.equal(safeConfig.statusCode,200,safeConfig.body);
  assert.ok(!safeConfig.body.includes('example-secret-key'));
  assert.ok(!safeConfig.body.includes('credential_envelope'));
  const enable=await send('PUT',prefix+'/storefront/settings',{enabled:true,tagline:'Same local inventory'},cookieA);
  assert.equal(enable.statusCode,200,enable.body);
  const empty=await send('GET',publicUrl);
  assert.equal(empty.statusCode,200,empty.body);
  assert.equal(empty.json().products.length,0,'Products must not be published by default');
  const publish=await send('PATCH',prefix+'/storefront/products/'+productId,{published:true},cookieA);
  assert.equal(publish.statusCode,200,publish.body);
  const listed=await send('GET',publicUrl);
  assert.equal(listed.statusCode,200,listed.body);
  assert.equal(listed.json().products.length,1);
  assert.equal(listed.json().products[0].availablePieces,4);
  assert.deepEqual(listed.json().categories,[{id:categoryId,name:'QA Grocery'}]);
  const categoryListing=await send('GET',publicUrl+'?categoryId='+categoryId);
  assert.equal(categoryListing.statusCode,200,categoryListing.body);
  assert.equal(categoryListing.json().products.length,1);
  const anotherCategoryListing=await send('GET',publicUrl+'?categoryId='+randomUUID());
  assert.equal(anotherCategoryListing.statusCode,200,anotherCategoryListing.body);
  assert.equal(anotherCategoryListing.json().products.length,0);
  assert.equal(anotherCategoryListing.json().categories.length,1);
  assert.equal(JSON.stringify(listed.json()).includes('costPriceMinor'),false);
  const body={
    customer:{name:'QA Buyer',phone:'01712345678',address:'QA Barguna'},
    items:[{productId,quantity:2}],note:null
  };
  const requestKey='storefront-'+randomUUID();
  const created=await send('POST',publicUrl+'/orders',body,undefined,{'idempotency-key':requestKey});
  assert.equal(created.statusCode,202,created.body);
  const requestId=created.json().reference as string;
  assert.equal(created.json().status,'REQUESTED');
  const repeat=await send('POST',publicUrl+'/orders',body,undefined,{'idempotency-key':requestKey});
  assert.equal(repeat.statusCode,200,repeat.body);
  assert.equal(repeat.json().reference,requestId);
  assert.equal(repeat.json().replayed,true);
  const mismatch=await send('POST',publicUrl+'/orders',
    {...body,customer:{...body.customer,name:'Another buyer'}},undefined,{'idempotency-key':requestKey});
  assert.equal(mismatch.statusCode,409,mismatch.body);
  const before=await db.query('SELECT reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopA,productId]);
  assert.equal(Number(before.rows[0].reserved_pieces),0,'Buyer request must not reserve stock');
  const acceptance={expectedDeliveryOn:new Date(Date.now()+21600000+86400000).toISOString().slice(0,10)};
  const noDeliveryDate=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',{},cookieA);
  assert.equal(noDeliveryDate.statusCode,422,'Owner must choose a delivery date');
  const foreignAccept=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',acceptance,cookieB);
  assert.equal(foreignAccept.statusCode,403,foreignAccept.body);
  const accepted=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',acceptance,cookieA);
  assert.equal(accepted.statusCode,200,accepted.body);
  assert.equal(accepted.json().status,'ACCEPTED');
  assert.equal(accepted.json().courierQueued,true);
  assert.equal(accepted.json().courier.status,'BOOKED');
  assert.equal(bookingCalls,1);
  assert.deepEqual(outboundAmounts,[31.98]);
  const firstShip=await db.query(
    'SELECT status,tracking_code,attempt_count FROM storefront_courier_shipments WHERE shop_id=$1 AND invoice_id=$2',
    [shopA,accepted.json().invoiceId]);
  assert.equal(firstShip.rows[0].status,'BOOKED');
  assert.equal(Number(firstShip.rows[0].attempt_count),1);
  const replayDispatch=await send('POST',prefix+'/storefront/courier/shipments/'+accepted.json().invoiceId+'/dispatch',{},cookieA);
  assert.equal(replayDispatch.statusCode,409,'BOOKED invoices must not dispatch again');
  const earlyRecovery=await send('POST',prefix+'/storefront/courier/shipments/'+accepted.json().invoiceId+'/recover',{},cookieA);
  assert.equal(earlyRecovery.statusCode,409,'already-BOOKED shipment must not become unknown');
  assert.equal(bookingCalls,1);
  const invoiceId=accepted.json().invoiceId as string;
  assert.ok(invoiceId);
  const replayAcceptance=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',acceptance,cookieA);
  assert.equal(replayAcceptance.statusCode,200,replayAcceptance.body);
  assert.equal(replayAcceptance.json().invoiceId,invoiceId);
  assert.equal(replayAcceptance.json().replayed,true);
  assert.equal(bookingCalls,1,'replayed acceptance never books twice');
  const inv=await db.query('SELECT total_minor,paid_minor,tracked_order,shop_id FROM invoices WHERE id=$1',[invoiceId]);
  assert.equal(Number(inv.rows[0].total_minor),3198);
  assert.equal(Number(inv.rows[0].paid_minor),0);
  assert.equal(inv.rows[0].tracked_order,true);
  assert.equal(inv.rows[0].shop_id,shopA);
  const stock=await db.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopA,productId]);
  assert.equal(Number(stock.rows[0].stock_on_hand),4);
  assert.equal(Number(stock.rows[0].reserved_pieces),2);
  const unavailableStock=await send('POST',publicUrl+'/orders',
    {...body,items:[{productId,quantity:3}]},undefined,{'idempotency-key':'storefront-'+randomUUID()});
  assert.equal(unavailableStock.statusCode,409,unavailableStock.body);
  // Two distinct buyer requests may both exist before stock reservation.
  // Accepting both at the same instant must allow exactly one last-stock
  // reservation. Neither the second invoice nor a partial stock mutation may survive.
  const simultaneous=await Promise.all(['Buyer Two','Buyer Three'].map(name=>
    send('POST',publicUrl+'/orders',{...body,customer:{...body.customer,name}},
      undefined,{'idempotency-key':'storefront-'+randomUUID()})));
  assert.deepEqual(simultaneous.map(r=>r.statusCode),[202,202],simultaneous.map(r=>r.body).join(' '));
  const [acceptedTwo,acceptedThree]=await Promise.all(simultaneous.map(r=>
    send('POST',prefix+'/storefront/requests/'+r.json().reference+'/accept',acceptance,cookieA)));
  assert.deepEqual([acceptedTwo.statusCode,acceptedThree.statusCode].sort((a,b)=>a-b),[200,409],
    acceptedTwo.body+' | '+acceptedThree.body);
  const finalStock=await db.query('SELECT reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopA,productId]);
  assert.equal(Number(finalStock.rows[0].reserved_pieces),4);
  const finalInvoices=await db.query('SELECT count(*)::int AS count FROM invoices WHERE shop_id=$1 AND tracked_order=true',[shopA]);
  assert.equal(finalInvoices.rows[0].count,2);
  assert.equal(bookingCalls,2,'only successfully accepted orders create shipments');
  assert.deepEqual(outboundAmounts,[31.98,31.98]);
  const totalShips=await db.query('SELECT count(*)::int AS n FROM storefront_courier_shipments WHERE shop_id=$1',[shopA]);
  assert.equal(totalShips.rows[0].n,2);
  // After an unknown response, an unconfirmed booking must NOT be retried by
  // a replayed acceptance or by owner retry; human reconciliation is required.
  const another=await send('POST',prefix+'/products',{
    name:'Uncertain courier parcel',sku:'CUR-'+suffix,unitPriceMinor:10000,
    active:true,trackStock:true,initialStockPieces:2
  },cookieA);
  assert.equal(another.statusCode,201,another.body);
  const anotherId=another.json().id;
  const pubAnother=await send('PATCH',prefix+'/storefront/products/'+anotherId,{published:true},cookieA);
  assert.equal(pubAnother.statusCode,200,pubAnother.body);
  const uncertainRequest=await send('POST',publicUrl+'/orders',
    {...body,items:[{productId:anotherId,quantity:1}]},undefined,
    {'idempotency-key':'storefront-'+randomUUID()});
  assert.equal(uncertainRequest.statusCode,202,uncertainRequest.body);
  courierFails=true;
  const uncertainAcceptance=await send('POST',prefix+'/storefront/requests/'+uncertainRequest.json().reference+'/accept',acceptance,cookieA);
  assert.equal(uncertainAcceptance.statusCode,200,uncertainAcceptance.body);
  assert.equal(uncertainAcceptance.json().courier.status,'RECONCILE_REQUIRED');
  const ambiguousInvoice=uncertainAcceptance.json().invoiceId;
  const attempts=bookingCalls;
  const forbiddenRetry=await send('POST',prefix+'/storefront/courier/shipments/'+ambiguousInvoice+'/retry',{},cookieA);
  assert.equal(forbiddenRetry.statusCode,409,forbiddenRetry.body);
  const replayAmbiguous=await send('POST',prefix+'/storefront/requests/'+uncertainRequest.json().reference+'/accept',acceptance,cookieA);
  assert.equal(replayAmbiguous.statusCode,200,replayAmbiguous.body);
  assert.equal(bookingCalls,attempts,'ambiguous courier result cannot rebook');
  courierLookupStatus='cancelled';
  const cancelled=await send('POST',prefix+'/storefront/courier/shipments/'+ambiguousInvoice+'/reconcile',{},cookieA);
  assert.equal(cancelled.statusCode,409,'Cancelled provider result requires operator review');
  const stillUncertainCourier=await db.query(
    'SELECT status FROM storefront_courier_shipments WHERE shop_id=$1 AND invoice_id=$2',
    [shopA,ambiguousInvoice]);
  assert.equal(stillUncertainCourier.rows[0].status,'RECONCILE_REQUIRED');
  assert.equal(bookingCalls,attempts,'cancelled provider record must not create a new booking');
  courierLookupStatus='in_review';
  const reconciled=await send('POST',prefix+'/storefront/courier/shipments/'+ambiguousInvoice+'/reconcile',{},cookieA);
  assert.equal(reconciled.statusCode,200,reconciled.body);
  assert.equal(reconciled.json().status,'BOOKED');
  assert.equal(bookingCalls,attempts,'reconciliation must GET status_by_invoice, never create_order');
  const resolvedRecord=await db.query(
    'SELECT status,external_id,tracking_code FROM storefront_courier_shipments WHERE shop_id=$1 AND invoice_id=$2',
    [shopA,ambiguousInvoice]);
  assert.equal(resolvedRecord.rows[0].status,'BOOKED');
  assert.match(resolvedRecord.rows[0].external_id,/^BY_INVOICE:OZZ-/);
  assert.equal(resolvedRecord.rows[0].tracking_code,null);
  // A simulated process crash after courier HTTP was sent leaves a stale
  // DISPATCHING record; recovering it must NEVER perform another create_order.
  await db.query(
    "UPDATE storefront_courier_shipments SET status='DISPATCHING',claimed_at=clock_timestamp()-interval '3 minutes',tracking_code=NULL,external_id=NULL WHERE shop_id=$1 AND invoice_id=$2",
    [shopA,ambiguousInvoice]);
  const recovered=await send('POST',prefix+'/storefront/courier/shipments/'+ambiguousInvoice+'/recover',{},cookieA);
  assert.equal(recovered.statusCode,200,recovered.body);
  assert.equal(recovered.json().status,'RECONCILE_REQUIRED');
  assert.equal(bookingCalls,attempts,'process-crash recovery cannot send create_order');
  const accidentalSend=await send('POST',prefix+'/storefront/courier/shipments/'+ambiguousInvoice+'/dispatch',{},cookieA);
  assert.equal(accidentalSend.statusCode,409,'recovered unknown shipment must stay non-dispatchable');
  const outsideScope=await pool.query('SELECT id FROM storefront_order_requests WHERE shop_id=$1',[shopA]);
  assert.equal(outsideScope.rowCount,0,'Forced RLS must hide buyer requests outside scoped transaction');
  const customHost='shop.qa-example-store.com';
  const domainSaved=await send('PUT',prefix+'/storefront/domain',{hostname:customHost},cookieA);
  if(config.domainControlDatabaseUrl){
    assert.equal(domainSaved.statusCode,200,domainSaved.body);
    assert.equal(domainSaved.json().status,'PENDING');
    assert.ok(domainSaved.json().txtValue.startsWith('ozzyl-verification='));
  }else{
    // Without an independent writer credential, domain mutation fails closed.
    assert.equal(domainSaved.statusCode,503,domainSaved.body);
    assert.equal(domainSaved.json().code,'DOMAIN_CONTROL_WRITER_NOT_READY');
    // Synthetic fixture below isolates the unrelated public-host routing tests.
    await db.query(
      "INSERT INTO storefront_custom_domains(shop_id,hostname,verification_token) VALUES($1,$2,$3)",
      [shopA,customHost,randomBytes(32).toString('hex')]);
  }
  const beforeActive=await send('GET','/api/storefront/host',undefined,undefined, {host:customHost});
  assert.equal(beforeActive.statusCode,404,beforeActive.body);
  // Even an inconsistent/global mirror must never make an unverified
  // merchant hostname routable: canonical ACTIVE and TLS rows are mandatory.
  await db.query('UPDATE shops SET storefront_active_hostname=$2 WHERE id=$1',
    [shopA,customHost]);
  const staleMirror=await send('GET','/api/storefront/host',undefined,undefined,
    {host:customHost});
  assert.equal(staleMirror.statusCode,404,
    'public Host lookup must fail when only the mirror is populated');
  await db.query('UPDATE shops SET storefront_active_hostname=NULL WHERE id=$1',[shopA]);
  // Simulate a concurrent Cloudflare request with uncertain outcome.
  // Neither stale DNS verification nor TLS refresh may reset it to ACTIVE.
  await db.query(
    "UPDATE storefront_custom_domains SET status='RECONCILE_REQUIRED',cloudflare_hostname_id='qa-edge-stale' WHERE shop_id=$1",
    [shopA]);
  const badVerify=await send('POST',prefix+'/storefront/domain/verify',{},cookieA);
  assert.equal(badVerify.statusCode,409,badVerify.body);
  const badRefresh=await send('POST',prefix+'/storefront/domain/refresh',{},cookieA);
  assert.equal(badRefresh.statusCode,409,badRefresh.body);
  const stillUncertain=await db.query(
    'SELECT status FROM storefront_custom_domains WHERE shop_id=$1',[shopA]);
  assert.equal(stillUncertain.rows[0].status,'RECONCILE_REQUIRED');
  // Effective privileges, not policy-source regex: generic app must be unable
  // to forge domain evidence even after setting an arbitrary tenant GUC.
  const domainAcl=(await db.query(`SELECT
    has_column_privilege('ozzyl_app','public.shops','storefront_active_hostname','UPDATE') AS app_publish,
    has_any_column_privilege('ozzyl_app','public.storefront_custom_domains','INSERT') AS app_insert,
    has_any_column_privilege('ozzyl_app','public.storefront_custom_domains','UPDATE') AS app_update,
    has_function_privilege('ozzyl_app','public.domain_control_assert_owner(uuid,uuid,text)','EXECUTE') AS app_execute,
    pg_has_role('ozzyl_app','ozzyl_domain_control_writer','MEMBER') AS app_member,
    has_column_privilege('ozzyl_domain_control_writer','public.shops','storefront_active_hostname','UPDATE') AS writer_publish,
    has_any_column_privilege('ozzyl_domain_control_writer','public.storefront_custom_domains','INSERT') AS writer_insert,
    has_any_column_privilege('ozzyl_domain_control_writer','public.storefront_custom_domains','UPDATE') AS writer_update,
    has_function_privilege('ozzyl_domain_control_writer','public.domain_control_assert_owner(uuid,uuid,text)','EXECUTE') AS writer_execute,
    has_function_privilege('ozzyl_domain_control_writer','public.domain_control_command(uuid,uuid,text,text,jsonb)','EXECUTE') AS writer_command,
    has_function_privilege('ozzyl_app','public.domain_control_command(uuid,uuid,text,text,jsonb)','EXECUTE') AS app_command,
    has_table_privilege('ozzyl_domain_control_writer','public.shops','SELECT') AS writer_shops_read,
    has_table_privilege('ozzyl_domain_control_writer','public.storefront_custom_domains','SELECT') AS writer_domains_read,
    has_table_privilege('ozzyl_domain_control_writer','public.audit_events','INSERT') AS writer_audit_insert`)).rows[0];
  for(const key of ['app_publish','app_insert','app_update','app_execute','app_member',
    'app_command','writer_publish','writer_insert','writer_update',
    'writer_shops_read','writer_domains_read','writer_audit_insert'])
    assert.equal(domainAcl[key],false,key);
  for(const key of ['writer_execute','writer_command'])
    assert.equal(domainAcl[key],true,key);
  const generic=await pool.connect();
  try{
    for(const [sql,params] of [
      ['UPDATE shops SET storefront_active_hostname=$2 WHERE id=$1',[shopA,customHost]],
      ["UPDATE storefront_custom_domains SET status='ACTIVE' WHERE shop_id=$1",[shopA]],
      ["INSERT INTO storefront_custom_domains(shop_id,hostname,verification_token) VALUES($1,$2,$3)",
        [shopB,'fake.qa-example-store.com',randomBytes(32).toString('hex')]]
    ] as const){
      await generic.query('BEGIN');
      try{
        await generic.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
        const denied=await generic.query(sql,[...params]).then(()=>null,(e:any)=>e);
        assert.equal(denied?.code,'42501',sql);
      }finally{await generic.query('ROLLBACK');}
    }
    const forbiddenRole=await generic.query('SET ROLE ozzyl_domain_control_writer')
      .then(()=>null,(e:any)=>e);
    assert.equal(forbiddenRole?.code,'42501','generic credential cannot become domain authority');
  }finally{generic.release();}
  // PostgreSQL executes allowed DML as the restricted NOLOGIN group in a
  // rolled-back, superuser-owned synthetic transaction; no live provider or
  // published hostname is created. A separate LOGIN runtime test remains gated.
  await db.query('BEGIN');
  try{
    // The synthetic grant is rolled back with this disposable test transaction.
    await db.query('GRANT ozzyl_domain_control_writer TO ozzyl_owner WITH INHERIT TRUE, SET FALSE');
    await db.query('SET LOCAL ROLE ozzyl_domain_control_writer');
    await db.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
    await db.query('SELECT public.domain_control_assert_owner($1,$2,$3)',
      [shopB,userB,createHash('sha256').update(tokenB).digest('hex')]);
    await db.query('SAVEPOINT wrong_owner');
    const wrongOwner=await db.query('SELECT public.domain_control_assert_owner($1,$2,$3)',
      [shopB,userA,createHash('sha256').update(tokenA).digest('hex')])
      .then(()=>null,(e:any)=>e);
    assert.equal(wrongOwner?.code,'42501','cross-tenant Owner proof must be refused');
    await db.query('ROLLBACK TO SAVEPOINT wrong_owner');
    // A compromised dedicated LOGIN can set arbitrary tenant GUCs, but it
    // never obtains direct table DML, broad SELECT or publication privileges.
    for(const [sql,params] of [
      ['UPDATE shops SET storefront_active_hostname=$2 WHERE id=$1',
        [shopA,'hijack.qa-example-store.com']],
      ["UPDATE storefront_custom_domains SET status='ACTIVE' WHERE shop_id=$1",
        [shopA]],
      ["UPDATE storefront_custom_domains SET cloudflare_hostname_id='forged' WHERE shop_id=$1",
        [shopB]],
      ["SELECT * FROM storefront_custom_domains WHERE shop_id=$1",[shopA]],
      ["INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'FORGED', '{}'::jsonb)",
        [shopB,userB]]
    ] as const){
      await db.query('SAVEPOINT direct_writer_denied');
      const forbidden=await db.query(sql,[...params]).then(()=>null,(e:any)=>e);
      assert.equal(forbidden?.code,'42501','dedicated LOGIN direct SQL must be denied');
      await db.query('ROLLBACK TO SAVEPOINT direct_writer_denied');
    }
    const directWrite=await db.query(
      "INSERT INTO storefront_custom_domains(shop_id,hostname,verification_token) VALUES($1,$2,$3)",
      [shopB,'forged.qa-example-store.com',randomBytes(32).toString('hex')])
      .then(()=>null,(e:any)=>e);
    assert.equal(directWrite?.code,'42501','dedicated role cannot insert directly');
    await db.query('ROLLBACK TO SAVEPOINT wrong_owner');
    const throughCommand=await db.query(
      'SELECT public.domain_control_command($1,$2,$3,$4,$5::jsonb) AS result',
      [shopB,userB,createHash('sha256').update(tokenB).digest('hex'),'REQUEST',
        JSON.stringify({hostname:'synthetic.qa-example-store.com',
          token:randomBytes(32).toString('hex')})]);
    assert.equal(throughCommand.rows[0].result.status,'PENDING');
    const wrongTenant=await db.query(
      'SELECT public.domain_control_command($1,$2,$3,$4,$5::jsonb)',
      [shopA,userB,createHash('sha256').update(tokenB).digest('hex'),'READ',JSON.stringify({})])
      .then(()=>null,(e:any)=>e);
    assert.equal(wrongTenant?.code,'42501','foreign session must not command another shop');
  }finally{await db.query('ROLLBACK');}
  const deniedOwnerState=async(label:string)=>{
    await db.query('BEGIN');
    try{
      await db.query('GRANT ozzyl_domain_control_writer TO ozzyl_owner WITH INHERIT TRUE, SET FALSE');
      await db.query('SET LOCAL ROLE ozzyl_domain_control_writer');
      await db.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
      const denied=await db.query('SELECT public.domain_control_assert_owner($1,$2,$3)',
        [shopB,userB,createHash('sha256').update(tokenB).digest('hex')])
        .then(()=>null,(e:any)=>e);
      assert.equal(denied?.code,'42501',label);
    }finally{await db.query('ROLLBACK');}
  };
  await db.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shopB,userB]);
  await deniedOwnerState('revoked merchant membership denied');
  await db.query('UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2',[shopB,userB]);
  await db.query("UPDATE shops SET active_until=now()-interval '1 day' WHERE id=$1",[shopB]);
  await deniedOwnerState('expired subscription denied');
  await db.query("UPDATE shops SET active_until=now()+interval '30 days' WHERE id=$1",[shopB]);
  // Test-only simulated Cloudflare edge activation: does not contact the API.
  await db.query(
    "UPDATE storefront_custom_domains SET status='ACTIVE',ssl_status='ACTIVE',verified_at=now(),cloudflare_hostname_id='qa-edge-only' WHERE shop_id=$1",
    [shopA]);
  await db.query('UPDATE shops SET storefront_active_hostname=$2 WHERE id=$1',[shopA,customHost]);
  const mapped=await send('GET','/api/storefront/host',undefined,undefined,{host:customHost});
  assert.equal(mapped.statusCode,200,mapped.body);
  assert.equal(mapped.json().slug,slugA);
  const foreignProduct=await send('GET','/api/storefront/'+slugB,undefined,undefined,{host:customHost});
  assert.equal(foreignProduct.statusCode,404,foreignProduct.body);
  const customPublic=await send('GET',publicUrl,undefined,undefined,{host:customHost});
  assert.equal(customPublic.statusCode,200,customPublic.body);
  const customManagement=await send('GET',prefix+'/storefront/settings',undefined,cookieA,{host:customHost});
  assert.equal(customManagement.statusCode,404,customManagement.body);
  const otherShop=await send('GET','/api/storefront/'+slugB);
  assert.equal(otherShop.statusCode,404,otherShop.body);

  // Both merchants may independently enable courier with their OWN provider
  // accounts. No global fallback credentials or shared transport identity.
  const prefixB='/api/shops/'+shopB;
  const beforeB=await send('GET',prefixB+'/storefront/courier',undefined,cookieB);
  assert.equal(beforeB.statusCode,200,beforeB.body);
  assert.equal(beforeB.json().configured,false,'Merchant B inherits no account from A');
  const crossSettings=await send('GET',prefixB+'/storefront/courier',undefined,cookieA);
  assert.equal(crossSettings.statusCode,403,'Merchant A may not inspect B courier settings');
  const crossShipments=await send('GET',prefixB+'/storefront/courier/shipments',undefined,cookieA);
  assert.equal(crossShipments.statusCode,403,'Merchant A may not inspect B shipments');
  const secondMerchantStore=await send('PUT',prefixB+'/storefront/settings',
    {enabled:true,tagline:'Independent courier account'},cookieB);
  assert.equal(secondMerchantStore.statusCode,200,secondMerchantStore.body);
  const productB=await send('POST',prefixB+'/products',{
    name:'Separate tenant goods',sku:'OTHER-'+suffix,unitPriceMinor:4500,
    active:true,trackStock:true,initialStockPieces:3
  },cookieB);
  assert.equal(productB.statusCode,201,productB.body);
  const publishedB=await send('PATCH',prefixB+'/storefront/products/'+productB.json().id,
    {published:true},cookieB);
  assert.equal(publishedB.statusCode,200,publishedB.body);
  // Shop B already sells online but has NOT opted into courier. A configured
  // merchant A must never create a global courier fallback for merchant B.
  const noCourierB=await send('POST','/api/storefront/'+slugB+'/orders',{
    customer:{name:'Buyer without courier',phone:'01912345678',address:'QA Kuakata'},
    items:[{productId:productB.json().id,quantity:1}],note:null
  },undefined,{'idempotency-key':'storefront-'+randomUUID()});
  assert.equal(noCourierB.statusCode,202,noCourierB.body);
  const noCourierAccepted=await send('POST',prefixB+'/storefront/requests/'+noCourierB.json().reference+'/accept',
    acceptance,cookieB);
  assert.equal(noCourierAccepted.statusCode,200,noCourierAccepted.body);
  assert.equal(noCourierAccepted.json().courierQueued,false);
  assert.equal(bookingCalls,attempts,'Merchant B had not opted in; NO courier API calls');
  const noCourierRows=await db.query(
    'SELECT count(*)::int AS n FROM storefront_courier_shipments WHERE shop_id=$1',[shopB]);
  assert.equal(noCourierRows.rows[0].n,0,'Merchant B must not inherit merchant A shipping ledger');
  const merchantB=await send('PUT',prefixB+'/storefront/courier',{
    autoBook:true,apiKey:'merchant-b-api-key',secretKey:'merchant-b-private-secret'
  },cookieB);
  assert.equal(merchantB.statusCode,200,merchantB.body);
  assert.equal(merchantB.json().configured,true);
  const orderB=await send('POST','/api/storefront/'+slugB+'/orders',{
    customer:{name:'QA Shop B buyer',phone:'01812345678',address:'QA Patuakhali'},
    items:[{productId:productB.json().id,quantity:1}],note:null
  },undefined,{'idempotency-key':'storefront-'+randomUUID()});
  assert.equal(orderB.statusCode,202,orderB.body);
  courierFails=false;
  const bookedB=await send('POST',prefixB+'/storefront/requests/'+orderB.json().reference+'/accept',
    acceptance,cookieB);
  assert.equal(bookedB.statusCode,200,bookedB.body);
  assert.equal(bookedB.json().courier.status,'BOOKED');
  assert.equal(bookingCalls,attempts+1);
  const firstMerchantRequests=sentMerchantCredentials.filter(k=>
    k.apiKey==='example-api-key'&&k.secretKey==='example-secret-key');
  const secondMerchantRequests=sentMerchantCredentials.filter(k=>
    k.apiKey==='merchant-b-api-key'&&k.secretKey==='merchant-b-private-secret');
  assert.equal(firstMerchantRequests.length,attempts,'All prior courier calls used merchant A own keys');
  assert.equal(secondMerchantRequests.length,1,'Exactly one booking uses merchant B own account');
  assert.equal(secondMerchantRequests[0].invoice,'OZZ-'+bookedB.json().invoiceId);
  const settingsA=await send('GET',prefix+'/storefront/courier',undefined,cookieA);
  assert.equal(settingsA.statusCode,200);
  assert.equal(settingsA.json().configured,true,'Shop B setup does not overwrite A configuration');
  const settingsB=await send('GET',prefixB+'/storefront/courier',undefined,cookieB);
  assert.equal(settingsB.statusCode,200);
  for(const r of [settingsA,settingsB]){
    assert.ok(!r.body.includes('api-key'),'No plaintext provider credentials in settings responses');
    assert.ok(!r.body.includes('credential_envelope'));
  }
  const dbAccounts=await db.query(
    'SELECT shop_id,credential_envelope FROM shop_courier_settings WHERE shop_id=ANY($1::uuid[]) ORDER BY shop_id',
    [[shopA,shopB]]);
  assert.equal(dbAccounts.rowCount,2);
  assert.notEqual(dbAccounts.rows[0].credential_envelope,dbAccounts.rows[1].credential_envelope);
  const bookedShipB=await db.query(
    'SELECT shop_id,status FROM storefront_courier_shipments WHERE invoice_id=$1',
    [bookedB.json().invoiceId]);
  assert.equal(bookedShipB.rows[0].shop_id,shopB);
  assert.equal(bookedShipB.rows[0].status,'BOOKED');

  const pathaoDenied=await send('PUT',prefixB+'/storefront/courier/pathao',{
    clientId:'synthetic-pathao-id',clientSecret:'synthetic-pathao-secret',
    username:'merchant-b@example.invalid',password:'synthetic-pathao-password',
    storeId:13455,environment:'SANDBOX'
  },cookieA);
  assert.equal(pathaoDenied.statusCode,403,'Merchant A cannot update B Pathao account');
  const ownPathao=await send('PUT',prefixB+'/storefront/courier/pathao',{
    clientId:'synthetic-pathao-id',clientSecret:'synthetic-pathao-secret',
    username:'merchant-b@example.invalid',password:'synthetic-pathao-password',
    storeId:13455,environment:'SANDBOX'
  },cookieB);
  assert.equal(ownPathao.statusCode,200,ownPathao.body);
  const pathaoAuto=await send('PUT',prefixB+'/storefront/courier',{
    provider:'PATHAO',autoBook:true
  },cookieB);
  assert.equal(pathaoAuto.statusCode,200,pathaoAuto.body);
  assert.equal(pathaoAuto.json().configured,true);
  const Baccount=await send('GET',prefixB+'/storefront/courier',undefined,cookieB);
  assert.equal(Baccount.json().provider,'PATHAO');
  assert.equal(Baccount.json().pathaoConfigured,true);
  assert.equal(Baccount.json().steadfastConfigured,true,
    'Switching provider must preserve B Steadfast credentials');
  assert.ok(!Baccount.body.includes('synthetic-pathao-secret'));
  const Aaccount=await send('GET',prefix+'/storefront/courier',undefined,cookieA);
  assert.equal(Aaccount.json().provider,'STEADFAST','Other tenant provider remains unchanged');
  const pathaoRequest=await send('POST','/api/storefront/'+slugB+'/orders',{
    customer:{name:'Pathao buyer B',phone:'01712345678',
      address:'House 4, Road 10, Patuakhali Sadar, Patuakhali District'},
    items:[{productId:productB.json().id,quantity:1}],note:null
  },undefined,{'idempotency-key':'storefront-'+randomUUID()});
  assert.equal(pathaoRequest.statusCode,202,pathaoRequest.body);
  const beforeWeight=await send('POST',prefixB+'/storefront/requests/'+pathaoRequest.json().reference+'/accept',
    acceptance,cookieB);
  assert.equal(beforeWeight.statusCode,422,beforeWeight.body);
  assert.equal(pathaoTokenCalls,0,'Actual package weight is required before any Pathao network call');
  const afterWeight=await send('POST',prefixB+'/storefront/requests/'+pathaoRequest.json().reference+'/accept',
    {...acceptance,courierPackageWeightKg:0.75},cookieB);
  assert.equal(afterWeight.statusCode,200,afterWeight.body);
  assert.equal(afterWeight.json().courier.status,'BOOKED');
  assert.equal(pathaoTokenCalls,1);
  assert.equal(pathaoBookingCalls,1);
  const pathaoPayload=pathaoWirePayload as Record<string,unknown>|null;
  assert.ok(pathaoPayload);
  assert.equal(pathaoPayload.store_id,13455);
  assert.equal(pathaoPayload.item_weight,0.75);
  assert.equal(pathaoPayload.item_quantity,1);
  assert.equal(pathaoPayload.amount_to_collect,45);
  assert.equal(pathaoPayload.merchant_order_id,'OZZ-'+afterWeight.json().invoiceId);
  for(const field of ['recipient_city','recipient_zone','recipient_area','client_secret'])
    assert.equal(Object.hasOwn(pathaoPayload,field),false);
  const pathaoReplay=await send('POST',prefixB+'/storefront/requests/'+pathaoRequest.json().reference+'/accept',
    {...acceptance,courierPackageWeightKg:0.75},cookieB);
  assert.equal(pathaoReplay.statusCode,200,pathaoReplay.body);
  assert.equal(pathaoReplay.json().replayed,true);
  assert.equal(pathaoBookingCalls,1,'Pathao must never create a second consignment from replay');
  const pathaoShipment=await db.query(
    'SELECT provider,provider_environment,status,package_weight_kg,tracking_code FROM storefront_courier_shipments WHERE shop_id=$1 AND invoice_id=$2',
    [shopB,afterWeight.json().invoiceId]);
  assert.equal(pathaoShipment.rows[0].provider,'PATHAO');
  assert.equal(pathaoShipment.rows[0].provider_environment,'SANDBOX','No fake live parcel');
  assert.equal(pathaoShipment.rows[0].status,'BOOKED');
  assert.equal(Number(pathaoShipment.rows[0].package_weight_kg),0.75);
  const pathaoList=await send('GET',prefixB+'/storefront/courier/shipments',undefined,cookieB);
  assert.equal(pathaoList.statusCode,200,pathaoList.body);
  assert.equal(pathaoList.json().shipments.find((x:{invoiceId:string})=>
    x.invoiceId===afterWeight.json().invoiceId).trackingUrl,null,
    'Do not invent a Pathao tracking URL');
  assert.equal(pathaoList.json().shipments.find((x:{invoiceId:string})=>
    x.invoiceId===afterWeight.json().invoiceId).environment,'SANDBOX',
    'Merchant UI must label this TEST booking, never live');
  const deniedRead=await send('GET',prefixB+'/storefront/courier/shipments/'+afterWeight.json().invoiceId+'/status',undefined,cookieA);
  assert.equal(deniedRead.statusCode,403,'Merchant A cannot inspect B Pathao status');
  const beforeRead=await db.query(
    'SELECT status,paid_minor,delivery_stage FROM invoices WHERE shop_id=$1 AND id=$2',
    [shopB,afterWeight.json().invoiceId]);
  const providerRead=await send('GET',prefixB+'/storefront/courier/shipments/'+afterWeight.json().invoiceId+'/status',
    undefined,cookieB);
  assert.equal(providerRead.statusCode,200,providerRead.body);
  assert.equal(providerRead.json().status,'In Transit');
  assert.equal(providerRead.json().environment,'SANDBOX');
  assert.equal(pathaoBookingCalls,1,'Pathao status GET must not send another create_order');
  const afterRead=await db.query(
    'SELECT status,paid_minor,delivery_stage FROM invoices WHERE shop_id=$1 AND id=$2',
    [shopB,afterWeight.json().invoiceId]);
  assert.deepEqual(afterRead.rows,beforeRead.rows,
    'Pathao tracking lookup never modifies canonical POS finance/delivery');
  const verifyB=await send('POST',prefixB+'/storefront/courier/pathao/verify',{},cookieB);
  assert.equal(verifyB.statusCode,200,verifyB.body);
  assert.equal(verifyB.json().storeVerified,true);
  assert.equal(verifyB.json().environment,'SANDBOX');
  assert.equal(pathaoStoreCalls,1);
  assert.equal(pathaoBookingCalls,1,'Pickup store verification must NOT create an order');
  const verifyForeign=await send('POST',prefixB+'/storefront/courier/pathao/verify',{},cookieA);
  assert.equal(verifyForeign.statusCode,403,verifyForeign.body);
  assert.equal(pathaoStoreCalls,1,'Cross-tenant verification cannot call Pathao');
  const afterVerify=await db.query(
    'SELECT status,paid_minor,delivery_stage FROM invoices WHERE shop_id=$1 AND id=$2',
    [shopB,afterWeight.json().invoiceId]);
  assert.deepEqual(afterVerify.rows,beforeRead.rows,'Store verification cannot change POS finance');
  const switchingBack=await send('PUT',prefixB+'/storefront/courier',{
    provider:'STEADFAST',autoBook:true
  },cookieB);
  assert.equal(switchingBack.statusCode,200,switchingBack.body);
  assert.equal(switchingBack.json().configured,true,'Merchant B Steadfast keys preserved');
  // Even owner-supplied production credentials cannot start real Pathao traffic
  // before the operator deliberately enables the production release gate.
  const productionPathao=await send('PUT',prefixB+'/storefront/courier/pathao',{
    clientId:'synthetic-pathao-id',clientSecret:'synthetic-pathao-secret',
    username:'merchant-b@example.invalid',password:'synthetic-pathao-password',
    storeId:13455,environment:'PRODUCTION'
  },cookieB);
  assert.equal(productionPathao.statusCode,200,productionPathao.body);
  const liveGate=await send('PUT',prefixB+'/storefront/courier',{
    provider:'PATHAO',autoBook:true
  },cookieB);
  assert.equal(liveGate.statusCode,409,liveGate.body);
  assert.equal(pathaoBookingCalls,1);
  const unchanged=await send('GET',prefixB+'/storefront/courier',undefined,cookieB);
  assert.equal(unchanged.json().provider,'STEADFAST','Rejected live Pathao switch must not change provider');
  // Simulate a still-unresolved original Pathao booking: new credentials or
  // provider switch MUST NOT erase the only usable account for reconciliation.
  await db.query(
    "UPDATE storefront_courier_shipments SET status='RECONCILE_REQUIRED',external_id=NULL,tracking_code=NULL WHERE shop_id=$1 AND invoice_id=$2",
    [shopB,afterWeight.json().invoiceId]);
  const rotationBlocked=await send('PUT',prefixB+'/storefront/courier/pathao',{
    clientId:'new-client-should-not-persist',clientSecret:'new-secret-should-not-persist',
    username:'merchant-b@example.invalid',password:'new-private-password',
    storeId:13455,environment:'SANDBOX'
  },cookieB);
  assert.equal(rotationBlocked.statusCode,409,rotationBlocked.body);
  assert.equal(rotationBlocked.json().code,'COURIER_UNRESOLVED_SHIPMENTS');
  const wrongSteadfastKeys=await send('PUT',prefixB+'/storefront/courier',{
    provider:'STEADFAST',autoBook:true,
    apiKey:'untrusted-new-steadfast-key',secretKey:'untrusted-new-steadfast-secret'
  },cookieB);
  assert.equal(wrongSteadfastKeys.statusCode,409,wrongSteadfastKeys.body);
  assert.equal(wrongSteadfastKeys.json().code,'COURIER_UNRESOLVED_SHIPMENTS');
  const blockedSwitch=await send('PUT',prefixB+'/storefront/courier',{
    provider:'PATHAO',autoBook:false
  },cookieB);
  assert.equal(blockedSwitch.statusCode,409,blockedSwitch.body);
  assert.equal(blockedSwitch.json().code,'COURIER_UNRESOLVED_SHIPMENTS');
  const unchangedAfterHold=await send('GET',prefixB+'/storefront/courier',undefined,cookieB);
  assert.equal(unchangedAfterHold.json().provider,'STEADFAST');
  assert.equal(pathaoBookingCalls,1,'Account-rotation safety never rebooks');
});
