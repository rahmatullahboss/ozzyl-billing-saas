/** Original ACTIVE pharmacy GRN and immediate-sale FEFO, disposable PG18 only. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
import {readFile} from 'node:fs/promises';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_URL:'postgres://ozzyl_app@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',OZZYL_MULTI_UNIT_SELLING_ENABLED:'true',ENABLE_MUS04_PHARMACY:'true'});
if(process.env.AGENT4_PHARMACY_REAL_BROWSER_QA==='YES'){
  process.env.SERVE_WEB='true';
  process.env.APP_ORIGIN='http://127.0.0.1:'+(Number(port)+1);
}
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
  if(process.env.A00_PG247_PHARMACY_RETURN_REPAIR_QA==='YES'){
   assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
   assert.equal(check.rows[0].ledger,232,'Review-only Pharmacy successor requires 232 predecessor');
   assert.equal(process.env.AGENT4_PHARMACY_REAL_BROWSER_QA,'YES');
   const proposal=await readFile(new URL('../sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql',import.meta.url),'utf8');
   await admin.query('BEGIN');
   try{await admin.query(proposal);await admin.query('COMMIT');}
   catch(e){await admin.query('ROLLBACK');throw e;}
   const patched=(await admin.query(`SELECT p.prosecdef AS definer,
    p.proowner::regrole::text AS owner,
    has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_exec,
    (pg_get_functiondef(p.oid) LIKE '%PHARMACY_G16_RETURN_ORIGINAL_HANDOVER_REQUIRED%') AS original_signed_batch,
    (pg_get_functiondef(p.oid) LIKE '%SERIAL_PARTIAL_MIXED_PARTITION_INVALID%') AS other_serial_preserved,
    (SELECT count(*)::int FROM schema_migrations) AS ledger
    FROM pg_proc p WHERE p.oid='public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure`)).rows[0];
   assert.deepEqual(patched,{definer:true,owner:'ozzyl_g16_bill_poster',
    app_exec:true,original_signed_batch:true,other_serial_preserved:true,ledger:232},
    'QA-only forward fix must retain original app restricted writer and pinned 232 migration ledger');
   console.log('A00_PG247_DISPOSABLE_PHARMACY_RETURN_AFTER_236_SOURCE_PATCH_APPLIED');
  }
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
 const grn=async(loc:string,batch:string,days:number,pieces:number,targetProduct=product,targetName=name)=>{
  const cost=costProofQa&&batch==='A-LATE'?200:100;
  const order=randomUUID(),line=randomUUID();
  await scope(admin,async tx=>{
   await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',$4,$5,$5,now())",[shop,order,supplier,pieces*cost,owner]);
   await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,$6::bigint,$6::bigint,$8,$7)",[shop,line,order,targetProduct,targetName,pieces,pieces*cost,cost]);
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
 if(process.env.A00_GRN_ORIGINAL_PO_COGS_READ_QA==='YES'){
  // Original authenticated HTTP GRNs, not standalone synthetic SQL rows.
  // The source owner deliberately corrupts a saved PO acquisition price
  // within a disposable transaction, preserving the original receipt and
  // movement. Both independent read-only cost APIs must fail closed.
  const {loadHistoricalProductValuation}=await import('../src/retail/cogs-historical-valuation.js');
  const {loadPhysicalCogsEvidence}=await import('../src/retail/cogs-physical-evidence-audit.js');
  const day=new Date(Date.now()+21600000).toISOString().slice(0,10);
  const coverageQa=process.env.A00_GRN_MARGIN_CROSS_REPORT_QA==='YES';
  if(coverageQa){
    const coverage=await send('GET','/retail/cogs/coverage?page=1&limit=25');
    assert.equal(coverage.statusCode,200,coverage.body);
    assert.equal(coverage.json().items.find((p:any)=>p.productId===product)?.coverage,'KNOWN',
      'Original authenticated Pharmacy onhand asset coverage should have real source-backed PO/GRN');
    const analytics=await send('GET','/retail/analytics/insights?from='+day+'&to='+day);
    assert.equal(analytics.statusCode,200,analytics.body);
    assert.equal(analytics.json().verifiedValuation?.unknownProducts,0,
      'Original authenticated inventory analytics must match source-backed Pharmacy valuation');
  }
  await scope(admin,async tx=>{
   const {originalCogsProductHasSourceSql}=await import('../src/retail/original-cogs-source-proof.js');
   const hasSource=async()=>((await tx.query(`SELECT ${originalCogsProductHasSourceSql('p')} AS proven
     FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0]?.proven);
   if(coverageQa)assert.equal(await hasSource(),true);
   const before=await loadHistoricalProductValuation(tx,shop,product,day);
   assert.equal(before?.status,'KNOWN','Original three authenticated GRNs must reconstruct exact historical asset: '+JSON.stringify(before));
   const original=await loadPhysicalCogsEvidence(tx,shop,product,100);
   assert.equal(original.events.filter((e:any)=>e.movementKind==='PURCHASE'&&e.status==='ORIGINAL_RECEIPT_VERIFIED').length,3);
   const source=(await tx.query(`SELECT pol.id
    FROM pharmacy_batches b
    JOIN purchase_receipt_lines l ON l.shop_id=b.shop_id AND l.id=b.purchase_receipt_line_id
    JOIN purchase_order_lines pol ON pol.shop_id=l.shop_id
      AND pol.id=l.purchase_order_line_id AND pol.purchase_order_id=l.order_id
    WHERE b.shop_id=$1 AND b.product_id=$2 AND b.batch_number='B-EARLIEST'`,[shop,product])).rows;
   assert.equal(source.length,1);
   const fingerprint=async()=>{
    const values:Record<string,{n:number;digest:string}>={};
    for(const table of [
     'purchase_orders','purchase_order_lines','purchase_receipts','purchase_receipt_lines',
     'pharmacy_batches','pharmacy_batch_events','catalog_products','location_stock',
     'location_stock_events','stock_movements','cogs_product_valuations','cogs_stock_events',
     'purchase_payables','invoice_payments','refund_records','idempotency_keys','audit_events'
    ]){
     const result=await tx.query(`SELECT count(*)::int n,
      md5(coalesce(string_agg(md5(to_jsonb(t)::text),'|' ORDER BY md5(to_jsonb(t)::text)),'')) digest
      FROM public.${table} t WHERE shop_id=$1`,[shop]);
     values[table]=result.rows[0];
    }
    return values;
   };
   const originalRows=await fingerprint();
   await tx.query('SAVEPOINT corrupted_acquisition_contract');
   const altered=await tx.query(`UPDATE purchase_order_lines
      SET unit_cost_minor=unit_cost_minor+1,
          line_total_minor=ROUND((unit_cost_minor+1)*pack_quantity)
      WHERE shop_id=$1 AND id=$2 RETURNING id`,[shop,source[0].id]);
   assert.equal(altered.rowCount,1);
   if(coverageQa)assert.equal(await hasSource(),false,
     'Even with two valid original GRNs, one inconsistent PO price must make the entire inventory source UNKNOWN');
   const corruptHistory=await loadHistoricalProductValuation(tx,shop,product,day);
   assert.equal(corruptHistory?.status,'UNKNOWN',
      'Original PO acquisition cost must not be replaced by mutable WAC in historical valuation');
   const corruptPhysical=await loadPhysicalCogsEvidence(tx,shop,product,100);
   assert.equal(corruptPhysical.events.filter((e:any)=>e.movementKind==='PURCHASE'&&e.status==='UNKNOWN_ORIGINAL_RECEIPT').length,1,
      'Original purchase cost proof must fail when PO acquisition no longer agrees with original GRN');
   await tx.query('ROLLBACK TO SAVEPOINT corrupted_acquisition_contract');
   assert.deepEqual(await fingerprint(),originalRows,
     'Rejected imported-cost condition must preserve 17 original Finance/Stock/COGS/audit row hashes');
   assert.equal((await loadHistoricalProductValuation(tx,shop,product,day))?.status,'KNOWN');
   if(coverageQa)assert.equal(await hasSource(),true);
   await tx.query('SAVEPOINT corrupted_physical_pack_contract');
   const changedFactor=await tx.query(`UPDATE purchase_order_lines
      SET base_units_per_pack=base_units_per_pack+1,
          ordered_base_units=(base_units_per_pack+1)*pack_quantity
      WHERE shop_id=$1 AND id=$2 RETURNING id`,[shop,source[0].id]);
   assert.equal(changedFactor.rowCount,1);
   if(coverageQa)assert.equal(await hasSource(),false,
     'Wrong original PO physical pack factor must never keep inventory source VERIFIED');
   const quantityHistory=await loadHistoricalProductValuation(tx,shop,product,day);
   assert.equal(quantityHistory?.status,'UNKNOWN',
      'Wrong original GRN physical base cannot keep historical WAC asset as verified');
   const quantityPhysical=await loadPhysicalCogsEvidence(tx,shop,product,100);
   assert.equal(quantityPhysical.events.filter((e:any)=>e.movementKind==='PURCHASE'&&e.status==='UNKNOWN_ORIGINAL_RECEIPT').length,1,
      'Wrong original GRN pack ratio cannot verify physical purchase provenance');
   await tx.query('ROLLBACK TO SAVEPOINT corrupted_physical_pack_contract');
   assert.deepEqual(await fingerprint(),originalRows,
     'Rejected original pack ratio must not alter 17 Finance/Stock/COGS/audit row hashes');
   assert.equal((await loadHistoricalProductValuation(tx,shop,product,day))?.status,'KNOWN');
   if(coverageQa)assert.equal(await hasSource(),true);
   if(process.env.A00_GRN_COGS_EVENT_LINEAGE_QA==='YES'){
     // Actual authenticated GRN provenance, with only an imported-history
     // corruption staged inside this disposable local SQL transaction.
     // A valid PO/GRN and movement do NOT certify an inconsistent COGS sidecar.
     await tx.query('SAVEPOINT corrupt_imported_cogs_purchase_event');
     await tx.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
     const corrupted=await tx.query(`UPDATE cogs_stock_events
       SET physical_base=physical_base+1
       WHERE shop_id=$1 AND source_purchase_receipt_line_id=(
         SELECT pr.id FROM purchase_receipt_lines pr
         JOIN purchase_order_lines po ON po.shop_id=pr.shop_id AND po.id=pr.purchase_order_line_id
         WHERE pr.shop_id=$1 AND po.id=$2
       ) AND kind='PURCHASE' RETURNING id`,[shop,source[0].id]);
     assert.equal(corrupted.rowCount,1);
     assert.equal(await hasSource(),false,
       'A malformed imported COGS PURCHASE delta cannot remain verified');
     assert.equal((await loadHistoricalProductValuation(tx,shop,product,day))?.status,'UNKNOWN');
     const invalidPhysical=await loadPhysicalCogsEvidence(tx,shop,product,100);
     assert.equal(invalidPhysical.events.filter((e:any)=>e.movementKind==='PURCHASE'&&
       e.status==='UNKNOWN_ORIGINAL_RECEIPT').length,1,
       'Malformed original PURCHASE sidecar must fail cross-report evidence');
     await tx.query('ROLLBACK TO SAVEPOINT corrupt_imported_cogs_purchase_event');
     assert.deepEqual(await fingerprint(),originalRows,
       'Imported sidecar corruption rollback changed original Finance/Stock/COGS/Audit');
     assert.equal(await hasSource(),true);
     // A historical PURCHASE is inventory-asset evidence, never recognized
     // COGS. A malformed imported classification must not certify valuation.
     await tx.query('SAVEPOINT corrupt_imported_purchase_cost_class');
     await tx.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
     const wrongClass=await tx.query(`UPDATE cogs_stock_events
       SET unknown_reason='MISSING_RECEIPT_PROVENANCE'
       WHERE shop_id=$1 AND source_purchase_receipt_line_id=(
         SELECT pr.id FROM purchase_receipt_lines pr
         JOIN purchase_order_lines po ON po.shop_id=pr.shop_id
          AND po.id=pr.purchase_order_line_id
         WHERE pr.shop_id=$1 AND po.id=$2
       ) AND kind='PURCHASE' RETURNING id`,[shop,source[0].id]);
     assert.equal(wrongClass.rowCount,1);
     assert.equal(await hasSource(),false,
       'A misclassified imported PURCHASE cannot certify inventory');
     assert.equal((await loadHistoricalProductValuation(tx,shop,product,day))?.status,'UNKNOWN');
     const invalidClassPhysical=await loadPhysicalCogsEvidence(tx,shop,product,100);
     assert.equal(invalidClassPhysical.events.filter((e:any)=>e.movementKind==='PURCHASE'&&
       e.status==='UNKNOWN_ORIGINAL_RECEIPT').length,1);
     await tx.query('ROLLBACK TO SAVEPOINT corrupt_imported_purchase_cost_class');
     assert.deepEqual(await fingerprint(),originalRows);
     assert.equal(await hasSource(),true);
     await tx.query('SAVEPOINT corrupt_imported_purchase_asset_delta');
     await tx.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
     const assetSource=await tx.query(`UPDATE cogs_stock_events
       SET asset_after=asset_after+1
       WHERE shop_id=$1 AND source_purchase_receipt_line_id=(
         SELECT pr.id FROM purchase_receipt_lines pr
         JOIN purchase_order_lines po ON po.shop_id=pr.shop_id
          AND po.id=pr.purchase_order_line_id
         WHERE pr.shop_id=$1 AND po.id=$2
       ) AND kind='PURCHASE' RETURNING id`,[shop,source[0].id]);
     assert.equal(assetSource.rowCount,1);
     assert.equal(await hasSource(),false,
       'Imported original PURCHASE asset increase must match GRN acquisition cost, not WAC');
     assert.equal((await loadHistoricalProductValuation(tx,shop,product,day))?.status,'UNKNOWN');
     const assetPhysical=await loadPhysicalCogsEvidence(tx,shop,product,100);
     assert.equal(assetPhysical.events.filter((e:any)=>e.movementKind==='PURCHASE'&&
       e.status==='UNKNOWN_ORIGINAL_RECEIPT').length,1);
     await tx.query('ROLLBACK TO SAVEPOINT corrupt_imported_purchase_asset_delta');
     assert.deepEqual(await fingerprint(),originalRows);
     assert.equal(await hasSource(),true);
     console.log('A00_IMPORTED_PURCHASE_ASSET_DELTA_ORIGINAL_GRN_PARITY_PASS');
     console.log('A00_IMPORTED_PURCHASE_COGS_COST_CLASS_SOURCE_PARITY_PASS');
     console.log('A00_IMPORTED_COGS_PURCHASE_EVENT_CROSS_REPORT_PARITY_PASS');
   }
   assert.equal((await loadPhysicalCogsEvidence(tx,shop,product,100)).events
     .filter((e:any)=>e.movementKind==='PURCHASE'&&e.status==='ORIGINAL_RECEIPT_VERIFIED').length,3);
  });
  console.log('A00_ORIGINAL_GRN_PO_HISTORICAL_PHYSICAL_COST_PARITY_PASS');
 }
 const read=await send('GET','/pharmacy/batches?productId='+product);assert.equal(read.statusCode,200,read.body);assert.equal(read.json().locationScoped,true);
 assert.deepEqual(read.json().batches.map((x:any)=>[x.batch_number,x.source_location_id,x.location_proven]),[['B-EARLIEST',locB,true],['A-EARLY',locA,true],['A-LATE',locA,true]]);
 assert.deepEqual(read.json().batches.map((x:any)=>[x.original_grn_location?.locationId,x.original_grn_location?.locationCode]),[[locB,'BR-B'],[locA,'BR-A'],[locA,'BR-A']]);
  assert.deepEqual(await facts(),{global:14,a:8,b:6,invoices:0,movements:3,events:3});pass('three immutable GRN lot+location sources, exact local and global stock, owner API');
  if(manufacturerReady){
   // Ambiguous historical acquisition provenance must be structurally denied:
   // no batch may be rebound to another original GRN or cloned against a
   // second batch for the same original receipt. Never infer a cost from WAC.
   const grnProof=()=>scope(admin,async tx=>(await tx.query(`SELECT b.batch_number,
     count(v.batch_id)::int sources,coalesce(sum(v.original_cost_minor),0)::bigint cost
     FROM pharmacy_batches b LEFT JOIN pharmacy_original_grn_cost_evidence v
       ON v.shop_id=b.shop_id AND v.batch_id=b.id
     WHERE b.shop_id=$1 AND b.product_id=$2
     GROUP BY b.batch_number ORDER BY b.batch_number`,[shop,product])).rows);
   const ledger=()=>scope(admin,async tx=>(await tx.query(`SELECT
     (SELECT count(*)::int FROM purchase_receipt_lines WHERE shop_id=$1) grnLines,
     (SELECT count(*)::int FROM pharmacy_batches WHERE shop_id=$1) batches,
     (SELECT count(*)::int FROM pharmacy_batch_events WHERE shop_id=$1) lotEvents,
     (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) stock,
     (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) cogs,
     (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
     (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
     (SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1) idempotency,
     (SELECT count(*)::int FROM audit_events WHERE shop_id=$1) audit`,[shop])).rows[0]);
   const beforeGrn=await grnProof(),beforeLedger=await ledger(),beforeStock=await facts();
   assert.deepEqual(beforeGrn,[
     {batch_number:'A-EARLY',sources:1,cost:'300'},
     {batch_number:'A-LATE',sources:1,cost:costProofQa?'1000':'500'},
     {batch_number:'B-EARLIEST',sources:1,cost:'600'}
   ]);
   await assert.rejects(scope(admin,tx=>tx.query(`UPDATE pharmacy_batches SET
     purchase_receipt_line_id=(SELECT purchase_receipt_line_id FROM pharmacy_batches
     WHERE shop_id=$1 AND batch_number='B-EARLIEST')
     WHERE shop_id=$1 AND batch_number='A-EARLY'`,[shop])),
     (e:any)=>e.code==='23514'&&/PHARMACY_GRN_BATCH_SOURCE_IMMUTABLE/.test(e.message));
   await assert.rejects(scope(admin,tx=>tx.query(`INSERT INTO pharmacy_batches(
     shop_id,product_id,batch_number,expires_on,saleable_pieces,quarantined_pieces,
     recalled,evidence_reference,created_by,purchase_receipt_line_id,manufacturer_snapshot)
     SELECT shop_id,product_id,batch_number||'-DUP',expires_on,0,0,false,
       evidence_reference||'-DUP',created_by,purchase_receipt_line_id,manufacturer_snapshot
     FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='A-EARLY'`,[shop])),
     (e:any)=>e.code==='23505'&&/pharmacy093_source_grn_unique/.test(e.message));
   assert.deepEqual(await grnProof(),beforeGrn);
   assert.deepEqual(await ledger(),beforeLedger);
   assert.deepEqual(await facts(),beforeStock);
  }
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
   if(process.env.A00_GRN_ORIGINAL_PO_COGS_READ_QA==='YES'){
     const {loadPhysicalCogsEvidence}=await import('../src/retail/cogs-physical-evidence-audit.js');
     await scope(admin,async tx=>{
       const original=await loadPhysicalCogsEvidence(tx,shop,product,100);
       const verified=original.events.filter((e:any)=>e.movementKind==='SALE');
       assert.equal(verified.length,1);
       assert.equal(verified[0].status,'POOLED_WAC_SOURCE_VERIFIED',
         'Original authenticated invoice must cite authentic GRN acquisition costs');
       assert.equal(verified[0].verifiedPhysicalCostMinor,'543');
       const marginCheck=process.env.A00_GRN_MARGIN_CROSS_REPORT_QA==='YES';
       const marginReader=marginCheck?await import('../src/retail/ri06-verified-margin-service.js'):null;
       const pharmacyCostReader=marginCheck?await import('../src/retail/pharmacy-sale-cost-proof.js'):null;
       const readMargin=async()=>{
         const report=await marginReader!.loadVerifiedMarginPage(tx,shop,30,1,25);
         return report.invoices.find((i:any)=>i.invoiceId===r.json().id)??null;
       };
       const readLot=async(entries:any)=>pharmacyCostReader!.loadPharmacySaleCostProof(tx,shop,product,entries);
       if(marginCheck){
         const margin=await readMargin();
         assert.equal(margin?.coverage,'KNOWN',
           'Original real sold Pharmacy invoice must be a verified finance cost source: '+JSON.stringify(margin));
         const lots=await readLot(original.events);
         assert.ok(lots?.movements.some((m:any)=>m.movementId===verified[0].movementId&&m.acquisition!==null&&m.postedWacMinor==='543'),
           'Authenticated original lot rational cost and actual WAC must agree on source, not value');
       }
       const source=(await tx.query(`SELECT pol.id FROM pharmacy_batches b
         JOIN purchase_receipt_lines l ON l.shop_id=b.shop_id AND l.id=b.purchase_receipt_line_id
         JOIN purchase_order_lines pol ON pol.shop_id=l.shop_id AND pol.id=l.purchase_order_line_id
           AND pol.purchase_order_id=l.order_id WHERE b.shop_id=$1 AND b.product_id=$2
           AND b.batch_number='A-EARLY'`,[shop,product])).rows;
       assert.equal(source.length,1);
       const digest=async()=>{
        const out:Record<string,{n:number;fingerprint:string}>={};
        for(const name of ['purchase_order_lines','purchase_receipt_lines','pharmacy_batches','invoice_payments',
          'stock_movements','cogs_stock_events','cogs_product_valuations','refund_records','idempotency_keys','audit_events']){
         out[name]=(await tx.query(`SELECT count(*)::int n,
           md5(coalesce(string_agg(md5(to_jsonb(t)::text),'|' ORDER BY md5(to_jsonb(t)::text)),'')) fingerprint
           FROM public.${name} t WHERE shop_id=$1`,[shop])).rows[0];
        }
        return out;
       };
       const before=await digest();
       await tx.query('SAVEPOINT forged_po_original_sale');
       const changed=await tx.query(`UPDATE purchase_order_lines
         SET unit_cost_minor=unit_cost_minor+1,line_total_minor=ROUND((unit_cost_minor+1)*pack_quantity)
         WHERE shop_id=$1 AND id=$2 RETURNING id`,[shop,source[0].id]);
       assert.equal(changed.rowCount,1);
       const forged=await loadPhysicalCogsEvidence(tx,shop,product,100);
       const sale=forged.events.filter((e:any)=>e.movementKind==='SALE');
       assert.equal(sale.length,1);
       assert.equal(sale[0].status,'UNKNOWN_SOURCE_LINK',
         'Historical original Sale COGS must not stay verified after original PO cost drift');
       assert.equal(sale[0].verifiedPhysicalCostMinor,null);
       if(marginCheck){
         const corruptedMargin=await readMargin();
         assert.notEqual(corruptedMargin?.coverage,'KNOWN',
           'RI06 original finance margin cannot verify a forged original PO acquisition price');
         assert.equal(corruptedMargin?.grossMarginMinor,null);
         const corruptedLot=await readLot(forged.events);
         assert.ok(corruptedLot?.movements.every((m:any)=>m.acquisition===null&&m.postedWacMinor===null),
           'Pharmacy original lot cost cannot remain verified when original GRN price contradicts PO');
       }
       await tx.query('ROLLBACK TO SAVEPOINT forged_po_original_sale');
       assert.deepEqual(await digest(),before,'Wrong original PO cannot change 10 related money, stock, proof and audit fingerprints');
       const after=await loadPhysicalCogsEvidence(tx,shop,product,100);
       assert.equal(after.events.filter((e:any)=>e.movementKind==='SALE')[0].status,'POOLED_WAC_SOURCE_VERIFIED');
       if(marginCheck){
         assert.equal((await readMargin())?.coverage,'KNOWN');
         const restoredLot=await readLot(after.events);
         assert.ok(restoredLot?.movements.some((m:any)=>m.acquisition!==null&&m.postedWacMinor==='543'));
          if(process.env.A00_GRN_COGS_EVENT_LINEAGE_QA==='YES'){
            await tx.query('SAVEPOINT forged_imported_sale_purchase_sidecar');
            await tx.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
            const imported=await tx.query(`UPDATE cogs_stock_events e
              SET physical_base=e.physical_base+1
              FROM purchase_receipt_lines pr
              WHERE e.shop_id=$1 AND pr.shop_id=e.shop_id
                AND pr.id=e.source_purchase_receipt_line_id
                AND pr.purchase_order_line_id=$2 AND e.kind='PURCHASE' RETURNING e.id`,
              [shop,source[0].id]);
            assert.equal(imported.rowCount,1);
            const importedPhysical=await loadPhysicalCogsEvidence(tx,shop,product,100);
            assert.equal(importedPhysical.events.filter((e:any)=>e.movementKind==='SALE')[0].status,
              'UNKNOWN_SOURCE_LINK','Imported bad PURCHASE COGS event must invalidate original SALE');
            const importedMargin=await readMargin();
            assert.notEqual(importedMargin?.coverage,'KNOWN');
            assert.equal(importedMargin?.grossMarginMinor,null);
            const importedLots=await readLot(importedPhysical.events);
            assert.ok(importedLots?.movements.every((m:any)=>
              m.acquisition===null&&m.postedWacMinor===null),
              'Imported sidecar corruption cannot certify Pharmacy acquisition while historical COGS is UNKNOWN');
            await tx.query('ROLLBACK TO SAVEPOINT forged_imported_sale_purchase_sidecar');
            assert.deepEqual(await digest(),before,
              'Imported PURCHASE sidecar corruption rollback changed posted money, stock, COGS or audit');
            assert.equal((await readMargin())?.coverage,'KNOWN');
            await tx.query('SAVEPOINT forged_imported_cost_classification');
             await tx.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
             const wrongClass=await tx.query(`UPDATE cogs_stock_events e
               SET unknown_reason='MISSING_RECEIPT_PROVENANCE'
               FROM purchase_receipt_lines pr
               WHERE e.shop_id=$1 AND pr.shop_id=e.shop_id
                 AND pr.id=e.source_purchase_receipt_line_id
                 AND pr.purchase_order_line_id=$2 AND e.kind='PURCHASE' RETURNING e.id`,
               [shop,source[0].id]);
             assert.equal(wrongClass.rowCount,1);
             const badClassPhysical=await loadPhysicalCogsEvidence(tx,shop,product,100);
             assert.equal(badClassPhysical.events.filter((e:any)=>e.movementKind==='SALE')[0].status,
               'UNKNOWN_SOURCE_LINK','Imported PURCHASE cost classification invalidates signed SALE proof');
             const badClassMargin=await readMargin();
             assert.notEqual(badClassMargin?.coverage,'KNOWN');
             assert.equal(badClassMargin?.grossMarginMinor,null);
             const badClassLots=await readLot(badClassPhysical.events);
             assert.ok(badClassLots?.movements.every((m:any)=>
               m.acquisition===null&&m.postedWacMinor===null));
             await tx.query('ROLLBACK TO SAVEPOINT forged_imported_cost_classification');
             assert.deepEqual(await digest(),before);
             assert.equal((await readMargin())?.coverage,'KNOWN');
             console.log('A00_IMPORTED_PURCHASE_COST_CLASS_ORIGINAL_RI06_PARITY_PASS');
             console.log('A00_IMPORTED_PURCHASE_SIDECAR_ORIGINAL_RI06_LOT_MARGIN_PARITY_PASS');
          }
       }
     });
     console.log('A00_ORIGINAL_PHARMACY_SALE_COGS_MUTATED_SOURCE_UNKNOWN_PASS');
     if(process.env.A00_GRN_MARGIN_CROSS_REPORT_QA==='YES')
       console.log('A00_ORIGINAL_PHARMACY_RI06_LOT_MARGIN_CROSS_REPORT_PARITY_PASS');
   }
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
 if(process.env.AGENT4_PHARMACY_POSTING_QA==='YES'){
  let agent4InvoiceNo=500000000;
  const create=async(qty:number,authorizeExpiry=false,sourceLocation=locA,targetProduct=product,targetName=name)=>scope(appDb,async tx=>{
    const invoice=(await tx.query<{id:string}>("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,issue_branch_id,delivery_stage,handover_method) VALUES($1,$5,$2,'POSTED',$3,0,true,$4,'PENDING',$6) RETURNING id",[shop,owner,qty*100,sourceLocation===locA?branchA:branchB,++agent4InvoiceNo,authorizeExpiry?'PICKUP_LATER':'TAKE_NOW'])).rows[0].id;
    const line=(await tx.query<{id:string}>("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code) VALUES($1,$2,1,$3,$4,100,$5,$6,true,'PCS') RETURNING id",[shop,invoice,targetName,qty,qty*100,targetProduct])).rows[0].id;
    await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RESERVE',NULL,NULL)",[shop,invoice,line,sourceLocation,owner,hash(token)]);
    if(authorizeExpiry){
      const day=(await tx.query<{day:string}>("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date::text AS day")).rows[0].day;
      await tx.query("SELECT g16_set_original_reservation_expiry($1,$2,$3,$4,$5::date)",[shop,invoice,owner,hash(token),day]);
      await tx.query("SELECT g16_authorize_original_auto_expiry($1,$2,$3,$4)",[shop,invoice,owner,hash(token)]);
    }
    return {invoice,line};
  });
  const claims=async(line:string)=>scope(appDb,async tx=>(await tx.query<{batch_number:string;reserved_base:string}>("SELECT b.batch_number,c.reserved_base::text FROM pharmacy_g16_batch_claims c JOIN pharmacy_batches b ON b.shop_id=c.shop_id AND b.id=c.batch_id WHERE c.shop_id=$1 AND c.invoice_line_id=$2 ORDER BY b.expires_on,b.id",[shop,line])).rows);
  const original=await facts();
  const order=await create(5);
  assert.deepEqual((await claims(order.line)).map(x=>[x.batch_number,x.reserved_base]),[['A-SMALL1','3'],['A-SMALL2','2']]);
  await assert.rejects(scope(appDb,tx=>tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,order.invoice,order.line,locB,owner,hash(token)])),/G16_ORDER_.*LOCATION|G16_ORDER_SOURCE|G16_CROSS_BRANCH_ORDINARY_OWNER_REQUIRED/);
  assert.equal((await claims(order.line)).reduce((sum,c)=>sum+Number(c.reserved_base),0),5);
  await assert.rejects(create(2),/PHARMACY_G16_CLAIM_SHORTFALL|G16_ORDER_SOURCE_INSUFFICIENT/);
  const sale=await send('POST','/bills',bill(locA,1));assert.equal(sale.statusCode,201,sale.body);
  const sold=await scope(appDb,tx=>tx.query<{batch_number:string}>("SELECT b.batch_number FROM pharmacy_batch_events e JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id IN (SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2)",[shop,sale.json().id]));
  assert.deepEqual(sold.rows.map(x=>x.batch_number),['A-SMALL2']);
  assert.equal((await facts()).global,original.global-1);
  pass('canonical G16 reserve exact FEFO 3+2, oversell blocked, immediate sale skips claims');
  const handover=async(qty:number)=>scope(appDb,async tx=>{
    const h=(await tx.query<{id:string}>("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,order.invoice,owner,branchA])).rows[0].id;
    return tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,$8)",[shop,order.invoice,order.line,locA,owner,hash(token),h,String(qty)]);
  });
  await handover(4);
  assert.deepEqual((await claims(order.line)).map(x=>[x.batch_number,x.reserved_base]),[['A-SMALL2','1']]);
  await handover(1);assert.deepEqual(await claims(order.line),[]);
  const completed=await facts();
  await assert.rejects(handover(1),/G16_ORDER_|PHARMACY_G16_/);
  assert.deepEqual(await facts(),completed);
  const history=await scope(appDb,tx=>tx.query<{batch_number:string;qty:number}>("SELECT b.batch_number,sum(e.pieces)::int qty FROM pharmacy_batch_events e JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE' GROUP BY b.batch_number ORDER BY b.batch_number",[shop,order.line]));
  assert.deepEqual(history.rows,[{batch_number:'A-SMALL1',qty:3},{batch_number:'A-SMALL2',qty:2}]);
  pass('exact original batch partial+final handovers through canonical stock movement');
  if(process.env.AGENT4_PHARMACY_RETURN_QA==='YES'){
    await grn(locA,'AGENT4-ORIGINAL-RETURN',490,3);
    const returnedOrder=await create(3);
    await scope(appDb,async tx=>{
      const h=(await tx.query<{id:string}>("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,returnedOrder.invoice,owner,branchA])).rows[0].id;
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'3')",[shop,returnedOrder.invoice,returnedOrder.line,locA,owner,hash(token),h]);
    });
    const source=(await scope(appDb,tx=>tx.query<{event_id:string;movement_id:string;batch_id:string}>("SELECT e.id AS event_id,m.id AS movement_id,e.batch_id FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE' AND b.batch_number='AGENT4-ORIGINAL-RETURN'",[shop,returnedOrder.line]))).rows[0];
    assert.ok(source?.event_id);
    const physical=async(qty:number,override?:{event_id:string;movement_id:string})=>scope(appDb,async tx=>{
      const header=(await tx.query<{id:string}>("INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,0,'Synthetic inspected exact medicine batch receipt') RETURNING id",[shop,returnedOrder.invoice,owner,qty*100])).rows[0].id;
      const proof=override??source;
      const item=[{invoiceLineId:returnedOrder.line,quantity:String(qty),unhandedQuantity:'0',receivedQuantity:String(qty),inspected:true,restockable:true,creditMinor:String(qty*100),returnLocationId:locA,originalSaleMovementId:proof.movement_id,originalBatchSaleEventId:proof.event_id}];
      const rv=(await tx.query<{result:{allReturned:boolean}}>("SELECT g16_apply_original_partial_return($1,$2,$3,$4,$5,1,NULL,$6::jsonb) AS result",[shop,returnedOrder.invoice,header,owner,hash(token),JSON.stringify(item)])).rows[0].result;
      if(rv.allReturned)await tx.query("UPDATE invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=$1 AND id=$2",[shop,returnedOrder.invoice]);
      return {header,allReturned:rv.allReturned};
    });
    const before=await facts();
    await assert.rejects(physical(1,{...source,event_id:randomUUID()}),/PHARMACY_G16_RETURN_ORIGINAL_HANDOVER_REQUIRED|PHARMACY_G16_RETURN_ORIGINAL_SALE_EVIDENCE_REQUIRED/);
    assert.deepEqual(await facts(),before);
    const p1=await physical(1);assert.equal(p1.allReturned,false);
    const events=await scope(appDb,tx=>tx.query<{pieces:number;original_sale_event_id:string;location_id:string}>("SELECT e.pieces::int,m.location_id,e.original_sale_event_id FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND e.batch_id=$2 AND e.kind='QUARANTINE_RETURN'",[shop,source.batch_id]));
    assert.deepEqual(events.rows,[{pieces:1,location_id:locA,original_sale_event_id:source.event_id}]);
    await assert.rejects(physical(3),/PHARMACY_G16_RETURN_ORIGINAL_HANDOVER_REQUIRED|PHARMACY_G16_RETURN_ORIGINAL_SALE_EVIDENCE_REQUIRED|G16_PARTIAL_RETURN_RECEIPT_INVALID|G16_PARTIAL_RETURN_MONEY_HISTORY_INVALID/);
    const p2=await physical(2);assert.equal(p2.allReturned,true);
    const final=await scope(appDb,tx=>tx.query<{status:string;saleable:number;held:number;return_cogs:number}>("SELECT i.status,b.saleable_pieces::int AS saleable,b.quarantined_pieces::int AS held,(SELECT count(*)::int FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE m.shop_id=i.shop_id AND m.invoice_line_id=$2 AND m.kind='RETURN') AS return_cogs FROM invoices i JOIN pharmacy_batches b ON b.shop_id=i.shop_id AND b.id=$3 WHERE i.shop_id=$1 AND i.id=$4",[shop,returnedOrder.line,source.batch_id,returnedOrder.invoice]));
    assert.deepEqual(final.rows,[{status:'REFUNDED',saleable:0,held:3,return_cogs:2}]);
    pass('original G16 exact physical medicine partial+full returns quarantine, COGS and batch origin; over-return rollback');
    await grn(locA,'AGENT4-API-RETURN',490,2);
    const apiOrder=await create(2);
    await scope(appDb,async tx=>{
      const h=(await tx.query<{id:string}>("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,apiOrder.invoice,owner,branchA])).rows[0].id;
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'2')",[shop,apiOrder.invoice,apiOrder.line,locA,owner,hash(token),h]);
    });
    const apiSrc=await send('GET','/pharmacy/orders/'+apiOrder.invoice+'/return-sources');
    assert.equal(apiSrc.statusCode,200,apiSrc.body);
    assert.equal(apiSrc.json().exactBatchReturnReady,true);
    const exact=apiSrc.json().exactBatchSources.find((x:{invoiceLineId:string})=>x.invoiceLineId===apiOrder.line);
    assert.ok(exact?.originalSaleMovementId&&exact?.originalBatchSaleEventId);
    const route='/orders/'+apiOrder.invoice+'/returns';
    const body={confirmed:true,scope:'PARTIAL_ITEMS',reason:'Inspected exact medicine original batch return',expectedCreditBeforeMinor:0,expectedCreditMinor:200,refundAmountMinor:0,returnLocationId:locA,
      items:[{invoiceLineId:apiOrder.line,quantity:'2',receivedQuantity:'2',inspected:true,restockable:true,
      originalSaleMovementId:exact.originalSaleMovementId,originalBatchSaleEventId:exact.originalBatchSaleEventId}]};
    const wrong=await send('POST',route,{...body,items:[{...body.items[0],originalBatchSaleEventId:randomUUID()}]});
    assert.ok(wrong.statusCode>=400&&wrong.statusCode<500,wrong.body);
    const apiKey=key();
    const posted=await send('POST',route,body,apiKey);
    assert.equal(posted.statusCode,201,posted.body);
    const replay=await send('POST',route,body,apiKey);
    assert.equal(replay.statusCode,200,replay.body);
    assert.equal(replay.json().returnId,posted.json().returnId);
    const denied=await send('GET','/pharmacy/orders/'+apiOrder.invoice+'/return-sources',undefined,key(),cashierToken);
    assert.equal(denied.statusCode,403,denied.body);
    pass('authenticated Fastify original exact batch return, owner-only source, wrong batch blocked and idempotent replay');
    await grn(locA,'AGENT4-PAID-REFUND',540,2);
    const paidOrder=await create(2);
    await scope(appDb,async tx=>{
      await tx.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,received_at) VALUES($1,$2,'MANUAL_BANK',200,$3,$4,now())",[shop,paidOrder.invoice,branchA,owner]);
      await tx.query("UPDATE invoices SET paid_minor=200 WHERE shop_id=$1 AND id=$2",[shop,paidOrder.invoice]);
      const h=(await tx.query<{id:string}>("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,paidOrder.invoice,owner,branchA])).rows[0].id;
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'2')",[shop,paidOrder.invoice,paidOrder.line,locA,owner,hash(token),h]);
    });
    const paidSrc=await send('GET','/pharmacy/orders/'+paidOrder.invoice+'/return-sources');
    assert.equal(paidSrc.statusCode,200,paidSrc.body);
    const paidExact=paidSrc.json().exactBatchSources.find((x:{invoiceLineId:string})=>x.invoiceLineId===paidOrder.line);
    assert.ok(paidExact?.originalBatchSaleEventId);
    const paidBody={confirmed:true,scope:'PARTIAL_ITEMS',reason:'Actual original paid medicine return with manual refund',expectedCreditBeforeMinor:0,expectedCreditMinor:200,refundAmountMinor:200,method:'MANUAL_BANK',branchId:branchA,returnLocationId:locA,items:[{invoiceLineId:paidOrder.line,quantity:'2',receivedQuantity:'2',inspected:true,restockable:true,originalBatchSaleEventId:paidExact.originalBatchSaleEventId,originalSaleMovementId:paidExact.originalSaleMovementId}]};
    const paidPosted=await send('POST','/orders/'+paidOrder.invoice+'/returns',paidBody);
    assert.equal(paidPosted.statusCode,201,paidPosted.body);
    const paidRefund=await scope(appDb,tx=>tx.query<{amount_minor:number;method:string;refund_branch_id:string}>("SELECT amount_minor::int,method,refund_branch_id FROM refund_records WHERE shop_id=$1 AND invoice_id=$2",[shop,paidOrder.invoice]));
    assert.deepEqual(paidRefund.rows,[{amount_minor:200,method:'MANUAL_BANK',refund_branch_id:branchA}]);
    const paidCogs=await scope(appDb,tx=>tx.query<{sale_count:number;return_count:number}>("SELECT count(*) FILTER(WHERE m.kind='SALE')::int sale_count,count(*) FILTER(WHERE m.kind='RETURN')::int return_count FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE m.shop_id=$1 AND m.invoice_line_id=$2",[shop,paidOrder.line]));
    assert.deepEqual(paidCogs.rows,[{sale_count:1,return_count:1}]);
    const financeParity=await scope(appDb,tx=>tx.query<{sold_cost:string;restored_cost:string;unknown:number}>(`SELECT
      COALESCE(sum(c.cost_minor) FILTER(WHERE m.kind='SALE'),0)::text sold_cost,
      COALESCE(sum(c.cost_minor) FILTER(WHERE m.kind='RETURN'),0)::text restored_cost,
      count(*) FILTER(WHERE c.unknown_reason IS NOT NULL)::int unknown
      FROM cogs_stock_events c JOIN stock_movements m
        ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id
      WHERE m.shop_id=$1 AND m.invoice_line_id=$2`,[shop,paidOrder.line]));
    assert.equal(financeParity.rows[0].sold_cost,financeParity.rows[0].restored_cost);
    assert.equal(financeParity.rows[0].unknown,0);
    assert.ok(BigInt(financeParity.rows[0].sold_cost)>0n);
    pass('G16 original paid invoice partial-return API, manual refund record and original COGS reversal source');


  }

  await grn(locA,'AGENT4-UNHANDED',500,2);
  const cancel=await create(1);assert.equal((await claims(cancel.line)).length,1);
  await scope(appDb,async tx=>{
    await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,cancel.invoice,cancel.line,locA,owner,hash(token)]);
    await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic unused reservation',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,cancel.invoice,owner,branchA]);
  });
  assert.deepEqual(await claims(cancel.line),[]);pass('unhanded release retains original physical stock');
  if(process.env.AGENT4_PHARMACY_RECALLED_CLAIM_QA==='YES'){
    await grn(locA,'AGENT4-RECALL-AFTER-RESERVE',180,2);
    const recalled=await create(2);
    const lot=(await scope(appDb,tx=>tx.query<{id:string}>("SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 AND batch_number='AGENT4-RECALL-AFTER-RESERVE'",[shop,product]))).rows[0].id;
    const originalClaims=await scope(appDb,tx=>tx.query<{reserved_base:string}>("SELECT reserved_base::text FROM pharmacy_g16_batch_claims WHERE shop_id=$1 AND batch_id=$2 AND invoice_line_id=$3",[shop,lot,recalled.line]));
    assert.deepEqual(originalClaims.rows,[{reserved_base:'2'}]);
    await scope(appDb,tx=>tx.query("SELECT pharmacy_g16_hold_lot($1,$2,$3,'RECALL','Synthetic original batch recall after buyer reserved','QA-RECALL-AFTER-CLAIM',$4,$5)",[shop,lot,locA,owner,hash(token)]));
    const before=await facts();
    await assert.rejects(scope(appDb,async tx=>{
      const hand=(await tx.query<{id:string}>("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,recalled.invoice,owner,branchA])).rows[0].id;
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'2')",[shop,recalled.invoice,recalled.line,locA,owner,hash(token),hand]);
    }),/PHARMACY_FEFO_BATCH_SHORTFALL|PHARMACY_G16/);
    assert.deepEqual(await facts(),before);
    await scope(appDb,async tx=>{
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,recalled.invoice,recalled.line,locA,owner,hash(token)]);
      await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Recalled original batch stock remains held',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,recalled.invoice,owner,branchA]);
    });
    assert.deepEqual(await claims(recalled.line),[]);
    assert.equal((await scope(appDb,tx=>tx.query<{recalled:boolean;held:number}>("SELECT recalled,quarantined_pieces::int held FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,lot]))).rows[0].held,2);
    pass('owner recall freezes already-reserved original lot, handover rolls back, reservation release preserves quarantine');
    if(process.env.AGENT4_PHARMACY_RECALL_HTTP_QA==='YES'){
      await grn(locA,'AGENT4-RECALL-HTTP-CLAIM',190,3);
      const pending=await create(2);
      const claimed=(await scope(appDb,tx=>tx.query<{id:string}>(
        "SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='AGENT4-RECALL-HTTP-CLAIM'",[shop]))).rows[0].id;
      const before=await facts(),heldClaims=await claims(pending.line);
      assert.deepEqual(heldClaims.map(x=>[x.batch_number,x.reserved_base]),[['AGENT4-RECALL-HTTP-CLAIM','2']]);
      const path='/pharmacy/lots/'+claimed+'/hold';
      const body={kind:'RECALL',locationId:locA,reason:'Witnessed synthetic recalled lot containing active customer reservation',
        evidenceReference:'AGENT4-OWNER-RECALL-RESERVED-LOT'};
      const denied=await send('POST',path,body,key(),cashierToken);
      assert.equal(denied.statusCode,403,denied.body);
      assert.deepEqual(await facts(),before);assert.deepEqual(await claims(pending.line),heldClaims);
      const idem=key(),ownerHold=await send('POST',path,body,idem);
      assert.equal(ownerHold.statusCode,201,ownerHold.body);
      assert.equal(ownerHold.json().physicalStockChanged,false);
      const repeat=await send('POST',path,body,idem);assert.equal(repeat.statusCode,200,repeat.body);
      assert.equal(repeat.json().actionId,ownerHold.json().actionId);
      assert.deepEqual(await facts(),before);assert.deepEqual(await claims(pending.line),heldClaims);
      const batch=await scope(appDb,tx=>tx.query<{recalled:boolean;usable:number;held:number}>(
        "SELECT recalled,saleable_pieces::int usable,quarantined_pieces::int held FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,claimed]));
      assert.deepEqual(batch.rows,[{recalled:true,usable:0,held:3}]);
      const doubleHold=await send('POST',path,body);
      assert.equal(doubleHold.statusCode,409,doubleHold.body);
      assert.deepEqual(await claims(pending.line),heldClaims);
      let quarantineLocation:string|undefined;
      if(process.env.AGENT4_PHARMACY_RECALL_RELOCATE_DISPOSE_QA==='YES'){
        assert.equal(process.env.AGENT_C_PHARMACY_DISPOSAL_QA,'YES');
        quarantineLocation=randomUUID();
        await scope(admin,tx=>tx.query(
          "INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'AGENT4-RECALL-QUARANTINE','Agent4 recalled original medicine','QUARANTINE',$4)",
          [shop,quarantineLocation,branchA,owner]));
        const srcRev=(await scope(admin,tx=>tx.query<{rev:string}>(
          "SELECT revision::text rev FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3",
          [shop,product,locA]))).rows[0].rev;
        const relocate='/pharmacy/lots/'+claimed+'/relocate-held';
        const move={sourceLocationId:locA,destinationLocationId:quarantineLocation,sourceRevision:srcRev,
          pieces:'3',reason:'Synthetic recalled medicine physically separated after release',
          evidenceReference:'AGENT4-RECALL-PHYSICAL-QUARANTINE'};
        const blocked=await send('POST',relocate,move);
        assert.equal(blocked.statusCode,409,blocked.body);
        assert.deepEqual(await facts(),before);
        assert.deepEqual(await claims(pending.line),heldClaims);
        const premature=await scope(appDb,tx=>tx.query<{count:number}>(
          "SELECT count(*)::int count FROM pharmacy_g16_held_relocations WHERE shop_id=$1 AND batch_id=$2",
          [shop,claimed]));
        assert.equal(premature.rows[0].count,0);
      }
      await assert.rejects(scope(appDb,async tx=>{
        const h=(await tx.query<{id:string}>(
          "INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",
          [shop,pending.invoice,owner,branchA])).rows[0].id;
        await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'2')",
          [shop,pending.invoice,pending.line,locA,owner,hash(token),h]);
      }),/PHARMACY_FEFO_BATCH_SHORTFALL|PHARMACY_G16/);
      assert.deepEqual(await facts(),before);
      await scope(appDb,async tx=>{
        await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",
          [shop,pending.invoice,pending.line,locA,owner,hash(token)]);
        await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic recalled lot order cancelled',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",
          [shop,pending.invoice,owner,branchA]);
      });
      assert.deepEqual(await claims(pending.line),[]);
      assert.deepEqual(await facts(),before);
      const finalBatch=await scope(appDb,tx=>tx.query<{held:number}>(
        "SELECT quarantined_pieces::int held FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,claimed]));
      assert.deepEqual(finalBatch.rows,[{held:3}]);
      pass('authenticated owner original recalled reserved lot: role denial, idempotent hold, no stock movement, blocked handover, exact claim release');
      if(quarantineLocation){
        const newRevision=(await scope(admin,tx=>tx.query<{rev:string}>(
          "SELECT revision::text rev FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3",
          [shop,product,locA]))).rows[0].rev;
        const relocate='/pharmacy/lots/'+claimed+'/relocate-held';
        const move={sourceLocationId:locA,destinationLocationId:quarantineLocation,sourceRevision:newRevision,
          pieces:'3',reason:'Synthetic recalled medicine physically separated after release',
          evidenceReference:'AGENT4-RECALL-PHYSICAL-QUARANTINE'};
        assert.equal((await send('POST',relocate,move,key(),cashierToken)).statusCode,403);
        const rk=key(),moved=await send('POST',relocate,move,rk);
        assert.equal(moved.statusCode,201,moved.body);
        const repeat=await send('POST',relocate,move,rk);
        assert.equal(repeat.statusCode,200,repeat.body);
        assert.equal(repeat.json().relocationId,moved.json().relocationId);
        const atQuarantine=await facts();
        assert.equal(atQuarantine.global,before.global);
        assert.equal(atQuarantine.a,before.a-3);
        const qStock=await scope(admin,tx=>tx.query<{pieces:number;rev:string}>(
          "SELECT physical_base::int pieces,revision::text rev FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3",
          [shop,product,quarantineLocation]));
        assert.equal(qStock.rows[0].pieces,3);
        const valuation=async()=>scope(admin,async tx=>(await tx.query<{pieces:string;minor:string}>(
          "SELECT on_hand_base::text pieces,known_asset_minor::text minor FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",
          [shop,product])).rows[0]);
        const beforeDispose=await valuation();
        const dispose='/pharmacy/lots/'+claimed+'/dispose';
        const disposal={pieces:'3',locationId:quarantineLocation,locationRevision:qStock.rows[0].rev,
          reason:'Witnessed synthetic recalled medicine disposal at verified quarantine location',
          evidenceReference:'AGENT4-RECALLED-LOT-WRITEOFF'};
        assert.equal((await send('POST',dispose,disposal,key(),cashierToken)).statusCode,403);
        const dk=key(),disposed=await send('POST',dispose,disposal,dk);
        assert.equal(disposed.statusCode,201,disposed.body);
        assert.equal(disposed.json().moneyReceived,false);
        const same=await send('POST',dispose,disposal,dk);
        assert.equal(same.statusCode,200,same.body);
        assert.equal(same.json().actionId,disposed.json().actionId);
        const afterDispose=await valuation(),afterFacts=await facts();
        assert.equal(afterFacts.global,atQuarantine.global-3);
        assert.equal(afterFacts.a,atQuarantine.a);
        assert.equal(BigInt(afterDispose.pieces),BigInt(beforeDispose.pieces)-3n);
        assert.ok(BigInt(afterDispose.minor)<BigInt(beforeDispose.minor));
        const cost=await scope(appDb,tx=>tx.query<{n:number;unknown:number}>(
          "SELECT count(*)::int n,count(*) FILTER(WHERE c.unknown_reason IS NOT NULL)::int unknown FROM pharmacy_lot_custody_actions a JOIN cogs_stock_events c ON c.shop_id=a.shop_id AND c.stock_movement_id=a.stock_movement_id WHERE a.shop_id=$1 AND a.batch_id=$2 AND a.kind='DISPOSE'",
          [shop,claimed]));
        assert.deepEqual(cost.rows,[{n:1,unknown:0}]);
        assert.deepEqual(await claims(pending.line),[]);
        pass('original recall -> denied reserved relocation -> release -> physical quarantine -> owner disposal: exact original COGS, idempotence, role denial');
      }
      if(process.env.AGENT4_PHARMACY_RECALL_HANDOVER_RACE_QA==='YES'){
        await grn(locA,'AGENT4-RECALL-HANDOVER-RACE',180,2);
        const reserved=await create(2);
        const lot=(await scope(appDb,tx=>tx.query<{id:string}>(
          "SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='AGENT4-RECALL-HANDOVER-RACE'",[shop]))).rows[0].id;
        const beforeRace=await facts();
        const holdBody={kind:'RECALL',locationId:locA,
          reason:'Concurrent synthetic medicine recall against original customer handover',
          evidenceReference:'AGENT4-RECALL-HANDOVER-CONCURRENT'};
        const handover=()=>scope(appDb,async tx=>{
          const h=(await tx.query<{id:string}>(
            "INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",
            [shop,reserved.invoice,owner,branchA])).rows[0].id;
          await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'2')",
            [shop,reserved.invoice,reserved.line,locA,owner,hash(token),h]);
        });
        const [holdResult,handoverResult]=await Promise.allSettled([
          send('POST','/pharmacy/lots/'+lot+'/hold',holdBody),handover()
        ]);
        assert.equal(holdResult.status,'fulfilled',JSON.stringify(holdResult));
        assert.ok([201,409].includes(holdResult.value.statusCode),holdResult.value.body);
        const recallWon=holdResult.value.statusCode===201;
        assert.equal(handoverResult.status,recallWon?'rejected':'fulfilled',
          JSON.stringify(handoverResult));
        const state=await scope(appDb,tx=>tx.query<{saleable:number;held:number;sold:number}>(
          "SELECT b.saleable_pieces::int saleable,b.quarantined_pieces::int held,(SELECT count(*)::int FROM pharmacy_batch_events e WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='SALE') sold FROM pharmacy_batches b WHERE b.shop_id=$1 AND b.id=$2",
          [shop,lot]));
        assert.deepEqual(state.rows,recallWon?[{saleable:0,held:2,sold:0}]:[{saleable:0,held:0,sold:1}]);
        const afterRace=await facts();
        assert.equal(afterRace.global,beforeRace.global-(recallWon?0:2));
        assert.equal(afterRace.a,beforeRace.a-(recallWon?0:2));
        assert.equal((await claims(reserved.line)).reduce((n,x)=>n+Number(x.reserved_base),0),recallWon?2:0);
        if(recallWon){
          await scope(appDb,async tx=>{
            await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",
              [shop,reserved.invoice,reserved.line,locA,owner,hash(token)]);
            await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic recall race cancellation',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",
              [shop,reserved.invoice,owner,branchA]);
          });
          assert.deepEqual(await claims(reserved.line),[]);
          assert.deepEqual(await facts(),afterRace);
        }
        pass('concurrent original owner RECALL versus reserved HANDOVER has one physical outcome, exact lot claims and rollback');
      }
    }
  }

  if(process.env.AGENT4_PHARMACY_HELD_CONCURRENT_QA==='YES'){
    await grn(locA,'AGENT4-OTHER-CLAIM',600,3);
    const target=await grn(locA,'AGENT4-OTHER-HOLD-TARGET',700,2);
    const targetId=(await scope(appDb,tx=>tx.query<{id:string}>("SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 AND batch_number='AGENT4-OTHER-HOLD-TARGET'",[shop,product]))).rows[0].id;
    const unrelated=await create(1);
    const matching=await scope(appDb,tx=>tx.query<{reserved_base:string}>("SELECT reserved_base::text FROM pharmacy_g16_batch_claims WHERE shop_id=$1 AND invoice_line_id=$2 AND batch_id=$3",[shop,unrelated.line,targetId]));
    assert.equal(matching.rows.length,0);
    await scope(appDb,tx=>tx.query("SELECT pharmacy_g16_hold_lot($1,$2,$3,'QUARANTINE','Synthetic safety hold with another batch reserved','OTHER-CLAIM-SAFETY-TEST',$4,$5)",[shop,targetId,locA,owner,hash(token)]));
    const held=await scope(appDb,tx=>tx.query<{saleable:number;held:number}>("SELECT saleable_pieces::int AS saleable,quarantined_pieces::int AS held FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,targetId]));
    assert.deepEqual(held.rows,[{saleable:0,held:2}]);
    assert.equal((await claims(unrelated.line)).reduce((n,c)=>n+Number(c.reserved_base),0),1);
    await scope(appDb,async tx=>{
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,unrelated.invoice,unrelated.line,locA,owner,hash(token)]);
      await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic unrelated claim released',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,unrelated.invoice,owner,branchA]);
    });
    pass('owner hold on exact unreserved lot does not invalidate other original batch reservations');
  }

  if(process.env.AGENT4_PHARMACY_UNIT_QA==='YES'){
    await grn(locA,'AGENT4-UNIT-WHOLE',570,8);
    const u=await scope(appDb,async tx=>{
      const invoice=(await tx.query<{id:string}>("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,issue_branch_id,delivery_stage,handover_method) VALUES($1,$4,$2,'POSTED',800,0,true,$3,'PENDING','PICKUP_LATER') RETURNING id",[shop,owner,branchA,++agent4InvoiceNo])).rows[0].id;
      const line=(await tx.query<{id:string}>("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code,selling_unit_id,selling_unit_code,selling_factor,base_stock_units,selling_quantity,selling_unit_price_minor,selling_price_tier,selling_unit_version) VALUES($1,$2,1,$3,2,400,800,$4,true,'PCS',$5,'STRIP',4,8,2,400,'RETAIL',1) RETURNING id",[shop,invoice,name,product,strip])).rows[0].id;
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RESERVE',NULL,NULL)",[shop,invoice,line,locA,owner,hash(token)]);
      return {invoice,line};
    });
    const uClaim=await claims(u.line);
    assert.equal(uClaim.reduce((sum,c)=>sum+Number(c.reserved_base),0),8);
    assert.ok(uClaim.every(c=>Number(c.reserved_base)%4===0));
    const deliverUnit=async(qty:number)=>scope(appDb,async tx=>{
      const h=(await tx.query<{id:string}>("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,u.invoice,owner,branchA])).rows[0].id;
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,$8)",[shop,u.invoice,u.line,locA,owner,hash(token),h,String(qty)]);
    });
    await deliverUnit(1);await deliverUnit(1);
    assert.deepEqual(await claims(u.line),[]);
    const units=await scope(appDb,tx=>tx.query<{pieces:number}>("SELECT e.pieces::int AS pieces FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,u.line]));
    assert.equal(units.rows.reduce((n,v)=>n+v.pieces,0),8);
    assert.ok(units.rows.every(v=>v.pieces%4===0));
    pass('original Strip 4-base conversion: reserve and two partial handovers never blend batch within a sealed selling unit');
    for(const [code,factor] of [['BOX',12],['CARTON',48]] as const){
      const unitId=randomUUID(),amount=factor*100;
      await scope(appDb,tx=>tx.query("INSERT INTO product_selling_units(id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($1,$2,$3,$4,$4,$5,$6)",[unitId,shop,product,code,factor,amount]));
      await grn(locA,'AGENT4-UNIT-'+code,630+factor,factor);
      const snap=await scope(appDb,async tx=>{
        const invoice=(await tx.query<{id:string}>("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,issue_branch_id,delivery_stage,handover_method) VALUES($1,$4,$2,'POSTED',$5,0,true,$3,'PENDING','PICKUP_LATER') RETURNING id",[shop,owner,branchA,++agent4InvoiceNo,amount])).rows[0].id;
        const line=(await tx.query<{id:string}>("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code,selling_unit_id,selling_unit_code,selling_factor,base_stock_units,selling_quantity,selling_unit_price_minor,selling_price_tier,selling_unit_version) VALUES($1,$2,1,$3,1,$6,$6,$4,true,'PCS',$5,$7,$8,$8,1,$6,'RETAIL',1) RETURNING id",[shop,invoice,name,product,unitId,amount,code,factor])).rows[0].id;
        await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RESERVE',NULL,NULL)",[shop,invoice,line,locA,owner,hash(token)]);
        return {invoice,line};
      });
      assert.equal((await claims(snap.line)).reduce((n,c)=>n+Number(c.reserved_base),0),factor);
      assert.ok((await claims(snap.line)).every(c=>Number(c.reserved_base)%factor===0));
      await scope(appDb,async tx=>{
        const h=(await tx.query<{id:string}>("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,snap.invoice,owner,branchA])).rows[0].id;
        await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'1')",[shop,snap.invoice,snap.line,locA,owner,hash(token),h]);
      });
      assert.deepEqual(await claims(snap.line),[]);
      const batches=await scope(appDb,tx=>tx.query<{pieces:number}>("SELECT e.pieces::int AS pieces FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,snap.line]));
      assert.deepEqual(batches.rows.map(x=>x.pieces),[factor]);
      pass('original pharmacy '+code+' ('+factor+' base) exact batch reservation and handover');
    }

  }

  if(process.env.AGENT4_PHARMACY_EXPIRY_QA==='YES'){
    await grn(locA,'AGENT4-EXPIRY-LOT',530,2);
    const authorized=await create(2,true);
    const delegated=await scope(appDb,tx=>tx.query<{reservation_expires_on:string;reservation_auto_release_by:string}>("SELECT reservation_expires_on::text,reservation_auto_release_by FROM invoices WHERE shop_id=$1 AND id=$2",[shop,authorized.invoice]));
    assert.equal(delegated.rows[0].reservation_auto_release_by,owner);
    assert.ok(delegated.rows[0].reservation_expires_on);
    await assert.rejects(scope(appDb,tx=>tx.query("SELECT g16_expire_original_authorized_order($1,$2)",[shop,authorized.invoice])),/permission denied|G16_AUTO_EXPIRY/);
    const acl=await admin.query<{direct:boolean;stock:boolean}>("SELECT has_table_privilege('ozzyl_g16_expiry_executor','pharmacy_g16_reservation_evidence','INSERT,UPDATE,DELETE') AS direct,has_function_privilege('ozzyl_g16_expiry_executor','public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)','EXECUTE') AS stock");
    assert.deepEqual(acl.rows,[{direct:false,stock:false}]);
    await scope(appDb,async tx=>{
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,authorized.invoice,authorized.line,locA,owner,hash(token)]);
      await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic owner cancellation of delegated expiry',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,authorized.invoice,owner,branchA]);
    });
    assert.deepEqual(await claims(authorized.line),[]);
    pass('original owner-authorized pharmacy expiry delegation, no worker direct mutation grant and cancellation release');
    const expired=await create(1,true);
    // Time travel only inside isolated PG18 synthetic QA. The original
    // immutability trigger is restored immediately; no production mutation.
    await admin.query("ALTER TABLE public.invoices DISABLE TRIGGER g16_original_expiry_guard");
    try{
      await admin.query("UPDATE public.invoices SET reservation_expires_on=(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date-1 WHERE shop_id=$1 AND id=$2",[shop,expired.invoice]);
    }finally{
      await admin.query("ALTER TABLE public.invoices ENABLE TRIGGER g16_original_expiry_guard");
    }
    const login='agent4_expiry_qa_'+randomUUID().replaceAll('-','').slice(0,12);
    await admin.query('CREATE ROLE '+login+' LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION');
    await admin.query('GRANT ozzyl_g16_expiry_executor TO '+login+' WITH INHERIT TRUE');
    const worker=new pg.Pool({connectionString:'postgres://'+login+'@'+target,max:2});
    try{
      await admin.query("INSERT INTO g16_expiry_worker_assignments(shop_id,login_oid,login_name,valid_until,approval_reference) SELECT $1,oid,rolname,now()+interval '1 day','Synthetic QA-only explicit delegation' FROM pg_roles WHERE rolname=$2",[shop,login]);
      const {runAuthorizedReservationExpiry}=await import('../src/branch/g16-expiry-worker.js');
      const outcome=await runAuthorizedReservationExpiry(worker,shop,2);
      assert.deepEqual(outcome,[{invoiceId:expired.invoice,result:'EXPIRED'}]);
      assert.deepEqual(await claims(expired.line),[]);
      const closed=await scope(appDb,tx=>tx.query<{status:string;reserved_pieces:number}>("SELECT i.status,l.reserved_pieces::int AS reserved_pieces FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id WHERE i.shop_id=$1 AND i.id=$2",[shop,expired.invoice]));
      assert.deepEqual(closed.rows,[{status:'VOIDED',reserved_pieces:0}]);
      assert.deepEqual(await runAuthorizedReservationExpiry(worker,shop,2),[]);
      pass('original owner-delegated expiry worker automatically voids expired medicine order through canonical RELEASE exactly once');
    }finally{
      await worker.end();
      await admin.query('DELETE FROM g16_expiry_worker_assignments WHERE shop_id=$1 AND login_name=$2',[shop,login]);
      await admin.query('REVOKE ozzyl_g16_expiry_executor FROM '+login);
      await admin.query('DROP ROLE '+login);
    }

  }

  if(process.env.AGENT4_PHARMACY_CONCURRENCY_QA==='YES'){
    await grn(locA,'AGENT4-CONCURRENT-SOURCE',520,5);
    const free=(await scope(appDb,tx=>tx.query<{free:string}>("SELECT COALESCE(sum(greatest(0,b.saleable_pieces-COALESCE((SELECT sum(c.reserved_base) FROM pharmacy_g16_batch_claims c WHERE c.shop_id=b.shop_id AND c.batch_id=b.id),0))),0)::text AS free FROM pharmacy_batches b JOIN g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.id WHERE b.shop_id=$1 AND b.product_id=$2 AND v.source_location_id=$3 AND v.location_proven AND v.transit_line_id IS NULL AND b.quarantined_pieces=0 AND NOT b.recalled AND b.expires_on>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date",[shop,product,locA]))).rows[0].free;
    const quantity=Number(free);assert.ok(quantity>0);
    const results=await Promise.allSettled([create(quantity),create(quantity)]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1,JSON.stringify(results.map(x=>x.status)));
    assert.equal(results.filter(x=>x.status==='rejected').length,1);
    const success=results.find(x=>x.status==='fulfilled') as PromiseFulfilledResult<{invoice:string;line:string}>;
    await scope(appDb,async tx=>{
      await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,success.value.invoice,success.value.line,locA,owner,hash(token)]);
      await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic concurrent reservation cleanup',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,success.value.invoice,owner,branchA]);
    });
    const foreign=await appDb.connect();
    try{
      await foreign.query('BEGIN');
      await foreign.query("SELECT set_config('app.shop_id',$1,true)",[randomUUID()]);
      const concealed=await foreign.query<{n:number}>("SELECT count(*)::int AS n FROM pharmacy_g16_reservation_evidence WHERE shop_id=$1",[shop]);
      assert.equal(concealed.rows[0].n,0);
      await foreign.query('ROLLBACK');
    }finally{foreign.release();}
    pass('two competing G16 reservations serialize with one winner; denied foreign tenant batch claim read');
  }

  if(process.env.AGENT4_PHARMACY_RETURN_QA==='YES'){
    const partial=await create(2);
    const prior=await facts();
    const returned=await scope(appDb,async tx=>{
      const id=(await tx.query<{id:string}>("INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,100,0,'Synthetic exact pharmacy unhanded partial return') RETURNING id",[shop,partial.invoice,owner])).rows[0].id;
      const items=[{invoiceLineId:partial.line,quantity:'1',unhandedQuantity:'1',receivedQuantity:'0',inspected:false,restockable:false,creditMinor:'100',returnLocationId:null}];
      const result=await tx.query<{result:{allReturned:boolean}}>("SELECT g16_apply_original_partial_return($1,$2,$3,$4,$5,1,NULL,$6::jsonb) AS result",[shop,partial.invoice,id,owner,hash(token),JSON.stringify(items)]);
      assert.equal(result.rows[0].result.allReturned,false);return id;
    });
    assert.equal((await claims(partial.line)).reduce((n,r)=>n+Number(r.reserved_base),0),1);
    assert.equal((await facts()).global,prior.global);
    const saved=await scope(appDb,tx=>tx.query("SELECT released_pieces::int AS pieces,restocked_pieces::int AS restored FROM invoice_order_partial_return_lines WHERE shop_id=$1 AND partial_return_id=$2",[shop,returned]));
    assert.deepEqual(saved.rows,[{pieces:1,restored:0}]);
    pass('canonical original partial-return releases only unhanded exact pharmacy claim without physical receipt');
  }
  if(process.env.AGENT4_PHARMACY_CLAIM_TRANSFER_QA==='YES'){
    await grn(locA,'AGENT4-CLAIM-TRANSFER-EXTRA',650,20);
    const active=await create(1);
    const selected=await scope(appDb,async tx=>(await tx.query<{id:string;pieces:number}>("SELECT b.id,b.saleable_pieces::int AS pieces FROM pharmacy_g16_batch_claims c JOIN pharmacy_batches b ON b.shop_id=c.shop_id AND b.id=c.batch_id WHERE c.shop_id=$1 AND c.invoice_line_id=$2",[shop,active.line])).rows[0]);
    assert.ok(selected.pieces>=1);
    await scope(admin,async tx=>{for(const branch of [branchA,branchB])await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branch,cashier,owner]);});
    const open=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,reason:'QA exact claimed lot transfer denial',lines:[{productId:product,requestedBase:selected.pieces}]},key(),cashierToken);
    assert.equal(open.statusCode,200,open.body);
    const path='/inventory-transfers/'+open.json().transferId;
    const detail=await send('GET',path);assert.equal(detail.statusCode,200,detail.body);
    const lineId=detail.json().lines[0].id;
    const approved=await send('POST',path+'/approve',{expectedRevision:1,lines:[{lineId,approvedBase:selected.pieces}]});
    assert.equal(approved.statusCode,200,approved.body);
    const before=await facts(),beforeClaims=await claims(active.line);
    const denied=await send('POST',path+'/dispatch',{expectedRevision:2,lines:[{lineId,dispatchBase:selected.pieces,dispatchBatchIds:[selected.id]}]});
    assert.equal(denied.statusCode,409,denied.body);
    assert.deepEqual(await facts(),before);assert.deepEqual(await claims(active.line),beforeClaims);
    pass('original whole-lot transfer cannot dispatch a claimed batch even with free stock elsewhere');
    if(process.env.AGENT4_PHARMACY_CLAIM_SUPPLIER_QA==='YES'){
      const receipt=await grn(locA,'AGENT4-CLAIMED-SUPPLIER',2,5);
      const reserved=await create(1);
      const batch=(await scope(appDb,tx=>tx.query<{batch_id:string}>(
        "SELECT batch_id FROM pharmacy_g16_batch_claims WHERE shop_id=$1 AND invoice_line_id=$2",[shop,reserved.line]))).rows;
      assert.equal(batch.length,1);
      const exact=(await scope(appDb,tx=>tx.query<{id:string}>(
        "SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='AGENT4-CLAIMED-SUPPLIER'",[shop]))).rows[0].id;
      assert.equal(batch[0].batch_id,exact);
      const payable=await send('GET','/purchases/'+receipt.order+'/payables');
      assert.equal(payable.statusCode,200,payable.body);
      const receiptLine=payable.json().payables.find((x:any)=>x.payableId===receipt.payableId).lines[0].receiptLineId;
      const returnPath='/purchase-payables/'+receipt.payableId+'/returns';
      const returning={purchaseReceiptLineId:receiptLine,returnBaseUnits:'5',reason:'Claimed original supplier lot must remain reserved'};
      const original=await facts(),reservation=await claims(reserved.line);
      const blocked=await send('POST',returnPath,returning);
      assert.equal(blocked.statusCode,409,blocked.body);
      assert.deepEqual(await facts(),original);
      assert.deepEqual(await claims(reserved.line),reservation);
      const records=await scope(appDb,tx=>tx.query<{n:number}>(
        "SELECT count(*)::int n FROM purchase_supplier_returns WHERE shop_id=$1 AND payable_id=$2",[shop,receipt.payableId]));
      assert.equal(records.rows[0].n,0);
      pass('claimed original supplier batch cannot be entirely returned while unrelated product stock is free');
      const partial={...returning,returnBaseUnits:'4',reason:'Only physically unreserved medicine may be returned'};
      const receiptKey=key(),allowed=await send('POST',returnPath,partial,receiptKey);
      assert.equal(allowed.statusCode,201,allowed.body);
      const afterReturn=await facts();
      assert.equal(afterReturn.global,original.global-4);
      assert.deepEqual(await claims(reserved.line),reservation);
      const returnedLot=await scope(appDb,tx=>tx.query<{saleable:number;held:number}>(
        "SELECT saleable_pieces::int saleable,quarantined_pieces::int held FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,exact]));
      assert.deepEqual(returnedLot.rows,[{saleable:1,held:0}]);
      const replay=await send('POST',returnPath,partial,receiptKey);
      assert.equal(replay.statusCode,200,replay.body);
      assert.equal(replay.json().returnId,allowed.json().returnId);
      assert.deepEqual(await facts(),afterReturn);
      const extra=await send('POST',returnPath,{...partial,returnBaseUnits:'1'},key());
      assert.equal(extra.statusCode,409,extra.body);
      assert.deepEqual(await facts(),afterReturn);
      await scope(appDb,async tx=>{
        const h=(await tx.query<{id:string}>(
          "INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",
          [shop,reserved.invoice,owner,branchA])).rows[0].id;
        await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'1')",
          [shop,reserved.invoice,reserved.line,locA,owner,hash(token),h]);
      });
      assert.deepEqual(await claims(reserved.line),[]);
      const afterHandover=await facts();assert.equal(afterHandover.global,afterReturn.global-1);
      const saleProof=await scope(appDb,tx=>tx.query<{qty:number}>(
        "SELECT COALESCE(SUM(e.pieces),0)::int qty FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND e.kind='SALE' AND e.batch_id=$2 AND m.invoice_line_id=$3",
        [shop,exact,reserved.line]));
      assert.deepEqual(saleProof.rows,[{qty:1}]);
      pass('unreserved supplier partial return and original reserved handover retain exact batch/COGS source without replay or oversell');
      if(process.env.AGENT4_PHARMACY_CLAIM_SUPPLIER_RACE_QA==='YES'){
        const racingReceipt=await grn(locA,'AGENT4-SUPPLIER-HANDOVER-RACE',1,5);
        const racingOrder=await create(1);
        const exactClaim=await scope(appDb,tx=>tx.query<{batch_number:string}>(
          "SELECT b.batch_number FROM pharmacy_g16_batch_claims c JOIN pharmacy_batches b ON b.shop_id=c.shop_id AND b.id=c.batch_id WHERE c.shop_id=$1 AND c.invoice_line_id=$2",
          [shop,racingOrder.line]));
        assert.deepEqual(exactClaim.rows,[{batch_number:'AGENT4-SUPPLIER-HANDOVER-RACE'}]);
        const payable=await send('GET','/purchases/'+racingReceipt.order+'/payables');
        assert.equal(payable.statusCode,200,payable.body);
        const originalLine=payable.json().payables.find((x:any)=>x.payableId===racingReceipt.payableId).lines[0].receiptLineId;
        const before=await facts();
        const handover=()=>scope(appDb,async tx=>{
          const id=(await tx.query<{id:string}>(
            "INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",
            [shop,racingOrder.invoice,owner,branchA])).rows[0].id;
          await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'1')",
            [shop,racingOrder.invoice,racingOrder.line,locA,owner,hash(token),id]);
        });
        const [returned,handed]=await Promise.allSettled([
          send('POST','/purchase-payables/'+racingReceipt.payableId+'/returns',
            {purchaseReceiptLineId:originalLine,returnBaseUnits:'4',reason:'Concurrent unreserved supplier handover evidence'}),
          handover()
        ]);
        assert.equal(returned.status,'fulfilled',JSON.stringify(returned));
        assert.equal(handed.status,'fulfilled',JSON.stringify(handed));
        assert.equal(returned.value.statusCode,201,returned.value.body);
        assert.deepEqual(await claims(racingOrder.line),[]);
        const after=await facts();assert.equal(after.global,before.global-5);
        const lot=await scope(appDb,tx=>tx.query<{saleable:number;held:number}>(
          "SELECT saleable_pieces::int saleable,quarantined_pieces::int held FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='AGENT4-SUPPLIER-HANDOVER-RACE'",[shop]));
        assert.deepEqual(lot.rows,[{saleable:0,held:0}]);
        const cogs=await scope(appDb,tx=>tx.query<{sale:number;supplier:number}>(
          "SELECT count(*) FILTER(WHERE m.kind='SALE')::int sale,count(*) FILTER(WHERE m.kind='SUPPLIER_RETURN')::int supplier FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE m.shop_id=$1 AND (m.invoice_line_id=$2 OR m.purchase_supplier_return_id=$3)",
          [shop,racingOrder.line,returned.value.json().returnId]));
        assert.deepEqual(cogs.rows,[{sale:1,supplier:1}]);
        pass('simultaneous original reserved handover and unreserved same-lot supplier return serialize with exact COGS conservation');
      }
    }
    if(process.env.AGENT4_PHARMACY_DEST_CLAIM_QA==='YES'){
      await grn(locB,'B-ACTIVE-DEST-CLAIM',2,2);
      const destOrder=await create(1,false,locB);
      const pending=await claims(destOrder.line);
      assert.deepEqual(pending.map(x=>x.batch_number),['B-ACTIVE-DEST-CLAIM']);
      await grn(locA,'A-UNCLAIMED-CROSS-BRANCH',750,3);
      const sourceId=(await scope(appDb,tx=>tx.query<{id:string}>(
        "SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND batch_number='A-UNCLAIMED-CROSS-BRANCH'",[shop]))).rows[0].id;
      const transfer=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,
        reason:'Unclaimed original medicine lot transfer against destination reservation',
        lines:[{productId:product,requestedBase:3}]},key(),cashierToken);
      assert.equal(transfer.statusCode,200,transfer.body);
      const path='/inventory-transfers/'+transfer.json().transferId;
      const detail=await send('GET',path);assert.equal(detail.statusCode,200,detail.body);
      const lineId=detail.json().lines[0].id;
      assert.equal((await send('POST',path+'/approve',{expectedRevision:1,
        lines:[{lineId,approvedBase:3}]})).statusCode,200);
      const before=await facts();
      const sent=await send('POST',path+'/dispatch',{expectedRevision:2,
        lines:[{lineId,dispatchBase:3,dispatchBatchIds:[sourceId]}]});
      assert.equal(sent.statusCode,200,sent.body);
      assert.deepEqual(await claims(destOrder.line),pending);
      const accepted=await send('POST',path+'/receipts',{expectedRevision:3,
        inspectionEvidence:'Synthetic exact intact original medicine lot receipt',
        lines:[{lineId,acceptedBase:3,acceptedBatchIds:[sourceId],quarantinedBase:0,lostBase:0,returnedBase:0}]});
      assert.equal(accepted.statusCode,200,accepted.body);
      const after=await facts();
      assert.equal(after.global,before.global);
      assert.equal(after.a,before.a-3);assert.equal(after.b,before.b+3);
      assert.deepEqual(await claims(destOrder.line),pending);
      pass('unclaimed original whole lot arrives at branch B without disturbing separate destination reserved medicine batch');
       if(process.env.AGENT4_PHARMACY_RESERVE_DISPATCH_RACE_QA==='YES'){
         const winners:string[]=[];
         for(let round=1;round<=4;round++){
           const raceProduct=randomUUID(),batchName='AGENT4-RESERVE-DISPATCH-RACE-'+round,raceName='Synthetic pharmacy dispatch race '+round;
           await scope(admin,async tx=>{
             await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,$3,100,true,true,0,0,'PCS')",[shop,raceProduct,raceName]);
             await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-QA-NOT-REGULATORY-APPROVAL',$3,now(),true,$3,now())",[shop,raceProduct,owner]);
             for(const location of [locA,locB])await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,location,raceProduct]);
           });
           await grn(locA,batchName,700+round,3,raceProduct,raceName);
           const lot=(await scope(appDb,tx=>tx.query<{id:string}>("SELECT id FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 AND batch_number=$3",[shop,raceProduct,batchName]))).rows;
           assert.equal(lot.length,1);
           const opened=await send('POST','/inventory-transfers',{sourceLocationId:locA,destinationLocationId:locB,reason:'Concurrent original reserve versus exact batch transfer',lines:[{productId:raceProduct,requestedBase:3}]},key(),cashierToken);
           assert.equal(opened.statusCode,200,opened.body);
           const path='/inventory-transfers/'+opened.json().transferId;
           const detail=await send('GET',path);assert.equal(detail.statusCode,200,detail.body);
           const lineId=detail.json().lines[0].id;
           const approved=await send('POST',path+'/approve',{expectedRevision:1,lines:[{lineId,approvedBase:3}]});
           assert.equal(approved.statusCode,200,approved.body);
           const payload={expectedRevision:2,lines:[{lineId,dispatchBase:3,dispatchBatchIds:[lot[0].id]}]},idem=key();
           let sent:PromiseSettledResult<Awaited<ReturnType<typeof send>>>;
           let reserved:PromiseSettledResult<{invoice:string;line:string}>;
           if(round===4){
             // Explicitly ordered dispatch-first control, not a simultaneous race.
             const completed=await send('POST',path+'/dispatch',payload,idem);
             sent={status:'fulfilled',value:completed};
             reserved=(await Promise.allSettled([create(3,false,locA,raceProduct,raceName)]))[0];
           }else{
             [sent,reserved]=await Promise.allSettled([send('POST',path+'/dispatch',payload,idem),create(3,false,locA,raceProduct,raceName)]);
           }
           assert.equal(sent.status,'fulfilled',JSON.stringify(sent));
           const dispatched=sent.value.statusCode===200,won=reserved.status==='fulfilled';
           assert.ok([200,409].includes(sent.value.statusCode),sent.value.body);
           assert.notEqual(dispatched,won,'same original lot cannot simultaneously dispatch and reserve');
           if(reserved.status==='rejected'){
             const denial=reserved.reason instanceof Error?reserved.reason.message:String(reserved.reason);
             assert.match(denial,/G16_ORDER_SOURCE_INSUFFICIENT|PHARMACY_G16_CLAIM_SHORTFALL/,
               'A rejected reservation must have the original expected stock/claim denial, not an unrelated SQL or auth error');
           }
           if(round===4){
             assert.equal(dispatched,true,'Committed original dispatch must deny late new reservation');
             assert.equal(won,false);
           }
           const state=()=>scope(appDb,async tx=>{
             const q=await tx.query<{source:number;global:number;claims:number;transit_line_id:string|null}>("SELECT s.physical_base::int source,p.stock_on_hand::int global, COALESCE((SELECT SUM(c.reserved_base) FROM pharmacy_g16_batch_claims c WHERE c.shop_id=b.shop_id AND c.batch_id=b.id),0)::int claims,v.transit_line_id FROM pharmacy_batches b JOIN catalog_products p ON p.shop_id=b.shop_id AND p.id=b.product_id JOIN location_stock s ON s.shop_id=b.shop_id AND s.product_id=b.product_id AND s.location_id=$3 JOIN g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.id WHERE b.shop_id=$1 AND b.id=$2",[shop,lot[0].id,locA]);
             assert.equal(q.rows.length,1);return q.rows[0];
           });
           const before=await state();assert.equal(before.global,3);
           if(won){
             const order=reserved.value;
             assert.deepEqual(await claims(order.line),[{batch_number:batchName,reserved_base:'3'}]);
             assert.equal(before.source,3);assert.equal(before.claims,3);assert.equal(before.transit_line_id,null);
             await scope(appDb,async tx=>{
               await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,order.invoice,order.line,locA,owner,hash(token)]);
               await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='QA race cleanup',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,order.invoice,owner,branchA]);
             });
             assert.deepEqual(await claims(order.line),[]);
             const retry=await send('POST',path+'/dispatch',payload,key());assert.equal(retry.statusCode,200,retry.body);
             winners.push('reservation');
           }else{
             assert.equal(before.source,0);assert.equal(before.claims,0);assert.equal(before.transit_line_id,lineId);
             const replay=await send('POST',path+'/dispatch',payload,idem);assert.equal(replay.statusCode,200,replay.body);
             winners.push('dispatch');
           }
           const final=await state();
           assert.equal(final.source,0);assert.equal(final.global,3);assert.equal(final.claims,0);assert.equal(final.transit_line_id,lineId);
           const cogs=await scope(appDb,tx=>tx.query<{n:number}>("SELECT count(*)::int n FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE m.shop_id=$1 AND m.product_id=$2 AND m.kind='SALE'",[shop,raceProduct]));
           assert.deepEqual(cogs.rows,[{n:0}],'transfer never fabricates SALE COGS');
         }
         pass('new reservation vs exact lot dispatch: 3 genuine concurrent PG18 races plus 1 explicitly ordered dispatch-first control, no double posting; outcomes '+winners.join(','));
       }
    }
  }

}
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
    // Source-only grant still permits ordinary transfer detail; the earlier
    // fixture wrongly expected 403 while branchA was still granted.
    const sourceSide=await send('GET',path,undefined,key(),cashierToken);
    assert.equal(sourceSide.statusCode,200,sourceSide.body);
    await scope(admin,tx=>tx.query("UPDATE branch_memberships SET active=false WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchA,cashier]));
    const denied=await send('GET',path,undefined,key(),cashierToken);
    assert.equal(denied.statusCode,403,denied.body);
    await scope(admin,tx=>tx.query("UPDATE branch_memberships SET active=true WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchA,cashier]));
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
 if(process.env.AGENT4_PHARMACY_REAL_BROWSER_QA==='YES'){
    await grn(locA,'AGENT4-REAL-BROWSER-LOT',25,5);
    const {runOriginalPharmacyBrowserQa}=await import('./agent4-pharmacy-real-browser-pg18-qa.js');
    await runOriginalPharmacyBrowserQa({app:app!,pool:appDb,shop,product,locA,token});
    pass('real React Chromium + authenticated Fastify/PG18 original pharmacy reserve, UI handover, inspected return and COGS');
  }
  console.log('PHARMACY_LOCATION_SUMMARY '+passed+'/'+passed+' PASS');
}finally{if(app)await app.close();await admin.end();await appDb.end();const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
