/** Original ACTIVE pharmacy GRN and immediate-sale FEFO, disposable PG18 only. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
import {readFile} from 'node:fs/promises';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_URL:'postgres://ozzyl_app@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',OZZYL_MULTI_UNIT_SELLING_ENABLED:'true',ENABLE_MUS04_PHARMACY:'true'});
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL}),appDb=new pg.Pool({connectionString:process.env.DATABASE_URL});
const [shop,owner,product,branchA,branchB,locA,locB,supplier,cashier]=Array.from({length:9},()=>randomUUID());
const token=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID(),hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const name='Synthetic location pharmacy QA',key=()=>randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined,passed=0;
const pass=(s:string)=>console.log('PHARMACY_LOCATION_PASS',++passed,s);
async function scope<T>(pool:pg.Pool,f:(tx:PoolClient)=>Promise<T>){const tx=await pool.connect();try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);const v=await f(tx);await tx.query('COMMIT');return v;}catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}}
const send=(method:'POST'|'GET',path:string,payload?:object,idem=key(),auth=token)=>app!.inject({method,url:'/api/shops/'+shop+path,headers:{cookie:'ozzyl_session='+auth,'x-ozzyl-client':'1','idempotency-key':idem},...(payload?{payload}:{})});
const facts=()=>scope(admin,async tx=>(await tx.query(`SELECT
 (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) global,
 (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) a,
 (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$4) b,
 (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,
 (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
 (SELECT count(*)::int FROM pharmacy_batch_events WHERE shop_id=$1) events`,[shop,product,locA,locB])).rows[0]);
try{
 const check=await admin.query("SELECT current_database() db,(SELECT count(*)::int FROM schema_migrations) ledger,current_setting('server_version_num')::int version");assert.equal(check.rows[0].db,'g16qa');assert.equal(check.rows[0].ledger,87);assert.equal(Math.floor(check.rows[0].version/10000),18);
 if(process.env.AGENT_C_PHARMACY_LOSS_QA==='YES'){
   assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
   const marker=await admin.query("SELECT to_regprocedure('public.g16_pharmacy_loss_admitted()') IS NOT NULL AS ready");
   if(!marker.rows[0].ready){
     // Stage ordered proposals on this explicitly disposable test DB only.
     await admin.query(await readFile(new URL('../sql/candidates/agent_c_g16_original_transfer_loss_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
     await admin.query(await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_whole_lot_loss_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
   }
 }
 if(process.env.AGENT_C_PHARMACY_DISPOSAL_QA==='YES'){
   assert.equal(process.env.AGENT_C_PHARMACY_LOSS_QA,'YES');
   const ready=await admin.query("SELECT to_regprocedure('public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)') IS NOT NULL AS ready");
   if(!ready.rows[0].ready)await admin.query(await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_located_disposal_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
 }
 if(process.env.AGENT_C_PHARMACY_SUPPLIER_RETURN_QA==='YES'){
   assert.equal(process.env.AGENT_C_PHARMACY_DISPOSAL_QA,'YES');
   if(!(await admin.query("SELECT to_regprocedure('public.g16_pharmacy_supplier_return_complete()') IS NOT NULL AS ready")).rows[0].ready)
     await admin.query(await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_supplier_return_salvage_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
 }
 if(process.env.AGENT_C_PHARMACY_DAMAGED_SUPPLIER_QA==='YES'){
   assert.equal(process.env.AGENT_C_PHARMACY_SUPPLIER_RETURN_QA,'YES');
   if(!(await admin.query("SELECT to_regprocedure('public.g16_pharmacy_damaged_supplier_return_ready()') IS NOT NULL AS ready")).rows[0].ready)
     await admin.query(await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_damaged_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8'));
 }
 await scope(admin,async tx=>{
   for(const id of [owner,cashier])await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA','synthetic',now())",[id,id+'@example.invalid']);
   await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Pharmacy QA',$3,now()+interval '30 days')",[shop,'pharmqa-'+shop.slice(0,12),owner]);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",[shop,owner,cashier]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')",[hash(token),owner,hash(cashierToken),cashier]);
   await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,$3,100,true,true,0,0,'PCS')",[shop,product,name]);
   await tx.query("UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1",[owner]);
   await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-QA-NOT-REGULATORY-APPROVAL',$3,now(),true,$3,now())",[shop,product,owner]);
   if(process.env.AGENT_C_PHARMACY_DISPOSAL_QA==='YES'){
      const verifier=randomUUID();
      await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Independent synthetic QA verifier','synthetic',now())",[verifier,verifier+'@example.invalid']);
      const request=await tx.query("INSERT INTO pharmacy_operator_verification_requests(shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$2,'SYNTHETIC QA CREDENTIAL') RETURNING id",[shop,owner]);
      await tx.query("UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC QA REGULATOR' WHERE shop_id=$1 AND id=$2",[shop,request.rows[0].id,verifier]);
      await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)",[shop,owner,verifier]);
    }else await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$2,true)",[shop,owner]);
   for(const [id,loc,code] of [[branchA,locA,'BR-A'],[branchB,locB,'BR-B']]){
    await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$3,$4)",[shop,id,code,owner]);
    await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,'SALEABLE',$5)",[shop,loc,id,code,owner]);
    await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,loc,product]);
   }
   await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'synthetic-zero-stock','qa-only')",[shop]);
   await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'QA Supplier',$3)",[shop,supplier,owner]);
 });
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const manufacturerReady=(await admin.query("SELECT to_regclass('public.pharmacy_original_grn_cost_evidence') IS NOT NULL AS ready")).rows[0].ready===true;
 if(process.env.A00_PHARMACY_MANUFACTURER_QA==='YES')assert.equal(manufacturerReady,true);
 const costProofQa=process.env.AGENT_C_PHARMACY_COST_QA==='YES';
 const grn=async(loc:string,batch:string,days:number,pieces:number)=>{
  const cost=costProofQa&&batch==='A-LATE'?200:100;
  const order=randomUUID(),line=randomUUID();
  await scope(admin,async tx=>{
   await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',$4,$5,$5,now())",[shop,order,supplier,pieces*cost,owner]);
   await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,$6::bigint,$6::bigint,$8,$7)",[shop,line,order,product,name,pieces,pieces*cost,cost]);
  });
  const expiresOn=new Date(Date.now()+days*86400000).toISOString().slice(0,10);
  const request={destinationLocationId:loc,reference:'Synthetic exact local pharmacy GRN',lines:[{purchaseOrderLineId:line,receivePacks:String(pieces),pharmacyBatch:{batchNumber:batch,expiresOn,sourceReference:'QA-LOT-'+batch+'-'+randomUUID()}}]};
  if(manufacturerReady){
    const before=await facts();
    const missing=await send('POST','/purchases/'+order+'/receipts',request);assert.equal(missing.statusCode,422,missing.body);assert.deepEqual(await facts(),before);
  }
  const qualified={...request,lines:request.lines.map(x=>({...x,pharmacyBatch:{...x.pharmacyBatch,...(manufacturerReady?{manufacturer:'Synthetic Manufacturer '+batch}:{})}}))};
  const r=await send('POST','/purchases/'+order+'/receipts',qualified);assert.equal(r.statusCode,201,r.body);
   return {order,payableId:r.json().payableId};
 };
 await grn(locB,'B-EARLIEST',100,6);await grn(locA,'A-EARLY',200,3);await grn(locA,'A-LATE',300,5);
 const read=await send('GET','/pharmacy/batches?productId='+product);assert.equal(read.statusCode,200,read.body);assert.equal(read.json().locationScoped,true);
 assert.deepEqual(read.json().batches.map((x:any)=>[x.batch_number,x.source_location_id,x.location_proven]),[['B-EARLIEST',locB,true],['A-EARLY',locA,true],['A-LATE',locA,true]]);
 assert.deepEqual(read.json().batches.map((x:any)=>[x.original_grn_location?.locationId,x.original_grn_location?.locationCode]),[[locB,'BR-B'],[locA,'BR-A'],[locA,'BR-A']]);
 assert.deepEqual(await facts(),{global:14,a:8,b:6,invoices:0,movements:3,events:3});pass('three immutable GRN lot+location sources, exact local and global stock, owner API');
 const bill=(loc:string,n:number)=>({sourceLocationId:loc,customer:{name:'Synthetic QA',phone:'01712345678'},lines:[{description:name,quantity:String(n),unitPriceMinor:100,productId:product}],payments:[{method:'MANUAL_BANK',amountMinor:100*n}]});
 const id=key(),r=await send('POST','/bills',bill(locA,4),id);assert.equal(r.statusCode,201,r.body);
 if(manufacturerReady){
   const recorded=read.json().batches as Array<any>;
   assert.deepEqual(recorded.map(x=>[x.original_grn_cost.manufacturer,x.original_grn_cost.originalBase,x.original_grn_cost.originalCostMinor]),[['Synthetic Manufacturer B-EARLIEST','6','600'],['Synthetic Manufacturer A-EARLY','3','300'],['Synthetic Manufacturer A-LATE','5',costProofQa?'1000':'500']]);
   const allocation=await send('GET','/pharmacy/invoices/'+r.json().id+'/batch-allocations');assert.equal(allocation.statusCode,200,allocation.body);
   assert.equal(allocation.json().costBasis,'ORIGINAL_GRN_NOT_POSTED_COGS');
   const sold=allocation.json().allocations.sort((a:any,b:any)=>a.batchNumber.localeCompare(b.batchNumber));
   assert.deepEqual(sold.map((x:any)=>[x.batchNumber,x.manufacturer,x.soldBase,x.originalBase,x.originalCostMinor]),[['A-EARLY','Synthetic Manufacturer A-EARLY','3','3','300'],['A-LATE','Synthetic Manufacturer A-LATE','1','5',costProofQa?'1000':'500']]);
   await assert.rejects(scope(admin,tx=>tx.query("UPDATE pharmacy_batches SET manufacturer_snapshot='Invented label' WHERE shop_id=$1 AND product_id=$2",[shop,product])),/PHARMACY_GRN_MANUFACTURER_IMMUTABLE/);
   await assert.rejects(scope(admin,tx=>tx.query("UPDATE purchase_receipt_lines SET received_cost_minor=0 WHERE shop_id=$1 AND product_id=$2",[shop,product])),/PHARMACY_GRN_COST_SOURCE_IMMUTABLE/);
   assert.equal((await appDb.query("SELECT count(*)::int n FROM pharmacy_original_grn_cost_evidence")).rows[0].n,0);
   const guardAcl=(await admin.query("SELECT pg_get_userbyid(proowner) owner,prosecdef,has_function_privilege('ozzyl_app',oid,'EXECUTE') app_exec FROM pg_proc WHERE oid IN('public.pharmacy_grn_manufacturer_guard()'::regprocedure,'public.pharmacy_original_grn_line_immutable()'::regprocedure) ORDER BY proname")).rows;
   assert.deepEqual(guardAcl,[{owner:'ozzyl_g16_pharmacy_verifier',prosecdef:false,app_exec:false},{owner:'ozzyl_g16_pharmacy_verifier',prosecdef:true,app_exec:false}]);
   pass('mandatory new manufacturer, exact original rational purchase basis, historical sale allocation, immutable original evidence and no cross-tenant read');
    if(costProofQa){
      const auditPath='/retail/cogs/physical-evidence?productId='+product+'&limit=30';
      const response=await send('GET',auditPath);
      assert.equal(response.statusCode,200,response.body);
      const report=response.json().pharmacySaleCost;
      assert.equal(report.state,'COMPLETE_SCAN');assert.equal(report.movements.length,1);
      const cost=report.movements[0];
      assert.deepEqual(cost.acquisition,{numeratorMinor:'500',denominator:'1',roundedComparisonMinor:'500'});
      assert.equal(cost.originalSoldBase,'4');assert.equal(cost.postedWacMinor,'543');
      assert.equal(cost.roundedAcquisitionMinusWacMinor,'-43');
      assert.deepEqual(cost.lots.map((l:any)=>[l.batchNumber,l.pieces,l.valid]).sort(),[['A-EARLY','3',true],['A-LATE','1',true]]);
      const cashierDenied=await send('GET',auditPath,undefined,key(),cashierToken);assert.equal(cashierDenied.statusCode,403,cashierDenied.body);
      pass('owner pharmacy original lot acquisition 500 vs posted shop WAC 543; same original sale once, cashier denied');
    }
 }
 const beforeReplay=await facts();const replay=await send('POST','/bills',bill(locA,4),id);assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(await facts(),beforeReplay);
 const evidence=await scope(appDb,tx=>tx.query("SELECT b.batch_number,e.pieces::int,m.location_id FROM pharmacy_batch_events e JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND e.kind='SALE' ORDER BY b.expires_on",[shop]));
 assert.deepEqual(evidence.rows,[{batch_number:'A-EARLY',pieces:3,location_id:locA},{batch_number:'A-LATE',pieces:1,location_id:locA}]);
 assert.deepEqual(beforeReplay,{global:10,a:4,b:6,invoices:1,movements:4,events:5});pass('location FEFO ignores earlier foreign lot, split lot evidence, canonical single sale and replay');
 const bad=await send('POST','/bills',bill(locA,5));assert.equal(bad.statusCode,409,bad.body);assert.deepEqual(await facts(),beforeReplay);pass('global stock cannot cover local shortage');
 await scope(admin,tx=>tx.query("UPDATE pharmacy_batches SET recalled=true WHERE shop_id=$1 AND batch_number='A-LATE'",[shop]));
 const held=await send('POST','/bills',bill(locA,1));assert.equal(held.statusCode,409,held.body);assert.deepEqual(await facts(),beforeReplay);
 const other=await send('POST','/bills',bill(locB,2));assert.equal(other.statusCode,201,other.body);assert.equal((await facts()).b,4);pass('recalled local batch blocked; approved separate location remains valid');
 const strip=randomUUID();
 await scope(admin,tx=>tx.query("INSERT INTO product_selling_units(id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($1,$2,$3,'STRIP','Strip',4,400)",[strip,shop,product]));
 await grn(locA,'A-SMALL1',350,3);await grn(locA,'A-SMALL2',360,3);
 const stripBill=(n:string,total:number)=>({sourceLocationId:locA,customer:{name:'Synthetic QA',phone:'01712345678'},lines:[{description:name,quantity:n,unitPriceMinor:400,productId:product,sellingUnitId:strip}],payments:[{method:'MANUAL_BANK',amountMinor:total}]});
 const prePack=await facts();
 const split=await send('POST','/bills',stripBill('1',400));assert.equal(split.statusCode,409,split.body);assert.deepEqual(await facts(),prePack);
 await grn(locA,'A-COMPLETE',400,8);
 const preFraction=await facts();
 const fraction=await send('POST','/bills',stripBill('0.5',200));assert.ok(fraction.statusCode>=400&&fraction.statusCode<500,fraction.body);assert.deepEqual(await facts(),preFraction);
 const whole=await send('POST','/bills',stripBill('2',800));assert.equal(whole.statusCode,201,whole.body);
 const packEvidence=await scope(appDb,tx=>tx.query("SELECT b.batch_number,e.pieces::int FROM pharmacy_batch_events e JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id WHERE e.shop_id=$1 AND e.kind='SALE' AND l.invoice_id=$2",[shop,whole.json().id]));
 assert.deepEqual(packEvidence.rows,[{batch_number:'A-COMPLETE',pieces:8}]);const postPack=await facts();assert.equal(postPack.a,preFraction.a-8);assert.equal(postPack.global,preFraction.global-8);pass('whole-unit FEFO skips incomplete lots, denies mixed and fractional packs, preserves exact original unit snapshot');
 const denied=await send('GET','/pharmacy/batches?productId='+product,undefined,key(),cashierToken);assert.equal(denied.statusCode,403,denied.body);
 const acl=await admin.query("SELECT has_function_privilege('ozzyl_app','g16_pharmacy_location_complete()','EXECUTE') app_exec,has_table_privilege('ozzyl_app','g16_pharmacy_lot_location','INSERT,UPDATE,DELETE') view_dml");
 assert.deepEqual(acl.rows[0],{app_exec:false,view_dml:false});
 await assert.rejects(scope(appDb,tx=>tx.query("UPDATE pharmacy_batches SET saleable_pieces=999 WHERE shop_id=$1 AND product_id=$2",[shop,product])));
 const count=await appDb.query("SELECT count(*)::int n FROM g16_pharmacy_lot_location");assert.equal(count.rows[0].n,0);
 pass('owner-only read, tenant RLS, no app stock or proof writer grant');
 if(process.env.A00_PHARMACY_WHOLE_LOT_TRANSFER_QA==='YES'){
  await scope(admin,async tx=>{for(const branch of [branchA,branchB])await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branch,cashier,owner]);});
  const lotRows=await scope(appDb,tx=>tx.query("SELECT id,batch_number FROM pharmacy_batches WHERE shop_id=$1",[shop]));
  const lot=(batch:string)=>lotRows.rows.find(r=>r.batch_number===batch).id as string;
  const id1=lot('A-SMALL1'),id2=lot('A-SMALL2'),foreign=lot('B-EARLIEST');
  const req=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,reason:'Original whole batch transfer synthetic QA',lines:[{productId:product,requestedBase:6}]},key(),cashierToken);
  assert.equal(req.statusCode,200,req.body);
  const path='/inventory-transfers/'+req.json().transferId;
  const detail=()=>send('GET',path);
  const first=await detail();assert.equal(first.statusCode,200,first.body);const line=first.json().lines[0].id;
  const approval=await send('POST',path+'/approve',{expectedRevision:1,lines:[{lineId:line,approvedBase:6}]});assert.equal(approval.statusCode,200,approval.body);
  const d=await detail();assert.equal(d.statusCode,200,d.body);assert.deepEqual(d.json().lines[0].batchOptions.dispatch.map((x:any)=>x.id).sort(),[id1,id2].sort());
  const before=await facts();
  const dispatch=(qty:number,ids?:string[],idem=key())=>send('POST',path+'/dispatch',{expectedRevision:2,lines:[{lineId:line,dispatchBase:qty,...(ids?{dispatchBatchIds:ids}:{})}]},idem);
  for(const [qty,ids] of [[6,undefined],[6,[id1,id1]],[3,[foreign]],[2,[id1]]] as [number,string[]|undefined][]){
    const denied=await dispatch(qty,ids);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await facts(),before);
  }
  const dk=key();const sent=await dispatch(6,[id1,id2],dk);assert.equal(sent.statusCode,200,sent.body);
  const afterDispatch=await facts();assert.equal(afterDispatch.a,before.a-6);assert.equal(afterDispatch.b,before.b);assert.equal(afterDispatch.global,before.global);assert.equal(afterDispatch.movements,before.movements);
  const replay=await dispatch(6,[id1,id2],dk);assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(await facts(),afterDispatch);
  const pending=await detail();assert.equal(pending.statusCode,200,pending.body);assert.deepEqual(pending.json().lines[0].batchOptions.forward.map((x:any)=>x.id).sort(),[id1,id2].sort());
  const inFlight=await send('GET','/pharmacy/batches?productId='+product);assert.equal(inFlight.statusCode,200,inFlight.body);assert.ok(inFlight.json().batches.filter((x:any)=>[id1,id2].includes(x.id)).every((x:any)=>x.transit_phase==='FORWARD'&&x.source_location_id===null&&x.location_proven));
  assert.equal((await send('POST','/bills',bill(locA,1))).statusCode,409);
  assert.equal((await send('POST','/bills',bill(locB,5))).statusCode,409);assert.deepEqual(await facts(),afterDispatch);
  pass('exact whole batch dispatch, wrong/duplicate/partial denial, idempotency, in-transit sale blocked on both sides');
  const received={expectedRevision:3,inspectionEvidence:'Physically verified original lot identities and intact quantity',lines:[{lineId:line,acceptedBase:3,quarantinedBase:0,lostBase:0,returnedBase:3,acceptedBatchIds:[id1],returnedBatchIds:[id2]}]};
  for(const invalid of [
    {...received,lines:[{...received.lines[0],acceptedBatchIds:[id2],returnedBatchIds:[id2]}]},
    {...received,lines:[{...received.lines[0],acceptedBase:0,acceptedBatchIds:[],returnedBase:0,returnedBatchIds:[],lostBase:6}]}
  ]){const bad=await send('POST',path+'/receipts',invalid);assert.ok(bad.statusCode>=400&&bad.statusCode<500,bad.body);assert.deepEqual(await facts(),afterDispatch);}
  const ack=await send('POST',path+'/receipts',received);assert.equal(ack.statusCode,200,ack.body);assert.equal(ack.json().status,'PARTIALLY_RECEIVED');
  const afterAccept=await facts();assert.equal(afterAccept.a,afterDispatch.a);assert.equal(afterAccept.b,afterDispatch.b+3);assert.equal(afterAccept.global,before.global);
  const reverse=await detail();assert.equal(reverse.statusCode,200,reverse.body);assert.deepEqual(reverse.json().lines[0].batchOptions.reverse.map((x:any)=>x.id),[id2]);
  const back={expectedRevision:4,inspectionEvidence:'Original source independently inspected returning lot',lines:[{lineId:line,receivedBackBase:3,receivedBackBatchIds:[id2]}]};
  const backBad=await send('POST',path+'/return-receipts',{...back,lines:[{...back.lines[0],receivedBackBatchIds:[id1]}]});assert.equal(backBad.statusCode,409,backBad.body);assert.deepEqual(await facts(),afterAccept);
  const recovery=process.env.AGENT_D_ORIGIN_RECOVERY_QA==='YES';
  if(recovery){
    await scope(admin,tx=>tx.query("UPDATE branch_memberships SET active=false WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchB,cashier]));
    const denied=await send('GET',path,undefined,key(),cashierToken);assert.equal(denied.statusCode,403,denied.body);
    const only=await send('GET',path+'?originRecovery=1',undefined,key(),cashierToken);assert.equal(only.statusCode,200,only.body);
    const opts=only.json().lines[0].batchOptions;
    assert.deepEqual(opts.dispatch,[]);assert.deepEqual(opts.forward,[]);assert.deepEqual(opts.reverse.map((x:any)=>x.id),[id2]);
    const wrong=await send('POST',path+'/return-receipts',{...back,lines:[{...back.lines[0],receivedBackBatchIds:[id1]}]},key(),cashierToken);
    assert.equal(wrong.statusCode,409,wrong.body);
  }
  const backOk=await send('POST',path+'/return-receipts',back,key(),recovery?cashierToken:token);assert.equal(backOk.statusCode,200,backOk.body);assert.equal(backOk.json().status,'RECEIVED');
  if(recovery)await scope(admin,tx=>tx.query("UPDATE branch_memberships SET active=true WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchB,cashier]));
  const afterBack=await facts();assert.equal(afterBack.a,before.a-3);assert.equal(afterBack.b,before.b+3);assert.equal(afterBack.global,before.global);assert.equal(afterBack.movements,before.movements);
  const moved=await send('GET','/pharmacy/batches?productId='+product);assert.equal(moved.statusCode,200,moved.body);
  const m=moved.json().batches.find((x:any)=>x.id===id1),b=moved.json().batches.find((x:any)=>x.id===id2);
  assert.deepEqual([m.source_location_id,m.original_grn_location_id,m.transit_phase,b.source_location_id,b.transit_phase],[locB,locA,null,locA,null]);
  assert.deepEqual([m.original_grn_location?.locationId,m.original_grn_location?.locationCode,b.original_grn_location?.locationId],[locA,'BR-A',locA]);
  const exact=await scope(appDb,tx=>tx.query("SELECT lane,pieces::int,batch_id FROM g16_pharmacy_transfer_lot_receipts WHERE shop_id=$1 ORDER BY lane,batch_id",[shop]));
  assert.equal(exact.rows.length,5);assert.ok(exact.rows.every(x=>x.pieces===3));
  pass('partial transfer receipt of separate whole lots, distinct reverse transit, origin-confirmed receipt, unchanged global stock and original GRN');
  const destSale=await send('POST','/bills',bill(locB,7));assert.equal(destSale.statusCode,201,destSale.body);
  const sourceSale=await send('POST','/bills',bill(locA,3));assert.equal(sourceSale.statusCode,201,sourceSale.body);
  const sold=await scope(appDb,tx=>tx.query("SELECT e.batch_id,e.pieces::int,m.location_id FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND e.kind='SALE' AND e.batch_id=ANY($2::uuid[]) ORDER BY e.batch_id",[shop,[id1,id2]]));
  assert.equal(sold.rows.length,2);assert.deepEqual(sold.rows.find(x=>x.batch_id===id1),{batch_id:id1,pieces:3,location_id:locB});assert.deepEqual(sold.rows.find(x=>x.batch_id===id2),{batch_id:id2,pieces:3,location_id:locA});
  const final=await facts();assert.equal(final.global,afterBack.global-10);assert.equal(final.a,afterBack.a-3);assert.equal(final.b,afterBack.b-7);
  await assert.rejects(scope(appDb,tx=>tx.query("DELETE FROM g16_pharmacy_transfer_lot_receipts WHERE shop_id=$1",[shop])));
  pass('destination and returned origin FEFO consume exact moved lots to depletion, immutable transfer evidence');
  if(process.env.A00_PHARMACY_WHOLE_LOT_QUARANTINE_QA==='YES'){
    const qloc=randomUUID(),wrongLoc=randomUUID();
    await scope(admin,async tx=>{
      for(const [loc,branch,code] of [[qloc,branchB,'Q-B'],[wrongLoc,branchA,'Q-A']])await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,'QUARANTINE',$5)",[shop,loc,branch,code,owner]);
    });
    await grn(locA,'A-QUARANTINE',450,3);await grn(locA,'A-GOOD',460,2);
    const lots=await scope(appDb,tx=>tx.query("SELECT id,batch_number FROM pharmacy_batches WHERE shop_id=$1 AND batch_number IN('A-QUARANTINE','A-GOOD')",[shop]));
    const damaged=lots.rows.find(x=>x.batch_number==='A-QUARANTINE').id,good=lots.rows.find(x=>x.batch_number==='A-GOOD').id;
    const req=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,reason:'Exact original lot damaged delivery QA',lines:[{productId:product,requestedBase:5}]},key(),cashierToken);assert.equal(req.statusCode,200,req.body);
    const p='/inventory-transfers/'+req.json().transferId;
    const detail=await send('GET',p);assert.equal(detail.statusCode,200,detail.body);const line=detail.json().lines[0].id;
    const approval=await send('POST',p+'/approve',{expectedRevision:1,lines:[{lineId:line,approvedBase:5}]});assert.equal(approval.statusCode,200,approval.body);
    const open=await send('GET',p);assert.equal(open.statusCode,200,open.body);assert.equal(open.json().lines[0].batchOptions.quarantineReady,true);
    const pre=await facts();
    const dispatch=await send('POST',p+'/dispatch',{expectedRevision:2,lines:[{lineId:line,dispatchBase:5,dispatchBatchIds:[damaged,good]}]});assert.equal(dispatch.statusCode,200,dispatch.body);
    const inTransit=await facts();assert.equal(inTransit.a,pre.a-5);assert.equal(inTransit.global,pre.global);
    const receipt={expectedRevision:3,inspectionEvidence:'Witnessed actual damaged original medicine lot and separate usable lot',quarantineLocationId:qloc,lines:[{lineId:line,acceptedBase:2,acceptedBatchIds:[good],quarantinedBase:3,quarantinedBatchIds:[damaged],lostBase:0,returnedBase:0}]};
    const noEffect=async()=>{assert.deepEqual(await facts(),inTransit);const evidence=await scope(appDb,tx=>tx.query("SELECT count(*)::int n FROM g16_pharmacy_transfer_lot_receipts WHERE shop_id=$1 AND lane='QUARANTINE'",[shop]));assert.equal(evidence.rows[0].n,0);};
    for(const b of [{...receipt,quarantineLocationId:wrongLoc},{...receipt,inspectionEvidence:'short evidence'.slice(0,8)},{...receipt,lines:[{...receipt.lines[0],quarantinedBatchIds:[good]}]},{...receipt,lines:[{...receipt.lines[0],quarantinedBase:2}]}]){
      const denied=await send('POST',p+'/receipts',b);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);await noEffect();
    }
    const deniedOwner=await send('POST',p+'/receipts',receipt,key(),cashierToken);assert.equal(deniedOwner.statusCode,403,deniedOwner.body);await noEffect();
    const rk=key(),pair=await Promise.all([send('POST',p+'/receipts',receipt,rk),send('POST',p+'/receipts',receipt,rk)]);
    assert.ok(pair.every(x=>x.statusCode===200),pair.map(x=>x.body).join(' '));
    const received=await facts();assert.equal(received.global,pre.global);assert.equal(received.movements,pre.movements);assert.equal(received.events,pre.events);assert.equal(received.b,pre.b+2);
    const qstock=await scope(appDb,tx=>tx.query("SELECT physical_base::int n,reserved_base::int r FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3",[shop,product,qloc]));assert.deepEqual(qstock.rows,[{n:3,r:0}]);
    const read=await send('GET','/pharmacy/batches?productId='+product);assert.equal(read.statusCode,200,read.body);
    const held=read.json().batches.find((x:any)=>x.id===damaged);assert.deepEqual([held.source_location_id,held.original_grn_location_id,held.location_proven,held.saleable_pieces,held.quarantined_pieces,held.custody_status],[qloc,locA,true,'0','3','QUARANTINED']);
    const qproof=await scope(appDb,tx=>tx.query("SELECT lane,pieces::int,location_id,batch_id FROM g16_pharmacy_transfer_lot_receipts WHERE shop_id=$1 AND lane='QUARANTINE'",[shop]));assert.deepEqual(qproof.rows,[{lane:'QUARANTINE',pieces:3,location_id:qloc,batch_id:damaged}]);
    // Original receipt trace has separate pagination; transfer is not a stock movement.
    const tracePath='/pharmacy/lots/'+damaged+'/trace?limit=1';
    const firstPage=await send('GET',tracePath);assert.equal(firstPage.statusCode,200,firstPage.body);
    assert.equal(firstPage.json().events[0].kind,'RECEIVE');assert.equal(firstPage.json().nextOffset,null);
    assert.equal(firstPage.json().transfers[0].lane,'DISPATCH');assert.equal(firstPage.json().transferNextOffset,1);
    const nextPage=await send('GET',tracePath+'&transferOffset=1');assert.equal(nextPage.statusCode,200,nextPage.body);
    const t=nextPage.json().transfers[0];assert.equal(t.lane,'QUARANTINE');assert.equal(t.location_id,qloc);assert.equal(t.location_name,'Q-B');assert.equal(t.pieces,'3');assert.equal(t.transfer_id,req.json().transferId);assert.equal(t.actor_user_id,owner);assert.equal(t.inspection_evidence,receipt.inspectionEvidence);assert.equal(nextPage.json().transferNextOffset,null);
    assert.equal((await send('GET',tracePath,undefined,key(),cashierToken)).statusCode,403);
    assert.equal((await send('GET','/pharmacy/lots/'+randomUUID()+'/trace')).statusCode,404);
    assert.equal((await send('GET',tracePath+'&transferOffset=-1')).statusCode,422);
    pass('owner lot history links immutable dispatch/quarantine receipt and exact inspection evidence, separate pagination and denied foreign/cashier');
    const deniedSale=await send('POST','/bills',bill(qloc,1));assert.ok(deniedSale.statusCode>=400&&deniedSale.statusCode<500,deniedSale.body);assert.deepEqual(await facts(),received);
    const goodSale=await send('POST','/bills',bill(locB,2));assert.equal(goodSale.statusCode,201,goodSale.body);const after=await facts();assert.equal(after.global,received.global-2);assert.equal(after.b,received.b-2);
    await assert.rejects(scope(appDb,tx=>tx.query("UPDATE pharmacy_batches SET saleable_pieces=3,quarantined_pieces=0 WHERE shop_id=$1 AND id=$2",[shop,damaged])));
    pass('owner-only exact whole-lot quarantine with disjoint usable receipt, original location proof, rejected partial/foreign/duplicate selection, replay and FEFO of unrelated usable lots');
    if(process.env.AGENT_C_PHARMACY_DISPOSAL_QA==='YES'){
      const getValue=async()=>scope(admin,async tx=>(await tx.query("SELECT on_hand_base::text physical,known_asset_minor::text asset,unknown_base::text unknown FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0]);
      const revision=async()=>scope(admin,async tx=>(await tx.query("SELECT revision::text r FROM location_stock WHERE shop_id=$1 AND location_id=$2 AND product_id=$3",[shop,qloc,product])).rows[0].r);
      const before=await getValue();assert.equal(before.unknown,'0');
      const beforeRead=await send('GET','/pharmacy/batches?productId='+product);
      assert.equal(beforeRead.statusCode,200,beforeRead.body);
      const heldLot=beforeRead.json().batches.find((x:any)=>x.id===damaged);
      assert.equal(heldLot.location_disposal_ready,true);
      assert.deepEqual(heldLot.current_locations.map((x:any)=>[x.locationId,x.physicalBase,x.revision]),[[qloc,'3',await revision()]]);
      const holdInstalled=(await admin.query("SELECT to_regprocedure('public.pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text)') IS NOT NULL AS ready")).rows[0].ready;
      assert.equal(beforeRead.json().holdReady,holdInstalled);
      const path='/pharmacy/lots/'+damaged+'/dispose',body={pieces:'1',locationId:qloc,locationRevision:await revision(),reason:'Irreversible synthetic damaged medicine disposal',evidenceReference:'SYNTHETIC QA witnessed disposal manifest'};
      const denied=await send('POST',path,body,key(),cashierToken);assert.equal(denied.statusCode,403,denied.body);
      for(const bad of [{...body,pieces:'4'},{...body,locationId:locB},{...body,locationRevision:String(BigInt(body.locationRevision)+1n)}]){
        const response=await send('POST',path,bad);assert.ok(response.statusCode>=400&&response.statusCode<500,response.body);assert.deepEqual(await getValue(),before);
      }
      const rk=key(),pair=await Promise.all([send('POST',path,body,rk),send('POST',path,body,rk)]);
      assert.ok(pair.every(x=>x.statusCode===200||x.statusCode===201),pair.map(x=>x.body).join(' '));
      assert.equal(pair[0].json().actionId,pair[1].json().actionId);
      const after=await getValue(),qty=BigInt(before.physical),cost=(2n*BigInt(before.asset)+qty)/(2n*qty);
      assert.deepEqual(after,{physical:String(qty-1n),asset:String(BigInt(before.asset)-cost),unknown:'0'});
      const proof=await scope(appDb,tx=>tx.query("SELECT a.pieces::text,a.kind,c.cost_minor::text,c.unknown_reason FROM pharmacy_lot_custody_actions a JOIN cogs_stock_events c ON c.shop_id=a.shop_id AND c.stock_movement_id=a.stock_movement_id WHERE a.shop_id=$1 AND a.batch_id=$2",[shop,damaged]));
      assert.deepEqual(proof.rows,[{pieces:'1',kind:'DISPOSE',cost_minor:String(cost),unknown_reason:null}]);
      const body2={...body,pieces:'2',locationRevision:await revision()};
      // Revocation fences the actual posting, not merely its UI.
      await scope(admin,tx=>tx.query("UPDATE pharmacy_operator_approvals SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]));
      const blocked=await send('POST',path,body2);assert.equal(blocked.statusCode,403,blocked.body);
      assert.deepEqual(await getValue(),after);
      const hidden=await send('GET','/pharmacy/batches?productId='+product);
      assert.equal(hidden.json().batches.find((x:any)=>x.id===damaged).location_disposal_ready,false);
      await scope(admin,tx=>tx.query("UPDATE pharmacy_operator_approvals SET active=true WHERE shop_id=$1 AND user_id=$2",[shop,owner]));
      const r2=await send('POST',path,body2);assert.equal(r2.statusCode,201,r2.body);
      const b=await send('GET','/pharmacy/batches?productId='+product);const lot=b.json().batches.find((x:any)=>x.id===damaged);
      assert.deepEqual([lot.saleable_pieces,lot.quarantined_pieces,lot.location_proven,lot.location_disposal_ready],['0','0',true,false]);
      const finalValue=await getValue(),totalCost=String(BigInt(before.asset)-BigInt(finalValue.asset));
      const day=new Date(Date.now()+21600000).toISOString().slice(0,10);
      const report=await send('GET','/reports/branch-summary?branchId='+branchB+'&from='+day+'&to='+day);
      assert.equal(report.statusCode,200,report.body);
      const fin=report.json().financePeriod;
      assert.deepEqual(fin.inventoryDisposal.branch,{total:'2',known:'2',unknown:'0',verifiedWriteOffMinor:totalCost,exactWriteOffMinor:totalCost});
      assert.equal(fin.shopOperatingResult.disposalWriteOffMinor,totalCost);
      assert.equal(fin.shopOperatingResult.blockers.includes('LOSS_EVENT_SCOPE_INCOMPLETE'),false);
      const history=await send('GET','/pharmacy/lots/'+damaged+'/actions');assert.equal(history.statusCode,200,history.body);assert.equal(history.json().actions.length,2);
      assert.equal((await send('POST',path,{...body,locationRevision:await revision()})).statusCode,409);
      pass('verified owner partial and full original quarantine medicine disposal, canonical WAC, exact lot depletion, stale and replay protection');
    }
    if(process.env.AGENT_C_PHARMACY_LOSS_QA==='YES'){
      await grn(locA,'A-LOSS',490,4);await grn(locA,'A-LOSS-SURVIVED',500,2);
      const ids=await scope(appDb,tx=>tx.query("SELECT id,batch_number FROM pharmacy_batches WHERE shop_id=$1 AND batch_number IN('A-LOSS','A-LOSS-SURVIVED')",[shop]));
      const lost=ids.rows.find(x=>x.batch_number==='A-LOSS').id,survived=ids.rows.find(x=>x.batch_number==='A-LOSS-SURVIVED').id;
      const open=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,reason:'Synthetic pharmacy whole lot transport loss',lines:[{productId:product,requestedBase:6}]},key(),cashierToken);assert.equal(open.statusCode,200,open.body);
      const path='/inventory-transfers/'+open.json().transferId,detail=await send('GET',path),lineId=detail.json().lines[0].id;
      const approved=await send('POST',path+'/approve',{expectedRevision:1,lines:[{lineId,approvedBase:6}]});assert.equal(approved.statusCode,200,approved.body);
      const ready=await send('GET',path);assert.equal(ready.json().lines[0].batchOptions.lossReady,true);
      const value=async()=>scope(admin,async tx=>(await tx.query("SELECT on_hand_base::text physical,known_asset_minor::text asset,unknown_base::text unknown FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0]);
      const before=await value();assert.equal(before.unknown,'0');
      const dispatch=await send('POST',path+'/dispatch',{expectedRevision:2,lines:[{lineId,dispatchBase:6,dispatchBatchIds:[lost,survived]}]});assert.equal(dispatch.statusCode,200,dispatch.body);
      assert.deepEqual(await value(),before);
      const body={expectedRevision:3,inspectionEvidence:'Witnessed exact missing medicine batch with original transit receipt',lines:[{lineId,acceptedBase:2,acceptedBatchIds:[survived],quarantinedBase:0,lostBase:4,lostBatchIds:[lost],returnedBase:0}]};
      const inTransit=await facts();
      for(const bad of [{...body,lines:[{...body.lines[0],lostBatchIds:[survived]}]},{...body,lines:[{...body.lines[0],lostBase:3}]},{...body,lines:[{...body.lines[0],lostBatchIds:[]}]},{...body,inspectionEvidence:'Too short'}]){
        const res=await send('POST',path+'/receipts',bad);assert.ok(res.statusCode>=400&&res.statusCode<500,res.body);assert.deepEqual(await facts(),inTransit);assert.deepEqual(await value(),before);
      }
      const denied=await send('POST',path+'/receipts',body,key(),cashierToken);assert.equal(denied.statusCode,403,denied.body);
      const rk=key(),pair=await Promise.all([send('POST',path+'/receipts',body,rk),send('POST',path+'/receipts',body,rk)]);
      assert.ok(pair.every(x=>x.statusCode===200),pair.map(x=>x.body).join(' '));
      const qty=BigInt(before.physical),expected=(2n*BigInt(before.asset)*4n+qty)/(2n*qty);
      assert.deepEqual(await value(),{physical:String(qty-4n),asset:String(BigInt(before.asset)-expected),unknown:'0'});
      const after=await facts();assert.equal(after.global,inTransit.global-4);assert.equal(after.b,inTransit.b+2);assert.equal(after.movements,inTransit.movements+1);
      const proof=await scope(appDb,tx=>tx.query("SELECT r.lane,r.pieces::text,r.batch_id,c.cost_minor::text,c.unknown_reason FROM g16_pharmacy_transfer_lot_receipts r JOIN stock_movements m ON m.shop_id=r.shop_id AND m.product_id=r.product_id AND m.reason='G16 approved transfer loss '||r.transfer_event_id::text JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE r.shop_id=$1 AND r.lane='LOSS'",[shop]));
      assert.deepEqual(proof.rows,[{lane:'LOSS',pieces:'4',batch_id:lost,cost_minor:String(expected),unknown_reason:null}]);
      const trace=await send('GET','/pharmacy/lots/'+lost+'/trace');assert.equal(trace.statusCode,200,trace.body);assert.equal(trace.json().transfers.at(-1).lane,'LOSS');
      const batches=await send('GET','/pharmacy/batches?productId='+product);const lostLot=batches.json().batches.find((x:any)=>x.id===lost);assert.deepEqual([lostLot.saleable_pieces,lostLot.quarantined_pieces,lostLot.location_proven],['0','0',true]);
      const day=new Date(Date.now()+21600000).toISOString().slice(0,10);
      const report=await send('GET','/reports/branch-summary?branchId='+branchB+'&from='+day+'&to='+day);
      assert.equal(report.statusCode,200,report.body);assert.deepEqual(report.json().financePeriod.transitLoss.branch,{total:'1',known:'1',unknown:'0',verifiedWriteOffMinor:String(expected),exactWriteOffMinor:String(expected)});
      assert.equal((await send('POST',path+'/receipts',body)).statusCode,409);
      pass('exact original pharmacy whole-lot transit loss linked to one canonical WAC write-off and destination report, rollback and concurrency');
      if(process.env.AGENT_C_PHARMACY_SUPPLIER_RETURN_QA==='YES'){
        const next=await grn(locA,'A-SUPPLIER-RETURN',600,5);
        const payables=await send('GET','/purchases/'+next.order+'/payables');assert.equal(payables.statusCode,200,payables.body);
        const line=payables.json().payables.find((x:any)=>x.payableId===next.payableId).lines[0].receiptLineId;
        const before=await value(),path='/purchase-payables/'+next.payableId+'/returns';
        const req={purchaseReceiptLineId:line,returnBaseUnits:'2',reason:'Synthetic original medicine supplier return'};
        const bad=await send('POST',path,{...req,returnBaseUnits:'6'});assert.ok(bad.statusCode>=400&&bad.statusCode<500,bad.body);
        assert.deepEqual(await value(),before);
        const denied=await send('POST',path,req,key(),cashierToken);assert.equal(denied.statusCode,403,denied.body);
        const pay=await send('POST','/purchase-payables/'+next.payableId+'/payments',{amountMinor:400,method:'MANUAL_BANK',reference:'Synthetic partial supplier payment'});
        assert.equal(pay.statusCode,201,pay.body);
        await scope(admin,tx=>tx.query("UPDATE pharmacy_operator_approvals SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]));
        const revoked=await send('POST',path,req);assert.equal(revoked.statusCode,403,revoked.body);assert.deepEqual(await value(),before);
        const noCredit=await scope(appDb,tx=>tx.query("SELECT count(*)::int n FROM purchase_supplier_returns WHERE shop_id=$1 AND payable_id=$2",[shop,next.payableId]));assert.equal(noCredit.rows[0].n,0);
        await scope(admin,tx=>tx.query("UPDATE pharmacy_operator_approvals SET active=true WHERE shop_id=$1 AND user_id=$2",[shop,owner]));
        const idem=key(),pair=await Promise.all([send('POST',path,req,idem),send('POST',path,req,idem)]);
        assert.ok(pair.every(x=>x.statusCode>=200&&x.statusCode<300),pair.map(x=>x.body).join(' '));
        assert.equal(pair[0].json().apOffsetMinor,'100');assert.equal(pair[0].json().refundReceivableMinor,'100');
        assert.equal(pair[0].json().returnId,pair[1].json().returnId);assert.equal(pair[0].json().receivedMoney,false);assert.equal(pair[0].json().bankRefundRecorded,false);
        const qty=BigInt(before.physical),expected=(2n*BigInt(before.asset)*2n+qty)/(2n*qty);
        assert.deepEqual(await value(),{physical:String(qty-2n),asset:String(BigInt(before.asset)-expected),unknown:'0'});
        const proof=await scope(appDb,tx=>tx.query("SELECT r.returned_pieces::text,r.from_saleable::text,r.from_quarantine::text,r.credit_minor::text,c.cost_minor::text FROM pharmacy_supplier_lot_return_evidence r JOIN cogs_stock_events c ON c.shop_id=r.shop_id AND c.stock_movement_id=r.stock_movement_id WHERE r.shop_id=$1 AND r.purchase_receipt_line_id=$2",[shop,line]));
        assert.deepEqual(proof.rows,[{returned_pieces:'2',from_saleable:'2',from_quarantine:'0',credit_minor:'200',cost_minor:String(expected)}]);
        const lotRead=await send('GET','/pharmacy/batches?productId='+product);const batch=lotRead.json().batches.find((x:any)=>x.batch_number==='A-SUPPLIER-RETURN');
        assert.deepEqual([batch.saleable_pieces,batch.location_proven],['3',true]);
        const fin=await send('GET','/reports/branch-summary?branchId='+branchA+'&from='+day+'&to='+day);assert.equal(fin.statusCode,200,fin.body);
        assert.equal(fin.json().financePeriod.supplierReturnCost.shop.exactVarianceMinor,String(200n-expected));
        const history=await send('GET','/pharmacy/supplier-lot-returns');assert.equal(history.statusCode,200,history.body);assert.equal(history.json().returns.length,1);
        pass('original pharmacy supplier return, original batch, AP offset and receivable, canonical WAC, replay and report parity');
        if(process.env.AGENT_C_PHARMACY_DAMAGED_SUPPLIER_QA==='YES'){
          const source=await grn(locA,'A-DAMAGED-SUPPLIER',620,4);
          const lot=(await scope(appDb,tx=>tx.query("SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='A-DAMAGED-SUPPLIER'",[shop]))).rows[0].id;
          const create=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,reason:'Synthetic damaged supplier medicine custody',lines:[{productId:product,requestedBase:4}]},key(),cashierToken);assert.equal(create.statusCode,200,create.body);
          const tp='/inventory-transfers/'+create.json().transferId,td=await send('GET',tp),lid=td.json().lines[0].id;
          assert.equal((await send('POST',tp+'/approve',{expectedRevision:1,lines:[{lineId:lid,approvedBase:4}]})).statusCode,200);
          assert.equal((await send('POST',tp+'/dispatch',{expectedRevision:2,lines:[{lineId:lid,dispatchBase:4,dispatchBatchIds:[lot]}]})).statusCode,200);
          const received=await send('POST',tp+'/receipts',{expectedRevision:3,inspectionEvidence:'Witnessed damaged original supplier medicine batch',quarantineLocationId:qloc,lines:[{lineId:lid,acceptedBase:0,quarantinedBase:4,quarantinedBatchIds:[lot],lostBase:0,returnedBase:0}]});assert.equal(received.statusCode,200,received.body);
          const payable=await send('GET','/purchases/'+source.order+'/payables');assert.equal(payable.statusCode,200,payable.body);
          const original=payable.json().payables.find((x:any)=>x.payableId===source.payableId).lines[0];assert.deepEqual(original.damagedReturnLocations.map((l:any)=>l.id),[qloc]);
          const actualBefore=await value(),returnPath='/purchase-payables/'+source.payableId+'/returns';
          const damagedReq={purchaseReceiptLineId:original.receiptLineId,returnBaseUnits:'2',reason:'Supplier accepts damaged original batch',damagedQuarantineLocationId:qloc,damageInspectionEvidence:'Original damaged medicine physically returned to supplier'};
          for(const bad of [{...damagedReq,damagedQuarantineLocationId:wrongLoc},{...damagedReq,returnBaseUnits:'5'},{...damagedReq,damagedQuarantineLocationId:undefined,damageInspectionEvidence:undefined}]){
            const denied=await send('POST',returnPath,bad);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await value(),actualBefore);
          }
          const replay=key(),pair=await Promise.all([send('POST',returnPath,damagedReq,replay),send('POST',returnPath,damagedReq,replay)]);
          assert.ok(pair.every(x=>x.statusCode>=200&&x.statusCode<300),pair.map(x=>x.body).join(' '));assert.equal(pair[0].json().returnId,pair[1].json().returnId);assert.equal(pair[0].json().apOffsetMinor,'200');
          const q=BigInt(actualBefore.physical),c=(2n*BigInt(actualBefore.asset)*2n+q)/(2n*q);
          assert.deepEqual(await value(),{physical:String(q-2n),asset:String(BigInt(actualBefore.asset)-c),unknown:'0'});
          const current=await send('GET','/pharmacy/batches?productId='+product);const held=current.json().batches.find((x:any)=>x.id===lot);
          assert.deepEqual([held.saleable_pieces,held.quarantined_pieces,held.source_location_id,held.location_proven],['0','2',qloc,true]);
          const finalReturn=await send('POST',returnPath,damagedReq);assert.equal(finalReturn.statusCode,201,finalReturn.body);
          const depleted=await send('GET','/pharmacy/batches?productId='+product);const empty=depleted.json().batches.find((x:any)=>x.id===lot);
          assert.deepEqual([empty.saleable_pieces,empty.quarantined_pieces,empty.location_proven],['0','0',true]);
          const facts=await scope(appDb,tx=>tx.query("SELECT sum(from_quarantine)::text n,sum(credit_minor)::text credit,count(*)::int count FROM pharmacy_supplier_lot_return_evidence WHERE shop_id=$1 AND batch_id=$2",[shop,lot]));
          assert.deepEqual(facts.rows,[{n:'4',credit:'400',count:2}]);
          const report=await send('GET','/reports/branch-summary?branchId='+branchB+'&from='+day+'&to='+day);assert.equal(report.statusCode,200,report.body);assert.equal(report.json().financePeriod.supplierReturnCost.branch.total,'2');assert.equal(report.json().financePeriod.supplierReturnCost.branch.known,'2');
          pass('damaged pharmacy original GRN return from quarantine, partial/full exact AP and WAC, location worklist and replay');
          const moved=await grn(locA,'A-MOVED-SUPPLIER',640,3);
          const movedLot=(await scope(appDb,tx=>tx.query("SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='A-MOVED-SUPPLIER'",[shop]))).rows[0].id;
          const opened=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,reason:'Synthetic verified moved supplier lot',lines:[{productId:product,requestedBase:3}]},key(),cashierToken);assert.equal(opened.statusCode,200,opened.body);
          const mp='/inventory-transfers/'+opened.json().transferId,md=await send('GET',mp),ml=md.json().lines[0].id;
          assert.equal((await send('POST',mp+'/approve',{expectedRevision:1,lines:[{lineId:ml,approvedBase:3}]})).statusCode,200);
          assert.equal((await send('POST',mp+'/dispatch',{expectedRevision:2,lines:[{lineId:ml,dispatchBase:3,dispatchBatchIds:[movedLot]}]})).statusCode,200);
          const locRead=await send('GET','/purchases/'+moved.order+'/payables'),mline=locRead.json().payables.find((x:any)=>x.payableId===moved.payableId).lines[0];
          const movedPath='/purchase-payables/'+moved.payableId+'/returns',movedBody={purchaseReceiptLineId:mline.receiptLineId,returnBaseUnits:'1',reason:'Synthetic actual supplier return from moved lot',pharmacySourceLocationId:locB};
          const inTransitValue=await value();assert.equal(mline.pharmacyReturnLocation,null);
          assert.equal((await send('POST',movedPath,movedBody)).statusCode,409);assert.deepEqual(await value(),inTransitValue);
          const rec=await send('POST',mp+'/receipts',{expectedRevision:3,inspectionEvidence:'Witnessed intact original moved supplier batch',lines:[{lineId:ml,acceptedBase:3,acceptedBatchIds:[movedLot],quarantinedBase:0,lostBase:0,returnedBase:0}]});assert.equal(rec.statusCode,200,rec.body);
          const confirmed=await send('GET','/purchases/'+moved.order+'/payables');const confirmedLine=confirmed.json().payables.find((x:any)=>x.payableId===moved.payableId).lines[0];
          assert.equal(confirmedLine.pharmacyReturnLocation.id,locB);assert.equal(confirmedLine.pharmacyReturnLocation.availableBaseUnits,'3');
          const movedBefore=await value();
          for(const body of [{...movedBody,pharmacySourceLocationId:undefined},{...movedBody,pharmacySourceLocationId:locA}]){
            assert.equal((await send('POST',movedPath,body)).statusCode,409);assert.deepEqual(await value(),movedBefore);
          }
          const ret=await send('POST',movedPath,movedBody);assert.equal(ret.statusCode,201,ret.body);assert.equal(ret.json().returnedLocationId,locB);
          const mq=BigInt(movedBefore.physical),mc=(2n*BigInt(movedBefore.asset)+mq)/(2n*mq);
          assert.deepEqual(await value(),{physical:String(mq-1n),asset:String(BigInt(movedBefore.asset)-mc),unknown:'0'});
          const moveProof=await scope(appDb,tx=>tx.query("SELECT r.from_saleable::text,r.from_quarantine::text,m.location_id,c.cost_minor::text FROM pharmacy_supplier_lot_return_evidence r JOIN stock_movements m ON m.shop_id=r.shop_id AND m.id=r.stock_movement_id JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE r.shop_id=$1 AND r.batch_id=$2",[shop,movedLot]));
          assert.deepEqual(moveProof.rows,[{from_saleable:'1',from_quarantine:'0',location_id:locB,cost_minor:String(mc)}]);
          pass('moved saleable pharmacy lot supplier return requires explicit current proven location, transit and stale original source denied, exact WAC');
        }
      }
    }
  }
 }
 if(process.env.AGENT_C_PHARMACY_BULK_HOLD_QA==='YES'){
   assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
   await grn(locA,'A-BULK-HOLD-QA',370,3);
   await grn(locB,'B-BULK-HOLD-QA',371,2);
   const rows=await scope(appDb,tx=>tx.query("SELECT id,batch_number FROM pharmacy_batches WHERE shop_id=$1 AND batch_number IN('A-BULK-HOLD-QA','B-BULK-HOLD-QA') ORDER BY batch_number",[shop]));
   assert.equal(rows.rows.length,2);
   const [a,b]=rows.rows.map(x=>x.id as string);
   const route='/pharmacy/lots/bulk-hold',payload={kind:'QUARANTINE',reason:'Synthetic original two-lot hold inspection',evidenceReference:'Witnessed synthetic restricted batch record',lots:[{batchId:a,locationId:locA},{batchId:b,locationId:locB}]};
   const before=await facts();
   const count=async()=>scope(appDb,tx=>tx.query("SELECT count(*)::int n FROM pharmacy_lot_custody_actions WHERE shop_id=$1 AND batch_id=ANY($2::uuid[]) AND kind='QUARANTINE'",[shop,[a,b]]));
   for(const invalid of [
      {...payload,lots:[payload.lots[0],{batchId:b,locationId:locA}]},
      {...payload,kind:'EXPIRE_HOLD'},
      {...payload,lots:[payload.lots[0],payload.lots[0]]},
      {...payload,lots:[payload.lots[0],{batchId:randomUUID(),locationId:locB}]}
   ]){
      const res=await send('POST',route,invalid);
      assert.ok(res.statusCode>=400&&res.statusCode<500,res.body);
      assert.equal((await count()).rows[0].n,0);assert.deepEqual(await facts(),before);
   }
   assert.equal((await send('POST',route,payload,key(),cashierToken)).statusCode,403);
   const k=key(),duo=await Promise.all([send('POST',route,payload,k),send('POST',route,payload,k)]);
   assert.deepEqual(duo.map(r=>r.statusCode).sort(),[200,201],duo.map(r=>r.body));
   const first=duo.find(r=>r.statusCode===201)!.json(),replayed=duo.find(r=>r.statusCode===200)!.json();
   assert.equal(first.heldCount,2);assert.equal(first.kind,'QUARANTINE');
   assert.deepEqual([first.physicalStockChanged,first.financialPosting,first.physicalRelocation,first.physicalSegregationStillRequired],[false,false,false,true]);
   assert.deepEqual(first.held,replayed.held);assert.equal(new Set(first.held.map((x:any)=>x.actionId)).size,2);
   assert.deepEqual(await facts(),before);assert.equal((await count()).rows[0].n,2);
   const held=await send('GET','/pharmacy/batches?productId='+product);
   assert.deepEqual(held.json().batches.filter((x:any)=>[a,b].includes(x.id)).map((x:any)=>[x.batch_number,x.saleable_pieces,x.quarantined_pieces,x.location_proven]),
     [['A-BULK-HOLD-QA','0','3',true],['B-BULK-HOLD-QA','0','2',true]]);
   assert.equal((await send('POST',route,payload)).statusCode,409);
   assert.equal((await count()).rows[0].n,2);assert.deepEqual(await facts(),before);
   pass('atomic two-lot bulk hold, all-or-none rollback, premature expiry denial, concurrency replay and unchanged financial stock');
 }
 console.log('PHARMACY_LOCATION_SUMMARY '+passed+'/'+passed+' PASS');
}finally{if(app)await app.close();await admin.end();await appDb.end();const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
