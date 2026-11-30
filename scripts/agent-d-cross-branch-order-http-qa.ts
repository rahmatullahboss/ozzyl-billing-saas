/** Explicitly isolated native certification of the proposed cross-branch original writer. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
  if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
const combined=process.env.A00_FINAL_COMBINED_QA==='YES';
if(process.env.NODE_ENV==='production'||process.env.AGENT_D_CROSS_BRANCH_QA!=='YES'||(combined?!/^55\d{3}$/.test(process.env.G16_QA_PORT??''):!['55974','55975'].includes(process.env.G16_QA_PORT??'')))
  throw Error('DISPOSABLE_QA_REQUIRED');
const target='127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,
  DATABASE_OWNER_URL:'postgres://postgres@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,
  CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',OZZYL_G16_AUTO_EXPIRY_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,cashier,branchA,branchB,shelfA,shelfB,sku,shelfC]=Array.from({length:9},()=>randomUUID());
const [ownerToken,cashierToken]=[randomUUID()+randomUUID(),randomUUID()+randomUUID()];
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
async function seed(fn:(tx:pg.PoolClient)=>Promise<void>){
  const tx=await db.connect();
  try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);await fn(tx);await tx.query('COMMIT');}
  catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
}
try{
  const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regprocedure('public.g16_cross_branch_order_admitted()') marker")).rows[0];
  assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);if(combined){assert.ok(proof.marker);assert.ok((await db.query("SELECT to_regprocedure('public.g16_cross_branch_partial_return_ready()') AS marker")).rows[0].marker);}else assert.equal(proof.marker,null);
  const functions=['g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)','g16_restore_original_multilocation_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)','g16_release_original_paid_unhanded_return(uuid,uuid,uuid,uuid,text,bigint,uuid)'];
  const metadata=async()=> (await db.query(`SELECT p.oid::regprocedure::text signature,pg_get_userbyid(p.proowner) owner,proacl,prosecdef,proconfig FROM pg_proc p
    WHERE p.oid=ANY(ARRAY(SELECT to_regprocedure(x)::oid FROM unnest($1::text[]) x)) ORDER BY signature`,[functions])).rows;
  const original=await metadata();assert.equal(original.length,3);
  await seed(async tx=>{
    for(const [id,token] of [[owner,ownerToken],[cashier,cashierToken]]){
      await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Cross branch QA','synthetic',now())",[id,id+'@example.invalid']);
      await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
    }
    await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Cross branch QA',$3,now()+interval '30 days')",[shop,'cross-'+shop.slice(0,13),owner]);
    await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",[shop,owner,cashier]);
    for(const [branch,shelf,code,qty] of [[branchA,shelfA,'ISSUE',6],[branchB,shelfB,'PICKUP',4]]){
      await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$3,$4)",[shop,branch,code,owner]);
      await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,active,granted_by,grant_revision) VALUES($1,$2,$3,true,$4,1)",[shop,branch,cashier,owner]);
      await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,'SALEABLE',$5)",[shop,shelf,branch,code,owner]);
    }
    await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'ISSUE2','Issue second shelf','SALEABLE',$4)",[shop,shelfC,branchA,owner]);
    await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Cross branch PCS',100,true,true,10,0)",[shop,sku]);
    for(const [shelf,qty] of [[shelfA,4],[shelfB,4],[shelfC,2]]){
      await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,$4,0)",[shop,shelf,sku,qty]);
      await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,$5,$5,0,0,0,$6)",[shop,shelf,sku,randomUUID(),qty,owner]);
    }
    await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
  });
  const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
  let seq=0;
  const send=(path:string,body?:object,key=randomUUID(),token=ownerToken)=>app!.inject({
    method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.239.2.'+(++seq),
    headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
  const ok=(r:Awaited<ReturnType<typeof send>>)=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
  const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  const draft={branchId:branchA,sourceLocationId:shelfA,lineSources:[{lineNo:2,sourceLocationId:shelfB}],
    customer:{name:'Cross QA',phone:'01712345678'},lines:['3','2'].map(quantity=>({description:'Cross branch PCS',quantity,unitPriceMinor:100,productId:sku,requiresDelivery:true})),
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[] as object[]};
  const balances=async()=> (await db.query("SELECT location_id,physical_base::int physical,reserved_base::int reserved FROM location_stock WHERE shop_id=$1 AND product_id=$2 ORDER BY location_id",[shop,sku])).rows;
  const initial=await balances();
  if(!combined){
   const before=await send('/orders',draft);assert.equal(before.statusCode,409,before.body);
   assert.deepEqual(await balances(),initial);
   await db.query(await readFile(new URL('../sql/candidates/agent_d_g16_cross_branch_order_UNNUMBERED.sql',import.meta.url),'utf8'));
  }
  assert.deepEqual(await metadata(),original,'Original writer owner, ACL, search path and security definer unchanged');
  const locations=ok(await send('/inventory-locations'));
  assert.equal(locations.crossBranchOrderReady,true);assert.equal(locations.splitOrderReady,combined);
  assert.equal(ok(await send('/inventory-locations',undefined,randomUUID(),cashierToken)).crossBranchOrderReady,false);
  ok(await send('/retail/cogs/opening-evidence',{productId:sku,physicalBaseUnits:'10',approvedAssetMinor:'400',affirmative:true,evidenceReference:'Synthetic cross-branch opening valuation'}));
  for(const [bad,token] of [[draft,cashierToken],[{...draft,handoverMethod:'TAKE_NOW'},ownerToken],[{...draft,lineSources:[{lineNo:1,sourceLocationId:shelfB},{lineNo:2,sourceLocationId:shelfB}]},ownerToken],
    [{...draft,lines:[draft.lines[0],{...draft.lines[1],quantity:'5'}]},ownerToken]] as const){
    const denied=await send('/orders',bad,randomUUID(),token);
    assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await balances(),initial);
  }
  // On the admitted all-remote candidate, the original owner may reserve a remote-only shape; validate deferred constraints then roll back the synthetic order. Earlier schemas must still reject it.
  const direct=new pg.Client({connectionString:process.env.DATABASE_URL});
  await direct.connect();
  try{
    await direct.query('BEGIN');await direct.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const inv=(await direct.query(`INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,
      issue_branch_id,handover_method,delivery_stage,expected_delivery_on,customer_name,customer_phone)
      VALUES($1,999999,$2,100,0,true,$3,'PICKUP_LATER','PENDING',$4,'Direct QA','01712345678') RETURNING id`,[shop,owner,branchA,today])).rows[0].id;
    const line=(await direct.query(`INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,unit_code,requires_delivery)
      VALUES($1,$2,1,'Cross branch PCS',1,100,100,$3,'PCS',true) RETURNING id`,[shop,inv,sku])).rows[0].id;
    await direct.query('SELECT public.g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,$7,1,$8,NULL,NULL)',
      [shop,inv,line,shelfB,owner,createHash('sha256').update(ownerToken).digest('hex'),'OWNER','RESERVE']);
    if(combined){
      await direct.query('SET CONSTRAINTS ALL IMMEDIATE');
      await direct.query('ROLLBACK');
    }else await assert.rejects(direct.query('COMMIT'),/G16_CROSS_BRANCH_ISSUE_SOURCE_REQUIRED/);
  }finally{await direct.query('ROLLBACK').catch(()=>undefined);await direct.end();}
  assert.deepEqual(await balances(),initial);
  console.log('PASS schema readiness, delegated access, immediate-sale denial, direct invalid commit and insufficient-stock rollback');
  const created=ok(await send('/orders',draft)),id=created.order.invoiceId;
  const lineIds=created.order.lineItems.map((x:{id:string})=>x.id);
  assert.deepEqual(created.g16HandoverLineSources.map((s:any)=>[s.invoiceLineId,s.branchId,s.locationId]),
    [[lineIds[0],branchA,shelfA],[lineIds[1],branchB,shelfB]]);
  const claims=(await db.query("SELECT source_location_id,reserved_pieces::int n FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no",[shop,id])).rows;
  assert.deepEqual(claims,[{source_location_id:shelfA,n:3},{source_location_id:shelfB,n:2}]);
  const cancelPath='/orders/'+id+'/cancel';
  const cancelled=ok(await send(cancelPath,{reason:'Original cross-branch cancellation'}));assert.equal(cancelled.order.status,'VOIDED');
  assert.deepEqual(await balances(),initial);
  console.log('PASS exact cross-branch reservation and original unpaid cancellation');
  const payment={amountMinor:150,method:'MANUAL_BANK',receivedOn:today,branchId:branchB};
  const paid=ok(await send('/orders',{...draft,initialPayments:[payment]})),pid=paid.order.invoiceId;
  const [l1,l2]=paid.order.lineItems;
  const handPath='/orders/'+pid+'/handovers';
  const items=[{invoiceLineId:l1.id,quantity:'1'},{invoiceLineId:l2.id,quantity:'2'}];
  const beforeHand=await balances();
  const mixed=await send(handPath,{items,handedOverOn:today});assert.equal(mixed.statusCode,422,mixed.body);
  assert.deepEqual(await balances(),beforeHand);
  const h1=ok(await send(handPath,{items:[items[0]],handedOverOn:today}));
  const h2key=randomUUID(),h2body={items:[items[1]],handedOverOn:today};
  const h2=ok(await send(handPath,h2body,h2key));
  const h2retry=ok(await send(handPath,h2body,h2key));
  assert.equal(h2.newHandoverId,h2retry.newHandoverId);
  assert.equal(h1.g16HandoverLineSources.length,2);
  assert.deepEqual(h1.g16HandoverLineSources,h2.g16HandoverLineSources);
  const handovers=(await db.query("SELECT id,handover_branch_id FROM invoice_handovers WHERE shop_id=$1 AND invoice_id=$2",[shop,pid])).rows;
  assert.deepEqual(new Map(handovers.map(h=>[h.id,h.handover_branch_id])),new Map([[h1.newHandoverId,branchA],[h2.newHandoverId,branchB]]));
  assert.deepEqual((await db.query("SELECT issue_branch_id,paid_minor::int paid FROM invoices WHERE shop_id=$1 AND id=$2",[shop,pid])).rows[0],{issue_branch_id:branchA,paid:150});
  assert.equal((await db.query("SELECT collected_branch_id FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2",[shop,pid])).rows[0].collected_branch_id,branchB);
  console.log('PASS distinct physical handover branches, immutable issue/collection and same-key replay');
  const detail=ok(await send('/orders/'+pid));
  assert.equal(detail.g16FullReturnLineLocations.length,2);assert.equal(detail.g16PartialReturnEnabled,combined);
  const ret={scope:'FULL_RETURN',confirmed:true,reason:'Inspected physical cross-branch return',expectedCreditMinor:500,refundAmountMinor:150,
    method:'MANUAL_BANK',branchId:branchB,receivedItems:[{invoiceLineId:l1.id,quantity:'1',inspected:true,returnLocationId:shelfA},{invoiceLineId:l2.id,quantity:'2',inspected:true,returnLocationId:shelfB}]};
  const returnPath='/orders/'+pid+'/returns';
  const beforeRet=await balances();
  const badReturn=await send(returnPath,{...ret,receivedItems:[ret.receivedItems[0],{...ret.receivedItems[1],returnLocationId:shelfA}]});
  assert.equal(badReturn.statusCode,422,badReturn.body);assert.deepEqual(await balances(),beforeRet);
  const key=randomUUID(),response=ok(await send(returnPath,ret,key)),retry=ok(await send(returnPath,ret,key));
  assert.equal(response.returnId,retry.returnId);assert.equal(response.physicalRestockedPieces,3);assert.deepEqual(response.releasedByProduct,[{productId:sku,pieces:2}]);
  assert.deepEqual(await balances(),initial);
  assert.deepEqual((await db.query("SELECT on_hand_base::int physical,unknown_base::int unknown,known_asset_minor::int asset FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,sku])).rows[0],{physical:10,unknown:0,asset:400});
  console.log('PASS inspected original-shelf return, wrong-source rollback, COGS restoration and refund replay');
  const unhanded=ok(await send('/orders',{...draft,initialPayments:[payment]}));
  const released=ok(await send('/orders/'+unhanded.order.invoiceId+'/returns',{...ret,receivedItems:[],reason:'Cancel paid unhanded cross-branch reservation'}));
  assert.equal(released.physicalRestockedPieces,0);
  assert.deepEqual(released.releasedByProduct,[{productId:sku,pieces:5}]);
  assert.deepEqual(await balances(),initial);
  console.log('PASS paid undelivered original reservation release and refund');
  console.log('AGENT_D_CROSS_BRANCH_ORDER 5/5 PASS');
  const partially=ok(await send('/orders',{...draft,initialPayments:[payment]})),partialId=partially.order.invoiceId;
  const [aLine,bLine]=partially.order.lineItems;
  const path='/orders/'+partialId;
  ok(await send(path+'/handovers',{items:[{invoiceLineId:aLine.id,quantity:'1'}],handedOverOn:today}));
  ok(await send(path+'/handovers',{items:[{invoiceLineId:bLine.id,quantity:'2'}],handedOverOn:today}));
  const partialBase={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Inspected cross-branch partial return',expectedCreditBeforeMinor:0,
    expectedCreditMinor:100,refundAmountMinor:0,returnLocationId:shelfB,
    items:[{invoiceLineId:bLine.id,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]};
  const beforePartial=await balances();
  if(!combined){
   assert.equal(ok(await send(path)).g16PartialReturnEnabled,false);
   const notReady=await send(path+'/returns',partialBase);
   assert.equal(notReady.statusCode,409,notReady.body);
   assert.deepEqual(await balances(),beforePartial);
  }
  const signature='public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)';
  const partialACL=async()=> (await db.query("SELECT pg_get_userbyid(proowner) owner,proacl,prosecdef,proconfig FROM pg_proc WHERE oid=to_regprocedure($1)",[signature])).rows[0];
  const originalPartialACL=await partialACL();assert.ok(originalPartialACL);
  if(!combined)await db.query(await readFile(new URL('../sql/candidates/agent_d_g16_cross_branch_partial_return_UNNUMBERED.sql',import.meta.url),'utf8'));
  assert.deepEqual(await partialACL(),originalPartialACL);
  assert.equal(ok(await send(path)).g16PartialReturnEnabled,true);
  for(const bad of [{...partialBase,returnLocationId:shelfA},{...partialBase,returnLocationId:undefined},
    {...partialBase,expectedCreditMinor:200,items:[...partialBase.items,{invoiceLineId:aLine.id,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]}]){
    const denied=await send(path+'/returns',bad);assert.equal(denied.statusCode,422,denied.body);assert.deepEqual(await balances(),beforePartial);
  }
  const quote=ok(await send(path+'/returns/preview',{scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:partialBase.items}));
  assert.equal(quote.expectedCreditMinor,100);
  const k=randomUUID(),pair=await Promise.all([send(path+'/returns',partialBase,k),send(path+'/returns',partialBase,k)]);
  const first=ok(pair[0]);assert.equal(ok(pair[1]).returnId,first.returnId);
  assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201]);
  assert.equal(first.effects[0].restockedPieces,1);
  assert.equal((await send(path+'/returns',partialBase)).statusCode,409);
  const localB=await balances();assert.equal(localB.find(x=>x.location_id===shelfB).physical,3);
  const second={...partialBase,expectedCreditBeforeMinor:100,expectedCreditMinor:300,refundAmountMinor:50,method:'MANUAL_BANK',branchId:branchA,returnLocationId:shelfA,
    items:[{invoiceLineId:aLine.id,quantity:'3',receivedQuantity:'1',inspected:true,restockable:true}]};
  assert.equal(ok(await send(path+'/returns',second)).effects[0].releasedPieces,2);
  const last={...partialBase,expectedCreditBeforeMinor:400,refundAmountMinor:100,method:'MANUAL_BANK',branchId:branchA};
  const terminal=ok(await send(path+'/returns',last));
  assert.equal(terminal.status,'REFUNDED');assert.equal(terminal.cumulativeCreditMinor,500);assert.equal(terminal.cumulativeRefundMinor,150);
  assert.equal(terminal.refundBranchId,branchA);assert.equal(terminal.allReturned,true);
  assert.deepEqual(await balances(),initial);
  assert.deepEqual((await db.query("SELECT on_hand_base::int physical,unknown_base::int unknown,known_asset_minor::int asset FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,sku])).rows[0],{physical:10,unknown:0,asset:400});
  const partialMovements=(await db.query(`SELECT l.source_location_id,m.location_id,m.delta_pieces::int quantity
    FROM stock_movements m JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
    WHERE m.shop_id=$1 AND l.invoice_id=$2 AND m.kind='RETURN' AND m.order_partial_return_id IS NOT NULL`,[shop,partialId])).rows;
  assert.equal(partialMovements.length,3);assert.ok(partialMovements.every(m=>m.source_location_id===m.location_id&&m.quantity===1));
  console.log('AGENT_D_CROSS_BRANCH_PARTIAL_RETURN 1/1 PASS: readiness, quote, wrong shelf/mixed denial, concurrent replay, repeated return and cancellation, terminal refund, exact original stock/COGS');
  const {runAuthorizedReservationExpiry}=await import('../src/branch/g16-expiry-worker.js');
  const expiryOrder=ok(await send('/orders',{...draft,reservationExpiresOn:today,autoReleaseReservation:true}));
  assert.equal(expiryOrder.order.autoReleaseReservation,true);
  const expiryId=expiryOrder.order.invoiceId;
  const orderedLines=expiryOrder.order.lineItems.map((l:{id:string})=>l.id).sort() as string[];
  const beforeExpiry=await balances();
  const login='g16_expiry_qa_'+randomUUID().replaceAll('-','').slice(0,12);
  await db.query('CREATE ROLE '+login+' LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION');
  await db.query('GRANT ozzyl_g16_expiry_executor TO '+login+' WITH INHERIT TRUE');
  const w=new pg.Pool({connectionString:'postgres://'+login+'@'+target,max:3});
  try{
    await db.query("INSERT INTO g16_expiry_worker_assignments(shop_id,login_oid,login_name,valid_until,approval_reference) SELECT $1,oid,rolname,now()+interval '1 day','Synthetic cross-branch operator grant' FROM pg_roles WHERE rolname=$2",[shop,login]);
    assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,10),[]);
    await seed(async tx=>{
      await tx.query('ALTER TABLE invoices DISABLE TRIGGER g16_original_expiry_guard');
      await tx.query("UPDATE invoices SET reservation_expires_on=((now() AT TIME ZONE 'Asia/Dhaka')::date-1) WHERE shop_id=$1 AND id=$2",[shop,expiryId]);
      await tx.query('ALTER TABLE invoices ENABLE TRIGGER g16_original_expiry_guard');
    });
    // The second ORIGINAL release deliberately fails; both shelves must remain reserved.
    await db.query("CREATE FUNCTION public.qa_cross_expiry_fail_second() RETURNS trigger LANGUAGE plpgsql AS $qa$ BEGIN IF NEW.source_kind='RELEASE' AND NEW.source_id::text=TG_ARGV[0] THEN RAISE EXCEPTION 'G16_QA_CROSS_BRANCH_SECOND_LINE' USING ERRCODE='23514'; END IF; RETURN NEW; END $qa$");
    try{
      assert.match(orderedLines[1],/^[0-9a-f-]{36}$/);
      await db.query("CREATE TRIGGER qa_cross_expiry_fail_second BEFORE INSERT ON public.location_stock_events FOR EACH ROW EXECUTE FUNCTION public.qa_cross_expiry_fail_second('"+orderedLines[1]+"')");
      assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,1),[{invoiceId:expiryId,result:'ERROR',code:'G16_QA_CROSS_BRANCH_SECOND_LINE'}]);
      assert.deepEqual(await balances(),beforeExpiry);
      assert.equal((await db.query("SELECT status FROM invoices WHERE shop_id=$1 AND id=$2",[shop,expiryId])).rows[0].status,'POSTED');
      assert.equal((await db.query("SELECT count(*)::int n FROM location_stock_events WHERE shop_id=$1 AND source_kind='RELEASE' AND source_id=ANY($2::uuid[])",[shop,orderedLines])).rows[0].n,0);
      assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_CANCELLED'",[shop,expiryId])).rows[0].n,0);
      assert.equal((await db.query("SELECT attempts FROM g16_expiry_attempt_state WHERE shop_id=$1 AND invoice_id=$2",[shop,expiryId])).rows[0].attempts,1);
    }finally{
      await db.query('DROP TRIGGER IF EXISTS qa_cross_expiry_fail_second ON public.location_stock_events');
      await db.query('DROP FUNCTION public.qa_cross_expiry_fail_second()');
    }
    assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,1),[],'retry cooldown enforced');
    await seed(async tx=>{await tx.query("UPDATE g16_expiry_attempt_state SET last_attempt_at=now()-interval '1 hour',retry_after=now()-interval '1 minute' WHERE shop_id=$1 AND invoice_id=$2",[shop,expiryId]);});
    const call=async()=>{const c=await w.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
      const result=await c.query("SELECT public.g16_expire_original_authorized_order($1,$2) AS result",[shop,expiryId]);await c.query('COMMIT');return result.rows[0].result;
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}};
    assert.deepEqual((await Promise.all([call(),call()])).sort(),['CLOSED','EXPIRED']);
    assert.deepEqual(await balances(),initial);
    assert.deepEqual((await db.query("SELECT status,void_branch_id,paid_minor::int paid FROM invoices WHERE shop_id=$1 AND id=$2",[shop,expiryId])).rows[0],
      {status:'VOIDED',void_branch_id:branchA,paid:0});
    const events=(await db.query("SELECT location_id,source_id,delta_reserved_base::int delta,delta_physical_base::int physical FROM location_stock_events WHERE shop_id=$1 AND source_kind='RELEASE' AND source_id=ANY($2::uuid[])",[shop,orderedLines])).rows;
    assert.equal(events.length,2);
    assert.deepEqual(new Map(events.map(e=>[e.location_id,[e.delta,e.physical]])),new Map([[shelfA,[-3,0]],[shelfB,[-2,0]]]));
    assert.equal((await db.query("SELECT count(*)::int n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2",[shop,expiryId])).rows[0].n,0);
    console.log('AGENT_D_CROSS_BRANCH_EXPIRY 1/1 PASS: both reservations rollback on second-shelf failure, cooldown, concurrent retry, exact single release and canonical void');
  }finally{await w.end();await db.query('DROP ROLE IF EXISTS '+login);}
  assert.equal(ok(await send('/inventory-locations')).splitOrderReady,true);
  assert.equal(ok(await send('/inventory-locations',undefined,randomUUID(),cashierToken)).splitOrderReady,false);
  const split={...draft,lineSources:undefined,lines:[{...draft.lines[0],quantity:'5'}],
    lineAllocations:[{lineNo:1,allocations:[{sourceLocationId:shelfA,quantity:'3'},{sourceLocationId:shelfB,quantity:'2'}]}]};
  const reject=async(body:object,token=ownerToken)=>{
    const denied=await send('/orders',body,randomUUID(),token);
    assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
    assert.deepEqual(await balances(),initial);
  };
  await reject(split,cashierToken);
  await reject({...split,handoverMethod:'TAKE_NOW'});
  await reject({...split,lineAllocations:[{lineNo:1,allocations:[{sourceLocationId:shelfA,quantity:'3'},{sourceLocationId:shelfA,quantity:'2'}]}]});
  await reject({...split,lineAllocations:[{lineNo:1,allocations:[{sourceLocationId:shelfA,quantity:'3'},{sourceLocationId:shelfB,quantity:'1'}]}]});
  await reject({...split,lineSources:[{lineNo:1,sourceLocationId:shelfA}]});
  await reject({...split,lines:[{...split.lines[0],quantity:'6'}],lineAllocations:[{lineNo:1,allocations:[{sourceLocationId:shelfA,quantity:'5'},{sourceLocationId:shelfB,quantity:'1'}]}]});
  await reject({...split,lines:[...split.lines,{...draft.lines[0],quantity:'1'}],discount:{mode:'FIXED',amountMinor:1}});
  const splitKey=randomUUID(),splitPair=await Promise.all([send('/orders',split,splitKey),send('/orders',split,splitKey)]);
  assert.deepEqual(splitPair.map(r=>r.statusCode).sort(),[200,201]);
  const logical=ok(splitPair[0]),logicalId=logical.order.invoiceId,logicalLines=logical.order.lineItems;
  assert.equal(ok(splitPair[1]).order.invoiceId,logicalId);
  assert.equal(logical.order.totalMinor,500);assert.equal(logicalLines.length,2);
  const expectedGroup={inputLineNo:1,productId:sku,quantity:'5',unitPriceMinor:100,parts:[
    {invoiceLineId:logicalLines[0].id,sourceLocationId:shelfA,quantity:'3'},
    {invoiceLineId:logicalLines[1].id,sourceLocationId:shelfB,quantity:'2'}]};
  assert.deepEqual(logical.g16SourceAllocationGroups,[expectedGroup]);
  assert.deepEqual(ok(await send('/orders/'+logicalId)).g16SourceAllocationGroups,[expectedGroup]);
  assert.equal((await db.query("SELECT count(*)::int n FROM line_location_reservations WHERE shop_id=$1 AND invoice_id=$2",[shop,logicalId])).rows[0].n,2);
  ok(await send('/orders/'+logicalId+'/handovers',{handedOverOn:today,items:[{invoiceLineId:logicalLines[1].id,quantity:'2'}]}));
  ok(await send('/orders/'+logicalId+'/handovers',{handedOverOn:today,items:[{invoiceLineId:logicalLines[0].id,quantity:'1'}]}));
  const splitReturn={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Original split allocation inspected return',expectedCreditBeforeMinor:0,expectedCreditMinor:200,refundAmountMinor:0,returnLocationId:shelfB,
    items:[{invoiceLineId:logicalLines[1].id,quantity:'2',receivedQuantity:'2',inspected:true,restockable:true}]};
  assert.equal(ok(await send('/orders/'+logicalId+'/returns',splitReturn)).effects[0].restockedPieces,2);
  const closedSplit=ok(await send('/orders/'+logicalId+'/returns',{...splitReturn,expectedCreditBeforeMinor:200,expectedCreditMinor:300,returnLocationId:shelfA,
    items:[{invoiceLineId:logicalLines[0].id,quantity:'3',receivedQuantity:'1',inspected:true,restockable:true}]}));
  assert.equal(closedSplit.allReturned,true);assert.deepEqual(await balances(),initial);
  assert.deepEqual(ok(await send('/orders/'+logicalId)).g16SourceAllocationGroups,[expectedGroup]);
  const same={...split,lineAllocations:[{lineNo:1,allocations:[{sourceLocationId:shelfA,quantity:'3'},{sourceLocationId:shelfC,quantity:'2'}]}]};
  const sameOrder=ok(await send('/orders',same)),sameId=sameOrder.order.invoiceId;
  const sameLines=sameOrder.order.lineItems;
  assert.equal(ok(await send('/orders/'+sameId)).g16PartialReturnEnabled,true);
  ok(await send('/orders/'+sameId+'/handovers',{handedOverOn:today,items:[{invoiceLineId:sameLines[1].id,quantity:'2'}]}));
  ok(await send('/orders/'+sameId+'/returns',{...splitReturn,returnLocationId:shelfC,items:[{invoiceLineId:sameLines[1].id,quantity:'2',receivedQuantity:'2',inspected:true,restockable:true}]}));
  const sameFinal=ok(await send('/orders/'+sameId+'/returns',{...splitReturn,returnLocationId:undefined,expectedCreditBeforeMinor:200,expectedCreditMinor:300,
    items:[{invoiceLineId:sameLines[0].id,quantity:'3',receivedQuantity:'0',inspected:false,restockable:false}]}));
  assert.equal(sameFinal.allReturned,true);assert.deepEqual(await balances(),initial);
  assert.deepEqual((await db.query("SELECT on_hand_base::int physical,unknown_base::int unknown,known_asset_minor::int asset FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,sku])).rows[0],{physical:10,unknown:0,asset:400});
  console.log('AGENT_D_LOGICAL_LINE_SPLIT 1/1 PASS: exact sub-lines, immutable provenance, duplicate/insufficient/rounding denial, concurrent create, cross-branch and same-branch return, COGS conservation');
  const asCashier=(path:string,body?:object,key=randomUUID())=>send(path,body,key,cashierToken);
  if(combined){
    assert.ok((await db.query("SELECT to_regprocedure('public.g16_cashier_remote_pickup_ready()') AS marker")).rows[0].marker);
  }else{
    assert.equal((await asCashier('/branch-pickups?branchId='+branchB)).statusCode,409);
    assert.equal(ok(await asCashier('/inventory-locations')).cashierRemotePickupReady,false);
    await db.query(await readFile(new URL('../sql/candidates/agent_d_g16_cashier_remote_pickup_UNNUMBERED.sql',import.meta.url),'utf8'));
  }
  assert.deepEqual(await metadata(),original);
  assert.equal(ok(await asCashier('/inventory-locations')).cashierRemotePickupReady,true);
  const pickup=ok(await send('/orders',split)),pickupId=pickup.order.invoiceId;
  const pickupLines=pickup.order.lineItems;
  const worklist='/branch-pickups?branchId='+branchB,command='/branch-pickups/'+pickupId+'/handovers';
  const payload={branchId:branchB,handedOverOn:today,items:[{invoiceLineId:pickupLines[1].id,quantity:'1'}]};
  const work=ok(await asCashier(worklist));
  assert.equal(work.items.length,1);
  assert.deepEqual(work.items[0],{invoiceId:pickupId,invoiceNumber:String(Number(pickup.order.invoiceNumber)),invoiceLineId:pickupLines[1].id,description:'Cross branch PCS',locationName:'PICKUP',remainingQuantity:'2'});
  assert.equal((await asCashier('/orders/'+pickupId)).statusCode,404,'full invoice not granted');
  assert.equal((await asCashier('/orders/'+pickupId+'/handovers',{handedOverOn:today,items:payload.items})).statusCode,403,'owner command remains restricted');
  assert.equal((await asCashier(command,{...payload,items:[{invoiceLineId:pickupLines[0].id,quantity:'1'}]})).statusCode,403);
  assert.equal((await asCashier(command,{...payload,payment:{amountMinor:100,method:'MANUAL_BANK'}})).statusCode,422);
  assert.equal((await asCashier(command,{...payload,handedOverOn:'2000-01-01'})).statusCode,422);
  const initialPickup=await balances();
  await db.query("UPDATE branch_memberships SET active=false,revoked_at=now() WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchA,cashier]);
  assert.equal(ok(await asCashier(worklist)).items.length,0);
  assert.equal((await asCashier(command,payload)).statusCode,403);
  assert.deepEqual(await balances(),initialPickup);
  await db.query("UPDATE branch_memberships SET active=true,revoked_at=NULL WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchA,cashier]);
  const pk=randomUUID(),pr=await Promise.all([asCashier(command,payload,pk),asCashier(command,payload,pk)]);
  assert.deepEqual(pr.map(x=>x.statusCode).sort(),[200,201]);
  const receipt=ok(pr[0]);assert.equal(ok(pr[1]).handoverId,receipt.handoverId);
  assert.deepEqual(Object.keys(receipt).sort(),['branchId','handoverId','invoiceId','items','replayed']);
  assert.deepEqual((await db.query("SELECT actor_user_id,handover_branch_id FROM invoice_handovers WHERE shop_id=$1 AND id=$2",[shop,receipt.handoverId])).rows[0],{actor_user_id:cashier,handover_branch_id:branchB});
  assert.equal(ok(await asCashier(worklist)).items[0].remainingQuantity,'1');
  await db.query("UPDATE branch_memberships SET active=false,revoked_at=now() WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchB,cashier]);
  assert.equal((await asCashier(command,payload,pk)).statusCode,403,'revocation blocks stored receipt replay');
  assert.equal((await asCashier(worklist)).statusCode,403);
  await db.query("UPDATE branch_memberships SET active=true,revoked_at=NULL WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchB,cashier]);
  assert.equal(ok(await asCashier(command,payload,pk)).handoverId,receipt.handoverId);
  assert.equal((await db.query("SELECT count(*)::int n FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2",[shop,pickupId])).rows[0].n,0);
  ok(await asCashier(command,payload));
  assert.equal(ok(await asCashier(worklist)).items.length,0);
  const finalReturn={...splitReturn,expectedCreditMinor:200,items:[{invoiceLineId:pickupLines[1].id,quantity:'2',receivedQuantity:'2',inspected:true,restockable:true}]};
  ok(await send('/orders/'+pickupId+'/returns',finalReturn));
  ok(await send('/orders/'+pickupId+'/returns',{...finalReturn,expectedCreditBeforeMinor:200,expectedCreditMinor:300,returnLocationId:undefined,items:[{invoiceLineId:pickupLines[0].id,quantity:'3',receivedQuantity:'0',inspected:false,restockable:false}]}));
  assert.deepEqual(await balances(),initial);
  console.log('AGENT_D_CASHIER_REMOTE_PICKUP 1/1 PASS: minimal worklist, double grant, wrong line/financial denial, exact concurrent pickup/replay, revoke and original owner return');
  const allRemote={...draft,lines:[{...draft.lines[0],quantity:'3'}],lineSources:[{lineNo:1,sourceLocationId:shelfB}]};
  if(!combined){
    assert.equal(ok(await send('/inventory-locations')).allRemoteIssueReady,false);
    await reject(allRemote);
    await db.query(await readFile(new URL('../sql/candidates/agent_d_g16_all_remote_issue_UNNUMBERED.sql',import.meta.url),'utf8'));
  }
  assert.deepEqual(await metadata(),original);
  assert.equal(ok(await send('/inventory-locations')).allRemoteIssueReady,true);
  assert.equal(ok(await asCashier('/inventory-locations')).allRemoteIssueReady,false);
  await reject(allRemote,cashierToken);
  await reject({...allRemote,handoverMethod:'TAKE_NOW'});
  await reject({...allRemote,branchId:branchB});
  await reject({...allRemote,lines:[{...allRemote.lines[0],quantity:'5'}]});
  const cancelledRemote=ok(await send('/orders',allRemote));
  const crid=cancelledRemote.order.invoiceId;
  assert.equal(ok(await send('/orders/'+crid+'/cancel',{reason:'Original entirely remote unpaid reservation cancel'})).order.status,'VOIDED');
  assert.deepEqual(await balances(),initial);
  const paidRemote=ok(await send('/orders',{...allRemote,initialPayments:[payment]})),paidRemoteId=paidRemote.order.invoiceId;
  const paidRemoteLine=paidRemote.order.lineItems[0];
  assert.equal(paidRemoteLine.sourceLocationId,shelfB);
  const remoteDetail=ok(await send('/orders/'+paidRemoteId));
  assert.equal(remoteDetail.g16FullReturnLineLocations.length,1);assert.equal(remoteDetail.g16PartialReturnEnabled,true);
  const remoteHand=ok(await asCashier('/branch-pickups/'+paidRemoteId+'/handovers',{branchId:branchB,handedOverOn:today,items:[{invoiceLineId:paidRemoteLine.id,quantity:'1'}]}));
  assert.equal((await db.query("SELECT handover_branch_id FROM invoice_handovers WHERE shop_id=$1 AND id=$2",[shop,remoteHand.handoverId])).rows[0].handover_branch_id,branchB);
  const remoteRet={scope:'FULL_RETURN',confirmed:true,reason:'Inspected all-remote original physical return',expectedCreditMinor:300,refundAmountMinor:150,
    method:'MANUAL_BANK',branchId:branchA,receivedItems:[{invoiceLineId:paidRemoteLine.id,quantity:'1',inspected:true,returnLocationId:shelfB}]};
  const wrong=await send('/orders/'+paidRemoteId+'/returns',{...remoteRet,receivedItems:[{...remoteRet.receivedItems[0],returnLocationId:shelfA}]});
  assert.equal(wrong.statusCode,422,wrong.body);
  const remoteRefund=ok(await send('/orders/'+paidRemoteId+'/returns',remoteRet));
  assert.equal(remoteRefund.physicalRestockedPieces,1);assert.deepEqual(remoteRefund.releasedByProduct,[{productId:sku,pieces:2}]);
  assert.equal(remoteRefund.refundBranchId,branchA);assert.deepEqual(await balances(),initial);
  assert.equal((await db.query("SELECT issue_branch_id FROM invoices WHERE shop_id=$1 AND id=$2",[shop,paidRemoteId])).rows[0].issue_branch_id,branchA);
  assert.equal((await db.query("SELECT collected_branch_id FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2",[shop,paidRemoteId])).rows[0].collected_branch_id,branchB);
  const remoteUnhanded=ok(await send('/orders',{...allRemote,initialPayments:[payment]}));
  assert.equal(ok(await send('/orders/'+remoteUnhanded.order.invoiceId+'/returns',{...remoteRet,receivedItems:[]})).physicalRestockedPieces,0);
  assert.deepEqual(await balances(),initial);
  const remotePartial=ok(await send('/orders',allRemote)),rpid=remotePartial.order.invoiceId,rpl=remotePartial.order.lineItems[0];
  ok(await send('/orders/'+rpid+'/handovers',{handedOverOn:today,items:[{invoiceLineId:rpl.id,quantity:'1'}]}));
  ok(await send('/orders/'+rpid+'/returns',{...partialBase,items:[{invoiceLineId:rpl.id,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]}));
  assert.equal(ok(await send('/orders/'+rpid+'/returns',{...partialBase,returnLocationId:undefined,expectedCreditBeforeMinor:100,expectedCreditMinor:200,items:[{invoiceLineId:rpl.id,quantity:'2',receivedQuantity:'0',inspected:false,restockable:false}]})).allReturned,true);
  assert.deepEqual(await balances(),initial);
  assert.deepEqual((await db.query("SELECT on_hand_base::int physical,unknown_base::int unknown,known_asset_minor::int asset FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,sku])).rows[0],{physical:10,unknown:0,asset:400});
  console.log('AGENT_D_ALL_REMOTE_ISSUE 1/1 PASS: marker and role denial, independent issue/collection/pickup/refund branches, single-location full/partial returns, unhanded refund and cancellation, exact COGS');
}finally{if(app)await app.close();await db.end();}
