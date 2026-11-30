/**
 * Agent B: real PG18/Fastify loose serial custody, on a fresh private g16qa DB.
 * Prerequisites: existing G16 runtime, tracked order, combined and loose-GRN QA.
 * This script applies ONLY its unnumbered candidate to the disposable database.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||process.env.DATABASE_OWNER_URL||
   process.env.G16_DATABASE_URL||process.env.PGHOST||process.env.PGPORT||process.env.PGDATABASE||
   process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS)throw Error('G16_SERIAL_QA_EXISTING_DATABASE_DENIED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55[0-9]{3}$/.test(port))throw Error('G16_SERIAL_QA_DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
process.env.NODE_ENV='test';
process.env.DATABASE_OWNER_URL='postgres://postgres@'+target;
process.env.DATABASE_URL='postgres://ozzyl_app@'+target;
process.env.G16_DATABASE_URL='postgres://g16_writer@'+target;
process.env.DATABASE_APP_PASSWORD='qa';
process.env.OZZYL_G16_RUNTIME_ENABLED='true';
process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED='true';
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:4});
const app=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4});
const writer=new pg.Pool({connectionString:process.env.G16_DATABASE_URL,max:3});
const [shop,owner,cashier,foreignShop,foreignOwner,product,supplier,order,poLine]=Array.from({length:9},()=>randomUUID());
const [branchA,branchB,locationA,locationB,quarantine]=Array.from({length:5},()=>randomUUID());
const name='Agent B loose physical serial QA';
const serials=Array.from({length:4},(_,i)=>('AGENT-B-IMEI-'+i+'-'+randomUUID()).toUpperCase());
const token=()=>randomUUID()+randomUUID();
const ownerToken=token(),cashierToken=token(),foreignToken=token();
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const key=()=>randomUUID().replaceAll('-','');
let passed=0;
async function pass(label:string,fn:()=>Promise<void>){await fn();console.log('AGENT_B_SERIAL_PG18_PASS',++passed,label);}
async function scoped<T>(role:pg.Pool,shopId:string,fn:(tx:PoolClient)=>Promise<T>){
 const tx=await role.connect();
 try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  const result=await fn(tx);await tx.query('COMMIT');return result;
 }catch(e){await tx.query('ROLLBACK').catch(()=>undefined);throw e;}finally{tx.release();}
}
async function facts(){
 return scoped(admin,shop,async tx=>(await tx.query(`SELECT
    (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) global,
    (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) a,
    (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$4) b,
    (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='AVAILABLE') available,
    (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='DELIVERED') delivered,
    (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,
    (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
    (SELECT count(*)::int FROM electronics_serial_warranties WHERE shop_id=$1) warranties,
    (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='SALE') sales`,
    [shop,product,locationA,locationB])).rows[0]);
}
let fastify:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 await pass('private PostgreSQL 18 and unmodified 87-entry migration ledger',async()=>{
  const q=await admin.query("SELECT current_database() db,current_setting('server_version_num')::int version,(SELECT count(*)::int FROM schema_migrations) ledger");
  assert.equal(q.rows[0].db,'g16qa');assert.equal(Math.floor(q.rows[0].version/10000),18);assert.equal(q.rows[0].ledger,87);
  assert.equal((await admin.query("SELECT to_regprocedure('public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)') IS NOT NULL AS ready")).rows[0].ready,true);
  const acl=await admin.query(`SELECT has_table_privilege('ozzyl_app','electronics_serial_pack_memberships','INSERT,UPDATE,DELETE') dml,
    has_function_privilege('ozzyl_app','g16_serial_verify_location_event()','EXECUTE') exec,
    (SELECT relforcerowsecurity FROM pg_class WHERE oid='electronics_serial_pack_memberships'::regclass) rls`);
  assert.deepEqual(acl.rows[0],{dml:false,exec:false,rls:true});
 });
 for(const [s,u,t] of [[shop,owner,ownerToken],[foreignShop,foreignOwner,foreignToken]]){
  await scoped(admin,s,async tx=>{
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Owner','synthetic',now())",[u,u+'@example.invalid']);
   await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Agent B QA',$3,now()+interval '30 days')",[s,'agentb-'+s.slice(0,13),u]);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[s,u]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash(t),u]);
  });
 }
 await scoped(admin,shop,async tx=>{
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Cashier','synthetic',now())",[cashier,cashier+'@example.invalid']);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash(cashierToken),cashier]);
   await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'AA','Branch A',$4),($1,$3,'BB','Branch B',$4)",[shop,branchA,branchB,owner]);
   await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branchA,cashier,owner]);
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$4,'LOC-A','Location A','SALEABLE',$6),($1,$3,$5,'LOC-B','Location B','SALEABLE',$6)",[shop,locationA,locationB,branchA,branchB,owner]);
   await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branchB,cashier,owner]);
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'LOC-Q','Quarantine','QUARANTINE',$4)",[shop,quarantine,branchA,owner]);
   await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-empty','qa-empty')",[shop]);
   await tx.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'SERIAL_TRACKING',true,1,$2,'Synthetic acceptance only')",[shop,owner]);
   await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,$3,100,true,true,0,0,'PCS')",[shop,product,name]);
   await tx.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)",[shop,product,owner]);
   await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$4),($1,$3,$4)",[shop,locationA,locationB,product]);
   await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Agent B Supplier',$3)",[shop,supplier,owner]);
   await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',400,$4,$4,now())",[shop,order,supplier,owner]);
   await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,4,4,100,400)",[shop,poLine,order,product,name]);
 });
 const {buildApp}=await import('../src/app.js');fastify=await buildApp();await fastify.ready();
 const http=fastify;
 const post=(url:string,payload:object,session=ownerToken,id=key())=>http.inject({method:'POST',url:'/api/shops/'+shop+url,headers:{cookie:'ozzyl_session='+session,'x-ozzyl-client':'1','idempotency-key':id},payload});
 const pick=(location:string|undefined,session=ownerToken,serial?:string)=>http.inject({method:'GET',url:'/api/shops/'+shop+'/warranty/serial-options?productId='+product+(location?'&sourceLocationId='+location:'')+(serial?'&serialNumber='+encodeURIComponent(serial):''),headers:{cookie:'ozzyl_session='+session}});
 const receipt=(locationId:string,list:string[])=>post('/purchases/'+order+'/receipts',{destinationLocationId:locationId,reference:'Synthetic exact source',lines:[{purchaseOrderLineId:poLine,receivePacks:String(list.length),serialNumbers:list,physicalPack:{locationId,cartons:[],boxes:[],looseSerialNumbers:list}}]});
 const bill=(list:string[],location=locationA)=>({sourceLocationId:location,customer:{name:'Agent B QA',phone:'01712345678'},lines:[{description:name,quantity:'1',unitPriceMinor:100,productId:product,serialNumbers:list}],payments:[{method:'MANUAL_BANK',amountMinor:100}]});
 await pass('authenticated original HTTP GRN at two branches conserves exact four serials',async()=>{
   for(const [loc,list] of [[locationA,serials.slice(0,2)],[locationB,serials.slice(2)]] as const){
    const r=await receipt(loc,[...list]);assert.equal(r.statusCode,201,r.body);
   }
   assert.deepEqual(await facts(),{global:4,a:2,b:2,available:4,delivered:0,invoices:0,payments:0,warranties:0,sales:0});
 });
 const units=await scoped(admin,shop,async tx=>(await tx.query("SELECT id,serial_number FROM electronics_serial_units WHERE shop_id=$1 ORDER BY serial_number",[shop])).rows);
 const ids=serials.map(serial=>units.find(u=>u.serial_number===serial).id as string);
 const start=async(src:string,dst:string,qty:number)=>{
   const req=await post('/inventory-transfers',{sourceLocationId:src,destinationLocationId:dst,reason:'Transfer exact serial QA',lines:[{productId:product,requestedBase:qty}]},cashierToken);
   assert.equal(req.statusCode,200,req.body);
   const id=req.json().transferId;
   const line=await scoped(admin,shop,async tx=>(await tx.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[shop,id])).rows[0].id);
   const path='/inventory-transfers/'+id;
   const approve=await post(path+'/approve',{expectedRevision:1,lines:[{lineId:line,approvedBase:qty}]});
   assert.equal(approve.statusCode,200,approve.body);
   return {path,line,id};
 };
 const snapshot=async()=>scoped(admin,shop,async tx=>{
   const r=await tx.query(`SELECT u.serial_number,u.state,u.custody_phase,u.custody_location_id,m.location_id AS origin
    FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
    WHERE u.shop_id=$1 ORDER BY u.serial_number`,[shop]);
   return r.rows;
 });
 const balance=async(expected:number,a:number,b:number,q:number,transit:number)=>{
   const f=await facts();assert.equal(f.global,expected);assert.equal(f.a,a);assert.equal(f.b,b);
   const r=await scoped(admin,shop,async tx=>(await tx.query(`SELECT
    COALESCE((SELECT physical_base FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3),0)::int q,
    (SELECT count(*) FROM electronics_serial_units WHERE shop_id=$1 AND custody_phase IN('FORWARD_TRANSIT','REVERSE_TRANSIT'))::int transit`,[shop,product,quarantine])).rows[0]);
   assert.deepEqual(r,{q,transit});assert.equal(expected,a+b+q+transit);
 };
 const tr=await start(locationA,locationB,2);
 const detail=()=>http.inject({method:'GET',url:'/api/shops/'+shop+tr.path,headers:{cookie:'ozzyl_session='+ownerToken}});
 await pass('transfer operation chooser exposes only exact source IDs',async()=>{
   const r=await detail();assert.equal(r.statusCode,200,r.body);
   const opts=r.json().lines[0].serialOptions;
   assert.deepEqual(opts.dispatch.map((x:{id:string})=>x.id).sort(),ids.slice(0,2).sort());
   assert.deepEqual(opts.forward,[]);assert.deepEqual(opts.reverse,[]);
   const scan=(serialNumber:string,lane:string,rev=2,lineId=tr.line)=>http.inject({method:'GET',url:'/api/shops/'+shop+tr.path+'/serial-scan?'+new URLSearchParams({serialNumber,lane,expectedRevision:String(rev),lineId}),headers:{cookie:'ozzyl_session='+ownerToken}});
   const exact=await scan(serials[0].toLowerCase(),'dispatch');assert.equal(exact.statusCode,200,exact.body);
   assert.deepEqual(exact.json().units,[{id:ids[0],serialNumber:serials[0]}]);
   assert.deepEqual((await scan(serials[2],'dispatch')).json().units,[]);
   assert.deepEqual((await scan(serials[0],'forward')).json().units,[]);
   assert.equal((await scan(serials[0],'dispatch',1)).statusCode,409);
   assert.equal((await scan(serials[0],'dispatch',2,randomUUID())).statusCode,404);
 });
 await pass('count-only and duplicate serial dispatch rejected without stock mutation',async()=>{
   const before=await snapshot();
   for(const selected of [undefined,[ids[0],ids[0]],[ids[0],ids[2]]]){
    const r=await post(tr.path+'/dispatch',{expectedRevision:2,lines:[{lineId:tr.line,dispatchBase:2,...(selected?{dispatchSerialIds:selected}:{})}]});
    assert.equal(r.statusCode,409,r.body);
   }
   assert.deepEqual(await snapshot(),before);await balance(4,2,2,0,0);
 });
 await pass('exact dispatch and idempotent replay preserve global stock and block in-transit serial sale',async()=>{
   const body={expectedRevision:2,lines:[{lineId:tr.line,dispatchBase:2,dispatchSerialIds:ids.slice(0,2)}]};
   const k=key();const r=await post(tr.path+'/dispatch',body,ownerToken,k);assert.equal(r.statusCode,200,r.body);
   const replay=await post(tr.path+'/dispatch',body,ownerToken,k);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().replayed,true);
   await balance(4,0,2,0,2);
   const d=await detail();assert.equal(d.statusCode,200,d.body);
   assert.deepEqual(d.json().lines[0].serialOptions.forward.map((x:{id:string})=>x.id).sort(),ids.slice(0,2).sort());
   assert.deepEqual(d.json().lines[0].serialOptions.dispatch,[]);
   assert.equal((await pick(locationA,ownerToken,serials[0])).json().units.length,0);
   assert.equal((await post('/bills',bill([serials[0]],locationB))).statusCode,409);
 });
 const rec=(rev:number,accepted:string[],quarantined:string[],lost:string[],returned:string[])=>post(tr.path+'/receipts',{
   expectedRevision:rev,quarantineLocationId:quarantine,inspectionEvidence:'Physical inspection QA evidence',
   lines:[{lineId:tr.line,acceptedBase:accepted.length,acceptedSerialIds:accepted,quarantinedBase:quarantined.length,quarantinedSerialIds:quarantined,lostBase:lost.length,lostSerialIds:lost,returnedBase:returned.length,returnedSerialIds:returned}]});
 await pass('partial exact receipt, unrelated serial denial, destination picker and immutable origin',async()=>{
   assert.equal((await rec(3,[ids[2]],[],[],[])).statusCode,409);
   const r=await rec(3,[ids[0]],[],[],[]);assert.equal(r.statusCode,200,r.body);
   await balance(4,0,3,0,1);
   const row=(await snapshot())[0];assert.equal(row.origin,locationA);assert.equal(row.custody_location_id,locationB);
   assert.equal((await pick(locationB,ownerToken,serials[0])).json().units[0].id,ids[0]);
 });
 await pass('reverse transit requires separate inspected origin receipt',async()=>{
   const r=await rec(4,[],[],[],[ids[1]]);assert.equal(r.statusCode,200,r.body);
   await balance(4,0,3,0,1);
   const rr=await post(tr.path+'/return-receipts',{expectedRevision:5,inspectionEvidence:'Verified returned original serial',lines:[{lineId:tr.line,receivedBackBase:1,receivedBackSerialIds:[ids[1]]}]});
   assert.equal(rr.statusCode,200,rr.body);assert.equal(rr.json().status,'RECEIVED');
   await balance(4,1,3,0,0);
 });
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 const orderBody=(chosen:string[],paid:number)=>({sourceLocationId:locationB,customer:{name:'Agent B QA',phone:'01712345678'},
    lines:[{description:name,quantity:String(chosen.length),unitPriceMinor:100,productId:product,requiresDelivery:true,serialNumbers:chosen}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:paid?[{amountMinor:paid,method:'MANUAL_BANK',receivedOn:today,branchId:branchB}]:[]});
 const getOrder=(id:string)=>http.inject({method:'GET',url:'/api/shops/'+shop+'/orders/'+id,headers:{cookie:'ozzyl_session='+ownerToken}});
 const returnFacts=(invoice:string)=>scoped(admin,shop,async tx=>(await tx.query(`SELECT
  (SELECT count(*)::int FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2) returns,
  (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) refunds,
  (SELECT count(*)::int FROM electronics_serial_events e JOIN invoice_lines l ON l.shop_id=e.shop_id AND l.id=e.invoice_line_id
    WHERE e.shop_id=$1 AND l.invoice_id=$2 AND e.event_type='RETURNED' AND e.order_return_id IS NOT NULL) returned,
  (SELECT count(*)::int FROM electronics_serial_events e JOIN invoice_lines l ON l.shop_id=e.shop_id AND l.id=e.invoice_line_id
    WHERE e.shop_id=$1 AND l.invoice_id=$2 AND e.event_type='RESTOCKED' AND e.order_return_id IS NOT NULL) restocked,
  (SELECT count(*)::int FROM electronics_serial_events e JOIN invoice_lines l ON l.shop_id=e.shop_id AND l.id=e.invoice_line_id
    WHERE e.shop_id=$1 AND l.invoice_id=$2 AND e.event_type='RELEASED' AND e.order_return_id IS NOT NULL) released`,[shop,invoice])).rows[0]);
 const warranties=async(line:string)=>scoped(admin,shop,async tx=>(await tx.query('SELECT * FROM electronics_serial_warranties WHERE shop_id=$1 AND invoice_line_id=$2 ORDER BY unit_id',[shop,line])).rows);
 await pass('moved serial reservation and exact handover with original warranty proof',async()=>{
    const created=await post('/orders',orderBody([serials[0],serials[2]],100));assert.equal(created.statusCode,201,created.body);
    const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
    const h=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',serialNumbers:[serials[0]]}],handedOverOn:today});
    assert.ok(h.statusCode>=200&&h.statusCode<300,h.body);await balance(3,1,2,0,0);
    const history=await warranties(line);assert.equal(history.length,2);assert.equal(history.filter(w=>w.started_at).length,1);
    const d=await getOrder(invoice);assert.equal(d.statusCode,200,d.body);assert.equal(d.json().g16FullReturnLocation.id,locationB);
    const path='/orders/'+invoice+'/returns';
    const body={scope:'FULL_RETURN',confirmed:true,reason:'Synthetic inspected exact original return',expectedCreditMinor:200,refundAmountMinor:100,method:'MANUAL_BANK',branchId:branchA,returnLocationId:locationB,receivedItems:[{invoiceLineId:line,quantity:'1',inspected:true,serialNumbers:[serials[0]]}]};
    const before=await snapshot();
    for(const serialNumbers of [undefined,[serials[1]],[serials[2]],[serials[0],serials[0]]]){
       const bad=await post(path,{...body,receivedItems:[{...body.receivedItems[0],serialNumbers}]});
       assert.ok(bad.statusCode>=400&&bad.statusCode<500,bad.body);
       assert.deepEqual(await snapshot(),before);assert.deepEqual(await returnFacts(invoice),{returns:0,refunds:0,returned:0,restocked:0,released:0});
    }
    const badShelf=await post(path,{...body,returnLocationId:locationA});assert.equal(badShelf.statusCode,422,badShelf.body);
    // A raw app connection cannot create a return using direct serial state DML.
    await assert.rejects(scoped(app,shop,tx=>tx.query("UPDATE electronics_serial_units SET state='RETURN_QUARANTINE' WHERE shop_id=$1 AND id=$2",[shop,ids[0]])),/G16_SERIAL_CUSTODY_TRANSITION_NOT_CERTIFIED/);
    const k=key(),pair=await Promise.all([post(path,body,ownerToken,k),post(path,body,ownerToken,k)]);
    for(const r of pair)assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);
    assert.equal(pair[0].json().returnId,pair[1].json().returnId);assert.equal(pair[0].json().refundId,pair[1].json().refundId);
    assert.equal(pair[0].json().physicalRestockedPieces,1);
    assert.deepEqual(await returnFacts(invoice),{returns:1,refunds:1,returned:1,restocked:1,released:1});
    assert.deepEqual(await warranties(line),history);await balance(4,1,3,0,0);
    assert.equal((await snapshot())[0].origin,locationA);assert.equal((await snapshot())[0].custody_location_id,locationB);
    assert.equal((await pick(locationB,ownerToken,serials[0])).json().units[0].id,ids[0]);
    assert.equal((await post(path,body)).statusCode,409);
 });
 await pass('zero-paid fully handed over exact multi-serial return has no fabricated refund',async()=>{
    const created=await post('/orders',orderBody([serials[0],serials[2]],0));assert.equal(created.statusCode,201,created.body);
    const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
    for(const sn of [serials[0],serials[2]]){
      const h=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',serialNumbers:[sn]}],handedOverOn:today});
      assert.ok(h.statusCode>=200&&h.statusCode<300,h.body);
    }
    const history=await warranties(line);assert.equal(history.filter(w=>w.started_at).length,2);await balance(2,1,1,0,0);
    const r=await post('/orders/'+invoice+'/returns',{scope:'FULL_RETURN',confirmed:true,reason:'Synthetic unpaid inspected exact original return',expectedCreditMinor:200,refundAmountMinor:0,returnLocationId:locationB,
       receivedItems:[{invoiceLineId:line,quantity:'2',inspected:true,serialNumbers:[serials[2],serials[0]]}]});
    assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);assert.equal(r.json().refundId,null);assert.equal(r.json().physicalRestockedPieces,2);
    assert.deepEqual(await returnFacts(invoice),{returns:1,refunds:0,returned:2,restocked:2,released:0});await balance(4,1,3,0,0);
    assert.deepEqual(await warranties(line),history);
 });
 await pass('destination sale of moved serial commits once with original GRN preserved',async()=>{
   const r=await post('/bills',bill([serials[0]],locationB));assert.equal(r.statusCode,201,r.body);
   assert.equal((await post('/bills',bill([serials[0]],locationB))).statusCode,409);
   await balance(3,1,2,0,0);const row=(await snapshot())[0];assert.equal(row.origin,locationA);assert.equal(row.state,'DELIVERED');
 });
 await pass('exact quarantine and owner-recognized loss preserve location and global conservation',async()=>{
    const t=await start(locationB,locationA,2);
    const d=await post(t.path+'/dispatch',{expectedRevision:2,lines:[{lineId:t.line,dispatchBase:2,dispatchSerialIds:ids.slice(2)}]});
    assert.equal(d.statusCode,200,d.body);await balance(3,1,0,0,2);
    const body={expectedRevision:3,quarantineLocationId:quarantine,inspectionEvidence:'Inspected damaged and missing units',
      lines:[{lineId:t.line,acceptedBase:0,acceptedSerialIds:[],quarantinedBase:1,quarantinedSerialIds:[ids[2]],lostBase:1,lostSerialIds:[ids[3]],returnedBase:0,returnedSerialIds:[]}]};
    const before=await snapshot();
    assert.equal((await post(t.path+'/receipts',body,cashierToken)).statusCode,403);
    assert.deepEqual(await snapshot(),before);
    const r=await post(t.path+'/receipts',body);assert.equal(r.statusCode,200,r.body);assert.equal(r.json().status,'RECEIVED');
    await balance(2,1,0,1,0);
    const rows=await snapshot();assert.equal(rows[2].custody_location_id,quarantine);assert.equal(rows[3].state,'TRANSFER_LOST');
    assert.equal((await pick(locationB,ownerToken,serials[2])).json().units.length,0);
    assert.equal((await post('/bills',bill([serials[2]],locationA))).statusCode,409);
    assert.equal((await post('/bills',bill([serials[3]],locationA))).statusCode,409);
 });
 await pass('original GRN exact supplier return rejects sold, quarantined, lost and foreign receipt serials',async()=>{
   const src=await scoped(admin,shop,async tx=>(await tx.query(`SELECT p.id payable,u.receipt_line_id line
      FROM electronics_serial_units u JOIN purchase_receipt_lines l ON l.shop_id=u.shop_id AND l.id=u.receipt_line_id
      JOIN purchase_payables p ON p.shop_id=l.shop_id AND p.receipt_id=l.receipt_id
      WHERE u.shop_id=$1 AND u.id=$2`,[shop,ids[1]])).rows[0]);
   const path='/purchase-payables/'+src.payable+'/returns';
   const body={purchaseReceiptLineId:src.line,returnBaseUnits:'1',reason:'Inspected original supplier return',reference:null,serialNumbers:[serials[1]]};
   const before=await snapshot();
   for(const serialNumbers of [undefined,[serials[0]],[serials[2]],[serials[3]],[serials[1],serials[1]]]){
      const bad=await post(path,{...body,serialNumbers});assert.ok(bad.statusCode>=400&&bad.statusCode<500,bad.body);
      assert.deepEqual(await snapshot(),before);
   }
   assert.equal((await post(path,body,cashierToken)).statusCode,403);
   await assert.rejects(scoped(app,shop,tx=>tx.query("UPDATE electronics_serial_units SET state='SUPPLIER_RETURNED' WHERE shop_id=$1 AND id=$2",[shop,ids[1]])),/G16_SERIAL_CUSTODY_TRANSITION_NOT_CERTIFIED/);
   const k=key();const result=await post(path,body,ownerToken,k);assert.equal(result.statusCode,201,result.body);
   const ret=result.json();assert.equal(ret.returnedLocationId,locationA);assert.equal(ret.receivedMoney,false);assert.equal(ret.bankRefundRecorded,false);
   assert.deepEqual(ret.serialNumbers,[serials[1]]);assert.equal(ret.creditMinor,'100');assert.equal(ret.apOffsetMinor,'100');
   const replay=await post(path,body,ownerToken,k);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().returnId,ret.returnId);
   assert.equal((await post(path,body)).statusCode,409);
   await balance(1,0,0,1,0);const row=(await snapshot())[1];assert.equal(row.state,'SUPPLIER_RETURNED');assert.equal(row.origin,locationA);
   const evidence=await scoped(admin,shop,async tx=>(await tx.query(`SELECT count(*)::int n FROM electronics_serial_events e
    JOIN purchase_supplier_returns r ON r.shop_id=e.shop_id AND r.id=e.supplier_return_id
    JOIN stock_movements m ON m.shop_id=r.shop_id AND m.purchase_supplier_return_id=r.id
    WHERE e.shop_id=$1 AND r.id=$2 AND e.unit_id=$3 AND e.event_type='SUPPLIER_RETURNED' AND m.kind='SUPPLIER_RETURN'`,[shop,ret.returnId,ids[1]])).rows[0]);
   assert.equal(evidence.n,1);
 });
 await pass('owner inspected release from transfer quarantine preserves original GRN and global stock',async()=>{
   const path='/inventory-locations/'+quarantine;
   const options=()=>http.inject({method:'GET',url:'/api/shops/'+shop+path+'/quarantined-serials?serialNumber='+encodeURIComponent(serials[2]),headers:{cookie:'ozzyl_session='+ownerToken}});
   const list=await options();assert.equal(list.statusCode,200,list.body);assert.equal(list.json().units.length,1);
   const unit=list.json().units[0];assert.equal(unit.id,ids[2]);
   const body={unitId:unit.id,expectedTransferId:unit.expectedTransferId,destinationLocationId:locationA,inspectionEvidence:'Physical inspection confirms saleable condition'};
   const before=await snapshot();
   for(const wrong of [{...body,unitId:ids[3]},{...body,expectedTransferId:randomUUID()},{...body,destinationLocationId:locationB}]){
      const denied=await post(path+'/release-serial',wrong);assert.equal(denied.statusCode,409,denied.body);assert.deepEqual(await snapshot(),before);
   }
   assert.equal((await post(path+'/release-serial',body,cashierToken)).statusCode,403);
   await assert.rejects(scoped(app,shop,tx=>tx.query("UPDATE electronics_serial_units SET custody_location_id=$3 WHERE shop_id=$1 AND id=$2",[shop,ids[2],locationB])));
   const k=key(),result=await post(path+'/release-serial',body,ownerToken,k);
   assert.equal(result.statusCode,200,result.body);assert.equal(result.json().globalStockChanged,false);
   const replay=await post(path+'/release-serial',body,ownerToken,k);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().eventId,result.json().eventId);
   assert.equal((await post(path+'/release-serial',body)).statusCode,409);
   await balance(1,1,0,0,0);assert.equal((await options()).json().units.length,0);
   const row=(await snapshot())[2];assert.equal(row.origin,locationB);assert.equal(row.custody_location_id,locationA);
   assert.equal((await pick(locationA,ownerToken,serials[2])).json().units[0].id,ids[2]);
   const evidence=await scoped(admin,shop,async tx=>(await tx.query("SELECT count(*)::int n,sum(delta_physical_base)::int net FROM location_stock_events WHERE shop_id=$1 AND source_kind='QUARANTINE_RELEASE' AND source_id=$2",[shop,result.json().eventId])).rows[0]);
   assert.deepEqual(evidence,{n:2,net:0});
   const sold=await post('/bills',bill([serials[2]],locationA));assert.equal(sold.statusCode,201,sold.body);await balance(0,0,0,0,0);
 });
 await pass('repeatable exact serialized partial return, reservation release and inspected nonstock receipt',async()=>{
   const po=randomUUID(),pol=randomUUID(),sn=Array.from({length:3},(_,i)=>('PARTIAL-'+i+'-'+randomUUID()).toUpperCase());
   await scoped(admin,shop,async tx=>{
    await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',300,$4,$4,now())",[shop,po,supplier,owner]);
    await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,3,3,100,300)",[shop,pol,po,product,name]);
   });
   const grn=await post('/purchases/'+po+'/receipts',{destinationLocationId:locationB,reference:'Synthetic exact partial return source',lines:[{purchaseOrderLineId:pol,receivePacks:'3',serialNumbers:sn,physicalPack:{locationId:locationB,cartons:[],boxes:[],looseSerialNumbers:sn}}]});assert.equal(grn.statusCode,201,grn.body);
   await balance(3,0,3,0,0);
   const order=await post('/orders',orderBody(sn,200));assert.equal(order.statusCode,201,order.body);
   const invoice=order.json().order.invoiceId,line=order.json().order.lineItems[0].id,path='/orders/'+invoice+'/returns';
   const h=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'2',serialNumbers:sn.slice(0,2)}],handedOverOn:today});assert.ok(h.statusCode>=200&&h.statusCode<300,h.body);
   await balance(1,0,1,0,0);
   const history=await warranties(line);
   const body={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Inspected exact partial customer return',expectedCreditBeforeMinor:0,expectedCreditMinor:100,refundAmountMinor:0,returnLocationId:locationB,items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true,serialNumbers:[sn[0]]}]};
   const detail=await getOrder(invoice);assert.equal(detail.statusCode,200,detail.body);assert.equal(detail.json().g16PartialReturnEnabled,true);
   const before=await snapshot();
   for(const serialNumbers of [undefined,[sn[2]],[serials[0]],[sn[0],sn[0]]]){
    const denied=await post(path,{...body,items:[{...body.items[0],serialNumbers}]});assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await snapshot(),before);
   }
   const k=key(),pair=await Promise.all([post(path,body,ownerToken,k),post(path,body,ownerToken,k)]);
   for(const r of pair)assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);
   assert.equal(pair[0].json().returnId,pair[1].json().returnId);assert.equal(pair[0].json().effects[0].restockedPieces,1);
   await balance(2,0,2,0,0);assert.equal((await getOrder(invoice)).json().g16PartialReturnEnabled,true);
   const cancel={...body,expectedCreditBeforeMinor:100,refundAmountMinor:100,method:'MANUAL_BANK',branchId:branchA,items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false,releaseSerialNumbers:[sn[2]]}]};
   const wrong=await post(path,{...cancel,items:[{...cancel.items[0],releaseSerialNumbers:[sn[1]]}]});assert.equal(wrong.statusCode,409,wrong.body);
   const released=await post(path,cancel);assert.equal(released.statusCode,201,released.body);assert.equal(released.json().effects[0].releasedPieces,1);
   await balance(2,0,2,0,0);
   const damaged={...body,expectedCreditBeforeMinor:200,refundAmountMinor:100,method:'MANUAL_BANK',branchId:branchA,items:[{...body.items[0],serialNumbers:[sn[1]],restockable:false}]};
   const dr=await post(path,damaged);assert.equal(dr.statusCode,201,dr.body);assert.equal(dr.json().status,'REFUNDED');assert.equal(dr.json().effects[0].restockedPieces,0);
   assert.equal(dr.json().cumulativeRefundMinor,200);assert.equal(dr.json().dueMinor,0);
   await balance(2,0,2,0,0);
   const rows=await snapshot();assert.equal(rows.find(x=>x.serial_number===sn[1]).state,'RETURN_NONSTOCK');
   assert.equal((await pick(locationB,ownerToken,sn[1])).json().units.length,0);assert.equal((await post('/bills',bill([sn[1]],locationB))).statusCode,409);
   assert.deepEqual(await warranties(line),history);
   const ev=await scoped(admin,shop,async tx=>(await tx.query("SELECT event_type,count(*)::int n FROM electronics_serial_events WHERE shop_id=$1 AND invoice_line_id=$2 AND order_partial_return_id IS NOT NULL GROUP BY event_type ORDER BY event_type",[shop,line])).rows);
   assert.deepEqual(ev,[{event_type:'RELEASED',n:1},{event_type:'RESTOCKED',n:1},{event_type:'RETURNED',n:2}]);
 });
 await pass('physical warranty intake, handback and claim guard on exact delivered serial',async()=>{
   const available=(await pick(locationB)).json().units;assert.ok(available.length===2);
   const chosen=available[0];
   const policy=await http.inject({method:'PUT',url:'/api/shops/'+shop+'/warranty/policies/'+product,headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'},payload:{durationMonths:12,provider:'SHOP',terms:'Synthetic exact coverage'}});assert.equal(policy.statusCode,200,policy.body);
   const created=await post('/orders',orderBody([chosen.serialNumber],0));assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
   const hand=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',serialNumbers:[chosen.serialNumber]}],handedOverOn:today});assert.ok(hand.statusCode>=200&&hand.statusCode<300,hand.body);
   await balance(1,0,1,0,0);
   const history=await warranties(line);
   await assert.rejects(scoped(app,shop,tx=>tx.query("INSERT INTO warranty_claims(shop_id,serial_unit_id,serial_invoice_line_id,serial_number,complaint,created_by) VALUES($1,$2,$3,$4,'Forged direct warranty creation',$5)",[shop,chosen.id,line,chosen.serialNumber,owner])),/G16_WARRANTY_OPEN_PROTECTED_WRITER_REQUIRED/);
   const openBody={serialUnitId:chosen.id,complaint:'Synthetic warranty service request'},openKey=key();
   const sameOpen=await Promise.all([post('/warranty/serial-claims',openBody,ownerToken,openKey),post('/warranty/serial-claims',openBody,ownerToken,openKey)]);
   assert.deepEqual(sameOpen.map(x=>x.statusCode).sort(),[200,201],sameOpen.map(x=>x.body).join(';'));
   assert.equal(sameOpen[0].json().id,sameOpen[1].json().id);
   const claim=sameOpen.find(x=>x.statusCode===201)!;
   assert.equal((await post('/warranty/serial-claims',{...openBody,complaint:'Changed same key complaint'},ownerToken,openKey)).statusCode,409);
   const claimId=claim.json().id,path='/warranty/claims/'+claimId+'/status';
   const forgedOpen=key(),openDigest=hash(JSON.stringify({actor:owner,unitId:chosen.id,complaint:openBody.complaint,coverageId:null}));
   await scoped(app,shop,tx=>tx.query("INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash,response_json) VALUES($1,'G16_WARRANTY_OPEN',$2,$3,$4::jsonb)",[shop,forgedOpen,openDigest,JSON.stringify(claim.json())]));
   const forgedReplay=await post('/warranty/serial-claims',openBody,ownerToken,forgedOpen);assert.equal(forgedReplay.statusCode,409,forgedReplay.body);assert.equal(forgedReplay.json().code,'G16_WARRANTY_OPEN_RECEIPT_PROOF_REQUIRED');
   assert.equal((await post('/warranty/serial-claims',openBody,foreignToken,openKey)).statusCode,403);
   const openingProof=await scoped(admin,shop,async tx=>(await tx.query("SELECT command_key,actor_user_id FROM warranty_claim_events WHERE shop_id=$1 AND claim_id=$2 AND status='OPEN'",[shop,claimId])).rows);
   assert.deepEqual(openingProof,[{command_key:openKey,actor_user_id:owner}]);
   const getOpening=(idem:string,token=ownerToken)=>http.inject({method:'GET',url:'/api/shops/'+shop+'/warranty/claim-opening-receipt',headers:{cookie:'ozzyl_session='+token,'idempotency-key':idem,'x-ozzyl-client':'1'}});
   const openReceipt=await getOpening(openKey);assert.equal(openReceipt.statusCode,200,openReceipt.body);assert.equal(openReceipt.json().id,claimId);assert.equal(openReceipt.json().serialUnitId,chosen.id);assert.equal(openReceipt.json().committed,true);assert.equal(openReceipt.headers['cache-control'],'private, no-store');
   assert.deepEqual((await getOpening(forgedOpen)).json(),{committed:false});
   assert.equal((await getOpening(openKey,cashierToken)).statusCode,403);assert.equal((await getOpening(openKey,foreignToken)).statusCode,403);
   assert.equal((await post('/warranty/serial-claims',{serialUnitId:chosen.id,complaint:'Duplicate warranty service request'})).statusCode,409);
   const body={status:'IN_REPAIR',note:'Physically received exact serial from customer',physicalEvidence:{serialNumber:chosen.serialNumber,locationId:quarantine,confirmed:true}};
   for(const x of [{status:'IN_REPAIR',note:body.note},{...body,physicalEvidence:{...body.physicalEvidence,serialNumber:serials[0]}},{...body,physicalEvidence:{...body.physicalEvidence,locationId:locationB}}]){
    const denied=await post(path,x);assert.equal(denied.statusCode,409,denied.body);
   }
   assert.equal((await post(path,body,cashierToken)).statusCode,403);
   await assert.rejects(scoped(app,shop,tx=>tx.query("UPDATE warranty_claims SET status='IN_REPAIR' WHERE shop_id=$1 AND id=$2",[shop,claimId])),/G16_WARRANTY_REPAIR_PROTECTED_WRITER_REQUIRED/);
   await assert.rejects(scoped(app,shop,tx=>tx.query("INSERT INTO warranty_claim_events(shop_id,claim_id,status,note,actor_user_id) VALUES($1,$2,'OPEN','Forged status history',$3)",[shop,claimId,owner])),/G16_WARRANTY_REPAIR_PHYSICAL_EVENT_DENIED/);
   const k=key(),intake=await post(path,body,ownerToken,k);assert.equal(intake.statusCode,200,intake.body);
   const receipt=(idem:string,token=ownerToken)=>http.inject({method:'GET',url:'/api/shops/'+shop+'/warranty/claims/'+claimId+'/receipt',headers:{cookie:'ozzyl_session='+token,'idempotency-key':idem,'x-ozzyl-client':'1'}});
   const recovered=await receipt(k);assert.equal(recovered.statusCode,200,recovered.body);assert.equal(recovered.json().eventId,intake.json().eventId);assert.equal(recovered.json().status,'IN_REPAIR');
   const bogus=key();assert.deepEqual((await receipt(bogus)).json(),{committed:false});
   // A forged generic idempotency response is not an immutable physical command receipt.
   await scoped(app,shop,tx=>tx.query("INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash,response_json) VALUES($1,$2,$3,$4,$5::jsonb)",[shop,'G16_WARRANTY_REPAIR_'+claimId,bogus,'synthetic-forged-cache-only',JSON.stringify(intake.json())]));
   assert.deepEqual((await receipt(bogus)).json(),{committed:false});
   await assert.rejects(scoped(app,shop,tx=>tx.query("UPDATE warranty_claim_events SET command_key=$3 WHERE shop_id=$1 AND id=$2",[shop,intake.json().eventId,bogus])));
   assert.equal((await receipt(k,cashierToken)).statusCode,403);assert.equal((await receipt(k,foreignToken)).statusCode,403);
   const replay=await post(path,body,ownerToken,k);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().eventId,intake.json().eventId);
   await scoped(app,shop,tx=>tx.query("UPDATE idempotency_keys SET response_json=NULL WHERE shop_id=$1 AND action=$2 AND idem_key=$3",[shop,'G16_WARRANTY_REPAIR_'+claimId,k]));
    const recoveredReplay=await post(path,body,ownerToken,k);assert.equal(recoveredReplay.statusCode,200,recoveredReplay.body);assert.equal(recoveredReplay.json().eventId,intake.json().eventId);assert.equal(recoveredReplay.json().replayed,true);
    const replayedEvents=await scoped(admin,shop,async tx=>(await tx.query("SELECT id FROM warranty_claim_events WHERE shop_id=$1 AND claim_id=$2 AND command_key=$3",[shop,claimId,k])).rows);
    assert.deepEqual(replayedEvents,[{id:intake.json().eventId}]);
    assert.equal(intake.json().stockChanged,false);assert.equal(intake.json().moneyChanged,false);
   const retPath='/orders/'+invoice+'/returns';
   const retBody={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Physical customer return after repair',expectedCreditBeforeMinor:0,expectedCreditMinor:100,refundAmountMinor:0,returnLocationId:locationB,items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true,serialNumbers:[chosen.serialNumber]}]};
   const custodyBlocked=await post(retPath,retBody);assert.equal(custodyBlocked.statusCode,409,custodyBlocked.body);
   assert.equal(custodyBlocked.json().code,'G16_SERIAL_OPEN_WARRANTY_CLAIM');
   const list=await http.inject({method:'GET',url:'/api/shops/'+shop+'/warranty/claims',headers:{cookie:'ozzyl_session='+ownerToken}});assert.equal(list.statusCode,200,list.body);
   const c=list.json().claims.find((x:any)=>x.id===claimId);assert.equal(c.invoiceId,invoice);assert.equal(c.invoiceLineId,line);assert.equal(c.physicalRepairRequired,true);assert.equal(c.physicalReceiptLocationId,quarantine);
   const back={...body,status:'RESOLVED',note:'Exact repaired serial physically handed back to customer'};
   assert.equal((await post(path,{status:'RESOLVED',note:back.note})).statusCode,409);
   const released=await post(path,back);assert.equal(released.statusCode,200,released.body);assert.equal(released.json().stockChanged,false);
   await balance(1,0,1,0,0);assert.deepEqual(await warranties(line),history);
   const ev=await scoped(admin,shop,async tx=>(await tx.query("SELECT physical_action FROM warranty_claim_events WHERE shop_id=$1 AND claim_id=$2 AND physical_action IS NOT NULL ORDER BY recorded_at",[shop,claimId])).rows);
   assert.deepEqual(ev,[{physical_action:'RECEIVE'},{physical_action:'HAND_BACK'}]);
   const coverage=await scoped(admin,shop,async tx=>(await tx.query("SELECT id FROM warranty_coverages WHERE shop_id=$1 AND invoice_line_id=$2",[shop,line])).rows[0]);
   assert.ok(coverage?.id);
   const coverageBody={coverageId:coverage.id,serialNumber:chosen.serialNumber,complaint:'Synthetic replacement requested'},coverageKey=key();
   const claim2=await post('/warranty/claims',coverageBody,ownerToken,coverageKey);assert.equal(claim2.statusCode,201,claim2.body);assert.ok(claim2.json().eventId);
   assert.equal((await getOpening(coverageKey)).json().eventId,claim2.json().eventId);
   const path2='/warranty/claims/'+claim2.json().id+'/status';
    const other=available[1];
    const preflightPath='/api/shops/'+shop+'/warranty/claims/'+claim2.json().id+
      '/replacement-preflight?replacementSerialNumber='+encodeURIComponent(other.serialNumber)+
      '&sourceLocationId='+locationB+'&coveragePolicy=NEW_SALE_TERMS';
    const getReplacement=(url:string,session=ownerToken)=>http.inject({method:'GET',url,headers:{cookie:'ozzyl_session='+session}});
    assert.equal((await getReplacement(preflightPath)).statusCode,409);
   assert.equal((await post(path2,{status:'REPLACEMENT_APPROVED',note:'Replacement approved, physical issue pending'})).statusCode,200);
    const preview=await getReplacement(preflightPath);assert.equal(preview.statusCode,200,preview.body);
    assert.equal(preview.json().eligible,true);assert.equal(preview.json().advisoryOnly,true);
    assert.equal(preview.json().postingAllowed,false);
    assert.equal(preview.json().claimId,claim2.json().id);
    assert.equal(preview.json().originalInvoiceId,invoice);
    assert.equal(preview.json().originalInvoiceLineId,line);
    assert.equal(preview.json().originalSerialUnitId,chosen.id);
    assert.equal(preview.json().replacementSerialUnitId,other.id);
    assert.equal(preview.headers['cache-control'],'private, no-store');
    assert.equal((await getReplacement(preflightPath,cashierToken)).statusCode,403);
    assert.equal((await getReplacement(preflightPath.replace('replacementSerialNumber='+encodeURIComponent(other.serialNumber),'replacementSerialNumber='+encodeURIComponent(chosen.serialNumber)))).statusCode,409);
    assert.equal((await getReplacement(preflightPath.replace('sourceLocationId='+locationB,'sourceLocationId='+locationA))).statusCode,409);
   const fakeDone=await post(path2,{status:'RESOLVED',note:'Replacement not physically issued'});assert.equal(fakeDone.statusCode,409,fakeDone.body);
   assert.equal((await post(path2,{status:'REJECTED',note:'Customer declined replacement'})).statusCode,200);
    assert.equal((await getReplacement(preflightPath)).statusCode,409);
   const returned=await post(retPath,retBody);assert.equal(returned.statusCode,201,returned.body);await balance(2,0,2,0,0);
   assert.equal((await post('/warranty/serial-claims',{serialUnitId:chosen.id,complaint:'Returned item no longer eligible'})).statusCode,404);
   const oldCoverageReplay=await post('/warranty/claims',coverageBody,ownerToken,coverageKey);assert.equal(oldCoverageReplay.statusCode,200,oldCoverageReplay.body);assert.equal(oldCoverageReplay.json().eventId,claim2.json().eventId);
   assert.equal((await post('/warranty/claims',coverageBody)).statusCode,409);
   assert.equal((await post('/warranty/claims',{...coverageBody,complaint:'Changed old coverage complaint'},ownerToken,coverageKey)).statusCode,409);
 });
 await pass('historical invoice and event-specific handover serial/warranty receipts survive return and resale',async()=>{
   const history=await scoped(admin,shop,async tx=>(await tx.query(`SELECT w.invoice_line_id,l.invoice_id,i.tracked_order,w.brand_warranty_months,w.started_at,
     w.brand_expires_at,w.shop_expires_at FROM electronics_serial_warranties w JOIN invoice_lines l ON l.shop_id=w.shop_id AND l.id=w.invoice_line_id
     JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id WHERE w.shop_id=$1 AND w.unit_id=$2 ORDER BY w.recorded_at`,[shop,ids[0]])).rows);
   assert.ok(history.length>=3);assert.ok(history.some(x=>x.tracked_order));assert.ok(history.some(x=>!x.tracked_order));
   const {originalSerialPrintLines}=await import('../shared/serial-invoice-print.js');
   for(const source of history){
    const bill=await http.inject({method:'GET',url:'/api/shops/'+shop+'/bills/'+source.invoice_id+'/receipt',headers:{cookie:'ozzyl_session='+ownerToken}});
    assert.equal(bill.statusCode,200,bill.body);
    const serial=bill.json().lines.flatMap((l:any)=>l.originalSerials??[]).find((x:any)=>x.unitId===ids[0]);
    assert.ok(serial);assert.equal(serial.serialNumber,serials[0]);assert.equal(serial.brandWarrantyMonths,source.brand_warranty_months);
    assert.equal(serial.brandExpiresAt,source.brand_expires_at?.toISOString()??null);
    assert.equal(serial.shopExpiresAt,source.shop_expires_at?.toISOString()??null);
    assert.match(originalSerialPrintLines([serial],'en').join('\n'),/Original warranty start/);
    if(source.tracked_order){
      const detail=await getOrder(source.invoice_id);assert.equal(detail.statusCode,200,detail.body);
      const orig=detail.json().order.lineItems.find((l:any)=>l.id===source.invoice_line_id).originalSerials.find((s:any)=>s.unitId===ids[0]);
      assert.deepEqual(orig,serial);assert.ok(orig.handoverId);
      assert.ok(originalSerialPrintLines([orig],'en',orig.handoverId).some(s=>s.includes(serials[0])));
      assert.deepEqual(originalSerialPrintLines([orig],'en',randomUUID()),[]);
    }
    const foreign=await http.inject({method:'GET',url:'/api/shops/'+foreignShop+'/bills/'+source.invoice_id+'/receipt',headers:{cookie:'ozzyl_session='+foreignToken}});
    assert.equal(foreign.statusCode,404,foreign.body);
   }
 });
 await pass('witnessed nonstock hold and disposal preserve original return and prevent invented location or restored stock',async()=>{
   const nonstock=await scoped(admin,shop,async tx=>(await tx.query("SELECT id,serial_number FROM electronics_serial_units WHERE shop_id=$1 AND state='RETURN_NONSTOCK'",[shop])).rows[0]);
   assert.ok(nonstock);const path='/inventory-locations/'+quarantine+'/nonstock-serials';
   const get=(q:string='')=>http.inject({method:'GET',url:'/api/shops/'+shop+path+q,headers:{cookie:'ozzyl_session='+ownerToken}});
   assert.deepEqual((await get()).json().units,[]);
   const q='?serialNumber='+encodeURIComponent(nonstock.serial_number),initial=(await get(q)).json().units[0];
   assert.equal(initial.physicalStatus,'UNVERIFIED_LOCATION');assert.equal(initial.verifiedLocationId,null);
   const hold={unitId:nonstock.id,originalReturnEventId:initial.originalReturnEventId,serialNumber:nonstock.serial_number,action:'HOLD',reference:'QA witnessed intake 001',inspectionEvidence:'Physical item witnessed at nonstock quarantine shelf',confirmed:true};
   const before=await facts();
   for(const deny of [{...hold,serialNumber:serials[0]},{...hold,originalReturnEventId:randomUUID()},{...hold,action:'DISPOSE'}]){
    const r=await post(path,deny);assert.equal(r.statusCode,409,r.body);
   }
   assert.equal((await post(path,hold,cashierToken)).statusCode,403);
   assert.equal((await post('/inventory-locations/'+locationA+'/nonstock-serials',hold)).statusCode,409);
   const k=key(),pair=await Promise.all([post(path,hold,ownerToken,k),post(path,hold,ownerToken,k)]);
   for(const r of pair)assert.equal(r.statusCode,200,r.body);
   assert.equal(pair[0].json().eventId,pair[1].json().eventId);
   assert.equal((await post(path,hold)).statusCode,409);
   assert.equal((await get(q)).json().units[0].physicalStatus,'HELD');
   assert.equal((await get()).json().units[0].verifiedLocationId,quarantine);
   const dispose={...hold,action:'DISPOSE',reference:'QA recycler receipt D001',inspectionEvidence:'Witnessed completed physical disposal, no recovery or proceeds'};
   const dk=key(),result=await post(path,dispose,ownerToken,dk);assert.equal(result.statusCode,200,result.body);
   assert.equal(result.json().globalStockChanged,false);assert.equal(result.json().moneyChanged,false);
   assert.equal((await post(path,dispose,ownerToken,dk)).json().eventId,result.json().eventId);
   assert.equal((await post(path,dispose)).statusCode,409);
   assert.equal((await get(q)).json().units[0].physicalStatus,'DISPOSED');
   assert.deepEqual(await facts(),before);
   assert.equal((await post('/bills',bill([nonstock.serial_number],locationB))).statusCode,409);
   await assert.rejects(scoped(app,shop,tx=>tx.query("INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,nonstock_origin_event_id,nonstock_location_id,nonstock_reference) SELECT shop_id,id,'NONSTOCK_HELD',invoice_line_id,$2,'Forged event evidence',$3,$4,'Forged reference' FROM electronics_serial_units WHERE shop_id=$1 AND id=$5",[shop,owner,hold.originalReturnEventId,quarantine,hold.unitId])),/G16_SERIAL_NONSTOCK_EVIDENCE_DENIED/);
 });
 await pass('exact stocked transfer quarantine disposal uses original loss and valuation evidence',async()=>{
   const chosen=(await pick(locationB)).json().units[0];
   assert.ok(chosen);
   const t=await start(locationB,locationA,1);
   const dispatch=await post(t.path+'/dispatch',{expectedRevision:2,lines:[{lineId:t.line,dispatchBase:1,dispatchSerialIds:[chosen.id]}]});assert.equal(dispatch.statusCode,200,dispatch.body);
   const received=await post(t.path+'/receipts',{expectedRevision:3,quarantineLocationId:quarantine,inspectionEvidence:'Physically witnessed damaged unit',lines:[{lineId:t.line,acceptedBase:0,quarantinedBase:1,quarantinedSerialIds:[chosen.id],lostBase:0,returnedBase:0}]});assert.equal(received.statusCode,200,received.body);
   const base='/inventory-locations/'+quarantine;
   const q=await http.inject({method:'GET',url:'/api/shops/'+shop+base+'/quarantined-serials?serialNumber='+encodeURIComponent(chosen.serialNumber),headers:{cookie:'ozzyl_session='+ownerToken}});
   assert.equal(q.statusCode,200,q.body);assert.equal(q.json().disposalAvailable,true);
   const u=q.json().units[0],body={unitId:u.id,productId:u.productId,expectedTransferId:u.expectedTransferId,stockRevision:Number(u.stockRevision),inspectionEvidence:'Physical disposal witnessed: QA receipt 001',confirmed:true};
   const path=base+'/dispose-serial',before=await facts();
   for(const invalid of [{...body,unitId:ids[3]},{...body,expectedTransferId:randomUUID()},{...body,stockRevision:body.stockRevision+1}]){
    const denied=await post(path,invalid);assert.equal(denied.statusCode,409,denied.body);assert.deepEqual(await facts(),before);
   }
   assert.equal((await post(path,body,cashierToken)).statusCode,403);
   const key1=key(),pair=await Promise.all([post(path,body,ownerToken,key1),post(path,body,ownerToken,key1)]);
   for(const r of pair)assert.equal(r.statusCode,200,r.body);
   const receipt=pair[0].json();assert.equal(pair[1].json().eventId,receipt.eventId);assert.equal(receipt.moneyPosted,false);
   assert.equal((await post(path,body)).statusCode,409);
   const after=await facts();assert.equal(after.global,before.global-1);assert.equal(after.b,before.b);
   const proof=await scoped(admin,shop,async tx=>(await tx.query("SELECT u.state,s.kind,s.delta_pieces::int AS delta,c.physical_base::int AS cost_qty,c.cost_minor FROM electronics_serial_units u JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id JOIN g16_pcs_quarantine_events q ON q.shop_id=e.shop_id AND q.id=e.stock_disposal_id JOIN stock_movements s ON s.shop_id=q.shop_id AND s.id=q.stock_movement_id JOIN cogs_stock_events c ON c.shop_id=s.shop_id AND c.stock_movement_id=s.id WHERE u.shop_id=$1 AND u.id=$2",[shop,u.id])).rows[0]);
   // Combined #95 preserves exact original GRN WAC (100 minor per physical unit).
   assert.deepEqual(proof,{state:'STOCK_DISPOSED',kind:'DAMAGE',delta:-1,cost_qty:-1,cost_minor:'100'});
   assert.equal((await post(base+'/release-serial',{unitId:u.id,expectedTransferId:u.expectedTransferId,destinationLocationId:locationA,inspectionEvidence:'Invalid release after disposal'})).statusCode,409);
   assert.equal((await post('/bills',bill([chosen.serialNumber],locationA))).statusCode,409);
 });
 console.log('EXACT_TRANSFER_AND_RETURN_PG18_PASS',passed);
}catch(e){console.error(e);process.exitCode=1;}finally{
 if(fastify)await fastify.close();
 await Promise.all([admin.end(),app.end(),writer.end()]);
 const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();
}
