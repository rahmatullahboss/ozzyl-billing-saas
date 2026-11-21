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
   process.env.GITHUB_ACTIONS)throw Error('G16_SERIAL_QA_EXISTING_DATABASE_DENIED');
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
const [branchA,branchB,locationA,locationB,quarantine,wrongQuarantine]=Array.from({length:6},()=>randomUUID());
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
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'LOC-Q-B','Wrong branch quarantine','QUARANTINE',$4)",[shop,wrongQuarantine,branchB,owner]);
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
    assert.equal((await post(t.path+'/receipts',{...body,quarantineLocationId:wrongQuarantine})).statusCode,409);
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
   await assert.rejects(scoped(app,shop,tx=>tx.query("UPDATE electronics_serial_units SET custody_location_id=$3 WHERE shop_id=$1 AND id=$2",[shop,ids[2],locationA])));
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
 console.log('EXACT_TRANSFER_AND_RETURN_PG18_PASS',passed);
}catch(e){console.error(e);process.exitCode=1;}finally{
 if(fastify)await fastify.close();
 await Promise.all([admin.end(),app.end(),writer.end()]);
 const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();
}
