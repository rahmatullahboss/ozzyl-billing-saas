/** Agent C real HTTP event-date reconciliation on an already staged disposable A00 PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,cashier,branch,otherBranch,location,product,legacyId,foreignShop,foreignOwner]=Array.from({length:10},()=>randomUUID());
const token=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.g16_cash_shift_handover_receipts') handover")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.handover);
 const immediateAllocation=process.env.AGENT_C_IMMEDIATE_ALLOCATION_QA==='YES';
 if(immediateAllocation&&!(await db.query("SELECT to_regprocedure('public.g16_allocate_original_immediate_refund_payment(uuid,uuid,uuid,uuid,text)') IS NOT NULL AS ready")).rows[0].ready)await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_immediate_refund_allocation_UNNUMBERED.sql',import.meta.url),'utf8'));
 const disposalWac=process.env.AGENT_C_DISPOSAL_WAC_QA==='YES';
 if(disposalWac){
  if(process.env.A00_FINAL_COMBINED_QA==='YES')assert.ok((await db.query("SELECT has_column_privilege('ozzyl_app','public.g16_pcs_quarantine_events','stock_movement_id','SELECT') AS ready")).rows[0].ready,'combined WAC candidate required');
  else await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_pcs_disposal_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
 }
 const refundCost=process.env.AGENT_C_IMMEDIATE_REFUND_COST_QA==='YES';
 const transferLossWac=process.env.AGENT_C_TRANSFER_LOSS_WAC_QA==='YES';
 if(refundCost){
  assert.ok(disposalWac&&immediateAllocation);
  if(process.env.A00_FINAL_COMBINED_QA==='YES'){
   const actual=(await db.query("SELECT prosrc FROM pg_proc WHERE oid='public.cogs_record_stock_movement()'::regprocedure")).rows[0].prosrc;
   const base=await readFile(new URL('../sql/candidates/agent_c_g16_immediate_refund_cost_UNNUMBERED.sql',import.meta.url),'utf8');
   const successor=await readFile(new URL('../sql/candidates/agent_c_g16_original_transfer_loss_wac_UNNUMBERED.sql',import.meta.url),'utf8');
   const pharmacy=await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_whole_lot_loss_wac_UNNUMBERED.sql',import.meta.url),'utf8');

   const salvage=await readFile(new URL('../sql/candidates/agent_a_immediate_nonstock_salvage_UNNUMBERED.sql',import.meta.url),'utf8');
   const disposal=await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_located_disposal_wac_UNNUMBERED.sql',import.meta.url),'utf8');
   const joint=await readFile(new URL('../sql/candidates/agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql',import.meta.url),'utf8');
   const costBody=(sql:string)=>sql.split('CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()')[1].split(String.fromCharCode(36,36))[1];
   const pharmacySupplier=await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_supplier_return_salvage_wac_UNNUMBERED.sql',import.meta.url),'utf8');
   const damagedSupplier=await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_damaged_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8');
   const relocated=await readFile(new URL('../sql/candidates/a00_pharmacy_relocated_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8');
   const sourceSubstitutions=[...relocated.matchAll(/needle text:=\$needle\$([^\n]+)\$needle\$;\n replacement text:=\$replacement\$([^\n]+)\$replacement\$;/g)];
   assert.equal(sourceSubstitutions.length,3);
   const [,fromCost,toCost]=sourceSubstitutions[2];
   assert.equal(costBody(damagedSupplier).split(fromCost).length,3,'source cost substitution must match twice');
   const latestBody=costBody(damagedSupplier).replaceAll(fromCost,toCost);
   assert.ok([base,successor,pharmacy,disposal,salvage,pharmacySupplier,joint,damagedSupplier].some(sql=>actual===costBody(sql))||actual===latestBody,'expected exact ordered cost writer including #105');
  }else{
   await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_supplier_return_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
   await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_immediate_refund_cost_UNNUMBERED.sql',import.meta.url),'utf8'));
  }
 }
 if(transferLossWac){
  assert.ok(refundCost);
  if(process.env.A00_FINAL_COMBINED_QA==='YES'){
   const file=process.env.AGENT_C_PHARMACY_DAMAGED_SUPPLIER_QA==='YES'?'agent_c_g16_pharmacy_damaged_supplier_return_UNNUMBERED.sql':process.env.AGENT_C_PHARMACY_SUPPLIER_RETURN_PREINSTALLED==='YES'?'agent_c_g16_pharmacy_supplier_return_salvage_wac_UNNUMBERED.sql':process.env.AGENT_E_JOINT_COST_QA==='YES'?'agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql':'agent_a_immediate_nonstock_salvage_UNNUMBERED.sql';
    const sql=await readFile(new URL('../sql/candidates/'+file,import.meta.url),'utf8');
   const actual=(await db.query("SELECT prosrc FROM pg_proc WHERE oid='public.cogs_record_stock_movement()'::regprocedure")).rows[0].prosrc;
   const installedSource=sql.split('CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()')[1].split(String.fromCharCode(36,36))[1];
   const predecessor=await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_damaged_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8');
   const relocatedSql=await readFile(new URL('../sql/candidates/a00_pharmacy_relocated_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8');
   const matches=[...relocatedSql.matchAll(/needle text:=\$needle\$([^\n]+)\$needle\$;\n replacement text:=\$replacement\$([^\n]+)\$replacement\$;/g)];
   assert.equal(matches.length,3);
   const predecessorBody=predecessor.split('CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()')[1].split(String.fromCharCode(36,36))[1];
   assert.equal(predecessorBody.split(matches[2][1]).length,3);
   assert.ok(actual===installedSource||actual===predecessorBody.replaceAll(matches[2][1],matches[2][2]),'source writer must be an exact pinned successor');
  }else if(process.env.AGENT_C_PHARMACY_LOSS_PREINSTALLED==='YES'){
   assert.equal((await db.query("SELECT to_regprocedure('public.g16_pharmacy_loss_admitted()') IS NOT NULL AS ready")).rows[0].ready,true);
  }else await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_original_transfer_loss_wac_UNNUMBERED.sql',import.meta.url),'utf8'));
 }
 const [disposalKnown,disposalUnknown,transitKnown]=[randomUUID(),randomUUID(),randomUUID()];
 const tx=await db.connect();
 try{
 await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 for(const [id,session] of [[owner,token],[cashier,cashierToken],[foreignOwner,randomUUID()+randomUUID()]]){
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Finance QA','synthetic',now())",[id,id+'@example.invalid']);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(session).digest('hex'),id]);
 }
 await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Finance QA',$3,now()+interval '30 days'),($4,$5,'Other QA',$6,now()+interval '30 days')",[shop,'finqa-'+shop.slice(0,13),owner,foreignShop,'finqa-'+foreignShop.slice(0,13),foreignOwner]);
 await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",[shop,owner,cashier,foreignShop,foreignOwner]);
 await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3),($1,$4,'REF','Other branch',$3)",[shop,branch,owner,otherBranch]);
 await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branch,cashier,owner]);
 await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
 await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
 await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
 await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
 // Historic records deliberately lack attribution. Dhaka midnight boundary:
 // 18:00 UTC on November 19 = November 20 local, previous second belongs to November 19.
 await tx.query("INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at) VALUES($1,$2,990001,$3,77,77,'2026-11-19T18:00:00Z'),($4,$2,990002,$3,88,0,'2026-11-19T17:59:59Z')",[legacyId,shop,owner,randomUUID()]);
 await tx.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,received_on,received_by) VALUES($1,$2,'MANUAL_BANK',77,'2026-11-20',$3)",[shop,legacyId,owner]);
 await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at) VALUES($1,990001,$2,9999,0,'2026-11-19T18:00:00Z')",[foreignShop,foreignOwner]);
 await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
 await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+21600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID(),who=token)=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.234.0.'+(++seq),headers:{cookie:'ozzyl_session='+who,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const query=(b:string,f:string,t=f)=>'/reports/branch-summary?branchId='+b+'&from='+f+'&to='+t;
 const period=async(b:string,f:string,t=f)=>ok(await send(query(b,f,t))).financePeriod;
 const row=(x:any,k:string)=>{const r=x.events.find((e:any)=>e.kind===k);assert.ok(r,k);return r;};
 const hist=await period(branch,'2026-11-20');
 assert.deepEqual(row(hist,'INVOICE_ISSUED').unattributed,{count:'1',minor:'77'});
 assert.deepEqual(row(hist,'MANUAL_NONCASH_COLLECTION_RECORDED').shop,{count:'1',minor:'77'});
 assert.deepEqual(row(await period(branch,'2026-11-19'),'INVOICE_ISSUED').shop,{count:'1',minor:'88'});
 assert.equal((await send(query(branch,'2026-02-30'))).statusCode,422);
 assert.equal((await send(query(branch,today),undefined,randomUUID(),cashierToken)).statusCode,403);
 console.log('PASS historical NULL source, Dhaka boundary, tenant isolation and owner-only period');
 ok(await send('/retail/cogs/opening-evidence',{productId:product,physicalBaseUnits:'10',approvedAssetMinor:'400',affirmative:true,evidenceReference:'Synthetic inspected opening valuation'}));
 const beforeA=await period(branch,today),beforeB=await period(otherBranch,today);
 const o=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Synthetic QA',phone:'01712345678'},
   lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
   handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
 const id=o.order.invoiceId,line=o.order.lineItems[0].id;
 ok(await send('/orders/'+id+'/handovers',{items:[{invoiceLineId:line,quantity:'1'}],handedOverOn:today}));
 const body={scope:'FULL_RETURN',confirmed:true,reason:'Synthetic inspected received order',expectedCreditMinor:200,refundAmountMinor:100,method:'MANUAL_BANK',branchId:otherBranch,returnLocationId:location,receivedItems:[{invoiceLineId:line,quantity:'1',inspected:true}]};
 const result=ok(await send('/orders/'+id+'/returns',body));assert.equal(result.refundBranchId,otherBranch);
 const a=await period(branch,today),b=await period(otherBranch,today);
 const delta=(after:any,before:any,kind:string,bucket='branch')=>BigInt(row(after,kind)[bucket].minor)-BigInt(row(before,kind)[bucket].minor);
 assert.equal(delta(a,beforeA,'INVOICE_ISSUED'),200n);
 assert.equal(delta(a,beforeA,'RETURN_CREDIT'),200n);
 assert.equal(delta(a,beforeA,'MANUAL_NONCASH_COLLECTION_RECORDED'),100n);
 assert.equal(delta(a,beforeA,'MANUAL_NONCASH_REFUND_RECORDED'),0n);
 assert.equal(delta(b,beforeB,'MANUAL_NONCASH_REFUND_RECORDED'),100n);
 assert.equal(delta(b,beforeB,'RETURN_CREDIT'),0n);
 assert.equal(delta(b,beforeB,'DRAWER_REFUND_DISBURSED'),0n);
 assert.equal(b.bankSettlementVerified,false);assert.equal(a.includesHistoricalDue,true);
  assert.equal(a.historicalDue.closing.branch.exactDueMinor,'0');
  assert.equal(a.historicalDue.closing.shop.exactDueMinor,null);
  assert.equal(hist.historicalDue.closing.unattributed.unknownInvoices,'1');
  assert.equal(hist.historicalDue.closing.unattributed.knownDueMinor,'88');
 console.log('PASS actual tracked invoice, collection, partial delivery and full return: source credit and refund branch independently reconcile');
 const sale=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Margin QA',phone:'01712345678'},
   lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
   handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:200,method:'MANUAL_BANK',receivedOn:today,branchId:otherBranch}]}));
 ok(await send('/orders/'+sale.order.invoiceId+'/handovers',{items:[{invoiceLineId:sale.order.lineItems[0].id,quantity:'2'}],handedOverOn:today}));
 const marginPath=(b:string)=>'/reports/branch-margin?branchId='+b+'&from='+today+'&to='+today;
 const margin=ok(await send(marginPath(branch)));
 const totalsPath=(b:string,f=today,t=today)=>'/reports/branch-margin-totals?branchId='+b+'&from='+f+'&to='+t;
 const totals=ok(await send(totalsPath(branch)));
 assert.equal(totals.state,'COMPLETE_SCAN');assert.equal(totals.totalInvoices,'2');
 assert.equal(totals.fullPeriodGrossMarginMinor,null);assert.equal(totals.unknownInvoices,1);
 assert.deepEqual(totals.verifiedOnlyTotals,{netRevenueMinor:'200',netPhysicalCogsMinor:'80',grossMarginMinor:'120'});
 assert.equal(ok(await send(totalsPath(otherBranch))).fullPeriodGrossMarginMinor,'0');
 assert.equal((await send(totalsPath(branch),undefined,randomUUID(),cashierToken)).statusCode,403);
 assert.equal(margin.totalInvoices,'2');assert.equal(margin.unknownInvoicesOnPage,1);
 assert.deepEqual(margin.verifiedOnlyTotalsOnPage,{netRevenueMinor:'200',netPhysicalCogsMinor:'80',grossMarginMinor:'120'});
 assert.equal(margin.fullPageGrossMarginMinor,null);
 assert.equal(ok(await send(marginPath(otherBranch))).totalInvoices,'0');
 assert.equal((await send(marginPath(branch),undefined,randomUUID(),cashierToken)).statusCode,403);
 console.log('PASS branch original issue attribution and canonical verified COGS/gross margin; unknown returned invoice not zero-filled');
 // Explicitly synthetic historical records: occurred business date differs
 // from recorded timestamp; no mutation to committed original payment rows.
 const historical=randomUUID(),voided=randomUUID(),ordinaryRefund=randomUUID();
 const seed=await db.connect();
 try{
   await seed.query('BEGIN');await seed.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   // Test-only simulation of original historical intake before G16 activation. No production route can do this.
   await seed.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[shop]);
   await seed.query("INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at,issue_branch_id) VALUES($1,$2,990003,$3,100,60,'2026-11-18T17:59:59Z',$4),($5,$2,990004,$3,30,0,'2026-11-18T17:59:59Z',$4),($6,$2,990005,$3,50,50,'2026-11-18T17:59:59Z',$4)",[historical,shop,owner,branch,voided,ordinaryRefund]);
   await seed.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,received_on,received_at,received_by,collected_branch_id) VALUES($1,$2,'MANUAL_BANK',40,'2026-11-18','2026-11-18T18:00:00Z',$3,$4),($1,$2,'MANUAL_BANK',20,'2026-11-18','2026-11-19T18:00:00Z',$3,$4),($1,$5,'MANUAL_BANK',50,'2026-11-18','2026-11-18T17:59:59Z',$3,$4)",[shop,historical,owner,otherBranch,ordinaryRefund]);
   await seed.query("UPDATE invoices SET status='VOIDED',voided_at='2026-11-19T18:00:00Z',voided_by=$3,void_reason='Synthetic void evidence',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,voided,owner,otherBranch]);
   await seed.query("INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,recorded_at,refund_branch_id) VALUES($1,$2,$3,$3,50,'MANUAL_BANK','Synthetic full refund','2026-11-19T18:00:00Z',$4)",[shop,ordinaryRefund,owner,otherBranch]);
   await seed.query("UPDATE invoices SET status='REFUNDED' WHERE shop_id=$1 AND id=$2",[shop,ordinaryRefund]);
   await seed.query('COMMIT');
   await seed.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1",[shop]);
 }catch(e){await seed.query('ROLLBACK');throw e;}finally{seed.release();}
 const cutoff=await period(branch,'2026-11-19','2026-11-20');
 assert.equal(cutoff.historicalDue.opening.branch.exactDueMinor,'130');
 assert.equal((await period(branch,'2026-11-19')).historicalDue.closing.branch.exactDueMinor,'90');
 assert.equal(cutoff.historicalDue.closing.branch.exactDueMinor,'40');
 assert.equal(cutoff.historicalDue.closing.shop.exactDueMinor,null);
 const ordinaryRefundDay=await period(branch,'2026-11-20');
 const ordinaryRefundOrigin=await period(otherBranch,'2026-11-20');
 assert.equal(row(ordinaryRefundDay,'RETURN_CREDIT').branch.minor,'50');
 assert.equal(row(ordinaryRefundDay,'RETURN_CREDIT').shop.minor,'50');
 assert.equal(row(ordinaryRefundOrigin,'RETURN_CREDIT').branch.minor,'0');
 assert.equal(row(ordinaryRefundOrigin,'MANUAL_NONCASH_REFUND_RECORDED').branch.minor,'50');
 assert.equal(row(ordinaryRefundDay,'MANUAL_NONCASH_REFUND_RECORDED').branch.minor,'0');
 assert.equal((await period(otherBranch,'2026-11-19','2026-11-20')).historicalDue.closing.branch.exactDueMinor,'0');
 const future=new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const nowDue=await period(branch,today);
 assert.equal(nowDue.historicalDue.closing.completeDay,false);
 const futureDue=await period(branch,future,future);
 assert.equal(futureDue.historicalDue.opening.completeDay,false);
 assert.equal(futureDue.historicalDue.closing.completeDay,false);
 assert.equal(futureDue.historicalDue.opening.cutoffAt,futureDue.historicalDue.closing.cutoffAt);
 assert.equal(futureDue.historicalDue.opening.shop.knownDueMinor,futureDue.historicalDue.closing.shop.knownDueMinor);
 assert.ok(Date.parse(futureDue.historicalDue.closing.cutoffAt)<=Date.now());
 console.log('PASS recorded-time receivables, backdated payment, void, ordinary refund and current/future cutoff clamps');
 // Put 26 historical zero-payment ordinary invoices on a distinct date.
 // No stock evidence -> UNKNOWN, and scan must reach the second page.
 await db.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at,issue_branch_id) SELECT $1, 991000+n,$2,100,0,'2026-10-04T18:00:00Z'::timestamptz+n*interval '1 microsecond',$3 FROM generate_series(1,26) n",[shop,owner,branch]);
 const multi=ok(await send(totalsPath(branch,'2026-10-05','2026-10-05')));
 assert.equal(multi.totalInvoices,'26');assert.equal(multi.verifiedInvoices,0);assert.equal(multi.unknownInvoices,26);assert.equal(multi.fullPeriodGrossMarginMinor,null);
 await db.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at,issue_branch_id) SELECT $1, 992000+n,$2,100,0,'2026-10-04T18:00:00Z',$3 FROM generate_series(1,475) n",[shop,owner,branch]);
 const tooLarge=ok(await send(totalsPath(branch,'2026-10-05','2026-10-05')));
 assert.equal(tooLarge.state,'TOO_LARGE');assert.equal(tooLarge.totalInvoices,'501');assert.equal(tooLarge.verifiedOnlyTotals,null);
 const global=ok(await send('/retail/cogs/verified-daily-monthly?days=180'));
 assert.equal(global.reportState,'COMPLETE_SCAN');
 const day=global.daily.find((x:any)=>x.period==='2026-10-05');assert.equal(day.invoices,501);
 console.log('PASS exact microsecond keyset: branch and global reports preserve all rows; bounded scan refusal');
 const box=randomUUID();
 await db.query("INSERT INTO product_selling_units(id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($1,$2,$3,'BOX','Box',2,200)",[box,shop,product]);
 const mus=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Box margin QA',phone:'01712345678'},
   lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:200,productId:product,requiresDelivery:true,sellingUnitId:box}],
   handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:200,method:'MANUAL_BANK',receivedOn:today,branchId:otherBranch}]}));
 ok(await send('/orders/'+mus.order.invoiceId+'/handovers',{items:[{invoiceLineId:mus.order.lineItems[0].id,quantity:'1'}],handedOverOn:today}));
 const boxMargin=ok(await send(marginPath(branch))).invoices.find((i:any)=>i.invoiceId===mus.order.invoiceId);
 assert.equal(boxMargin.coverage,'KNOWN');assert.equal(boxMargin.netPhysicalCogsMinor,'80');assert.equal(boxMargin.grossMarginMinor,'120');
 console.log('PASS immutable Box conversion uses two original physical pieces and verified cost');
 const valuePath=(through:string,pid=product)=>'/retail/cogs/historical-valuation?productId='+pid+'&through='+through;
 const asset=ok(await send(valuePath(today)));
 assert.equal(asset.status,'KNOWN');assert.equal(asset.physicalBase,'6');assert.equal(asset.exactAssetMinor,'240');assert.equal(asset.branchAllocationVerified,false);
 const pastDate=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 assert.equal(ok(await send(valuePath(pastDate))).exactAssetMinor,null);
 assert.equal((await send(valuePath(today),undefined,randomUUID(),cashierToken)).statusCode,403);
 assert.equal((await send(valuePath(today,randomUUID()))).statusCode,404);
 console.log('PASS recorded-time product valuation after original opening, returns, sale and MUS handover; historical absent source and foreign/cashier denial');
 const cohortPath='/retail/cogs/historical-shop-valuation?through='+today;
 const whole=ok(await send(cohortPath));
 assert.equal(whole.totalProducts,'1');assert.equal(whole.exactAssetMinor,'240');
 assert.equal(whole.branchAllocationVerified,false);
 await db.query("INSERT INTO catalog_products(shop_id,name,unit_price_minor,active,track_stock,stock_on_hand) VALUES($1,'Inactive unproven stock QA',100,false,true,0)",[shop]);
 const mixed=ok(await send(cohortPath));
 assert.equal(mixed.totalProducts,'2');assert.equal(mixed.knownProducts,1);assert.equal(mixed.unknownProducts,1);
 assert.equal(mixed.verifiedOnlyAssetMinor,'240');assert.equal(mixed.exactAssetMinor,null);
 assert.equal((await send(cohortPath,undefined,randomUUID(),cashierToken)).statusCode,403);
 await db.query("INSERT INTO catalog_products(shop_id,name,unit_price_minor,active,track_stock,stock_on_hand) SELECT $1,'Bounded stock QA '||g,100,false,true,0 FROM generate_series(1,49) g",[shop]);
 const bounded=ok(await send(cohortPath));
 assert.equal(bounded.state,'TOO_LARGE');assert.equal(bounded.totalProducts,'51');assert.equal(bounded.exactAssetMinor,null);assert.deepEqual(bounded.products,[]);
 console.log('PASS shop historical tracked-product cohort, inactive unknown source, cashier denial and explicit bounded scan');
 // No location valuation before independently recorded cutover authority.
 const branchPath=(b:string,t=today)=>'/retail/cogs/historical-branch-valuation?branchId='+b+'&productId='+product+'&through='+t;
 assert.equal(ok(await send(branchPath(branch))).reason,'LOCATION_AUTHORITY_NOT_CERTIFIED_AT_CUTOFF');
 // Synthetic approval evidence fixture only; actual cutover writer tested by D.
 await db.query("UPDATE g16_shop_authority SET approved_by=$2,approved_at=now() WHERE shop_id=$1",[shop,owner]);
 const bv=ok(await send(branchPath(branch)));assert.equal(bv.status,'WHOLE_POOL');assert.equal(bv.branchPhysicalBase,'6');assert.equal(bv.exactAssetMinor,'240');
 const empty=ok(await send(branchPath(otherBranch)));assert.equal(empty.exactAssetMinor,'0');
 assert.equal(ok(await send(branchPath(branch,pastDate))).exactAssetMinor,null);
 assert.equal((await send(branchPath(branch),undefined,randomUUID(),cashierToken)).statusCode,403);
 assert.equal((await send(branchPath(randomUUID()))).statusCode,404);
 const destination=randomUUID();
 await db.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'OTHER','Other shelf','SALEABLE',$4)",[shop,destination,otherBranch,owner]);
 await db.query('INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)',[shop,otherBranch,cashier,owner]);
 const transfer=ok(await send('/inventory-transfers',{sourceLocationId:location,destinationLocationId:destination,reason:'Synthetic verified location transfer',lines:[{productId:product,requestedBase:2}]},randomUUID(),cashierToken));
 const transferId=transfer.transferId;
 const lineId=(await db.query("SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2",[shop,transferId])).rows[0].id;
 const approved=ok(await send('/inventory-transfers/'+transferId+'/approve',{expectedRevision:transfer.revision,lines:[{lineId,approvedBase:2}]}));
 const dispatched=ok(await send('/inventory-transfers/'+transferId+'/dispatch',{expectedRevision:approved.revision,lines:[{lineId,dispatchBase:2}]},randomUUID(),cashierToken));
 const gap=ok(await send(branchPath(branch)));assert.equal(gap.reason,'GLOBAL_LOCATION_GAP');assert.equal(gap.unlocatedPhysicalBase,'2');assert.equal(gap.exactAssetMinor,null);
 ok(await send('/inventory-transfers/'+transferId+'/receipts',{expectedRevision:dispatched.revision,inspectionEvidence:'Physically received two items QA',lines:[{lineId,acceptedBase:2,quarantinedBase:0,lostBase:0,returnedBase:0}]},randomUUID(),cashierToken));
 const split=ok(await send(branchPath(branch)));assert.equal(split.status,'SPLIT_POOL');assert.equal(split.branchPhysicalBase,'4');assert.equal(split.exactAssetMinor,null);assert.deepEqual(split.indicativeShare,{numeratorMinor:'960',denominator:'6'});
 const split2=ok(await send(branchPath(otherBranch)));assert.equal(split2.branchPhysicalBase,'2');assert.deepEqual(split2.indicativeShare,{numeratorMinor:'480',denominator:'6'});assert.equal(split2.branchHistoryVerified,false);
 console.log('PASS historical location custody, all/none cost pool, in-transit gap, split WAC indicative only and cross-tenant denial');
 // Independent correction REVIEW only; original payment and due remain unchanged.
 const source=mus.payments[0].id,invId=mus.order.invoiceId;
 const path='/orders/'+invId+'/payment-correction-review';
 const reviewBody={paymentId:source,amountMinor:75,reason:'Synthetic wrong payment evidence review'};
 const preview=ok(await send(path+'/preview',reviewBody));assert.equal(preview.postingAllowed,false);assert.equal(preview.currentDueMinor,'0');assert.equal(preview.hypotheticalDueMinor,'75');
 const correctionKey=randomUUID(),correctionBody={...reviewBody,snapshotDigest:preview.snapshotDigest,reviewOnly:true};
 const receipt=ok(await send(path,correctionBody,correctionKey));assert.equal(receipt.status,'PENDING_CANONICAL_WRITER');
 const replay=ok(await send(path,correctionBody,correctionKey));assert.equal(replay.reviewId,receipt.reviewId);assert.equal(replay.replayed,true);
 assert.equal((await send(path,correctionBody)).statusCode,409);
 assert.equal((await send(path+'/preview',{...reviewBody,amountMinor:201})).statusCode,422);
 assert.equal((await send(path+'/preview',reviewBody,randomUUID(),cashierToken)).statusCode,403);
 assert.equal((await send(path+'/preview',{...reviewBody,paymentId:randomUUID()})).statusCode,404);
 const list=ok(await send(path));assert.equal(list.reviews.length,1);assert.equal(list.reviews[0].reviewId,receipt.reviewId);
 const unchanged=ok(await send('/orders/'+invId));assert.equal(unchanged.order.dueMinor,0);assert.equal(unchanged.order.receivedMinor,200);assert.equal(unchanged.payments.length,1);
 const staleBody={...reviewBody,amountMinor:10,reason:'Synthetic stale correction review expected'};
 const stale=ok(await send(path+'/preview',staleBody));
 await db.query("UPDATE invoices SET updated_at=clock_timestamp() WHERE shop_id=$1 AND id=$2",[shop,invId]);
 assert.equal((await send(path,{...staleBody,snapshotDigest:stale.snapshotDigest,reviewOnly:true})).statusCode,409);
 const withdrawPath=path+'/'+receipt.reviewId+'/withdraw',withdrawBody={reason:'Synthetic review withdrawn after checking evidence'};
 assert.equal((await send(withdrawPath,withdrawBody,randomUUID(),cashierToken)).statusCode,403);
 assert.equal((await send(path+'/'+randomUUID()+'/withdraw',withdrawBody)).statusCode,404);
 const withdrawKey=randomUUID();
 const withdrawalPair=await Promise.all([send(withdrawPath,withdrawBody,withdrawKey),send(withdrawPath,withdrawBody,withdrawKey)]);
 const withdrawals=withdrawalPair.map(ok);
 assert.ok(withdrawals.every(w=>w.status==='WITHDRAWN'&&w.reviewId===receipt.reviewId&&w.postingAllowed===false&&w.reviewOnly===true&&w.externalReversalExecuted===false&&w.physicalCashDisbursed===false));
 assert.equal(withdrawals[0].withdrawalId,withdrawals[1].withdrawalId);
 assert.equal((await send(withdrawPath,withdrawBody)).statusCode,409);
 const closed=ok(await send(path));assert.equal(closed.reviews.length,1);assert.equal(closed.reviews[0].status,'WITHDRAWN');assert.equal(closed.reviews[0].withdrawalReason,withdrawBody.reason);assert.equal(closed.reviews[0].withdrawalId,withdrawals[0].withdrawalId);
 const afterWithdraw=ok(await send('/orders/'+invId));assert.equal(afterWithdraw.order.dueMinor,0);assert.equal(afterWithdraw.order.receivedMinor,200);assert.equal(afterWithdraw.payments.length,1);
 console.log('PASS durable owner-only payment correction review and withdrawal, exact original, stale denial, replay and no financial mutation');
 if(process.env.AGENT_C_G10_ACTIVE_QA==='YES'||process.env.AGENT_C_G10_SCHEMA_ABSENT_QA==='YES'){
  const original=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Synthetic exchange QA',phone:'01712345678'},
   lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:100,productId:product,requiresDelivery:true}],
   handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
  const draft={originalInvoiceId:original.order.invoiceId,originalInvoiceLineId:original.order.lineItems[0].id,returnedQuantity:'1',
    replacementProductId:product,replacementQuantity:'1',reason:'Synthetic location-aware exchange review',originalReturnInspected:true,returnRestockable:true};
  const {scopedTx}=await import('../src/db.js');
  const {readG10ExchangeQuoteTx}=await import('../src/commerce/exchange-quote-repository.js');
  const {createCanonicalExchangeWriterPorts}=await import('../src/commerce/exchange-canonical-writer-ports.js');
  const actor={id:owner,shopId:shop,role:'OWNER',name:'Synthetic owner',email:owner+'@example.invalid',shopName:'QA',activeUntil:new Date('2099-01-01'),subscriptionMode:'ONGOING',subscriptionDisabledAt:null} as const;
  const quote=(body:object)=>scopedTx(shop,tx=>readG10ExchangeQuoteTx(tx,actor as any,body),{isolation:'REPEATABLE READ',readOnly:true});
  process.env.OZZYL_G10_EXCHANGE_ENABLED='true';
  if(process.env.AGENT_C_G10_SCHEMA_ABSENT_QA==='YES'){
   assert.equal((await db.query("SELECT to_regclass('public.g10_exchange_allocations') IS NULL AS absent")).rows[0].absent,true);
   const facts=async()=>(await db.query(`SELECT
     (SELECT count(*) FROM invoices WHERE shop_id=$1)::text invoices,
     (SELECT count(*) FROM refund_records WHERE shop_id=$1)::text refunds,
     (SELECT count(*) FROM invoice_payments WHERE shop_id=$1)::text payments,
     (SELECT count(*) FROM stock_movements WHERE shop_id=$1)::text movements,
     (SELECT count(*) FROM location_stock_events WHERE shop_id=$1)::text locations`,[shop])).rows[0];
   const before=await facts();
   await assert.rejects(quote(draft),(e:any)=>e.code==='G10_ALLOCATION_SCHEMA_UNAVAILABLE'&&e.statusCode===503);
   const {readCommittedG10ReceiptTx}=await import('../src/commerce/exchange-canonical-writer-ports.js');
   await assert.rejects(scopedTx(shop,tx=>readCommittedG10ReceiptTx(tx,actor as any,draft.originalInvoiceId,randomUUID())),(e:any)=>e.code==='G10_ALLOCATION_SCHEMA_UNAVAILABLE'&&e.statusCode===503);
   await assert.rejects(scopedTx(shop,tx=>createCanonicalExchangeWriterPorts().readLockedEvidence(tx,actor as any,{} as any)),(e:any)=>e.code==='G10_ALLOCATION_SCHEMA_UNAVAILABLE'&&e.statusCode===503);
   assert.deepEqual(await facts(),before);
   console.log('PASS G10 missing original allocation evidence returns 503 on quote, receipt and writer without stock or money mutation');
  }else{
  const q=await quote(draft);assert.equal(q.postingAllowed,false);assert.equal(q.reason,'G10_ACTIVE_LOCATION_WRITER_PENDING');
  assert.equal(q.stockScope,'ORIGINAL_SALEABLE_LOCATION');assert.equal(q.locationStock?.locationId,location);assert.equal(q.locationStock?.availableBase,'3');
  await assert.rejects(quote({...draft,replacementQuantity:'4'}),(e:any)=>e.code==='G10_STOCK_SHORTAGE');
  // Dedicated QA login, not a generalized app-role grant. No real credentials.
  await db.query("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='g10_agent_c_active_qa') THEN CREATE ROLE g10_agent_c_active_qa LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION; END IF; END $$");
  await db.query('GRANT ozzyl_app,ozzyl_exchange_writer TO g10_agent_c_active_qa WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  const g10=new pg.Client({connectionString:'postgres://g10_agent_c_active_qa@'+target});await g10.connect();
  try{
   await g10.query('BEGIN');await g10.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   await assert.rejects(createCanonicalExchangeWriterPorts().readLockedEvidence(g10,actor as any,{} as any),(e:any)=>e.code==='G10_ACTIVE_LOCATION_WRITER_PENDING');
   await g10.query('ROLLBACK');
  }finally{await g10.end();}
  assert.equal((await db.query('SELECT count(*)::int n FROM g10_exchange_allocations WHERE shop_id=$1',[shop])).rows[0].n,0);
  console.log('PASS G10 ACTIVE original location quote, local shortage despite global stock, dedicated legacy executor denied');
  }
 }
 // Real immediate POS sale/refund must affect original revenue independently
 // of the refund collection channel and the branch recording the return.
 const immediateBeforeA=await period(branch,today),immediateBeforeB=await period(otherBranch,today);
 const lifetime=async(b:string)=>ok(await send('/reports/branch-summary?branchId='+b)).finance;
 const lifetimeBefore=await lifetime(branch);
 const immediate=ok(await send('/bills',{sourceLocationId:location,
   customer:{name:'Immediate refund QA',phone:'01712345678'},
   lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:100,productId:product}],
   payments:immediateAllocation?[{method:'MANUAL_BANK',amountMinor:60},{method:'MANUAL_MOBILE',amountMinor:40}]:[{method:'MANUAL_BANK',amountMinor:100}]}));
 const immediateLine=(await db.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[shop,immediate.id])).rows[0].id;
 const immediateKey=randomUUID(),immediatePath='/bills/'+immediate.id+'/refund';
 const immediateBody={confirmed:true,reason:'Synthetic original POS return',method:'MANUAL_MOBILE',expectedAmountMinor:100,
   branchId:otherBranch,receivedItems:[{invoiceLineId:immediateLine,returnLocationId:location,inspected:true}]};
 if(immediateAllocation){
   const context=ok(await send(immediatePath+'-context'));
   assert.equal(context.eligible,true);assert.equal(context.allocationRequired,true);
   assert.deepEqual(context.originalPayments.map((p:any)=>[p.method,p.amountMinor]).sort(),[['MANUAL_BANK',60],['MANUAL_MOBILE',40]]);
   assert.equal(ok(await send(immediatePath+'-context',undefined,randomUUID(),cashierToken)).eligible,false);
 }
 const immediateRefund=await send(immediatePath,immediateBody,immediateKey);
 assert.equal(immediateRefund.statusCode,201,immediateRefund.body);
 const immediateReplay=await send(immediatePath,immediateBody,immediateKey);
 assert.equal(immediateReplay.statusCode,200,immediateReplay.body);
 assert.equal((await send(immediatePath,immediateBody)).statusCode,409);
 const immediateAfterA=await period(branch,today),immediateAfterB=await period(otherBranch,today);
 assert.equal(delta(immediateAfterA,immediateBeforeA,'INVOICE_ISSUED'),100n);
 assert.equal(delta(immediateAfterA,immediateBeforeA,'RETURN_CREDIT'),100n);
 assert.equal(delta(immediateAfterB,immediateBeforeB,'RETURN_CREDIT'),0n);
 assert.equal(delta(immediateAfterA,immediateBeforeA,'MANUAL_NONCASH_REFUND_RECORDED'),0n);
 assert.equal(delta(immediateAfterB,immediateBeforeB,'MANUAL_NONCASH_REFUND_RECORDED'),100n);
 assert.equal(delta(immediateAfterA,immediateBeforeA,'RETURN_CREDIT','shop'),100n);
 const method=(p:any,d:string,m:string)=>p.paymentMethods.find((x:any)=>x.direction===d&&x.method===m);
 const methodDelta=(after:any,before:any,d:string,m:string,scope='branch')=>BigInt(method(after,d,m)[scope].minor)-BigInt(method(before,d,m)[scope].minor);
 assert.equal(methodDelta(immediateAfterA,immediateBeforeA,'COLLECTION','MANUAL_BANK'),immediateAllocation?60n:100n);
 assert.equal(methodDelta(immediateAfterA,immediateBeforeA,'COLLECTION','MANUAL_MOBILE'),immediateAllocation?40n:0n);
 assert.equal(methodDelta(immediateAfterB,immediateBeforeB,'REFUND','MANUAL_MOBILE'),100n);
 assert.equal(methodDelta(immediateAfterB,immediateBeforeB,'REFUND','MANUAL_BANK'),0n);
 assert.equal(methodDelta(immediateAfterB,immediateBeforeB,'REFUND','MANUAL_MOBILE','shop'),100n);
 assert.equal(method(immediateAfterB,'REFUND','EXCHANGE_CREDIT').internal,true);
 assert.equal(method(immediateAfterB,'REFUND','MANUAL_MOBILE').internal,false);
 const lifetimeAfter=await lifetime(branch);
 assert.equal(BigInt(lifetimeAfter.originalSaleReturnCreditsMinor)-BigInt(lifetimeBefore.originalSaleReturnCreditsMinor),100n);
 assert.equal(lifetimeAfter.netSalesMinor,lifetimeBefore.netSalesMinor);
 console.log('PASS real immediate POS refund revenue attribution, cross-branch refund and replay protection');
 if(immediateAllocation){
    const receipt=immediateRefund.json();
    assert.equal(receipt.paymentAllocations.length,2);
    assert.deepEqual(immediateReplay.json().paymentAllocations,receipt.paymentAllocations);
    assert.equal(receipt.paymentAllocationStatus,'COMPLETE');
    const readback=ok(await send(immediatePath));
    assert.deepEqual(readback,receipt);
    assert.equal((await send(immediatePath,undefined,randomUUID(),cashierToken)).statusCode,404);
    const historicalReceipt=ok(await send('/bills/'+ordinaryRefund+'/refund'));
    assert.equal(historicalReceipt.paymentAllocationStatus,'UNKNOWN_OR_INCOMPLETE');
    assert.equal(historicalReceipt.paymentAllocations,undefined);
    assert.equal((await send('/bills/'+id+'/refund')).statusCode,404);
    const evidence=(await db.query(`SELECT a.payment_id AS "paymentId",a.amount_minor::int AS "amountMinor",p.method
      FROM g16_refund_payment_allocations a JOIN invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.payment_id
      WHERE a.shop_id=$1 AND a.refund_id=$2 ORDER BY p.method`,[shop,receipt.id])).rows;
    assert.deepEqual(evidence.map(x=>[x.method,x.amountMinor]),[['MANUAL_BANK',60],['MANUAL_MOBILE',40]]);
    assert.deepEqual(evidence.map(({method,...x})=>x).sort((a,b)=>a.paymentId.localeCompare(b.paymentId)),receipt.paymentAllocations);
    const c=new pg.Client({connectionString:process.env.DATABASE_URL});await c.connect();
    try{await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
      await assert.rejects(c.query('SELECT public.g16_allocate_original_immediate_refund_payment($1,$2,$3,$4,$5)',[shop,immediate.id,receipt.id,owner,createHash('sha256').update(token).digest('hex')]),/G16_REFUND_ALLOCATION_SOURCE_INVALID/);
      await c.query('ROLLBACK');
      await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
      await assert.rejects(c.query('INSERT INTO g16_refund_payment_allocations(shop_id,invoice_id,refund_id,payment_id,amount_minor,actor_user_id) VALUES($1,$2,$3,$4,1,$5)',[shop,immediate.id,receipt.id,evidence[0].paymentId,owner]));
      await c.query('ROLLBACK');
    }finally{await c.end();}
    // Inject a disposable DB-only rejection after physical return writes. The
    // entire original invoice/refund/stock/allocation transaction must roll back.
    const next=ok(await send('/bills',{sourceLocationId:location,
      customer:{name:'Immediate rollback QA',phone:'01712345678'},
      lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:100,productId:product}],
      payments:[{method:'MANUAL_BANK',amountMinor:100}]}));
    const line=(await db.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[shop,next.id])).rows[0].id;
    const facts=async()=> (await db.query(`SELECT i.status,
      (SELECT count(*)::int FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id) refunds,
      (SELECT count(*)::int FROM g16_refund_payment_allocations a WHERE a.shop_id=i.shop_id AND a.invoice_id=i.id) allocations,
      (SELECT count(*)::int FROM stock_movements s WHERE s.shop_id=i.shop_id AND s.invoice_line_id=$3 AND s.kind='REFUND') reversals,
      (SELECT physical_base::text FROM location_stock WHERE shop_id=i.shop_id AND location_id=$4 AND product_id=$5) stock
      FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,next.id,line,location,product])).rows[0];
    const before=await facts();
    await db.query("CREATE FUNCTION public.agent_c_qa_deny_allocation() RETURNS trigger LANGUAGE plpgsql AS $qa$ BEGIN RAISE EXCEPTION 'QA_FORCED_ALLOCATION_ROLLBACK' USING ERRCODE='23514'; END $qa$");
    await db.query('CREATE TRIGGER agent_c_qa_deny_allocation BEFORE INSERT ON public.g16_refund_payment_allocations FOR EACH ROW EXECUTE FUNCTION public.agent_c_qa_deny_allocation()');
    const path='/bills/'+next.id+'/refund',key=randomUUID(),body={...immediateBody,receivedItems:[{invoiceLineId:line,returnLocationId:location,inspected:true}]};
    try{
      const denied=await send(path,body,key);assert.equal(denied.statusCode,409,denied.body);
      assert.deepEqual(await facts(),before);
    }finally{
      await db.query('DROP TRIGGER agent_c_qa_deny_allocation ON public.g16_refund_payment_allocations');
      await db.query('DROP FUNCTION public.agent_c_qa_deny_allocation()');
    }
    const retried=await send(path,body,key);assert.equal(retried.statusCode,201,retried.body);
    const after=await facts();assert.equal(after.status,'REFUNDED');assert.equal(after.refunds,1);assert.equal(after.allocations,1);assert.equal(after.reversals,1);assert.equal(BigInt(after.stock),BigInt(before.stock)+1n);
    const incomplete=randomUUID();
    const seed=await db.connect();try{
      await seed.query('BEGIN');await seed.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
      await seed.query("INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,issue_branch_id) VALUES($1,$2,999999,$3,100,100,$4)",[incomplete,shop,owner,branch]);
      await seed.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,collected_branch_id) VALUES($1,$2,'MANUAL_BANK',100,$3)",[shop,incomplete,branch]);
      await seed.query('COMMIT');
    }catch(e){await seed.query('ROLLBACK');throw e;}finally{seed.release();}
    const incompletePath='/bills/'+incomplete+'/refund';
    const incompleteCtx=ok(await send(incompletePath+'-context'));
    assert.equal(incompleteCtx.eligible,false);
    assert.equal(incompleteCtx.allocationBlocker,'G16_IMMEDIATE_PAYMENT_EVIDENCE_INCOMPLETE');
    const denied=await send(incompletePath,immediateBody);
    assert.equal(denied.statusCode,409,denied.body);assert.equal(denied.json().code,'G16_IMMEDIATE_PAYMENT_EVIDENCE_INCOMPLETE');
    assert.equal((await db.query("SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2",[shop,incomplete])).rows[0].n,0);
    console.log('PASS immediate full refund original split payment allocation, immutable readback, duplicate writer and direct DML denial, rollback and retry, historical missing payment rejected before mutation');
 }
 if(disposalWac){
   const quarantine=randomUUID();
   const known=disposalKnown,unknown=disposalUnknown;
   const [lossShop,lossBranch,lossShelf,transitBranch,transitShelf]=[randomUUID(),randomUUID(),randomUUID(),randomUUID(),randomUUID()];
   const seed=await db.connect();
   try{
     await seed.query('BEGIN');await seed.query("SELECT set_config('app.shop_id',$1,true)",[lossShop]);
     await seed.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Disposal QA',$3,now()+interval '30 days')",[lossShop,'loss-'+lossShop.slice(0,13),owner]);
     await seed.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[lossShop,owner]);
     await seed.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'LOSS','Loss QA',$3)",[lossShop,lossBranch,owner]);
     await seed.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'LOSS','QA shelf','SALEABLE',$4),($1,$5,$3,'DISPOSAL','QA quarantine','QUARANTINE',$4)",[lossShop,lossShelf,lossBranch,owner,quarantine]);
     if(transferLossWac){
       await seed.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'TRANSIT','Transit QA',$3)",[lossShop,transitBranch,owner]);
       await seed.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'TRANSIT','Transit shelf','SALEABLE',$4)",[lossShop,transitShelf,transitBranch,owner]);
       await seed.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[lossShop,cashier]);
       await seed.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4),($1,$5,$3,$4)",[lossShop,lossBranch,cashier,owner,transitBranch]);
     }
     for(const sku of [known,unknown,...(transferLossWac?[transitKnown]:[])]){
       await seed.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand) VALUES($1,$2,$3,100,true,true,3)",[lossShop,sku,sku===known?'Disposal known QA':sku===unknown?'Disposal unknown QA':'Transit known QA']);
       await seed.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,3,0)",[lossShop,lossShelf,sku]);
       await seed.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,3,3,0,0,0,$5)",[lossShop,lossShelf,sku,randomUUID(),owner]);
     }
     await seed.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-loss','qa-loss')",[lossShop]);
     await seed.query('COMMIT');
   }catch(e){await seed.query('ROLLBACK');throw e;}finally{seed.release();}
   const lossSend=(path:string,body:object,key=randomUUID(),who=token)=>http.inject({method:'POST',url:'/api/shops/'+lossShop+path,remoteAddress:'10.235.0.'+(++seq),headers:{cookie:'ozzyl_session='+who,'x-ozzyl-client':'1','idempotency-key':key},payload:body});
   ok(await lossSend('/retail/cogs/opening-evidence',{productId:known,physicalBaseUnits:'3',approvedAssetMinor:'100',affirmative:true,evidenceReference:'Verified three units original shop cost'}));
   const movement=async(sku:string,from:string,to:string,action:string,qty:number,hold?:string)=>{
     const rev=async(l:string)=>Number((await db.query('SELECT revision FROM location_stock WHERE shop_id=$1 AND location_id=$2 AND product_id=$3',[lossShop,l,sku])).rows[0]?.revision??0);
     const body={productId:sku,sourceLocationId:from,destinationLocationId:to,action,quantityBase:qty,sourceRevision:await rev(from),destinationRevision:await rev(to),inspectionEvidence:'Actual inspected synthetic damaged custody',...(hold?{originHoldId:hold}:{})};
     const key=randomUUID(),path='/inventory-quarantine';
     const a=ok(await lossSend(path,body,key)),b=ok(await lossSend(path,body,key));assert.equal(a.eventId,b.eventId);
     return a;
   };
   if(refundCost){
     const sold=ok(await lossSend('/bills',{sourceLocationId:lossShelf,customer:{name:'Known original cost QA',phone:'01712345678'},lines:[{description:'Disposal known QA',quantity:'1',unitPriceMinor:100,productId:known}],payments:[{method:'MANUAL_BANK',amountMinor:100}]}));
     const line=(await db.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[lossShop,sold.id])).rows[0].id;
     const state=async()=> (await db.query("SELECT on_hand_base::text physical,known_asset_minor::text asset,unknown_base::text unknown FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[lossShop,known])).rows[0];
     assert.deepEqual(await state(),{physical:'2',asset:'67',unknown:'0'});
     const path='/bills/'+sold.id+'/refund',body={confirmed:true,reason:'Inspected original sale exact cost',method:'MANUAL_BANK',expectedAmountMinor:100,branchId:lossBranch,receivedItems:[{invoiceLineId:line,returnLocationId:lossShelf,inspected:true}]},key=randomUUID();
     const pair=await Promise.all([lossSend(path,body,key),lossSend(path,body,key)]);
     assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
     assert.deepEqual(await state(),{physical:'3',asset:'100',unknown:'0'});
     const facts=(await db.query("SELECT c.kind,c.cost_minor::text cost,c.asset_before::text before,c.asset_after::text after,c.source_evidence,m.reverses_id FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE c.shop_id=$1 AND c.invoice_line_id=$2 ORDER BY c.valuation_version",[lossShop,line])).rows;
     assert.deepEqual(facts.map(x=>[x.kind,x.cost,x.before,x.after]),[['SALE','33','100','67'],['REFUND','33','67','100']]);
     assert.deepEqual(facts[0].source_evidence,facts[1].source_evidence);
     const proof=ok(await http.inject({method:'GET',url:'/api/shops/'+lossShop+'/retail/cogs/physical-evidence?productId='+known+'&limit=10',remoteAddress:'10.235.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}}));
     const reversed=proof.events.find((e:any)=>e.movementKind==='REFUND');
     assert.equal(reversed.status,'ORIGINAL_SALE_REFUND_COST_VERIFIED');assert.equal(reversed.verifiedPhysicalCostMinor,'33');
     assert.equal(reversed.inventoryAssetDeltaVerified,true);
     assert.equal((await lossSend(path,body)).statusCode,409);
     console.log('PASS original full inspected immediate refund restores immutable sale cost exactly once and preserves known inventory pool');
   }
   const hold=await movement(known,lossShelf,quarantine,'HOLD_DAMAGE',3);
   const v=async(sku:string)=>(await db.query("SELECT on_hand_base::text physical,known_asset_minor::text asset,unknown_base::text unknown FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[lossShop,sku])).rows[0];
   assert.deepEqual(await v(known),{physical:'3',asset:'100',unknown:'0'});
   const first=await movement(known,quarantine,quarantine,'DISPOSE',1,hold.eventId);
   assert.deepEqual(await v(known),{physical:'2',asset:'67',unknown:'0'});
   const second=await movement(known,quarantine,quarantine,'DISPOSE',2,hold.eventId);
   assert.deepEqual(await v(known),{physical:'0',asset:'0',unknown:'0'});
   const rows=(await db.query("SELECT stock_movement_id,cost_minor::text,asset_before::text,asset_after::text,source_evidence FROM cogs_stock_events WHERE shop_id=$1 AND product_id=$2 AND kind='DAMAGE' ORDER BY valuation_version",[lossShop,known])).rows;
   assert.deepEqual(rows.map(x=>[x.stock_movement_id,x.cost_minor,x.asset_before,x.asset_after]),[[first.stockMovementId,'33','100','67'],[second.stockMovementId,'67','67','0']]);
   assert.ok(rows.every(x=>x.source_evidence.length===1&&x.source_evidence[0].kind==='APPROVED_OPENING'));
   const unknownHold=await movement(unknown,lossShelf,quarantine,'HOLD_DAMAGE',1);
   const u=await movement(unknown,quarantine,quarantine,'DISPOSE',1,unknownHold.eventId);
   const unknownCost=(await db.query('SELECT cost_minor,unknown_reason FROM cogs_stock_events WHERE shop_id=$1 AND stock_movement_id=$2',[lossShop,u.stockMovementId])).rows[0];
   assert.equal(unknownCost.cost_minor,null);assert.ok(unknownCost.unknown_reason);
   const report=await http.inject({method:'GET',url:'/api/shops/'+lossShop+'/reports/branch-summary?branchId='+lossBranch+'&from='+today+'&to='+today,remoteAddress:'10.235.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   const financial=ok(report).financePeriod;
    const disposal=financial.inventoryDisposal;
    assert.equal(financial.shopOperatingResult.coverage,'INCOMPLETE_UNKNOWN');
    assert.equal(financial.shopOperatingResult.recordedOperatingResultMinor,null);
    assert.ok(financial.shopOperatingResult.blockers.includes('INVENTORY_LOSS_COST_UNKNOWN'));
   assert.deepEqual(disposal.branch,{total:'3',known:'2',unknown:'1',verifiedWriteOffMinor:'100',exactWriteOffMinor:null});
   assert.deepEqual(disposal.shop,disposal.branch);assert.equal(disposal.unattributed.total,'0');assert.equal(disposal.cashPosted,false);
   console.log('PASS original ordinary PCS disposal consumes verified WAC once, exact rounding conservation, unknown costs remain unknown, branch write-off report reconciles');
   if(transferLossWac){
     ok(await lossSend('/retail/cogs/opening-evidence',{productId:transitKnown,physicalBaseUnits:'3',approvedAssetMinor:'100',affirmative:true,evidenceReference:'Verified original shop transfer loss cost'}));
     const request=ok(await lossSend('/inventory-transfers',{sourceLocationId:lossShelf,destinationLocationId:transitShelf,reason:'Verified synthetic transit loss',lines:[{productId:transitKnown,requestedBase:3}]},randomUUID(),cashierToken));
     const line=(await db.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[lossShop,request.transferId])).rows[0].id;
     const path='/inventory-transfers/'+request.transferId;
     const a=ok(await lossSend(path+'/approve',{expectedRevision:request.revision,lines:[{lineId:line,approvedBase:3}]}));
     const d=ok(await lossSend(path+'/dispatch',{expectedRevision:a.revision,lines:[{lineId:line,dispatchBase:3}]}));
     assert.deepEqual(await v(transitKnown),{physical:'3',asset:'100',unknown:'0'});
     const body={expectedRevision:d.revision,inspectionEvidence:'Witnessed original physical loss',lines:[{lineId:line,acceptedBase:1,quarantinedBase:0,lostBase:2,returnedBase:0}]};
     assert.equal((await lossSend(path+'/receipts',body,randomUUID(),cashierToken)).statusCode,403);
     const key=randomUUID();
     // A failure inside the original cost sidecar must not commit physical loss,
     // receiving stock, transfer progression or replay evidence.
     await db.query(`CREATE OR REPLACE FUNCTION public.agent_c_qa_deny_loss_cost() RETURNS trigger LANGUAGE plpgsql AS $qa$
       BEGIN IF NEW.shop_id='${lossShop}'::uuid AND NEW.product_id='${transitKnown}'::uuid AND NEW.kind='OUT' THEN
       RAISE EXCEPTION 'QA injected loss valuation failure'; END IF; RETURN NEW; END $qa$;`);
     await db.query('CREATE TRIGGER agent_c_qa_deny_loss_cost BEFORE INSERT ON public.cogs_stock_events FOR EACH ROW EXECUTE FUNCTION public.agent_c_qa_deny_loss_cost()');
     try{
       const failed=await lossSend(path+'/receipts',body,key);
       assert.equal(failed.statusCode,409,failed.body);
       assert.equal(failed.json().code,'G16_LOSS_COST_EVIDENCE_REQUIRED');
       assert.deepEqual(await v(transitKnown),{physical:'3',asset:'100',unknown:'0'});
       const state=(await db.query("SELECT status,revision::int FROM branch_transfers WHERE shop_id=$1 AND id=$2",[lossShop,request.transferId])).rows[0];
       assert.deepEqual(state,{status:'DISPATCHED',revision:d.revision});
       assert.equal((await db.query("SELECT count(*)::int n FROM branch_transfer_events WHERE shop_id=$1 AND transfer_id=$2 AND action='RECEIVE'",[lossShop,request.transferId])).rows[0].n,0);
     }finally{
       await db.query('DROP TRIGGER agent_c_qa_deny_loss_cost ON public.cogs_stock_events');
       await db.query('DROP FUNCTION public.agent_c_qa_deny_loss_cost()');
     }
     const pair=await Promise.all([lossSend(path+'/receipts',body,key),lossSend(path+'/receipts',body,key)]);
     assert.ok(pair.every(x=>x.statusCode>=200&&x.statusCode<300),pair.map(x=>x.body).join(';'));
     assert.deepEqual(await v(transitKnown),{physical:'1',asset:'33',unknown:'0'});
     const facts=(await db.query("SELECT m.reason,c.cost_minor::text cost,c.asset_before::text before,c.asset_after::text after FROM stock_movements m JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE m.shop_id=$1 AND m.product_id=$2 AND m.kind='OUT'",[lossShop,transitKnown])).rows;
     assert.equal(facts.length,1);assert.deepEqual([facts[0].cost,facts[0].before,facts[0].after],['67','100','33']);
     const event=(await db.query("SELECT id FROM branch_transfer_events WHERE shop_id=$1 AND transfer_id=$2 AND action='RECEIVE'",[lossShop,request.transferId])).rows[0].id;
     assert.equal(facts[0].reason,'G16 approved transfer loss '+event);
     assert.equal((await lossSend(path+'/receipts',body)).statusCode,409);
     const lossReport=async(b:string)=>ok(await http.inject({method:'GET',url:'/api/shops/'+lossShop+'/reports/branch-summary?branchId='+b+'&from='+today+'&to='+today,remoteAddress:'10.235.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}})).financePeriod.transitLoss;
     const original=await lossReport(lossBranch),destination=await lossReport(transitBranch);
     assert.deepEqual(destination.branch,{total:'1',known:'1',unknown:'0',verifiedWriteOffMinor:'67',exactWriteOffMinor:'67'});
     assert.deepEqual(destination.shop,destination.branch);assert.equal(original.branch.total,'0');assert.equal(destination.cashPosted,false);
     console.log('PASS native original transfer dispatch neutral, accepted one and loss two exact WAC 67, replay no second cost, branch report');
   }
 }
 console.log('AGENT_C_FINANCE_PERIOD_HTTP PASS (optional G10 ACTIVE denial '+(process.env.AGENT_C_G10_ACTIVE_QA==='YES'?'tested':'not requested')+')');
}finally{if(app)await app.close();await db.end();}
