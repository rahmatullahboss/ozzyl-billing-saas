/** Real original HTTP writes on the existing isolated combined candidate PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,branch,location,product,settlementBranch]=Array.from({length:6},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.pack);
 if(process.env.A00_FINAL_COMBINED_QA==='YES')assert.equal((await db.query("SELECT to_regprocedure('public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)') IS NOT NULL AS installed")).rows[0].installed,true,'combined installed original writer required');
 else await db.query(await readFile(new URL('../sql/candidates/g16_original_supplier_cash_settlement_UNNUMBERED.sql',import.meta.url),'utf8'));
 const noncashCandidate=process.env.AGENT_C_SUPPLIER_NONCASH_QA==='YES';
  if(noncashCandidate&&!(await db.query("SELECT to_regprocedure('public.g16_supplier_noncash_branch_guard()') IS NOT NULL AS ready")).rows[0].ready)await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_supplier_noncash_branch_UNNUMBERED.sql',import.meta.url),'utf8'));
  const returnWac=process.env.AGENT_C_SUPPLIER_RETURN_WAC_QA==='YES';
  if(returnWac){
    if(process.env.A00_FINAL_COMBINED_QA==='YES'){
      const actual=(await db.query("SELECT prosrc FROM pg_proc WHERE oid='public.cogs_record_stock_movement()'::regprocedure")).rows[0].prosrc;
      const file=process.env.AGENT_C_REFUND_COST_PREINSTALLED==='YES'?'agent_c_g16_immediate_refund_cost_UNNUMBERED.sql':'agent_c_g16_supplier_return_wac_UNNUMBERED.sql';
      const sql=await readFile(new URL('../sql/candidates/'+file,import.meta.url),'utf8');
      const successors=await Promise.all(['agent_c_g16_original_transfer_loss_wac_UNNUMBERED.sql','agent_c_g16_pharmacy_whole_lot_loss_wac_UNNUMBERED.sql','agent_c_g16_pharmacy_located_disposal_wac_UNNUMBERED.sql','agent_a_immediate_nonstock_salvage_UNNUMBERED.sql','agent_c_g16_pharmacy_supplier_return_salvage_wac_UNNUMBERED.sql','agent_c_g16_pharmacy_damaged_supplier_return_UNNUMBERED.sql','agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql'].map(x=>readFile(new URL('../sql/candidates/'+x,import.meta.url),'utf8')));
       const relocate=await readFile(new URL('../sql/candidates/a00_pharmacy_relocated_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8');
       const transforms=[...relocate.matchAll(/needle text:=\$needle\$([^\n]+)\$needle\$;\n replacement text:=\$replacement\$([^\n]+)\$replacement\$;/g)];
       assert.equal(transforms.length,3);
       const exactBody=(s:string)=>s.split('CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()')[1].split(String.fromCharCode(36,36))[1];
       const damaged=exactBody(successors[5]);
       assert.equal(damaged.split(transforms[2][1]).length,3);
       const latest=damaged.replaceAll(transforms[2][1],transforms[2][2]);
       assert.ok(actual===sql.split(String.fromCharCode(36,36))[1]||successors.some(s=>actual===exactBody(s))||actual===latest,'combined exact original cost writer required');
    }else if(process.env.AGENT_C_REFUND_COST_PREINSTALLED==='YES'){
      const proof=await db.query("SELECT position('NEW.kind=''REFUND'' AND current_user' in pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure))>0 AS ready");
      assert.equal(proof.rows[0].ready,true,'refund cost successor required');
    }else await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_supplier_return_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
  }
  // Explicit synthetic initial stock provenance; not a claim of production opening certification.
 const tx=await db.connect();
 try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Order QA','synthetic',now())",[owner,owner+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Order QA',$3,now()+interval '30 days')",[shop,'orderqa-'+shop.slice(0,13),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3),($1,$4,'CASH','Cash settlement branch',$3)",[shop,branch,owner,settlementBranch]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
  await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
  await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID())=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.232.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 if(returnWac)ok(await send('/retail/cogs/opening-evidence',{productId:product,physicalBaseUnits:'10',approvedAssetMinor:'700',affirmative:true,evidenceReference:'Synthetic verified opening for return WAC'}));
 const supplier=ok(await send('/suppliers',{name:'Return QA Supplier'})).supplier;
 const draft=ok(await send('/purchases',{supplierId:supplier.id,reference:'QA return',lines:[{productId:product,packageLabel:'Box',packQuantity:'5',contentQuantity:'2',unitCostMinor:100}]}));
 const po=draft.orderId;
 ok(await send('/purchases/'+po+'/confirm',{}));
 const poDetail=ok(await send('/purchases/'+po)).order;
 const grn=ok(await send('/purchases/'+po+'/receipts',{destinationLocationId:location,lines:[{purchaseOrderLineId:poDetail.lines[0].purchaseOrderLineId,receivePacks:'5'}]}));
 const ap=grn.payableId;
 const payables=ok(await send('/purchases/'+po+'/payables')).payables;
 const receiptLine=payables.find((p:any)=>p.payableId===ap).lines[0].receiptLineId;
 const path='/purchase-payables/'+ap+'/returns', paymentPath='/purchase-payables/'+ap+'/payments';
 const originalReturn={purchaseReceiptLineId:receiptLine,returnBaseUnits:'2',reason:'Synthetic original return'};
 const a=ok(await send(path,originalReturn));assert.equal(a.apOffsetMinor,'100');
 const shift=ok(await send('/cash-shifts/open',{openingFloatMinor:'250',branchId:settlementBranch})).shiftId;
 const physicalCash={shiftId:shift,confirmed:true};
 const available=ok(await send('/purchases/'+po+'/payables'));
 assert.equal(available.cashSettlementEnabled,true);assert.ok(available.cashShifts.some((s:any)=>s.id===shift&&s.branchId===settlementBranch));
 const unacceptable=await send(paymentPath,{amountMinor:300,method:'CASH',reference:'Insufficient drawer',physicalCash});
 assert.equal(unacceptable.statusCode,409,unacceptable.body);
 assert.equal((await db.query("SELECT count(*)::int n FROM purchase_supplier_payments WHERE shop_id=$1 AND payable_id=$2",[shop,ap])).rows[0].n,0,'AP source rolls back when drawer cannot pay');
 assert.equal((await send(paymentPath,{amountMinor:100,method:'MANUAL_BANK',reference:'Not a cash event',physicalCash})).statusCode,422);
 const wrongShift=await send(paymentPath,{amountMinor:100,method:'CASH',physicalCash:{shiftId:randomUUID(),confirmed:true}});
 assert.equal(wrongShift.statusCode,409,wrongShift.body);
 const manualBody={amountMinor:100,method:'MANUAL_BANK',reference:'Manual bank evidence only',...(noncashCandidate?{settlementBranchId:settlementBranch}:{})};
 const manualKey=randomUUID();
 if(noncashCandidate){
   assert.equal(available.noncashBranchEnabled,true);assert.ok(available.noncashBranches.some((b:any)=>b.id===settlementBranch));
   assert.equal((await send(paymentPath,{...manualBody,settlementBranchId:randomUUID()})).statusCode,403);
   assert.equal((await send(paymentPath,{...manualBody,method:'CASH'})).statusCode,422);
 }
 const manual=ok(await send(paymentPath,manualBody,manualKey));
 assert.equal(manual.drawerPosted,noncashCandidate?false:undefined);assert.equal(manual.recordedOnly,true);
 if(noncashCandidate){
   assert.equal(manual.settlementBranchId,settlementBranch);assert.equal(manual.bankPosted,false);
   assert.equal(ok(await send(paymentPath,manualBody,manualKey)).paymentId,manual.paymentId);
 }
 const actual={amountMinor:200,method:'CASH',reference:'Cash paid in person',physicalCash};
 const key=randomUUID(),pair=await Promise.all([send(paymentPath,actual,key),send(paymentPath,actual,key)]);
 assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
 const paid=ok(pair[0]);assert.equal(paid.cashSettlement.eventId,ok(pair[1]).cashSettlement.eventId);
 assert.equal(paid.remainingDueMinor,'100');assert.equal(paid.cashSettlement.branchId,settlementBranch);
 assert.equal(paid.cashSettlement.actorUserId,owner);assert.equal(paid.cashSettlement.cashierUserId,owner);
 assert.equal(paid.cashSettlement.amountMinor,'200');assert.equal(paid.bankPosted,false);assert.equal(paid.drawerPosted,true);
 const shiftInfo=ok(await send('/cash-shifts/'+shift));assert.equal(shiftInfo.shift.expectedCashMinor,'50');
 console.log('PASS supplier payable actual cash and concurrent replay, manual bank remains unverified, insufficient and wrong shift rollback');
 // Original receipt return credit 200: first offsets AP 100; remaining 100 becomes refund claim.
 const ret=ok(await send(path,{...originalReturn,returnBaseUnits:'4'}));
 assert.equal(ret.apOffsetMinor,'100');assert.equal(ret.refundReceivableMinor,'100');
 const refundPath='/supplier-refund-receivables/'+ret.refundReceivableId+'/receipts';
 const refund={amountMinor:'60',method:'CASH',reference:'Cash returned in person',receivedAt:new Date().toISOString(),physicalCash};
 const rk=randomUUID(),refundPair=await Promise.all([send(refundPath,refund,rk),send(refundPath,refund,rk)]);
 assert.deepEqual(refundPair.map(x=>x.statusCode).sort(),[200,201],refundPair.map(x=>x.body).join('\n'));
 const received=ok(refundPair[0]);assert.equal(received.cashSettlement.eventId,ok(refundPair[1]).cashSettlement.eventId);
 assert.equal(received.remainingRefundDueMinor,'40');assert.equal(received.cashSettlement.amountMinor,'60');
 assert.equal(received.cashSettlement.branchId,settlementBranch);assert.equal(received.drawerPosted,true);
 assert.equal(ok(await send('/cash-shifts/'+shift)).shift.expectedCashMinor,'110');
 const receiptProof=(await db.query(`SELECT d.event_kind,d.amount_minor::text minor,d.supplier_payment_id,d.supplier_refund_receipt_id,d.branch_id,d.actor_user_id,d.cashier_user_id FROM cash_drawer_events d WHERE d.shop_id=$1 AND d.shift_id=$2 ORDER BY d.recorded_at,d.id`,[shop,shift])).rows;
 assert.deepEqual(receiptProof,[{event_kind:'CASH_PAID_OUT',minor:'200',supplier_payment_id:paid.paymentId,supplier_refund_receipt_id:null,branch_id:settlementBranch,actor_user_id:owner,cashier_user_id:owner},{event_kind:'CASH_TOPUP',minor:'60',supplier_payment_id:null,supplier_refund_receipt_id:received.refundReceiptId,branch_id:settlementBranch,actor_user_id:owner,cashier_user_id:owner}]);
 const originalHistory=ok(await send('/purchases/'+po+'/payables')).payables.find((x:any)=>x.payableId===ap).settlementHistory;
 assert.equal(originalHistory.length,3);
 assert.equal(originalHistory.find((x:any)=>x.sourceId===manual.paymentId).drawerEventId,null);
 assert.equal(originalHistory.find((x:any)=>x.sourceId===paid.paymentId).drawerEventId,paid.cashSettlement.eventId);
 assert.equal(originalHistory.find((x:any)=>x.sourceId===received.refundReceiptId).drawerEventId,received.cashSettlement.eventId);
 const reporting=ok(await send('/reports/branch-summary?branchId='+settlementBranch+'&from='+today+'&to='+today)).financePeriod;
 assert.equal(reporting.supplierCashEvidenceAvailable,true);
 assert.deepEqual(reporting.events.find((x:any)=>x.kind==='SUPPLIER_CASH_PAID').branch,{count:'1',minor:'200'});
 assert.deepEqual(reporting.events.find((x:any)=>x.kind==='SUPPLIER_CASH_RECEIVED').branch,{count:'1',minor:'60'});
 const shiftEvents=ok(await send('/cash-shifts/'+shift)).events;
 assert.ok(shiftEvents.some((x:any)=>x.supplierPaymentId===paid.paymentId));
 assert.ok(shiftEvents.some((x:any)=>x.supplierRefundReceiptId===received.refundReceiptId));
 console.log('PASS cash supplier refund receipt original linkage, no duplicate AP credit or drawer evidence; original receipt and branch report parity');
 const finalRefund={...refund,amountMinor:'40',reference:'Remaining supplier cash',receivedAt:new Date().toISOString()};
 const [close,finish]=await Promise.all([send('/cash-shifts/'+shift+'/close',{countedCashMinor:'150',closingNote:'Concurrent supplier receipt close'}),send(refundPath,finalRefund)]);
 const closed=ok(close);
 assert.ok([201,409].includes(finish.statusCode),finish.body);
 assert.equal(closed.expectedCashMinor,finish.statusCode===201?'150':'110');
 const savedCount=(await db.query("SELECT count(*)::int n FROM purchase_supplier_refund_receipts WHERE shop_id=$1 AND receivable_id=$2",[shop,ret.refundReceivableId])).rows[0].n;
 assert.equal(savedCount,finish.statusCode===201?2:1);
 if(finish.statusCode===409){
   const next=ok(await send('/cash-shifts/open',{openingFloatMinor:'110',branchId:settlementBranch})).shiftId;
   const done=ok(await send(refundPath,{...finalRefund,physicalCash:{shiftId:next,confirmed:true}}));
   assert.equal(done.remainingRefundDueMinor,'0');assert.equal(ok(await send('/cash-shifts/'+next)).shift.expectedCashMinor,'150');
 }
 console.log('PASS concurrent supplier receipt/shift close serializes, no stranded supplier receipt');
 const client=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{const c=await client.connect();try{
 await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await assert.rejects(c.query("SELECT public.g16_confirm_original_supplier_cash($1,$2,$3,$4,$5,NULL)",[shop,owner,createHash('sha256').update(token).digest('hex'),shift,paid.paymentId]),/G16_SUPPLIER_CASH_SOURCE_UNPROVEN/);
 await c.query('ROLLBACK');
 await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await assert.rejects(c.query("INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,reason,branch_id,supplier_payment_id) VALUES($1,$2,$3,$3,'CASH_PAID_OUT',200,'Synthetic forgery',$4,$5)",[shop,shift,owner,settlementBranch,paid.paymentId]));
 await c.query('ROLLBACK');
 }finally{c.release();}}finally{await client.end();}
 console.log('PASS direct replay and forged source rejected');
 if(noncashCandidate){
   const more=ok(await send(path,{...originalReturn,returnBaseUnits:'2'}));
   assert.equal(more.refundReceivableMinor,'100');
   const mp='/supplier-refund-receivables/'+more.refundReceivableId+'/receipts';
   const body={amountMinor:'100',method:'MANUAL_MOBILE',reference:'Recorded mobile supplier refund',receivedAt:new Date().toISOString(),settlementBranchId:branch};
   const key=randomUUID(),pair=await Promise.all([send(mp,body,key),send(mp,body,key)]);
   assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
   const mobile=ok(pair[0]);assert.equal(mobile.settlementBranchId,branch);assert.equal(mobile.bankPosted,false);assert.equal(mobile.drawerPosted,false);assert.equal(mobile.remainingRefundDueMinor,'0');
   const history=ok(await send('/purchases/'+po+'/payables')).payables.find((x:any)=>x.payableId===ap).settlementHistory;
   assert.equal(history.find((x:any)=>x.sourceId===manual.paymentId).branchId,settlementBranch);
   assert.equal(history.find((x:any)=>x.sourceId===mobile.refundReceiptId).branchId,branch);
   const report=(b:string)=>send('/reports/branch-summary?branchId='+b+'&from='+today+'&to='+today);
   const a=ok(await report(branch)).financePeriod,b=ok(await report(settlementBranch)).financePeriod;
   assert.equal(a.supplierNoncashBranchAvailable,true);
   assert.deepEqual(b.events.find((x:any)=>x.kind==='SUPPLIER_BANK_PAID_RECORDED').branch,{count:'1',minor:'100'});
   assert.deepEqual(a.events.find((x:any)=>x.kind==='SUPPLIER_BANK_PAID_RECORDED').branch,{count:'0',minor:'0'});
   assert.deepEqual(a.events.find((x:any)=>x.kind==='SUPPLIER_MOBILE_REFUND_RECORDED').branch,{count:'1',minor:'100'});
   assert.deepEqual(b.events.find((x:any)=>x.kind==='SUPPLIER_MOBILE_REFUND_RECORDED').branch,{count:'0',minor:'0'});
   const c=new pg.Client({connectionString:process.env.DATABASE_URL});await c.connect();
   try{await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await assert.rejects(c.query("INSERT INTO purchase_supplier_payments(shop_id,payable_id,recorded_by,amount_minor,method,settlement_branch_id) VALUES($1,$2,$3,1,'MANUAL_BANK',$4)",[shop,ap,owner,branch]));
     await c.query('ROLLBACK');
     await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await assert.rejects(c.query("UPDATE purchase_supplier_payments SET settlement_branch_id=$3 WHERE shop_id=$1 AND id=$2",[shop,manual.paymentId,branch]));
     await c.query('ROLLBACK');
   }finally{await c.end();}
   console.log('PASS noncash supplier original posting, exact branch report and receipt replay, no drawer or provider claim, forged and mutable source denied');
 }
 if(returnWac){
   const report=ok(await send('/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today)).financePeriod.supplierReturnCost;
   const n=noncashCandidate?8:6,g=noncashCandidate?3:2;
   assert.deepEqual(report.branch,{total:String(g),known:String(g),unknown:'0',creditMinor:String(n*50),verifiedCreditMinor:String(n*50),verifiedCarryingCostMinor:String(n*60),exactCarryingCostMinor:String(n*60),verifiedVarianceMinor:String(-n*10),exactVarianceMinor:String(-n*10)});
   assert.deepEqual(report.shop,report.branch);assert.equal(report.unattributed.total,'0');assert.equal(report.cashIncluded,false);
   const v=(await db.query("SELECT on_hand_base::text physical,known_asset_minor::text asset,unknown_base::text unknown FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0];
   assert.deepEqual(v,{physical:String(20-n),asset:String(1200-n*60),unknown:'0'});
   const facts=(await db.query("SELECT r.credit_minor::text credit,c.cost_minor::text cost,c.unknown_reason FROM purchase_supplier_returns r JOIN stock_movements m ON m.shop_id=r.shop_id AND m.purchase_supplier_return_id=r.id JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE r.shop_id=$1 ORDER BY c.valuation_version",[shop])).rows;
   assert.deepEqual(facts,noncashCandidate?[{credit:'100',cost:'120',unknown_reason:null},{credit:'200',cost:'240',unknown_reason:null},{credit:'100',cost:'120',unknown_reason:null}]:[{credit:'100',cost:'120',unknown_reason:null},{credit:'200',cost:'240',unknown_reason:null}]);
   console.log('PASS physical supplier returns consume original WAC separately from GRN credit, AP, receivable and cash; exact signed variance');
   if(process.env.A00_SUPPLIER_IMPORTED_PO_PROVENANCE_QA==='YES'){
    // A true committed original supplier RETURN carries both approved opening
    // and original RECEIPT cost layers. Corrupt only the historical PO factor
    // inside a disposable PostgreSQL 18 transaction; the same original report
    // must immediately stop reporting the inherited cost as VERIFIED.
    const source=(await db.query(`SELECT c.source_evidence AS evidence
       FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id
          AND m.id=c.stock_movement_id AND m.kind='SUPPLIER_RETURN'
       WHERE c.shop_id=$1 ORDER BY c.valuation_version`,[shop])).rows;
    assert.ok(source.length>=2);
    assert.ok(source.some(row=>row.evidence.some((e:any)=>e.kind==='VERIFIED_RECEIPT')),
      'Original supplier return must use a real GRN cost source, not a synthetic WAC-only proof');
    const {g16SupplierReturnFinanceTx}=await import('../src/branch/g16-supplier-return-finance.js');
    const c=await db.connect();
    try{
     await c.query('BEGIN');
     await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     const originalLedger=async()=>{
      const result:Record<string,{rows:number;digest:string}>={};
      for(const table of [
       'purchase_order_lines','purchase_receipt_lines','purchase_payables',
       'purchase_supplier_returns','purchase_supplier_return_allocations',
       'purchase_supplier_payments','purchase_supplier_refund_receipts',
       'refund_records','invoices','invoice_payments','catalog_products',
       'stock_movements','location_stock','location_stock_events',
       'cogs_stock_events','cogs_product_valuations','cash_drawer_events',
       'idempotency_keys','audit_events'
      ]){
       const r=await c.query(`SELECT count(*)::int AS rows,
        md5(coalesce(string_agg(md5(to_jsonb(t)::text),'|' ORDER BY md5(to_jsonb(t)::text)),'')) AS digest
        FROM public.${table} t WHERE t.shop_id=$1`,[shop]);
       result[table]=r.rows[0];
      }
      return result;
     };
     const beforeLedger=await originalLedger();
     const prior=await g16SupplierReturnFinanceTx(c,shop,branch,today,today);
     assert.equal(prior.shop.known,String(g));
     // This pair of fields must be updated together to preserve original
     // SQL CHECK(ordered_base_units=base_units_per_pack*pack_quantity).
     const plan=async()=>g16SupplierReturnFinanceTx(c,shop,branch,today,today);
     const deniedCost=async(reason:string)=>{
      const malformed=await plan();
      assert.equal(malformed.shop.known,'0',reason+': original cost must be UNKNOWN');
      assert.equal(malformed.shop.unknown,String(g));
      assert.equal(malformed.shop.exactCarryingCostMinor,null);
      assert.equal(malformed.shop.creditMinor,String(n*50),
       'Historical source drift cannot delete original supplier payable credit');
     };
     await c.query('SAVEPOINT original_grn_quantity');
     const altered=await c.query(`UPDATE purchase_order_lines
        SET base_units_per_pack=base_units_per_pack+1,
            ordered_base_units=(base_units_per_pack+1)*pack_quantity
        WHERE shop_id=$1 AND purchase_order_id=$2 AND product_id=$3
        RETURNING id`,[shop,po,product]);
     assert.equal(altered.rowCount,1);
     await deniedCost('Mismatched original GRN pack factor and physical quantity');
     await c.query('ROLLBACK TO SAVEPOINT original_grn_quantity');
     assert.deepEqual(await originalLedger(),beforeLedger,
      'Rejected quantity provenance must not alter original money/stock/COGS/audit row content');
     assert.equal((await plan()).shop.known,String(g));
     await c.query('SAVEPOINT original_grn_acquisition_cost');
     const alteredCost=await c.query(`UPDATE purchase_order_lines
        SET unit_cost_minor=unit_cost_minor+1,
            line_total_minor=ROUND((unit_cost_minor+1)*pack_quantity)
        WHERE shop_id=$1 AND purchase_order_id=$2 AND product_id=$3
        RETURNING id`,[shop,po,product]);
     assert.equal(alteredCost.rowCount,1);
     await deniedCost('Mismatched original GRN acquisition cost and PO contract');
     await c.query('ROLLBACK TO SAVEPOINT original_grn_acquisition_cost');
     assert.deepEqual(await originalLedger(),beforeLedger,
      'Rejected acquisition cost provenance must not alter original finance/stock rows');
     assert.equal((await plan()).shop.known,String(g),
      'Restored source must reinstate verified original WAC report');
      if(process.env.A00_SUPPLIER_COGS_SIDECAR_QA==='YES'){
       await c.query('SAVEPOINT imported_malformed_purchase_sidecar');
       await c.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
       const imported=await c.query(`UPDATE cogs_stock_events
         SET physical_base=physical_base+1
         WHERE shop_id=$1 AND source_purchase_receipt_line_id=$2 AND kind='PURCHASE'
         RETURNING id`,[shop,receiptLine]);
       assert.equal(imported.rowCount,1);
       await deniedCost('Malformed imported original PURCHASE COGS sidecar');
       await c.query('ROLLBACK TO SAVEPOINT imported_malformed_purchase_sidecar');
       assert.deepEqual(await originalLedger(),beforeLedger,
        'Malformed imported COGS sidecar rollback changed original Finance/Stock/Audit');
       assert.equal((await plan()).shop.known,String(g));
       await c.query('SAVEPOINT imported_purchase_cost_class');
        await c.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
        const invalidReason=await c.query(`UPDATE cogs_stock_events
          SET unknown_reason='MISSING_RECEIPT_PROVENANCE'
          WHERE shop_id=$1 AND source_purchase_receipt_line_id=$2 AND kind='PURCHASE'
          RETURNING id`,[shop,receiptLine]);
        assert.equal(invalidReason.rowCount,1);
        await deniedCost('Misclassified imported original PURCHASE COGS sidecar');
        await c.query('ROLLBACK TO SAVEPOINT imported_purchase_cost_class');
        assert.deepEqual(await originalLedger(),beforeLedger,
         'Misclassified imported PURCHASE rollback changed original Finance/Stock/Audit');
        assert.equal((await plan()).shop.known,String(g));
        await c.query('SAVEPOINT imported_purchase_asset_mismatch');
        await c.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
        const assetDrift=await c.query(`UPDATE cogs_stock_events
          SET asset_after=asset_after+1
          WHERE shop_id=$1 AND source_purchase_receipt_line_id=$2 AND kind='PURCHASE'
          RETURNING id`,[shop,receiptLine]);
        assert.equal(assetDrift.rowCount,1);
        await deniedCost('Imported PURCHASE original GRN asset increment mismatch');
        await c.query('ROLLBACK TO SAVEPOINT imported_purchase_asset_mismatch');
        assert.deepEqual(await originalLedger(),beforeLedger,
         'Original acquisition asset mismatch rollback changed Finance/Stock/Audit');
        assert.equal((await plan()).shop.known,String(g));
        console.log('A00_ORIGINAL_SUPPLIER_IMPORTED_PURCHASE_ASSET_DELTA_UNKNOWN_PASS');
        console.log('A00_ORIGINAL_SUPPLIER_IMPORTED_PURCHASE_COST_CLASS_UNKNOWN_PASS');
        console.log('A00_ORIGINAL_SUPPLIER_FINANCE_IMPORTED_COGS_SIDECAR_UNKNOWN_PASS');
      }
    }finally{
     await c.query('ROLLBACK');
     c.release();
    }
    const preserved=(await db.query(`SELECT pol.base_units_per_pack::text AS factor
       FROM purchase_order_lines pol WHERE pol.shop_id=$1 AND pol.purchase_order_id=$2 AND pol.product_id=$3`,
       [shop,po,product])).rows[0]?.factor;
    assert.equal(preserved,'2');
    console.log('A00_SUPPLIER_RETURN_CORRUPT_ORIGINAL_PO_FINANCE_UNKNOWN_PASS');
   }
 }else{
   const report=ok(await send('/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today)).financePeriod.supplierReturnCost;
   assert.equal(report.branch.unknown,noncashCandidate?'3':'2');assert.equal(report.branch.exactCarryingCostMinor,null);
   assert.equal(report.branch.exactVarianceMinor,null);assert.equal(report.branch.verifiedCarryingCostMinor,'0');
   console.log('PASS missing opening carrying cost remains unknown, supplier credit remains recorded');
 }
 const groups=4+(noncashCandidate?1:0)+(returnWac?1:0);
 console.log('AGENT_C_SUPPLIER_SETTLEMENT_HTTP '+groups+'/'+groups+' PASS');
}finally{if(app)await app.close();await db.end();}
