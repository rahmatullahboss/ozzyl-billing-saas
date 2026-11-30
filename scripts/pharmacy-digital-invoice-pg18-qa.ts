/** Digital invoice pharmacy read/print parity. Synthetic data, fresh local PG18 only. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('DISPOSABLE_ONLY');
assert.equal(process.env.AGENT_E_DIGITAL_INVOICE_QA,'YES');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_URL:'postgres://ozzyl_app@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',APP_ORIGIN:'http://127.0.0.1:5175',OZZYL_G16_RUNTIME_ENABLED:'true',ENABLE_MUS04_PHARMACY:'true',OZZYL_MULTI_UNIT_SELLING_ENABLED:'true',OZZYL_CUSTOMER_INVOICE_ENABLED:'true'});
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL});
const [shop,owner,verifier,product,branch,loc,supplier]=Array.from({length:7},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
const scope=async(fn:(tx:pg.PoolClient)=>Promise<void>)=>{const tx=await admin.connect();try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);await fn(tx);await tx.query('COMMIT');}catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}};
try{
 const db=(await admin.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regprocedure('public.g16_pharmacy_supplier_return_complete()') IS NOT NULL AS ready")).rows[0];
 assert.equal(db.db,'g16qa');assert.equal(Math.floor(db.v/10000),18);assert.equal(db.ledger,87);assert.equal(db.ready,true);
 await scope(async tx=>{
  for(const id of [owner,verifier])await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','synthetic',now())",[id,id+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic Pharmacy QA',$3,now()+interval '30 days')",[shop,'digitpharm-'+shop.slice(0,12),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'DIGITAL_INVOICE',true,1,$2,'Disposable invoice test')",[shop,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,'Synthetic medicine',100,true,true,0,0,'PCS')",[shop,product]);
  await tx.query("UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1",[verifier]);
  await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-QA-ONLY',$3,now(),true,$3,now())",[shop,product,verifier]);
  const req=await tx.query("INSERT INTO pharmacy_operator_verification_requests(shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$2,'SYNTHETIC QA CREDENTIAL') RETURNING id",[shop,owner]);
  await tx.query("UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC QA REGULATOR' WHERE shop_id=$1 AND id=$2",[shop,req.rows[0].id,verifier]);
  await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)",[shop,owner,verifier]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'QA','QA branch',$3)",[shop,branch,owner]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QA','QA shelf','SALEABLE',$4)",[shop,loc,branch,owner]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,loc,product]);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'synthetic-zero-stock','qa-only')",[shop]);
  await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Synthetic supplier',$3)",[shop,supplier,owner]);
 });
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const send=(method:'GET'|'POST',path:string,payload?:object,idem=randomUUID())=>app!.inject({method,url:'/api/shops/'+shop+path,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':idem},...(payload?{payload}:{})});
 const expectBatch=[];
 let heldPurchaseOrder='';
 const lots:Array<[string,number,number]>=[['DIGITAL-LOT-A',3,90],['DIGITAL-LOT-B',5,180]];
 if(process.env.AGENT_E_LOCATED_HOLD_QA==='YES')lots.push(['DIGITAL-LOT-C',2,270]);
 for(const [batch,pieces,days] of lots){
  const order=randomUUID(),line=randomUUID();if(batch==='DIGITAL-LOT-B')heldPurchaseOrder=order;const expiresOn=new Date(Date.now()+days*86400000).toISOString().slice(0,10);
  await scope(async tx=>{
   await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',$4,$5,$5,now())",[shop,order,supplier,pieces*75,owner]);
   await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Synthetic medicine','PCS','Piece',1,$5::bigint,$5::bigint,75,$6)",[shop,line,order,product,pieces,pieces*75]);
  });
  const g=await send('POST','/purchases/'+order+'/receipts',{destinationLocationId:loc,reference:'Synthetic digital invoice lot',lines:[{purchaseOrderLineId:line,receivePacks:String(pieces),pharmacyBatch:{batchNumber:batch,expiresOn,manufacturer:'Maker '+batch,sourceReference:'QA-'+batch}}]});
  assert.equal(g.statusCode,201,g.body);if(!batch.endsWith('C'))expectBatch.push({batchNumber:batch,expiresOn,manufacturer:'Maker '+batch,soldBase:batch.endsWith('A')?'3':'1'});
 }
 const sale=await send('POST','/bills',{sourceLocationId:loc,customer:{name:'Synthetic customer',phone:'01700000000'},lines:[{description:'Synthetic medicine',quantity:'4',unitPriceMinor:100,productId:product}],payments:[{method:'MANUAL_BANK',amountMinor:400}]});
 assert.equal(sale.statusCode,201,sale.body);
 const invoice=sale.json().id;
 const receipt=await send('GET','/bills/'+invoice+'/receipt');assert.equal(receipt.statusCode,200,receipt.body);
 assert.deepEqual(receipt.json().lines[0].originalBatches.map(({handoverId,...b}:any)=>b).sort((a:any,b:any)=>a.batchNumber.localeCompare(b.batchNumber)),expectBatch);
 const issued=await send('POST','/bills/'+invoice+'/customer-link',{ttlDays:1});assert.equal(issued.statusCode,201,issued.body);
 const capability=new URL(issued.json().url).hash.slice(1);
 const viewed=await app.inject({method:'POST',url:'/api/public/customer-invoices/'+shop+'/view',headers:{'x-ozzyl-client':'1'},payload:{token:capability}});
 assert.equal(viewed.statusCode,200,'synthetic invoice link read');assert.match(String(viewed.headers['cache-control']),/no-store/);
 const doc=viewed.json();assert.deepEqual(doc.invoice.lines[0].originalBatches.sort((a:any,b:any)=>a.batchNumber.localeCompare(b.batchNumber)),expectBatch);
 assert.equal(doc.invoice.totalMinor,400);assert.equal(doc.current.outstandingMinor,0);
 const {customerInvoicePdfLines}=await import('../web/customer-invoice-pdf.js');
 for(const lang of ['bn','en'] as const){const output=customerInvoicePdfLines(doc,lang).map(v=>v.label).join(' ');assert.ok(output.includes('DIGITAL-LOT-A')&&output.includes('DIGITAL-LOT-B')&&output.includes('Maker DIGITAL-LOT-A'));}
 // Verify the public receipt cannot be reopened after the merchant revokes it.
 const revoke=await send('POST','/bills/'+invoice+'/customer-link/revoke',{});
 assert.equal(revoke.statusCode,200,revoke.body);
 assert.equal(revoke.json().revoked,true);
 const revoked=await app.inject({method:'POST',url:'/api/public/customer-invoices/'+shop+'/view',headers:{'x-ozzyl-client':'1'},payload:{token:capability}});
 assert.equal(revoked.statusCode,404);
 assert.equal(JSON.stringify(revoked.json()).includes('DIGITAL-LOT-A'),false);
 const merchant=await send('GET','/bills/'+invoice+'/receipt');
 assert.equal(merchant.statusCode,200,merchant.body);
 assert.deepEqual(merchant.json().lines[0].originalBatches.map(({handoverId,...b}:any)=>b).sort((a:any,b:any)=>a.batchNumber.localeCompare(b.batchNumber)),expectBatch);
 console.log('PHARMACY_DIGITAL_INVOICE_PG18_PASS original GRN + two-batch FEFO sale + authorized receipt + customer link + BN/EN PDF labels + revoke isolation, no internal identifiers');
  if(process.env.AGENT_E_RECALL_CONTACT_QA==='YES'){
    const batches=await send('GET','/pharmacy/batches?productId='+product);assert.equal(batches.statusCode,200,batches.body);
    const lotB=batches.json().batches.find((v:any)=>v.batch_number==='DIGITAL-LOT-B');assert.ok(lotB);
    const direct='/pharmacy/lots/'+lotB.id+'/trace';
    const page=async(offset:number)=>send('GET',direct+'?limit=1&customerOffset='+offset);
    const before=await page(0);assert.equal(before.statusCode,200,before.body);
    assert.equal(before.json().affectedInvoices.length,1);assert.equal(before.json().customerNextOffset,null);
    assert.deepEqual([before.json().affectedInvoices[0].invoiceId,before.json().affectedInvoices[0].originalSoldBase,before.json().affectedInvoices[0].originalReturnedBase,before.json().affectedInvoices[0].unreturnedBase],[invoice,'1','0','1']);
    const second=await send('POST','/bills',{sourceLocationId:loc,customer:{name:'Second Synthetic Customer',phone:'01700000001'},lines:[{description:'Synthetic medicine',quantity:'1',unitPriceMinor:100,productId:product}],payments:[{method:'MANUAL_BANK',amountMinor:100}]});assert.equal(second.statusCode,201,second.body);
    const first=await page(0),later=await page(1);
    assert.equal(first.statusCode,200,first.body);assert.equal(later.statusCode,200,later.body);
    assert.deepEqual(first.json().affectedInvoices.map((r:any)=>r.invoiceId),[invoice]);
    assert.equal(first.json().customerNextOffset,1);
    assert.deepEqual(later.json().affectedInvoices.map((r:any)=>r.invoiceId),[second.json().id]);
    assert.equal(later.json().customerNextOffset,null);
    assert.equal(first.json().affectedInvoices[0].customerName,'Synthetic customer');
    assert.equal(first.json().affectedInvoices[0].customerPhone,'+8801700000000');
    assert.equal(later.json().affectedInvoices[0].customerName,'Second Synthetic Customer');
    assert.equal(later.json().affectedInvoices[0].customerPhone,'+8801700000001');
    assert.equal(first.json().contactsAreNotNotifications,true);
    assert.equal(first.json().affectedInvoices[0].originalSoldBase,'1');
    assert.equal(first.json().affectedInvoices[0].unreturnedBase,'1');
    const noOwner=await app!.inject({method:'GET',url:'/api/shops/'+shop+direct+'?limit=1',headers:{'x-ozzyl-client':'1'}});
    assert.ok([401,403].includes(noOwner.statusCode),noOwner.body);
    assert.ok(!noOwner.body.includes('01700000000')&&!noOwner.body.includes('01700000001'));
    const invalid=await send('GET',direct+'?limit=201');assert.ok(invalid.statusCode>=400&&invalid.statusCode<500);
    const invalidOffset=await send('GET',direct+'?customerOffset=100001');assert.ok(invalidOffset.statusCode>=400&&invalidOffset.statusCode<500);
    const end=await page(2);assert.equal(end.statusCode,200,end.body);assert.deepEqual(end.json().affectedInvoices,[]);
    const foreignOwner=randomUUID(),foreignShop=randomUUID(),foreignToken=randomUUID()+randomUUID();
    await scope(async tx=>{
      await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Foreign QA','synthetic',now())",[foreignOwner,foreignOwner+'@example.invalid']);
      await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Foreign Shop',$3,now()+interval '30 days')",[foreignShop,'foreign-recall-'+foreignShop.slice(0,12),foreignOwner]);
      await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[foreignShop,foreignOwner]);
      await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(foreignToken).digest('hex'),foreignOwner]);
    });
    const foreignRead=await app!.inject({method:'GET',url:'/api/shops/'+shop+direct,headers:{cookie:'ozzyl_session='+foreignToken,'x-ozzyl-client':'1'}});
    assert.ok([401,403,404].includes(foreignRead.statusCode),foreignRead.body);
    assert.ok(!foreignRead.body.includes('01700000000')&&!foreignRead.body.includes('01700000001'));
    const lotA=batches.json().batches.find((v:any)=>v.batch_number==='DIGITAL-LOT-A');
    const separate=await send('GET','/pharmacy/lots/'+lotA.id+'/trace');
    assert.equal(separate.statusCode,200,separate.body);assert.deepEqual(separate.json().affectedInvoices.map((r:any)=>r.invoiceId),[invoice]);
    console.log('PHARMACY_RECALL_CONTACT_PG18_PASS two original invoices, exact batch isolation, owner contact, pagination, no anonymous disclosure, no customer notifications');
  }
 if(process.env.AGENT_E_LOCATED_HOLD_QA==='YES'){
  const read=async()=>{const r=await send('GET','/pharmacy/batches?productId='+product);assert.equal(r.statusCode,200,r.body);return r.json();};
  const facts=async()=>{let result:any;await scope(async tx=>{result=(await tx.query(`SELECT
    (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2) global,
    (SELECT physical_base::text FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) local,
    (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
    (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locations,
    (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) cost,
    (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
    (SELECT count(*)::int FROM pharmacy_lot_custody_actions WHERE shop_id=$1) actions`,[shop,product,loc])).rows[0];});return result;};
  const before=await read();assert.equal(before.holdReady,true);
  const b=before.batches.find((v:any)=>v.batch_number==='DIGITAL-LOT-B');
  assert.equal(b.location_hold_ready,true);assert.deepEqual(b.location_hold_kinds,['RECALL','QUARANTINE']);assert.equal(b.saleable_pieces,'4');
  const endpoint='/pharmacy/lots/'+b.id+'/hold';
  const cashier=randomUUID(),cashierToken=randomUUID()+randomUUID();
  await scope(async tx=>{
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic cashier','synthetic',now())",[cashier,cashier+'@example.invalid']);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(cashierToken).digest('hex'),cashier]);
  });
  const payload={locationId:loc,kind:'QUARANTINE',reason:'Synthetic verified lot restriction',evidenceReference:'Synthetic QA hold evidence'};
  const original=await facts();
  const denied=await app.inject({method:'POST',url:'/api/shops/'+shop+endpoint,headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':randomUUID()},payload});
  assert.equal(denied.statusCode,403,denied.body);assert.deepEqual(await facts(),original);
  for(const invalid of [{...payload,locationId:randomUUID()},{...payload,locationId:undefined},{...payload,kind:'EXPIRE_HOLD'}]){
   const r=await send('POST',endpoint,invalid);assert.ok(r.statusCode>=400&&r.statusCode<500,r.body);
   assert.deepEqual(await facts(),original);
  }
  const idem=randomUUID(),first=await send('POST',endpoint,payload,idem);
  assert.equal(first.statusCode,201,first.body);assert.equal(first.json().physicalRelocation,false);
  const replay=await send('POST',endpoint,payload,idem);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().actionId,first.json().actionId);
  assert.deepEqual(await facts(),{...original,actions:original.actions+1});
  const after=await read(),held=after.batches.find((v:any)=>v.id===b.id);
  assert.equal(held.saleable_pieces,'0');assert.equal(held.quarantined_pieces,'4');assert.equal(held.source_location_id,loc);assert.equal(held.location_proven,true);
  assert.equal(after.products[0].provenanced_saleable_base,'2');
  assert.equal(held.location_disposal_ready,false);assert.deepEqual(held.location_hold_kinds,['RECALL']);
  const recall=await send('POST',endpoint,{...payload,kind:'RECALL'});assert.equal(recall.statusCode,201,recall.body);
  const recalled=(await read()).batches.find((v:any)=>v.id===b.id);assert.equal(recalled.recalled,true);assert.equal(recalled.location_hold_ready,false);assert.deepEqual(recalled.location_hold_kinds,[]);
  if(process.env.AGENT4_MANUAL_CONTACT_QA==='YES'){
   const route='/pharmacy/lots/'+b.id+'/manual-contact';
   const body={invoiceId:invoice,contactMethod:'PHONE',contactOutcome:'FOLLOW_UP_NEEDED',evidenceReference:'Synthetic manual follow-up reported by owner; no delivery claim'};
   const beforeContact=await facts();
   const other=before.batches.find((v:any)=>v.batch_number==='DIGITAL-LOT-A');
   assert.ok(other);
   const nonRecalled=await send('POST','/pharmacy/lots/'+other.id+'/manual-contact',body);
   assert.equal(nonRecalled.statusCode,409,nonRecalled.body);
   const wrongInvoice=await send('POST',route,{...body,invoiceId:randomUUID()});
   assert.equal(wrongInvoice.statusCode,409,wrongInvoice.body);
   const cashierDenied=await app!.inject({method:'POST',url:'/api/shops/'+shop+route,
      headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':randomUUID()},payload:body});
   assert.equal(cashierDenied.statusCode,403,cashierDenied.body);
   const k=randomUUID(),firstContact=await send('POST',route,body,k);
   assert.equal(firstContact.statusCode,201,firstContact.body);
   assert.equal(firstContact.json().recorded,true);
   assert.equal(firstContact.json().notificationSent,false);
   assert.equal(firstContact.json().providerVerified,false);
   const sameContact=await send('POST',route,body,k);
   assert.equal(sameContact.statusCode,200,sameContact.body);
   assert.equal(sameContact.json().contactId,firstContact.json().contactId);
   assert.equal((await send('POST',route,body)).statusCode,201);
   const trace=await send('GET','/pharmacy/lots/'+b.id+'/trace?limit=1&contactOffset=0');
   assert.equal(trace.statusCode,200,trace.body);
   assert.equal(trace.json().manualContactReady,true);
   assert.equal(trace.json().manualContacts.length,1);
   assert.equal(trace.json().contactNextOffset,1);
   assert.equal(trace.json().manualContacts[0].contactOutcome,'FOLLOW_UP_NEEDED');
   const next=await send('GET','/pharmacy/lots/'+b.id+'/trace?limit=1&contactOffset=1');
   assert.equal(next.statusCode,200,next.body);
   assert.equal(next.json().manualContacts.length,1);
   assert.equal(next.json().contactNextOffset,null);
   assert.deepEqual(await facts(),beforeContact);
   await assert.rejects(scope(async tx=>{await tx.query('UPDATE pharmacy_recall_manual_contacts SET contact_outcome=$1 WHERE shop_id=$2 AND id=$3',['REACHED_REPORTED',shop,firstContact.json().contactId]);}),/PHARMACY_CONTACT_IMMUTABLE/);
   console.log('PHARMACY_MANUAL_CONTACT_PG18_PASS original recalled sold invoice, immutable receipt, owner denial, replay and pagination, no notification/stock/money');
  }
  assert.equal((await send('POST',endpoint,{...payload,kind:'RECALL'})).statusCode,409);
  assert.deepEqual(await facts(),{...original,actions:original.actions+2});
  const bill=(quantity:string)=>({sourceLocationId:loc,customer:{name:'Synthetic customer',phone:'01700000000'},lines:[{description:'Synthetic medicine',quantity,unitPriceMinor:100,productId:product}],payments:[{method:'MANUAL_BANK',amountMinor:Number(quantity)*100}]});
  const blocked=await send('POST','/bills',bill('3'));assert.equal(blocked.statusCode,409,blocked.body);assert.deepEqual(await facts(),{...original,actions:original.actions+2});
  const allowed=await send('POST','/bills',bill('2'));assert.equal(allowed.statusCode,201,allowed.body);
  const remain=await read();assert.equal(remain.products[0].provenanced_saleable_base,'0');assert.equal(remain.batches.find((v:any)=>v.id===b.id).quarantined_pieces,'4');
  const acl=(await admin.query("SELECT has_column_privilege('ozzyl_app','public.pharmacy_batches','recalled','UPDATE') app_recall_write, has_table_privilege('ozzyl_app','public.pharmacy_lot_custody_actions','INSERT,UPDATE,DELETE') app_actions_write, has_function_privilege('ozzyl_g16_executor','public.pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text)','EXECUTE') executor_hold, has_function_privilege('ozzyl_app','public.g16_pharmacy_hold_complete()','EXECUTE') app_verify")).rows[0];
  assert.deepEqual(acl,{app_recall_write:false,app_actions_write:false,executor_hold:false,app_verify:false});
  console.log('PHARMACY_LOCATED_HOLD_PG18_PASS exact original batch restriction, cashier/wrong location/future expiry denial, idempotency, recall, no physical or COGS change, unrelated sale safe, restricted ACL');
  if(process.env.A00_PHARMACY_HELD_RELOCATION_QA==='YES'){
   const quarantine=randomUUID(),otherBranch=randomUUID(),otherQ=randomUUID();
   await scope(async tx=>{
    await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'OTHER','Other branch',$3)",[shop,otherBranch,owner]);
    await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QUAR','QA quarantine','QUARANTINE',$4),($1,$5,$6,'OTHERQ','Other quarantine','QUARANTINE',$4)",[shop,quarantine,branch,owner,otherQ,otherBranch]);
   });
   const selected=(await read()).batches.find((v:any)=>v.id===b.id);assert.ok(selected.location_relocation);
   assert.deepEqual(selected.location_relocation.destinations.map((x:any)=>x.locationId),[quarantine]);
   const command={sourceLocationId:loc,destinationLocationId:quarantine,sourceRevision:selected.location_relocation.sourceRevision,pieces:'4',reason:'Synthetic physically segregated held medicine',evidenceReference:'Synthetic witnessed shelf relocation'};
   const path='/pharmacy/lots/'+b.id+'/relocate-held',baseline=await facts();
   const deniedMove=await app.inject({method:'POST',url:'/api/shops/'+shop+path,headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':randomUUID()},payload:command});assert.equal(deniedMove.statusCode,403);
   for(const bad of [{...command,pieces:'3'},{...command,destinationLocationId:otherQ},{...command,sourceRevision:String(BigInt(command.sourceRevision)+1n)}]){
    const response=await send('POST',path,bad);assert.equal(response.statusCode,409,response.body);assert.deepEqual(await facts(),baseline);
   }
   const key=randomUUID(),pair=await Promise.all([send('POST',path,command,key),send('POST',path,command,key)]);
   assert.ok(pair.every(r=>r.statusCode===200||r.statusCode===201),pair.map(r=>r.body).join(' '));
   assert.equal(pair[0].json().relocationId,pair[1].json().relocationId);assert.equal(pair[0].json().globalStockChanged,false);
   assert.deepEqual(await facts(),{...baseline,local:'0',locations:baseline.locations+2});
   const moved=(await read()).batches.find((v:any)=>v.id===b.id);
   assert.equal(moved.source_location_id,quarantine);assert.equal(moved.location_proven,true);assert.equal(moved.recalled,true);assert.equal(moved.quarantined_pieces,'4');assert.equal(moved.location_relocation,null);
   assert.equal((await send('POST',path,command)).statusCode,409);
   assert.equal((await send('POST','/bills',bill('1'))).statusCode,409);
   assert.equal(moved.location_disposal_ready,true);
   const history=await send('GET','/pharmacy/lots/'+b.id+'/actions');assert.equal(history.statusCode,200,history.body);assert.equal(history.json().relocations.length,1);assert.equal(history.json().relocations[0].id,pair[0].json().relocationId);assert.equal(history.json().relocations[0].destination_location_id,quarantine);
   const dispose=await send('POST','/pharmacy/lots/'+b.id+'/dispose',{locationId:quarantine,locationRevision:moved.current_locations[0].revision,pieces:'1',reason:'Synthetic witnessed disposal after relocation',evidenceReference:'Synthetic disposal reference'});
   assert.equal(dispose.statusCode,201,dispose.body);
   const afterDispose=(await read()).batches.find((v:any)=>v.id===b.id);assert.equal(afterDispose.quarantined_pieces,'3');assert.equal(afterDispose.source_location_id,quarantine);assert.equal(afterDispose.location_proven,true);
   if(process.env.A00_PHARMACY_HELD_SUPPLIER_QA==='YES'){
    const payables=await send('GET','/purchases/'+heldPurchaseOrder+'/payables');assert.equal(payables.statusCode,200,payables.body);
    const payable=payables.json().payables[0];const receiptLine=payable.lines[0].receiptLineId;
    const returnPath='/purchase-payables/'+payable.payableId+'/returns';
    const request={purchaseReceiptLineId:receiptLine,returnBaseUnits:'1',reason:'Original held medicine returned after physical segregation',damagedQuarantineLocationId:quarantine,damageInspectionEvidence:'Witnessed inspected held medicine physically accepted by supplier'};
    const denied=await send('POST',returnPath,{...request,damagedQuarantineLocationId:loc});assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
    const returnIdem=randomUUID(),samePair=await Promise.all([send('POST',returnPath,request,returnIdem),send('POST',returnPath,request,returnIdem)]);
    assert.ok(samePair.every(r=>r.statusCode>=200&&r.statusCode<300),samePair.map(r=>r.body).join(' '));
    const same=samePair[0];assert.equal(same.json().returnId,samePair[1].json().returnId);
    assert.equal(same.json().receivedMoney,false);assert.equal(same.json().bankRefundRecorded,false);
    assert.equal(same.json().apOffsetMinor,'75');assert.equal(same.json().refundReceivableMinor,'0');
    const record=(await read()).batches.find((v:any)=>v.id===b.id);
    assert.deepEqual([record.source_location_id,record.saleable_pieces,record.quarantined_pieces,record.location_proven],[quarantine,'0','2',true]);
    const proof=(await admin.query('SELECT from_quarantine::text,from_saleable::text,credit_minor::text FROM pharmacy_supplier_lot_return_evidence WHERE shop_id=$1 AND batch_id=$2',[shop,b.id])).rows;
    assert.deepEqual(proof,[{from_quarantine:'1',from_saleable:'0',credit_minor:'75'}]);
    let finance:any;await scope(async tx=>{
      const result=await tx.query(`SELECT r.returned_pieces::text,r.from_quarantine::text,c.cost_minor::text,c.unknown_reason,
       a.ap_offset_minor::text,a.receivable_minor::text
       FROM pharmacy_supplier_lot_return_evidence r
       JOIN cogs_stock_events c ON c.shop_id=r.shop_id AND c.stock_movement_id=r.stock_movement_id
       JOIN purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.supplier_return_id
       WHERE r.shop_id=$1 AND r.batch_id=$2`,[shop,b.id]);
      assert.equal(result.rowCount,1);finance=result.rows[0];
    });
    assert.equal(finance.returned_pieces,'1');assert.equal(finance.from_quarantine,'1');
    assert.equal(finance.ap_offset_minor,'75');assert.equal(finance.receivable_minor,'0');
    assert.equal(finance.unknown_reason,null);assert.ok(BigInt(finance.cost_minor)>=0n);
    assert.equal((await send('POST',returnPath,request,returnIdem)).statusCode,200);
    console.log('PHARMACY_HELD_SUPPLIER_PG18_PASS original moved held stock, strict quarantine source and AP/COGS parity');
   }
   console.log('PHARMACY_HELD_RELOCATION_PG18_PASS exact one-branch whole held lot, no global stock or money change, immutable replay, original disposal after move');
  }
 }
}finally{await app?.close();await admin.end();const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
