/** Explicitly isolated native certification of the proposed cross-branch original writer. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','GITHUB_ACTIONS'])
  if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
const combined=process.env.A00_FINAL_COMBINED_QA==='YES';
if(process.env.NODE_ENV==='production'||process.env.AGENT_D_CROSS_BRANCH_QA!=='YES'||(combined?!/^55\d{3}$/.test(process.env.G16_QA_PORT??''):process.env.G16_QA_PORT!=='55974'))
  throw Error('DISPOSABLE_QA_REQUIRED');
const target='127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,
  DATABASE_OWNER_URL:'postgres://postgres@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,
  CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,cashier,branchA,branchB,shelfA,shelfB,sku]=Array.from({length:8},()=>randomUUID());
const [ownerToken,cashierToken]=[randomUUID()+randomUUID(),randomUUID()+randomUUID()];
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
async function seed(fn:(tx:pg.PoolClient)=>Promise<void>){
  const tx=await db.connect();
  try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);await fn(tx);await tx.query('COMMIT');}
  catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
}
try{
  const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regprocedure('public.g16_cross_branch_order_admitted()') marker")).rows[0];
  assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);if(combined)assert.ok(proof.marker);else assert.equal(proof.marker,null);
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
    await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Cross branch PCS',100,true,true,10,0)",[shop,sku]);
    for(const [shelf,qty] of [[shelfA,6],[shelfB,4]]){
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
  assert.equal(locations.crossBranchOrderReady,true);
  assert.equal(ok(await send('/inventory-locations',undefined,randomUUID(),cashierToken)).crossBranchOrderReady,false);
  ok(await send('/retail/cogs/opening-evidence',{productId:sku,physicalBaseUnits:'10',approvedAssetMinor:'400',affirmative:true,evidenceReference:'Synthetic cross-branch opening valuation'}));
  for(const [bad,token] of [[draft,cashierToken],[{...draft,handoverMethod:'TAKE_NOW'},ownerToken],[{...draft,lineSources:[{lineNo:1,sourceLocationId:shelfB},{lineNo:2,sourceLocationId:shelfB}]},ownerToken],
    [{...draft,lines:[draft.lines[0],{...draft.lines[1],quantity:'5'}]},ownerToken]] as const){
    const denied=await send('/orders',bad,randomUUID(),token);
    assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await balances(),initial);
  }
  // Direct original definer invocation cannot commit a foreign-only shape.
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
    await assert.rejects(direct.query('COMMIT'),/G16_CROSS_BRANCH_ISSUE_SOURCE_REQUIRED/);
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
  assert.equal(detail.g16FullReturnLineLocations.length,2);assert.equal(detail.g16PartialReturnEnabled,false);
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
}finally{if(app)await app.close();await db.end();}
