/** OPS04 local-only batch MRP canonical migration + GRN and FEFO QA. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
if(process.env.NODE_ENV!=='test')throw Error('ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','DEALER_DATABASE_URL'])if(process.env[k])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+k);
const name='ozzyl-batch-mrp-'+randomUUID().slice(0,12);
const pw=()=>randomBytes(24).toString('hex');
const rootPass=pw(),appPass=pw(),controlPass=pw();
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,db,server,database,controlDb,passed=0;
const pass=s=>{console.log('PASS '+s);passed++;};
const header='source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor';
const csv=(...rows)=>header+'\n'+rows.join('\n')+'\n';
const row=(id,price,pack='10 tablets')=>'HMS,'+id+',Example,Generic,500 mg,Tablet,Company,'+pack+','+price;
try{
 run('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+rootPass,'-e','POSTGRES_DB=price_qa','-p','127.0.0.1::5432','postgres:18');started=true;
 const port=Number(run('port',name,'5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]);assert.ok(port);
 const url=(user,password)=>'postgres://'+user+':'+password+'@127.0.0.1:'+port+'/price_qa';
 for(let i=0;i<120;i++){
  const c=new pg.Client({connectionString:url('postgres',rootPass),connectionTimeoutMillis:1000});
  try{await c.connect();db=c;break;}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,400));}
 }
 assert.ok(db);
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{DATABASE_OWNER_URL:url('postgres',rootPass),DATABASE_URL:url('ozzyl_app',appPass),DATABASE_APP_PASSWORD:appPass,AUTH_CONTROL_DATABASE_URL:url('price_control_qa',controlPass),AUTH062_LOCAL_ONLY:'YES',OZZYL_G16_RUNTIME_ENABLED:'true'});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.ok(MIGRATION_FILES.includes('312_pharmacy_batch_printed_mrp.sql'));
 await migrate();
 const history=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 await migrate();
 assert.equal(history.length,MIGRATION_FILES.length);
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,history);
 pass('canonical migration and exact replay '+history.length+'/'+history.length);
 await db.query("CREATE ROLE price_control_qa LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+controlPass+"'");
 await db.query('GRANT ozzyl_auth_control_writer TO price_control_qa');

 const shop=randomUUID(),actor=randomUUID(),reviewer=randomUUID(),product=randomUUID();
 const branchA=randomUUID(),branchB=randomUUID(),locA=randomUUID(),locB=randomUUID();
 const supplier=randomUUID(),order=randomUUID(),purchaseLine=randomUUID();
 const token=randomBytes(32).toString('base64url'),session=createHash('sha256').update(token).digest('hex'),label='Synthetic pharmacy QA';
 const appPool=new pg.Pool({connectionString:url('ozzyl_app',appPass)});
 database={pool:appPool};
 const read=async fn=>{await db.query('BEGIN');try{await db.query("SELECT set_config('app.shop_id',$1,true)",[shop]);const r=await fn(db);await db.query('COMMIT');return r;}catch(e){await db.query('ROLLBACK');throw e;}};
 const nameForMedicine='Synthetic pharmacy QA';
  await read(async tx=>{
  for(const u of [actor,reviewer])await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','!QA!',now())",[u,u+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,'G16 pharmacy QA',$3,now()+interval '30 days',true)",[shop,'qa-'+shop,actor]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,actor]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",[session,actor]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,$2,$3,$4,100,'PCS',true,0)",[shop,product,nameForMedicine,'QA-'+product]);
  await tx.query("UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1",[reviewer]);
  await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-NOT-DGDA',$3,now(),true,$3,now())",[shop,product,reviewer]);
  await tx.query("INSERT INTO pharmacy_operator_verification_requests(shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$2,'SYNTHETIC-QA')",[shop,actor]);
  await tx.query("UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC-QA' WHERE shop_id=$1 AND operator_user_id=$2",[shop,actor,reviewer]);
  await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)",[shop,actor,reviewer]);
  for(const [b,l,c] of [[branchA,locA,'A'],[branchB,locB,'B']]){
   await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$3,$4)",[shop,b,'BR-'+c,actor]);
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,'SALEABLE',$5)",[shop,l,b,'LOC-'+c,actor]);
   await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,l,product]);
  }
  // Synthetic activation only; production opening gate is unchanged.
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest,approved_by,approved_at) VALUES($1,'ACTIVE',1,'SYNTHETIC-QA','SYNTHETIC-QA',$2,now())",[shop,actor]);
  await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'QA supplier',$3)",[shop,supplier,actor]);
  await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',10000,$4,$4,now())",[shop,order,supplier,actor]);
  await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,100,100,100,10000)",[shop,purchaseLine,order,product,nameForMedicine]);
 });
 const {buildApp}=await import('../src/app.ts');const realDb=await import('../src/db.ts');
 server=await buildApp();await server.ready();
 let seq=0;
 const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const send=(path,payload,key=randomUUID())=>server.inject({method:payload?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.17.4.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(payload?{payload}:{})});
 const ok=r=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const readinessPath='/pharmacy/activation-readiness';
 const beforeReadiness=ok(await send(readinessPath));
 assert.equal(beforeReadiness.mode,'READ_ONLY_ACTIVATION_DIAGNOSTICS');
 assert.equal(beforeReadiness.noWrites,true);
 assert.equal(beforeReadiness.activationAuthorized,false);
 assert.equal(beforeReadiness.saleAllowed,false);
 assert.equal(beforeReadiness.counts.referenceRows,0);
 assert.equal(beforeReadiness.counts.reviewedOtcProducts,1);
 assert.equal(beforeReadiness.counts.independentlyApprovedOperators,1);
 assert.equal(beforeReadiness.counts.provenancedSellableLots,0);
 assert.equal(beforeReadiness.checks.find(x=>x.id==='APPROVED_HMS_SOURCE').state,'EXTERNAL_REVIEW_REQUIRED');
 assert.equal(beforeReadiness.checks.find(x=>x.id==='LOCATION_STOCK').state,'BLOCKED');
 const anon=await server.inject({method:'GET',url:'/api/shops/'+shop+readinessPath,headers:{'x-ozzyl-client':'1'}});
 assert.equal(anon.statusCode,401);
 const otherShop=await server.inject({method:'GET',url:'/api/shops/'+randomUUID()+readinessPath,
  headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
 assert.equal(otherShop.statusCode,403);
 pass('owner-only read-only Pharmacy readiness reports blockers while dispensing remains unapproved');
 const receipt=(number,qty,expiry,mrp,location=locA)=>({destinationLocationId:location,lines:[{purchaseOrderLineId:purchaseLine,receivePacks:String(qty),pharmacyBatch:{batchNumber:number,manufacturer:'Synthetic Manufacturer',expiresOn:day(expiry),sourceReference:'QA-'+number,...(mrp?{printedMrp:mrp}:{})}}]});
 const path='/purchases/'+order+'/receipts';
 const old=receipt('OLD-LOT',5,30,{amountMinor:'1000',baseUnits:'10'});
 const reqKey=randomUUID();ok(await send(path,old,reqKey));ok(await send(path,old,reqKey));
 ok(await send(path,receipt('NEW-LOT',10,60,{amountMinor:'1200',baseUnits:'10'})));
 ok(await send(path,receipt('LEGACY-UNKNOWN',3,90,null,locB)));
 const rows=await read(tx=>tx.query('SELECT id,batch_number,printed_mrp_minor::text AS price,printed_mrp_base_units::text AS basis,saleable_pieces::int AS qty FROM pharmacy_batches WHERE shop_id=$1 ORDER BY expires_on',[shop]));
 assert.deepEqual(rows.rows.map(x=>[x.batch_number,x.price,x.basis,x.qty]),[['OLD-LOT','1000','10',5],['NEW-LOT','1200','10',10],['LEGACY-UNKNOWN',null,null,3]]);
 pass('real HTTP GRN, exact printed pack price, replay and unknown price');
 const afterGrnReadiness=ok(await send(readinessPath));
 assert.equal(afterGrnReadiness.counts.provenancedSellableLots,2);
 assert.equal(afterGrnReadiness.saleAllowed,false);
 assert.equal(afterGrnReadiness.checks.find(x=>x.id==='LOCATION_STOCK').state,'PASS');
 pass('read-only readiness observes only eligible printed-MRP GRN lots, never authorizes dispensing');
 const bad=await send(path,receipt('BAD-LOT',1,100,{amountMinor:'0',baseUnits:'10'}));assert.equal(bad.statusCode,422,bad.body);
 await assert.rejects(read(tx=>tx.query("UPDATE pharmacy_batches SET printed_mrp_minor=999 WHERE shop_id=$1 AND id=$2",[shop,rows.rows[0].id])),/PHARMACY_BATCH_MRP_IMMUTABLE/);
 pass('invalid price and immutable source evidence');
 const report=ok(await send('/pharmacy/batches?productId='+product));assert.equal(report.batches.find(x=>x.id===rows.rows[0].id).printed_mrp_minor,'1000');
 assert.equal(report.batches.find(x=>x.id===rows.rows[2].id).printed_mrp_minor,null);
 pass('owner batch report distinguishes actual printed and unknown prices');

 // Quote uses current shop location and configured price, never client input.
 await read(tx=>tx.query("UPDATE catalog_products SET unit_price_minor=120 WHERE shop_id=$1 AND id=$2",[shop,product]));
 const quotePath=(location,quantity,sellingUnitId)=>'/pharmacy/price-quote?productId='+product+'&locationId='+location+'&quantity='+quantity+(sellingUnitId?'&sellingUnitId='+sellingUnitId:'');
 const quoted=ok(await send(quotePath(locA,6)));
 assert.deepEqual(quoted.lines.map(x=>[x.quantity,x.unitPriceMinor]),[['5','100'],['1','120']]);
 assert.equal(quoted.totalMinor,'620');assert.equal(quoted.saleAllowed,false);
 assert.equal((await send(quotePath(locA,16))).statusCode,409);
 const unknown=ok(await send(quotePath(locB,2)));
 assert.equal(unknown.unknownMrpQuantity,'2');assert.equal(unknown.requiresManualReview,true);
 assert.equal((await send(quotePath(randomUUID(),1))).statusCode,409);
 assert.equal((await send(quotePath(locA,1,randomUUID()))).statusCode,409);
 assert.deepEqual((await read(tx=>tx.query("SELECT saleable_pieces::int qty FROM pharmacy_batches WHERE shop_id=$1 ORDER BY expires_on",[shop]))).rows.map(x=>x.qty),[5,10,3]);
 pass('real location-bound mixed price quote, unknown and shortage without stock writes');

 const discounted=ok(await send(quotePath(locA,6)+'&requestedUnitPriceMinor=90'));
 assert.deepEqual(discounted.lines.map(x=>[x.quantity,x.unitPriceMinor]),[['6','90']]);
 assert.equal(discounted.totalMinor,'540');
 const increased=ok(await send(quotePath(locA,6)+'&requestedUnitPriceMinor=140'));
 assert.deepEqual(increased.lines.map(x=>[x.quantity,x.unitPriceMinor]),[['5','100'],['1','120']]);
 assert.equal(increased.totalMinor,'620');
 assert.equal((await send(quotePath(locA,6)+'&requestedUnitPriceMinor=-10')).statusCode,422);
 pass('entered unit price is capped exactly at actual FEFO batch MRP, never increased');
 const cashier=randomUUID(),cashierToken=randomBytes(32).toString('base64url');
 await read(async tx=>{
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic Cashier','!QA!',now())",[cashier,cashier+'@example.invalid']);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",[createHash('sha256').update(cashierToken).digest('hex'),cashier]);
 });
 const cashierQuote=()=>server.inject({method:'GET',url:'/api/shops/'+shop+quotePath(locA,6)+'&requestedUnitPriceMinor=120',
  remoteAddress:'10.18.4.'+(++seq),headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1'}});
 assert.equal((await cashierQuote()).statusCode,409);
 await read(async tx=>{
  await tx.query("INSERT INTO pharmacy_operator_verification_requests(shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$3,'SYNTHETIC-CASHIER-QA')",[shop,cashier,actor]);
  await tx.query("UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC-QA' WHERE shop_id=$1 AND operator_user_id=$2",[shop,cashier,reviewer]);
  await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)",[shop,cashier,reviewer]);
 });
 assert.deepEqual(ok(await cashierQuote()).lines.map(x=>[x.quantity,x.unitPriceMinor]),[['5','100'],['1','120']]);
 await read(tx=>tx.query("UPDATE pharmacy_operator_approvals SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,cashier]));
 assert.equal((await cashierQuote()).statusCode,409);
 pass('unverified cashier denied, independently verified cashier quoted, revoked operator denied');

 
 // Exactly owner-confirmed master mapping. Purchase price observations are
 // suggestions only and do not mutate master, selling price or lot evidence.
 const reference=(await db.query(`INSERT INTO medicine_reference_catalog
   (source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor)
   VALUES ('HMS','qa-medicine-1','Synthetic pharmacy QA','Generic','500 mg','Tablet','Synthetic Manufacturer','10 pcs',1100)
   RETURNING id`)).rows[0].id;
 const refLink=(baseUnits,expectedBindingEventId=null)=>({action:'LINK',productId:product,referenceId:reference,
  referencePriceBaseUnits:baseUnits,expectedBindingEventId,expectedProductName:nameForMedicine,
  evidenceReference:'Synthetic owner-confirmed source pack and label',
  expectedReference:{brandName:nameForMedicine,strength:'500 mg',dosageForm:'Tablet',manufacturer:'Synthetic Manufacturer',packSize:'10 pcs'},
  confirmed:true});
 const linkKey=randomUUID();
 assert.equal((await send('/pharmacy/reference-links',{...refLink('10'),expectedReference:{...refLink('10').expectedReference,manufacturer:'Wrong'}})).statusCode,409);
 const linked=ok(await send('/pharmacy/reference-links',refLink('10'),linkKey));
 assert.equal(linked.replayed,false);
 assert.equal(ok(await send('/pharmacy/reference-links',refLink('10'),linkKey)).replayed,true);
 assert.equal((await send('/pharmacy/reference-links',refLink('20'),linkKey)).statusCode,409);
 assert.equal((await send('/pharmacy/reference-links',refLink('10'),randomUUID())).statusCode,409);
 const observations=ok(await send('/pharmacy/price-suggestions?productId='+product));
 assert.equal(observations.saleAllowed,false);assert.equal(observations.publicationAuthorized,false);
 assert.deepEqual(observations.suggestions.map(x=>[x.batchNumber,x.status,x.proposedReferenceMrpMinor]).sort(),
  [['LEGACY-UNKNOWN','UNKNOWN_BATCH_PRICE',null],['NEW-LOT','PRICE_DIFFERENCE_REVIEW','1200'],['OLD-LOT','PRICE_DIFFERENCE_REVIEW','1000']]);
 assert.equal((await db.query("SELECT mrp_minor::text p FROM medicine_reference_catalog WHERE id=$1",[reference])).rows[0].p,'1100');
 const detach={action:'UNLINK',productId:product,expectedProductName:nameForMedicine,expectedBindingEventId:linked.eventId,
  evidenceReference:'Synthetic source identity review rollback',confirmed:true};
 const detached=ok(await send('/pharmacy/reference-links',detach));
 assert.equal(detached.action,'UNLINK');assert.equal(ok(await send('/pharmacy/price-suggestions')).suggestions.length,0);
 assert.equal((await send('/pharmacy/reference-links',refLink('10',linked.eventId))).statusCode,409);
 await assert.rejects(read(tx=>tx.query("DELETE FROM pharmacy_reference_binding_events WHERE shop_id=$1",[shop])),/PHARMACY_REFERENCE_BINDING_IMMUTABLE/);
 assert.equal((await db.query("SELECT count(*)::int n FROM pharmacy_reference_binding_events WHERE shop_id=$1",[shop])).rows[0].n,2);
 pass('owner evidence-bound medicine mapping, GRN suggestions, replay, stale protection and immutable unlink');
 let number=2000;
 async function sale(location,branch,qty,price){
  const tx=await appPool.connect();try{
   await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   const inv=(await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,issue_branch_id) VALUES($1,$2,$3,'POSTED',$4,0,$5) RETURNING id",[shop,++number,actor,qty*price,branch])).rows[0].id;
   const line=(await tx.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,unit_code) VALUES($1,$2,1,$3,$4,$5,$6,$7,'PCS') RETURNING id",[shop,inv,label,qty,price,qty*price,product])).rows[0].id;
   await tx.query("SELECT g16_post_canonical_immediate_sale($1,$2,$3,$4,$5,'OWNER',1)",[shop,line,location,actor,session]);
   await tx.query('COMMIT');return line;
  }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 }
 const balance=async()=>read(tx=>tx.query('SELECT id,saleable_pieces::int AS qty FROM pharmacy_batches WHERE shop_id=$1 ORDER BY expires_on',[shop])).then(r=>r.rows.map(x=>x.qty));
 const before=await balance();const count=await read(tx=>tx.query('SELECT count(*)::int n FROM invoices WHERE shop_id=$1',[shop])).then(x=>x.rows[0].n);
 await assert.rejects(sale(locA,branchA,6,120),/PHARMACY_BATCH_MRP_EXCEEDED/);
 assert.deepEqual(await balance(),before);
 assert.equal(await read(tx=>tx.query('SELECT count(*)::int n FROM invoices WHERE shop_id=$1',[shop])).then(x=>x.rows[0].n),count);
 pass('mixed old/new FEFO above old printed MRP rejects entire invoice and stock transaction');
 const line=await sale(locA,branchA,5,100);
 assert.deepEqual(await balance(),[0,10,3]);
 const sold=await read(tx=>tx.query("SELECT e.batch_id,e.pieces::int FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,line]));
 assert.deepEqual(sold.rows,[{batch_id:rows.rows[0].id,pieces:5}]);
 await sale(locA,branchA,2,120);assert.deepEqual(await balance(),[0,8,3]);
 pass('old MRP then new MRP accepted at actual FEFO limits');
 await sale(locB,branchB,1,150);assert.deepEqual(await balance(),[0,8,2]);
 pass('historical unknown MRP does not fabricate master-based ceiling');

 const strip=randomUUID();
 await read(tx=>tx.query("INSERT INTO product_selling_units(id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($1,$2,$3,'STRIP','QA strip',4,480)",[strip,shop,product]));
 const reserve=async(price)=>{
  const tx=await appPool.connect();try{
   await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   const invoice=(await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,issue_branch_id,delivery_stage,handover_method) VALUES($1,$2,$3,'POSTED',$5,0,true,$4,'PENDING','PICKUP_LATER') RETURNING id",[shop,++number,actor,branchA,price*2])).rows[0].id;
   const line=(await tx.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code,selling_unit_id,selling_unit_code,selling_factor,base_stock_units,selling_quantity,selling_unit_price_minor,selling_price_tier,selling_unit_version) VALUES($1,$2,1,$3,2,$6,$7,$4,true,'PCS',$5,'STRIP',4,8,2,$6,'RETAIL',1) RETURNING id",[shop,invoice,label,product,strip,price,price*2])).rows[0].id;
   await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RESERVE',NULL,NULL)",[shop,invoice,line,locA,actor,session]);
   await tx.query('COMMIT');return {invoice,line};
  }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 };
 await assert.rejects(reserve(481),/PHARMACY_BATCH_MRP_EXCEEDED/);
 assert.deepEqual(await balance(),[0,8,2]);
 pass('above-MRP reservation rejected before handover');
 const tracked=await reserve(480);
 for(let i=0;i<2;i++){
  const tx=await appPool.connect();try{
   await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   const h=(await tx.query("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,tracked.invoice,actor,branchA])).rows[0].id;
   await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,$8)",[shop,tracked.invoice,tracked.line,locA,actor,session,h,'1']);
   await tx.query('COMMIT');
  }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 }
 assert.deepEqual(await balance(),[0,0,2]);
 pass('exact four-piece selling-unit price and two partial handovers preserve existing original invoice');

 // Real authenticated owner POST /bills: proposed FEFO split uses the ORIGINAL
 // invoice, payment, stock and idempotency transaction, not a shadow writer.
 ok(await send(path,receipt('SPLIT-OLD',3,101,{amountMinor:'1000',baseUnits:'10'})));
 ok(await send(path,receipt('SPLIT-NEW',4,102,{amountMinor:'1200',baseUnits:'10'})));
 const splitPath=quotePath(locA,7)+'&requestedUnitPriceMinor=120';
 const advised=ok(await send(splitPath));
 assert.deepEqual(advised.lines.map(x=>[x.quantity,x.unitPriceMinor]),[['3','100'],['4','120']]);
 const beforeHttp=await balance();
 const billBody=rowsFor=>({sourceLocationId:locA,customer:{name:'Synthetic Pharmacy QA',phone:'01712345678'},
  lines:rowsFor,payments:[{method:'MANUAL_BANK',amountMinor:rowsFor.reduce((sum,x)=>sum+Number(x.quantity)*x.unitPriceMinor,0)}]});
 const unsafe=billBody([{description:label,productId:product,quantity:'7',unitPriceMinor:120}]);
 const unsafeReply=await send('/bills',unsafe);
 assert.equal(unsafeReply.statusCode,409,unsafeReply.body);
 assert.deepEqual(await balance(),beforeHttp);
 const safe=billBody(advised.lines.map(x=>({description:label,productId:product,quantity:x.quantity,unitPriceMinor:Number(x.unitPriceMinor)})));
 const billKey=randomUUID(),created=await send('/bills',safe,billKey);
 assert.equal(created.statusCode,201,created.body);
 const issued=created.json();assert.equal(issued.totalMinor,780);
 const allocations=ok(await send('/pharmacy/invoices/'+issued.id+'/batch-allocations'));
 assert.deepEqual(allocations.allocations.map(x=>[x.batchNumber,x.soldBase]).sort(),
  [['SPLIT-NEW','4'],['SPLIT-OLD','3']]);
 const afterHttp=await balance();
 const replay=await send('/bills',safe,billKey);
 assert.equal(replay.statusCode,200,replay.body);
 assert.equal(replay.json().replayed,true);
 assert.deepEqual(await balance(),afterHttp);
 pass('real HTTP bill: unsplit MRP denied, exact FEFO split posted atomically and same-key replay unchanged');

 await realDb.pool.end();
 console.log('BATCH_MRP_QA '+passed+'/'+passed+' PASS');
}finally{
 await server?.close().catch(()=>{});await database?.pool.end().catch(()=>{});await controlDb?.closeAuthControlPoolForLocalQa().catch(()=>{});
 await db?.end().catch(()=>{});if(started)run('rm','-f',name);
}
