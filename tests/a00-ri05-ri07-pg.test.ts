import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

test('A00 RI05+RI07 real PG18: consent, cash isolation and immutable COGS stock evidence',
  {timeout:90000},async t=>{
  const {config}=await import('../src/config.js');
  const u=new URL(config.databaseUrl),o=new URL(config.ownerUrl);
  if(process.env.A00_RI57_REAL_PG!=='1'||config.production||
    u.hostname!=='127.0.0.1'||u.port!=='55492'||u.username!=='ozzyl_app'||
    o.hostname!=='127.0.0.1'||o.port!=='55492'||o.username!=='ozzyl_owner'||
    !/^\/ozzyl_a00_ri57_[0-9a-f]{16}$/.test(u.pathname)||o.pathname!==u.pathname){
    t.skip('Real financial QA runs only in verified disposable A00 database');return;
  }
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
  const {scopedTx,pool}=await import('../src/db.js');
  t.after(async()=>{
    await app?.close().catch(()=>undefined);
    await pool.end().catch(()=>undefined);
    await owner.end().catch(()=>undefined);
  });
  const uuid=()=>randomUUID(),who=uuid(),cashier=uuid(),foreign=uuid(),
    shop=uuid(),shopB=uuid(),customer=uuid(),customerB=uuid(),archived=uuid(),
    product=uuid(),oldProduct=uuid();
  const signins=new Map<string,string>();
  for(const [user,name] of [[who,'owner'],[cashier,'cashier'],[foreign,'other']] as const){
    const token=uuid()+uuid();
    signins.set(name,'ozzyl_session='+token);
    await owner.query(`INSERT INTO users
      (id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,$3,'QA',now())`,
      [user,'a00-ri57-'+name+'-'+uuid()+'@example.invalid',name]);
    await owner.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'1 day\')',
      [createHash('sha256').update(token).digest('hex'),user]);
  }
  for(const [shopId,user,suffix] of [[shop,who,'a'],[shopB,foreign,'b']] as const){
    await owner.query(
      "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
      [shopId,'a00-ri57-'+suffix+'-'+uuid().slice(0,12),'QA Shop',user]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
      [shopId,user]);
  }
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
    [shop,cashier]);
  async function tenant<T>(id:string,work:()=>Promise<T>):Promise<T>{
    await owner.query('BEGIN');
    try{
      await owner.query("SELECT set_config('app.shop_id',$1,true)",[id]);
      const result=await work();
      await owner.query('COMMIT');return result;
    }catch(e){await owner.query('ROLLBACK').catch(()=>undefined);throw e;}
  }
  await tenant(shop,async()=>{
    await owner.query("INSERT INTO customers(id,shop_id,name,phone) VALUES($1,$2,'Owner consent fixture','+8801712345678')",
      [customer,shop]);
    await owner.query("INSERT INTO customers(id,shop_id,name,phone,active) VALUES($1,$2,'Archived consent fixture','+8801712345679',false)",
      [archived,shop]);
    await owner.query(`INSERT INTO catalog_products
       (id,shop_id,name,unit_price_minor,track_stock,stock_on_hand,unit_code)
       VALUES($1,$2,'COGS verified inventory',5000,true,10,'PCS')`,[product,shop]);
    await owner.query(`INSERT INTO catalog_products
       (id,shop_id,name,unit_price_minor,track_stock,stock_on_hand,unit_code)
       VALUES($1,$2,'COGS unknown inventory',5000,true,4,'PCS')`,[oldProduct,shop]);
    await owner.query(`INSERT INTO stock_movements
       (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason)
       VALUES($1,$2,$3,'INITIAL',10,0,10,'Initial unknown stock')`,[shop,product,who]);
  });
  await tenant(shopB,()=>owner.query(
    "INSERT INTO customers(id,shop_id,name,phone) VALUES($1,$2,'Other shop consent','+8801712345678')",
    [customerB,shopB]));

  app=await (await import('../src/app.js')).buildApp();
  await app.ready();
  const endpoint=(shopId:string,customerId:string)=>
    '/api/shops/'+shopId+'/customers/'+customerId+'/marketing-consent';
  async function call(method:'GET'|'POST',actor:string,shopId=shop,customerId=customer,
    body?:unknown){
    return app!.inject({method,url:endpoint(shopId,customerId)+
      (method==='GET'?'?purpose=PROMOTIONAL_OFFERS':''),
      headers:{...(signins.has(actor)?{cookie:signins.get(actor)!}:{}),
        'x-ozzyl-client':'1','content-type':'application/json'},
      ...(body===undefined?{}:{payload:JSON.stringify(body)})});
  }
  assert.equal((await call('GET','anonymous')).statusCode,401);
  assert.equal((await call('GET','cashier')).statusCode,403);
  assert.equal((await call('GET','other')).statusCode,403);
  const initial=await call('GET','owner');
  assert.equal(initial.statusCode,200,initial.body);
  assert.equal(initial.json().consents.SMS.eligible,false);
  assert.equal(initial.json().consents.EMAIL.eligible,false);
  const newKey=uuid();
  const command={decision:'OPT_IN',channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
    commandId:newKey,affirmative:true,expectedRevision:null,
    noticeVersion:'ozzyl-consent-bn-v1'};
  assert.equal((await call('POST','owner',shop,customer,
    {...command,affirmative:false})).statusCode,422);
  assert.equal((await call('POST','cashier',shop,customer,command)).statusCode,403);
  const foreignConsentWrite=await call('POST','owner',shop,customerB,command);
  assert.equal(foreignConsentWrite.statusCode,404,foreignConsentWrite.body);
  const first=await call('POST','owner',shop,customer,command);
  assert.equal(first.statusCode,200,first.body);
  assert.equal(first.json().consent.eligible,true);
  const replay=await call('POST','owner',shop,customer,command);
  assert.equal(replay.statusCode,200,replay.body);
  // Two independently authenticated Owner requests race for the same EMAIL
  // scope/revision. Row lock + optimistic revision must serialize to 1 event.
  const emailBase={...command,channel:'EMAIL' as const};
  const [emailOne,emailTwo]=await Promise.all([
    call('POST','owner',shop,customer,{...emailBase,commandId:uuid()}),
    call('POST','owner',shop,customer,{...emailBase,commandId:uuid()})
  ]);
  assert.deepEqual([emailOne.statusCode,emailTwo.statusCode].sort(),[200,409]);
  const emailEvents=await tenant(shop,()=>owner.query(
    "SELECT count(*)::int AS n FROM marketing_consent_events WHERE shop_id=$1 AND customer_id=$2 AND channel='EMAIL' AND purpose='PROMOTIONAL_OFFERS'",
    [shop,customer]));
  assert.equal(emailEvents.rows[0].n,1);
  assert.equal((await call('POST','owner',shop,customer,{
    decision:'REVOKE',channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
    commandId:newKey})).statusCode,409);
  const withdrawal=await call('POST','owner',shop,customer,{
    decision:'REVOKE',channel:'SMS',purpose:'PROMOTIONAL_OFFERS',commandId:uuid()});
  assert.equal(withdrawal.statusCode,200,withdrawal.body);
  assert.equal(withdrawal.json().consent.eligible,false);
  const staleReplay=await call('POST','owner',shop,customer,command);
  assert.equal(staleReplay.statusCode,200,staleReplay.body);
  assert.equal(staleReplay.json().consent.eligible,false);
  assert.equal((await call('POST','owner',shop,customer,{...command,
    commandId:uuid()})).statusCode,409);
  const archivedView=await call('GET','owner',shop,archived);
  assert.equal(archivedView.statusCode,200,archivedView.body);
  assert.equal(archivedView.json().consents.SMS.status,'ARCHIVED');
  const foreignView=await call('GET','other',shopB,customerB);
  assert.equal(foreignView.statusCode,200,foreignView.body);
  assert.equal(foreignView.json().consents.SMS.eligible,false);
  const evidence=await tenant(shop,()=>owner.query(
    "SELECT decision,revision FROM marketing_consent_events WHERE shop_id=$1 AND customer_id=$2 AND channel='SMS' ORDER BY revision",
    [shop,customer]));
  assert.deepEqual(evidence.rows.map(x=>x.decision),['OPT_IN','REVOKE']);
  assert.deepEqual(evidence.rows.map(x=>String(x.revision)),['1','2']);
  const noLeak=await scopedTx(shop,tx=>tx.query(
    'SELECT id FROM marketing_consent_events WHERE shop_id=$1',[shopB]),
    {isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(noLeak.rowCount,0);
  await assert.rejects(scopedTx(shop,tx=>tx.query(
    "UPDATE marketing_consent_events SET decision='OPT_IN' WHERE shop_id=$1",
    [shop])),()=>true);
  console.log('A00_MARKETING_CONSENT_REAL_RLS_AND_REVOKE_PASS');

  const valuation=await tenant(shop,()=>owner.query(
    'SELECT unknown_base::text,known_asset_minor::text FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2',
    [shop,product]));
  assert.equal(valuation.rows[0]?.unknown_base,'10');
  const coverageBefore=await app.inject({method:'GET',
    url:'/api/shops/'+shop+'/retail/cogs/coverage',headers:{cookie:signins.get('owner')!}});
  assert.equal(coverageBefore.statusCode,200,coverageBefore.body);
  assert.equal(coverageBefore.json().items.find((x:{productId:string})=>x.productId===product).coverage,'UNKNOWN');
  const openingUrl='/api/shops/'+shop+'/retail/cogs/opening-evidence';
  const openingBody={productId:product,physicalBaseUnits:'10',approvedAssetMinor:'1000',
    evidenceReference:'Physical stock count proof A00',affirmative:true};
  const cashierDenied=await app.inject({method:'POST',url:openingUrl,
    headers:{cookie:signins.get('cashier')!,'x-ozzyl-client':'1','content-type':'application/json'},
    payload:JSON.stringify(openingBody)});
  assert.equal(cashierDenied.statusCode,403);
  const mismatched=await app.inject({method:'POST',url:openingUrl,
    headers:{cookie:signins.get('owner')!,'x-ozzyl-client':'1','content-type':'application/json'},
    payload:JSON.stringify({...openingBody,physicalBaseUnits:'9'})});
  assert.equal(mismatched.statusCode,409,mismatched.body);
  const approvedHttp=await app.inject({method:'POST',url:openingUrl,
    headers:{cookie:signins.get('owner')!,'x-ozzyl-client':'1','content-type':'application/json'},
    payload:JSON.stringify(openingBody)});
  assert.equal(approvedHttp.statusCode,201,approvedHttp.body);
  assert.equal(approvedHttp.json().physicalStockChanged,false);
  assert.equal(approvedHttp.json().moneyPosted,false);
  const duplicateOpening=await app.inject({method:'POST',url:openingUrl,
    headers:{cookie:signins.get('owner')!,'x-ozzyl-client':'1','content-type':'application/json'},
    payload:JSON.stringify(openingBody)});
  assert.equal(duplicateOpening.statusCode,409,duplicateOpening.body);
  const approved=await tenant(shop,()=>owner.query(
    'SELECT unknown_base::text,known_asset_minor::text FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2',
    [shop,product]));
  assert.deepEqual([approved.rows[0]?.unknown_base,approved.rows[0]?.known_asset_minor],['0','1000']);
  const invoice=uuid(),line=uuid(),unknownLine=uuid();
  await tenant(shop,async()=>{
    await owner.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor)
      VALUES($1,$2,101,$3,'POSTED',10000,10000)`,[invoice,shop,who]);
    for(const [id,p,no,name] of [[line,product,1,'COGS verified inventory'],
      [unknownLine,oldProduct,2,'COGS unknown inventory']] as const)
      await owner.query(`INSERT INTO invoice_lines(id,shop_id,invoice_id,line_no,description,
        quantity,unit_price_minor,total_minor,product_id)
        VALUES($1,$2,$3,$4,$5,1,5000,5000,$6)`,[id,shop,invoice,no,name,p]);
    await owner.query('UPDATE catalog_products SET stock_on_hand=8 WHERE shop_id=$1 AND id=$2',
      [shop,product]);
    await owner.query('UPDATE catalog_products SET stock_on_hand=3 WHERE shop_id=$1 AND id=$2',
      [shop,oldProduct]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
       reason,invoice_line_id)
      VALUES($1,$2,$3,'SALE',-2,10,8,'Recorded stock sale',$4)`,
      [shop,product,who,line]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
       reason,invoice_line_id)
      VALUES($1,$2,$3,'SALE',-1,4,3,'Legacy unknown stock sale',$4)`,
      [shop,oldProduct,who,unknownLine]);
    // Cash-counter immediate sale, not a pending tracked delivery.
    await owner.query('UPDATE invoice_lines SET requires_delivery=false WHERE shop_id=$1 AND invoice_id=$2',
      [shop,invoice]);
  });
  const cost=await tenant(shop,()=>owner.query(`
    SELECT cost_minor::text,unknown_reason,source_evidence
      FROM cogs_stock_events WHERE shop_id=$1 AND invoice_line_id=$2
      AND kind='SALE'`,[shop,line]));
  assert.equal(cost.rowCount,1);
  assert.equal(cost.rows[0].cost_minor,'200');
  assert.equal(cost.rows[0].unknown_reason,null);
  assert.ok(cost.rows[0].source_evidence.length>=1);
  const unverified=await tenant(shop,()=>owner.query(`
    SELECT cost_minor::text,unknown_reason
      FROM cogs_stock_events WHERE shop_id=$1 AND invoice_line_id=$2
      AND kind='SALE'`,[shop,unknownLine]));
  assert.equal(unverified.rows[0]?.cost_minor,null);
  assert.equal(unverified.rows[0]?.unknown_reason,'MIXED_UNKNOWN_STOCK');
  // A real physically returned/inspected unit recovers its own ORIGINAL
  // immutable sale COGS (half-up cumulative), not today's catalog cost.
  const partialReturnId=uuid();
  await tenant(shop,async()=>{
    await owner.query(`INSERT INTO invoice_order_partial_returns
      (id,shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
      VALUES($1,$2,$3,$4,2500,0,'Owner inspected actual returned product')`,
      [partialReturnId,shop,invoice,who]);
    await owner.query(`INSERT INTO invoice_order_partial_return_lines
      (shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,
       unhanded_quantity,received_quantity,released_pieces,restocked_pieces,
       credit_minor,inspected,restockable)
      VALUES($1,$2,$3,$4,1,0,1,0,1,2500,true,true)`,
      [shop,partialReturnId,invoice,line]);
    await owner.query('UPDATE catalog_products SET stock_on_hand=9 WHERE shop_id=$1 AND id=$2',
      [shop,product]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
       after_pieces,reason,invoice_line_id,order_partial_return_id)
      VALUES($1,$2,$3,'RETURN',1,8,9,'Inspected restockable physical return',$4,$5)`,
      [shop,product,who,line,partialReturnId]);
  });
  const returnCogs=await tenant(shop,()=>owner.query(`
    SELECT cost_minor::text,unknown_reason,source_evidence
    FROM cogs_stock_events WHERE shop_id=$1 AND invoice_line_id=$2 AND kind='RETURN'`,
    [shop,line]));
  assert.equal(returnCogs.rowCount,1);
  assert.equal(returnCogs.rows[0].cost_minor,'100');
  assert.equal(returnCogs.rows[0].unknown_reason,null);
  assert.ok(returnCogs.rows[0].source_evidence.length>=1);
  const after=await tenant(shop,()=>owner.query(`
    SELECT on_hand_base::text,known_asset_minor::text FROM cogs_product_valuations
    WHERE shop_id=$1 AND product_id=$2`,[shop,product]));
  assert.deepEqual([after.rows[0]?.on_hand_base,after.rows[0]?.known_asset_minor],['9','900']);
  const invoiceCost=await app.inject({method:'GET',
    url:'/api/shops/'+shop+'/retail/cogs/invoices/'+invoice,
    headers:{cookie:signins.get('owner')!}});
  assert.equal(invoiceCost.statusCode,200,invoiceCost.body);
  assert.equal(invoiceCost.json().coverage,'UNKNOWN'); // one unvalued line must not fake full profit
  assert.equal(invoiceCost.json().verifiedProfit,false);
  assert.equal(invoiceCost.json().physicalReturnCostRecoveredMinor,'100');
  assert.equal(invoiceCost.json().netPhysicalCogsMinor,null); // second line unknown
  assert.equal(invoiceCost.json().lines.find(
    (x:{invoiceLineId:string})=>x.invoiceLineId===line)?.originalPhysicalExitCostMinor,'200');
  assert.equal(invoiceCost.json().lines.find(
    (x:{invoiceLineId:string})=>x.invoiceLineId===unknownLine)?.originalPhysicalExitCostMinor,null);
  const cashierCost=await app.inject({method:'GET',
    url:'/api/shops/'+shop+'/retail/cogs/invoices/'+invoice,
    headers:{cookie:signins.get('cashier')!}});
  assert.equal(cashierCost.statusCode,403);
  // RI-06 source-backed gross margin: a verified one-item sale and a second
  // invoice with an unknown COGS item must NOT be pooled into a fake shop profit.
  const marginInvoice=uuid(),marginLine=uuid();
  await tenant(shop,async()=>{
    await owner.query(`INSERT INTO invoices
      (id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor)
      VALUES($1,$2,103,$3,'POSTED',7000,7000)`,[marginInvoice,shop,who]);
    await owner.query(`INSERT INTO invoice_lines
      (id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery)
      VALUES($1,$2,$3,1,'Verified RI06 sale',1,7000,7000,$4,false)`,
      [marginLine,shop,marginInvoice,product]);
    await owner.query('UPDATE catalog_products SET stock_on_hand=8 WHERE shop_id=$1 AND id=$2',
      [shop,product]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
       reason,invoice_line_id)
      VALUES($1,$2,$3,'SALE',-1,9,8,'Verified RI06 physical sale',$4)`,
      [shop,product,who,marginLine]);
  });
  const marginPath='/api/shops/'+shop+'/retail/cogs/verified-margin?days=30&page=1&limit=20';
  async function marginFor(who:string,url=marginPath){
    return app!.inject({method:'GET',url,
      headers:{...(signins.has(who)?{cookie:signins.get(who)!}:{})}});
  }
  assert.equal((await marginFor('anonymous')).statusCode,401);
  assert.equal((await marginFor('cashier')).statusCode,403);
  assert.equal((await marginFor('other')).statusCode,403);
  const margin=await marginFor('owner');
  assert.equal(margin.statusCode,200,margin.body);
  const marginResult=margin.json();
  assert.equal(marginResult.auditedNetProfit,false);
  assert.equal(marginResult.coverageBasis,'CURRENT_PAGE_ONLY');
  const verifiedRow=marginResult.invoices.find((x:{invoiceId:string})=>x.invoiceId===marginInvoice);
  const unknownRow=marginResult.invoices.find((x:{invoiceId:string})=>x.invoiceId===invoice);
  assert.equal(verifiedRow?.coverage,'KNOWN');
  assert.equal(verifiedRow?.netRevenueMinor,'7000');
  assert.equal(verifiedRow?.netPhysicalCogsMinor,'100');
  assert.equal(verifiedRow?.grossMarginMinor,'6900');
  assert.equal(verifiedRow?.netProfitMinor,null);
  assert.equal(unknownRow?.coverage,'MISSING_SALE_COGS');
  assert.equal(unknownRow?.grossMarginMinor,null);
  assert.equal(marginResult.verifiedInvoicesOnPage,1);
  assert.ok(marginResult.unknownInvoicesOnPage>=1);
  const marginForeign=await app.inject({method:'GET',
    url:'/api/shops/'+shopB+'/retail/cogs/verified-margin?days=30',
    headers:{cookie:signins.get('owner')!}});
  assert.equal(marginForeign.statusCode,403);
  assert.equal((await marginFor('owner',marginPath+'&oops=1')).statusCode,422);

  assert.equal((await scopedTx(shop,tx=>tx.query('SELECT id FROM cogs_stock_events WHERE shop_id=$1',
    [shopB]),{isolation:'REPEATABLE READ',readOnly:true})).rowCount,0);
  await assert.rejects(scopedTx(shop,tx=>tx.query(
    'UPDATE cogs_stock_events SET cost_minor=999 WHERE shop_id=$1',[shop])),()=>true);
  // The app role needs valuation DML for nested stock triggers, but direct
  // SQL must not forge a fake "KNOWN" asset/cost basis.
  await assert.rejects(scopedTx(shop,tx=>tx.query(
    'UPDATE cogs_product_valuations SET known_asset_minor=999 WHERE shop_id=$1 AND product_id=$2',
    [shop,product])),/COGS_DIRECT_VALUATION_WRITE_DENIED/);
  await assert.rejects(scopedTx(shop,tx=>tx.query(
    "INSERT INTO cogs_product_valuations(shop_id,product_id,unit_code,on_hand_base,unknown_base,known_asset_minor) VALUES($1,$2,'PCS',1,0,100)",
    [shop,oldProduct])),()=>true);
  await assert.rejects(scopedTx(shop,tx=>tx.query(`
    INSERT INTO cogs_stock_events
      (shop_id,product_id,stock_movement_id,kind,physical_base,
       on_hand_before,on_hand_after,valuation_version,asset_before,asset_after,
       unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence)
    SELECT shop_id,product_id,stock_movement_id,kind,physical_base,
       on_hand_before,on_hand_after,valuation_version,asset_before,asset_after,
       unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence
    FROM cogs_stock_events WHERE shop_id=$1 LIMIT 1`,[shop])),
    /COGS_DIRECT_SNAPSHOT_INSERT_DENIED/);

  // Deliberately break the OPTIONAL cost sidecar INSERT permission, then run the
  // real immediate stock-sale engine. The valid billing/stock movement MUST still
  // commit; an incomplete COGS event is never silently promoted to known cost.
  const laterInvoice=uuid(),laterLine=uuid();
  await tenant(shop,async()=>{
    await owner.query(`INSERT INTO invoices
      (id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor)
      VALUES($1,$2,102,$3,'POSTED',5000,5000)`,[laterInvoice,shop,who]);
    await owner.query(`INSERT INTO invoice_lines
      (id,shop_id,invoice_id,line_no,description,quantity,
       unit_price_minor,total_minor,product_id)
      VALUES($1,$2,$3,1,'COGS verified inventory',1,5000,5000,$4)`,
      [laterLine,shop,laterInvoice,product]);
  });
  await owner.query('REVOKE INSERT ON cogs_stock_events FROM ozzyl_app');
  const {applyReservationAwareImmediateSale}=await import('../src/order-stock-engine.js');
  await scopedTx(shop,tx=>applyReservationAwareImmediateSale(tx,shop,who,
    [{productId:product,description:'COGS verified inventory',
      quantity:'1',invoiceLineId:laterLine}]));
  const validSale=await scopedTx(shop,tx=>tx.query<{stock_on_hand:string}>(`
    SELECT stock_on_hand::text FROM catalog_products
    WHERE shop_id=$1 AND id=$2`,[shop,product]),
    {isolation:'REPEATABLE READ',readOnly:true});
  // RI-06's extra verified SALE has already moved stock 9 -> 8; the fail-open
  // SALE must still decrement it once, to 7, even without a COGS sidecar write.
  assert.equal(validSale.rows[0]?.stock_on_hand,'7');
  const missingCogs=await tenant(shop,()=>owner.query(`
    SELECT count(*)::int AS n FROM cogs_stock_events
    WHERE shop_id=$1 AND invoice_line_id=$2`,[shop,laterLine]));
  assert.equal(missingCogs.rows[0].n,0);
  console.log('A00_COGS_KNOWN_UNKNOWN_AND_FAIL_OPEN_SALE_PASS');
});
