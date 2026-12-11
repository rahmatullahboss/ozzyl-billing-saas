/** GL05BH restricted supplier cash refund + return gain/loss + AP GL reconciliation acceptance. Disposable local PG18 only. */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import pg from 'pg';
import {readFile} from 'node:fs/promises';

await import('./require-local-qa-host.mjs');
if(process.env.NODE_ENV!=='test')throw Error('GL05BE_ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT',
 'PGDATABASE','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL']){
 if(process.env[k])throw Error('GL05AY_EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
}
const gainMode=process.env.GL05BH_QA_GAIN==='1';
const container='gl05bh-owner-'+randomBytes(5).toString('hex');
const dbName='gl05bhqa',rootPassword=randomBytes(24).toString('hex');
const appPassword=randomBytes(24).toString('hex'),g16Password=randomBytes(24).toString('hex');
const run=(args,timeout=30000)=>execFileSync('docker',args,{
 encoding:'utf8',stdio:['ignore','pipe','pipe'],
 timeout,maxBuffer:2e6}).trim();
let started=false,admin,server,database,g16db,db;
try{
 run(['run','--rm','-d','--pull=never','--name',container,
  '--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+dbName,'-e','POSTGRES_PASSWORD='+rootPassword,
  'postgres:18']);started=true;
 const hostPort=/^127\.0\.0\.1:(\d+)$/.exec(run(['port',container,'5432/tcp']))?.[1];
 assert.ok(hostPort,'ISOLATED_PG_PORT_MISSING');
 const root='postgres://postgres:'+rootPassword+'@127.0.0.1:'+hostPort+'/'+dbName;
 for(let i=0;i<200;i++){
  const c=new pg.Client({connectionString:root,connectionTimeoutMillis:900});
  try{await c.connect();admin=c;break;}
  catch{await c.end().catch(()=>{});await pause(360);}
 }
 assert.ok(admin,'ISOLATED_PG18_NOT_READY');
 assert.match((await admin.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 assert.equal((await admin.query("SELECT to_regclass('public.schema_migrations') AS prior")).rows[0].prior,null);
 await admin.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{
  NODE_ENV:'test',DATABASE_OWNER_URL:root,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+hostPort+'/'+dbName,
  DATABASE_APP_PASSWORD:appPassword,
  G16_DATABASE_URL:'postgres://g16_qa:'+g16Password+'@127.0.0.1:'+hostPort+'/'+dbName,
  OZZYL_G16_RUNTIME_ENABLED:'true'
 });
 const [{migrate},{MIGRATION_FILES},{config}]=await Promise.all([
  import('../src/migrate.ts'),import('../src/migration-manifest.ts'),import('../src/config.ts')
 ]);
 assert.ok(MIGRATION_FILES.includes('295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql'));
 await migrate();
 const first=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.equal(first.rows.length,MIGRATION_FILES.length);
 await migrate();
 const again=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.deepEqual(again.rows,first.rows);
 assert.equal(await admin.query("SELECT count(*)::integer n FROM schema_migrations").then(x=>x.rows[0].n),MIGRATION_FILES.length);
 console.log('GL05BE_CANONICAL_MIGRATE_REPLAY_PASS',MIGRATION_FILES.length);
 await admin.query("CREATE ROLE g16_qa LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+g16Password+"'");
 await admin.query('GRANT ozzyl_g16_executor TO g16_qa');
 assert.equal((await admin.query("SELECT to_regprocedure('public.g17_post_supplier_return_candidate(uuid,uuid)') IS NOT NULL AS ready")).rows[0].ready,MIGRATION_FILES.includes('299_gl_supplier_ap_private_cash_return_refund_engines.sql'));
 if(!MIGRATION_FILES.includes('299_gl_supplier_ap_private_cash_return_refund_engines.sql')) for(const file of ['gl05bf-original-grn-source-core.sql','gl05bf-supplier-cash-payment-journal.sql','gl05bg-supplier-return-mapping.sql','gl05bg-supplier-return-journal.sql','gl05bh-supplier-cash-refund-journal.sql'])await admin.query(await readFile(new URL('../ops/finance-candidates/'+file,import.meta.url),'utf8'));
 assert.equal((await admin.query("SELECT to_regprocedure('public.g17_post_supplier_return_candidate(uuid,uuid)') IS NOT NULL AS ready")).rows[0].ready,true);
 db=new pg.Pool({connectionString:root,max:4});


 const [shop,owner,branch,location,product,settlementBranch]=Array.from({length:6},()=>randomUUID());
 const token=randomUUID()+randomUUID();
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

 database=await import('../src/db.ts');
 g16db=await import('../src/branch/g16-db.ts');
 const {buildApp}=await import('../src/app.ts');
 server=await buildApp();await server.ready();
 let seq=0;
 const send=(path,body,key=randomUUID())=>server.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.232.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=r=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 ok(await send('/retail/cogs/opening-evidence',{productId:product,physicalBaseUnits:'10',approvedAssetMinor:gainMode?'300':'700',affirmative:true,evidenceReference:'Synthetic approved opening for return WAC'}));
 const supplier=ok(await send('/suppliers',{name:'Return QA Supplier'})).supplier;
 const po=ok(await send('/purchases',{supplierId:supplier.id,reference:'QA return',lines:[{productId:product,packageLabel:'One unit',packQuantity:'10',contentQuantity:'1',unitCostMinor:50}]})).orderId;
 ok(await send('/purchases/'+po+'/confirm',{}));
 const detail=ok(await send('/purchases/'+po)).order;
 const grn=ok(await send('/purchases/'+po+'/receipts',{destinationLocationId:location,lines:[{purchaseOrderLineId:detail.lines[0].purchaseOrderLineId,receivePacks:'10'}]}));
 const ap=grn.payableId;
 const apRow=(await db.query('SELECT receipt_id FROM purchase_payables WHERE shop_id=$1 AND id=$2',[shop,ap])).rows[0];
 assert.ok(apRow?.receipt_id);
 const receiptId=apRow.receipt_id;
 const choices=ok(await send('/accounting/supplier-ap-receipts'));
 assert.equal(choices.mode,'SUPPLIER_AP_RECEIPT_CHOICES_READONLY');
 assert.deepEqual(choices.items.map(x=>[x.receiptId,x.originalMinor]),[[receiptId,'500']]);
 assert.ok(Number.isFinite(Date.parse(choices.items[0].receivedAt))&&choices.items[0].receivedAt.endsWith('Z'));
 assert.equal(choices.nextCursor,null);
 assert.deepEqual([choices.bankSettlementVerified,choices.journalPostingEnabled,choices.canPostJournal],[false,false,false]);
 const noOwnerChoices=await server.inject({method:'GET',
  url:'/api/shops/'+shop+'/accounting/supplier-ap-receipts'});
 assert.equal(noOwnerChoices.statusCode,401);
 const otherShopChoices=await server.inject({method:'GET',
  url:'/api/shops/'+randomUUID()+'/accounting/supplier-ap-receipts',
  headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
 assert.equal(otherShopChoices.statusCode,403);
 const badCursor=await server.inject({method:'GET',
  url:'/api/shops/'+shop+'/accounting/supplier-ap-receipts?beforeId='+receiptId,
  headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
 assert.equal(badCursor.statusCode,422);
 console.log('GL05BN_AUTHENTICATED_OWNER_SOURCE_RECEIPT_PICKER_SCOPE_AND_NODML_PASS');
 const auditPath='/accounting/grn-ap-journal/'+receiptId;
 const [inventoryAccount,apAccount,cashAccount]=Array.from({length:3},()=>randomUUID());
 await admin.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,'INV-GRN','Inventory','ASSET',true,$5),($1,$3,'AP-SET','Supplier AP','LIABILITY',true,$5),($1,$4,'CASH-CLR','Recorded cash clearing','ASSET',true,$5)",[shop,inventoryAccount,apAccount,cashAccount,owner]);
 await admin.query("INSERT INTO gl_fiscal_policies(shop_id,fiscal_year_start_month,configured_by) VALUES($1,1,$2)",[shop,owner]);
 const slots={INVENTORY_ASSET:{accountId:inventoryAccount,accountRevision:'1'},SUPPLIER_AP_PAYABLE:{accountId:apAccount,accountRevision:'1'},CASH_RECORDED_CLEARING:{accountId:cashAccount,accountRevision:'1'}};
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,1,$2,$3,$4)",[shop,randomUUID(),JSON.stringify(slots),owner]);
 await admin.query("INSERT INTO gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by) VALUES($1,date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')::date,'OPEN',1,$2,$3)",[shop,randomUUID(),owner]);
 const scoped=async(fn,bearer=token)=>{const tx=await db.connect();try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",[shop,bearer]);const value=await fn(tx);await tx.query('COMMIT');return value;}catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}};
 const call=async(fn,id,bearer=token)=>scoped(async tx=>(await tx.query('SELECT * FROM public.'+fn+'($1,$2)',[shop,id])).rows[0],bearer);
 const original=await call('g17_post_verified_purchase_ap_engine',receiptId);
 assert.equal(original.exact_replay,false);
 console.log('GL05BF_ORIGINAL_GRN_JOURNAL_POSTED_ISOLATED_PASS');

 const line=ok(await send('/purchases/'+po+'/payables')).payables.find(p=>p.payableId===ap).lines[0].receiptLineId;
 const path='/purchase-payables/'+ap+'/returns',paymentPath='/purchase-payables/'+ap+'/payments';
 const retBody={purchaseReceiptLineId:line,returnBaseUnits:'2',reason:'Synthetic canonical G16 return'};
 const key=randomUUID();
 const pair=await Promise.all([send(path,retBody,key),send(path,retBody,key)]);
 assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
 const a=ok(pair[0]);assert.equal(a.returnId,ok(pair[1]).returnId);assert.equal(a.apOffsetMinor,'100');
 const initial=ok(await send(auditPath));
 assert.equal(initial.supplierReturnCost.status,'CARRYING_COST_CREDIT_VARIANCE',JSON.stringify(initial.supplierReturnCost));
 assert.equal(initial.supplierReturnCost.verifiedCarryingCostMinor,gainMode?'80':'120');
 assert.equal(initial.supplierReturnCost.returnCreditMinor,'100');
 assert.equal(initial.supplierReturnCost.carryingCostMinusCreditMinor,gainMode?'-20':'20');
 assert.equal(initial.adjustmentSource.recordedDueMinor,'400');
 assert.equal(initial.canPostJournal,false);
 console.log('GL05BE_CANONICAL_G16_RETURN_WAC_POSITIVE_PASS');
 const shift=ok(await send('/cash-shifts/open',{openingFloatMinor:'250',branchId:settlementBranch})).shiftId;
 const physicalCash={shiftId:shift,confirmed:true};
 const manual=ok(await send(paymentPath,{amountMinor:100,method:'MANUAL_BANK',reference:'Recorded bank only',settlementBranchId:settlementBranch}));
 assert.equal(manual.recordedOnly,true);assert.equal(manual.bankPosted,false);
 const paidBody={amountMinor:200,method:'CASH',reference:'Synthetic drawer payment',physicalCash};
 const pk=randomUUID(),paidPair=await Promise.all([send(paymentPath,paidBody,pk),send(paymentPath,paidBody,pk)]);
 assert.deepEqual(paidPair.map(x=>x.statusCode).sort(),[200,201],paidPair.map(x=>x.body).join('\n'));
 const paid=ok(paidPair[0]);assert.equal(paid.cashSettlement.eventId,ok(paidPair[1]).cashSettlement.eventId);
 assert.equal(paid.drawerPosted,true);assert.equal(paid.bankPosted,false);
 const ret=ok(await send(path,{...retBody,returnBaseUnits:'4'}));
 assert.equal(ret.apOffsetMinor,'100');assert.equal(ret.refundReceivableMinor,'100');
 const refund=ok(await send('/supplier-refund-receivables/'+ret.refundReceivableId+'/receipts',{amountMinor:'60',method:'CASH',reference:'Synthetic drawer receipt',receivedAt:new Date().toISOString(),physicalCash}));
 assert.equal(refund.remainingRefundDueMinor,'40');assert.equal(refund.drawerPosted,true);
 assert.equal(ok(await send('/cash-shifts/'+shift)).shift.expectedCashMinor,'110');
 const events=(await db.query("SELECT event_kind,amount_minor::text AS minor,supplier_payment_id,supplier_refund_receipt_id FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$2 AND (supplier_payment_id IS NOT NULL OR supplier_refund_receipt_id IS NOT NULL) ORDER BY recorded_at,id",[shop,shift])).rows;
 assert.deepEqual(events,[{event_kind:'CASH_PAID_OUT',minor:'200',supplier_payment_id:paid.paymentId,supplier_refund_receipt_id:null},{event_kind:'CASH_TOPUP',minor:'60',supplier_payment_id:null,supplier_refund_receipt_id:refund.refundReceiptId}]);
 const final=ok(await send(auditPath)),ad=final.adjustmentSource,cost=final.supplierReturnCost;
 assert.deepEqual([ad.originalMinor,ad.recordedPaymentMinor,ad.returnCreditMinor,ad.apOffsetMinor,ad.refundReceivableMinor,ad.recordedRefundReceiptMinor,ad.recordedDueMinor],['500','300','300','200','100','60','0'],JSON.stringify(ad));
 assert.deepEqual([cost.returnCreditMinor,cost.verifiedCarryingCostMinor,cost.carryingCostMinusCreditMinor],['300',gainMode?'240':'360',gainMode?'-60':'60'],JSON.stringify(cost));
 assert.equal(final.canPostJournal,false);
 const before=(await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shop])).rows[0].n;
 assert.equal(before,1);
 const postRefund=id=>call('g17_post_supplier_cash_refund_candidate',id);
 await assert.rejects(postRefund(refund.refundReceiptId),/G17_SUPPLIER_REFUND_ORIGINAL_RETURN_JOURNAL_REQUIRED/);
 const oldProof=await call('g17_recompute_grn_ap_source_digest',receiptId);
 assert.equal(oldProof.reason,'AP_ADJUSTMENTS_REQUIRE_SEPARATE_JOURNALS');
 const newProof=await scoped(async tx=>(await tx.query('SELECT * FROM public.g17_recompute_grn_ap_source_digest_core($1,$2,false)',[shop,receiptId])).rows[0]);
 assert.equal(newProof.source_verified,true,JSON.stringify(newProof));assert.equal(newProof.digest_matches,true);assert.equal(newProof.source_amount_minor,'500');
 const pendingAp=await call('g17_supplier_ap_gl_reconcile',receiptId);
 assert.equal(pendingAp.status,'COMPENSATING_JOURNALS_INCOMPLETE',JSON.stringify(pendingAp));
 assert.equal(pendingAp.linked_journal_count,'1');
 assert.deepEqual([pendingAp.missing_cash_journal_count,pendingAp.missing_return_journal_count,
  pendingAp.missing_refund_journal_count],['1','2','1']);
 assert.equal(pendingAp.operational_gl_gap_minor,'500');
 console.log('GL05BJ_INCOMPLETE_CASH_RETURN_REFUND_JOURNALS_REPORTED_NOT_FABRICATED_PASS');
 const post=id=>call('g17_post_supplier_cash_payment_candidate',id);
 await assert.rejects(post(manual.paymentId),/G17_SUPPLIER_CASH_PAYMENT_SOURCE_INVALID/);
 await assert.rejects(call('g17_post_supplier_cash_payment_candidate',paid.paymentId,'invalid'),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(post(randomUUID()),/G17_SUPPLIER_CASH_PAYMENT_SOURCE_INVALID/);
 await admin.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1",[shop]);
 await assert.rejects(post(paid.paymentId),/G17_ACCOUNTING_PERIOD_NOT_OPEN/);
 await admin.query("UPDATE gl_accounting_periods SET status='OPEN' WHERE shop_id=$1",[shop]);
 const wrongAp=randomUUID();
 await admin.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,'AP-WRONG','Different liability','LIABILITY',true,$3)",[shop,wrongAp,owner]);
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,2,$2,$3,$4)",[shop,randomUUID(),JSON.stringify({...slots,SUPPLIER_AP_PAYABLE:{accountId:wrongAp,accountRevision:'1'}}),owner]);
 await assert.rejects(post(paid.paymentId),/G17_SUPPLIER_CASH_ACCOUNT_STALE_OR_AP_MISMATCH/);
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,3,$2,$3,$4)",[shop,randomUUID(),JSON.stringify(slots),owner]);
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shop])).rows[0].n,1);
 console.log('GL05BF_CLOSED_PERIOD_AND_WRONG_ORIGINAL_AP_ACCOUNT_DENIED_PASS');
 const posted=await Promise.all([post(paid.paymentId),post(paid.paymentId)]);
 assert.equal(posted[0].journal_id,posted[1].journal_id);
 assert.deepEqual(posted.map(x=>x.exact_replay).sort(),[false,true]);
 const j=(await db.query("SELECT source_kind,debit_minor,credit_minor,lines FROM gl_journal_entries WHERE shop_id=$1 AND id=$2",[shop,posted[0].journal_id])).rows[0];
 assert.equal(j.source_kind,'SUPPLIER_CASH_PAYMENT_RECORDED');assert.equal(j.debit_minor,'200');assert.equal(j.credit_minor,'200');
 const journalLines=Object.fromEntries(j.lines.map(l=>[l.lineId,l]));
 assert.equal(journalLines['supplier-ap-debit'].accountId,apAccount);assert.equal(journalLines['supplier-ap-debit'].side,'DEBIT');
 assert.equal(journalLines['supplier-cash-clearing-credit'].accountId,cashAccount);assert.equal(journalLines['supplier-cash-clearing-credit'].side,'CREDIT');
 assert.deepEqual((await db.query("SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_payment_candidate(uuid,uuid)','EXECUTE') writer,has_function_privilege('ozzyl_app','public.g17_recompute_grn_ap_source_digest_core(uuid,uuid,boolean)','EXECUTE') core,has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT') dml")).rows[0],{writer:false,core:false,dml:false});
 const postReturn=id=>call('g17_post_supplier_return_candidate',id);
 await assert.rejects(postReturn(a.returnId),/G17_SUPPLIER_RETURN_MAPPING_MISSING/);
 const [refundAccount,lossAccount,gainAccount]=Array.from({length:3},()=>randomUUID());
 await admin.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,'SUP-REF','Supplier refund claim','ASSET',true,$5),($1,$3,'RET-LOSS','Supplier return loss','EXPENSE',true,$5),($1,$4,'RET-GAIN','Supplier return gain','REVENUE',true,$5)",[shop,refundAccount,lossAccount,gainAccount,owner]);
 const extra={SUPPLIER_REFUND_RECEIVABLE:{accountId:refundAccount,accountRevision:'1'},SUPPLIER_RETURN_LOSS:{accountId:lossAccount,accountRevision:'1'},SUPPLIER_RETURN_GAIN:{accountId:gainAccount,accountRevision:'1'}};
 const configure=async(revision,body)=>scoped(async tx=>(await tx.query("SELECT * FROM public.g17_all_account_mapping_put($1,$2,$3,$4)",[shop,randomUUID(),revision,JSON.stringify(body)])).rows[0]);
 await assert.rejects(configure(3,{...slots,...extra,SUPPLIER_RETURN_LOSS:{accountId:gainAccount,accountRevision:'1'}}),/G17_PAYMENT_MAPPING_ALIAS|G17_PAYMENT_MAPPING_ACCOUNT_STALE_OR_INVALID/);
 const mapped=await configure(3,{...slots,...extra});assert.equal(mapped.revision,'4');
 const preserved=await configure(4,slots);assert.deepEqual(preserved.slots,{...slots,...extra});
 const getMapping=ok(await send('/accounting/all-account-mapping'));
 assert.equal(getMapping.supplierAdjustmentMappingSupported,true);
 assert.equal(getMapping.canPostJournal,false);
 const mappingRequest=randomUUID();
 const apiSave=ok(await server.inject({method:'PUT',url:'/api/shops/'+shop+'/accounting/all-account-mapping',
  headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':randomUUID()},
  payload:{requestId:mappingRequest,expectedRevision:5,slots:{...slots,...extra}}}));
 assert.equal(apiSave.supplierAdjustmentMappingSupported,true);
 assert.equal(apiSave.mapping.requestId,mappingRequest);
 assert.equal(apiSave.mapping.revision,'6');
 assert.deepEqual(apiSave.mapping.slots,{...slots,...extra});
 const legacyMapping=ok(await send('/accounting/account-mapping'));
 assert.equal(legacyMapping.mapping?.slots?.SUPPLIER_REFUND_RECEIVABLE,undefined);
 assert.equal(legacyMapping.mapping?.slots?.SUPPLIER_RETURN_LOSS,undefined);
 assert.equal(legacyMapping.mapping?.slots?.SUPPLIER_RETURN_GAIN,undefined);
 console.log('GL05BH_ACCOUNT_MAPPING_OWNER_GET_PUT_LEGACY_COMPATIBLE_FEATURE_FLAG_PASS');
 await assert.rejects(call('g17_post_supplier_return_candidate',a.returnId,'invalid'),/G17_OWNER_AUTH_REQUIRED/);
 await admin.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1",[shop]);
 await assert.rejects(postReturn(a.returnId),/G17_ACCOUNTING_PERIOD_NOT_OPEN/);
 await admin.query("UPDATE gl_accounting_periods SET status='OPEN' WHERE shop_id=$1",[shop]);
 const returns=await Promise.all([postReturn(a.returnId),postReturn(a.returnId)]);
 assert.equal(returns[0].journal_id,returns[1].journal_id);assert.deepEqual(returns.map(x=>x.exact_replay).sort(),[false,true]);
 const r2=await postReturn(ret.returnId);assert.equal(r2.exact_replay,false);
 const bookedReturns=(await db.query("SELECT source_id,debit_minor,credit_minor,lines FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='SUPPLIER_RETURN_RECORDED'",[shop])).rows;
 assert.equal(bookedReturns.length,2);
 const validateReturn=(id,amount,expected)=>{const row=bookedReturns.find(x=>x.source_id===id);assert.equal(row.debit_minor,amount);assert.equal(row.credit_minor,amount);assert.deepEqual(Object.fromEntries(row.lines.map(l=>[l.lineId,[l.accountId,l.side,l.amountMinor]])),expected);};
 if(gainMode)validateReturn(a.returnId,'100',{'supplier-ap-debit':[apAccount,'DEBIT','100'],'inventory-return-credit':[inventoryAccount,'CREDIT','80'],'return-gain-credit':[gainAccount,'CREDIT','20']});
 else validateReturn(a.returnId,'120',{'supplier-ap-debit':[apAccount,'DEBIT','100'],'inventory-return-credit':[inventoryAccount,'CREDIT','120'],'return-loss-debit':[lossAccount,'DEBIT','20']});
 if(gainMode)validateReturn(ret.returnId,'200',{'supplier-ap-debit':[apAccount,'DEBIT','100'],'supplier-refund-receivable-debit':[refundAccount,'DEBIT','100'],'inventory-return-credit':[inventoryAccount,'CREDIT','160'],'return-gain-credit':[gainAccount,'CREDIT','40']});
 else validateReturn(ret.returnId,'240',{'supplier-ap-debit':[apAccount,'DEBIT','100'],'supplier-refund-receivable-debit':[refundAccount,'DEBIT','100'],'inventory-return-credit':[inventoryAccount,'CREDIT','240'],'return-loss-debit':[lossAccount,'DEBIT','40']});
 assert.equal((await db.query("SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_return_candidate(uuid,uuid)','EXECUTE') allowed")).rows[0].allowed,false);
 await assert.rejects(call('g17_post_supplier_cash_refund_candidate',refund.refundReceiptId,'invalid'),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(postRefund(randomUUID()),/G17_SUPPLIER_REFUND_SOURCE_INVALID/);
 await admin.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1",[shop]);
 await assert.rejects(postRefund(refund.refundReceiptId),/G17_ACCOUNTING_PERIOD_NOT_OPEN/);
 await admin.query("UPDATE gl_accounting_periods SET status='OPEN' WHERE shop_id=$1",[shop]);
 const wrongRefund=randomUUID();
 await admin.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,'SUP-OTHER','Wrong claim','ASSET',true,$3)",[shop,wrongRefund,owner]);
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,7,$2,$3,$4)",[shop,randomUUID(),JSON.stringify({...slots,...extra,SUPPLIER_REFUND_RECEIVABLE:{accountId:wrongRefund,accountRevision:'1'}}),owner]);
 await assert.rejects(postRefund(refund.refundReceiptId),/G17_SUPPLIER_REFUND_ACCOUNT_STALE_OR_CLAIM_MISMATCH/);
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,8,$2,$3,$4)",[shop,randomUUID(),JSON.stringify({...slots,...extra}),owner]);
 const postedRefund=await Promise.all([postRefund(refund.refundReceiptId),postRefund(refund.refundReceiptId)]);
 assert.equal(postedRefund[0].journal_id,postedRefund[1].journal_id);
 assert.deepEqual(postedRefund.map(x=>x.exact_replay).sort(),[false,true]);
 const refundJ=(await db.query("SELECT source_kind,debit_minor,credit_minor,lines FROM gl_journal_entries WHERE shop_id=$1 AND id=$2",[shop,postedRefund[0].journal_id])).rows[0];
 assert.equal(refundJ.source_kind,'SUPPLIER_CASH_REFUND_RECORDED');
 assert.equal(refundJ.debit_minor,'60');assert.equal(refundJ.credit_minor,'60');
 assert.deepEqual(Object.fromEntries(refundJ.lines.map(l=>[l.lineId,[l.accountId,l.side,l.amountMinor]])),{
 'supplier-refund-cash-clearing-debit':[cashAccount,'DEBIT','60'],
 'supplier-refund-claim-credit':[refundAccount,'CREDIT','60']
 });
 const reconcile=(await db.query(`WITH j AS (SELECT source_kind,lines FROM gl_journal_entries WHERE shop_id=$1)
 SELECT
 sum(CASE WHEN source_kind='PURCHASE_GRN_AP_VERIFIED' THEN (SELECT (x->>'amountMinor')::bigint FROM jsonb_array_elements(lines) x WHERE x->>'lineId'='supplier-ap-credit') ELSE 0 END)::text AS original_ap,
 sum(CASE WHEN source_kind='SUPPLIER_CASH_PAYMENT_RECORDED' THEN (SELECT (x->>'amountMinor')::bigint FROM jsonb_array_elements(lines) x WHERE x->>'lineId'='supplier-ap-debit') ELSE 0 END)::text AS posted_cash_ap,
 sum(CASE WHEN source_kind='SUPPLIER_RETURN_RECORDED' THEN COALESCE((SELECT (x->>'amountMinor')::bigint FROM jsonb_array_elements(lines) x WHERE x->>'lineId'='supplier-ap-debit'),0) ELSE 0 END)::text AS posted_return_ap,
 sum(CASE WHEN source_kind='SUPPLIER_RETURN_RECORDED' THEN COALESCE((SELECT (x->>'amountMinor')::bigint FROM jsonb_array_elements(lines) x WHERE x->>'lineId'='supplier-refund-receivable-debit'),0) ELSE 0 END)::text AS posted_claim,
 sum(CASE WHEN source_kind='SUPPLIER_CASH_REFUND_RECORDED' THEN (SELECT (x->>'amountMinor')::bigint FROM jsonb_array_elements(lines) x WHERE x->>'lineId'='supplier-refund-claim-credit') ELSE 0 END)::text AS posted_refund
 FROM j`,[shop])).rows[0];
 assert.deepEqual(reconcile,{original_ap:'500',posted_cash_ap:'200',posted_return_ap:'200',posted_claim:'100',posted_refund:'60'});
 const recordedBank=BigInt(ad.recordedPaymentMinor)-BigInt(reconcile.posted_cash_ap);
 const glApRemaining=BigInt(reconcile.original_ap)-BigInt(reconcile.posted_cash_ap)-BigInt(reconcile.posted_return_ap);
 assert.equal(recordedBank,100n);
 assert.equal(glApRemaining,100n);
 assert.equal(glApRemaining-recordedBank,BigInt(ad.recordedDueMinor));
 assert.equal(BigInt(reconcile.posted_claim)-BigInt(reconcile.posted_refund),40n);
 assert.equal((await db.query("SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_refund_candidate(uuid,uuid)','EXECUTE') allowed")).rows[0].allowed,false);
 console.log('GL05BH_REFUND_POST_REPLAY_CLOSED_PERIOD_WRONG_ACCOUNT_DENIED_PASS');
 console.log('GL05BH_AP_GL_RECONCILIATION_BANK_RECORDED_ONLY_GAP_100_REFUND_CLAIM_40_PASS');
 console.log('GL05BH_VARIANCE_'+(gainMode?'GAIN':'LOSS')+'_POSITIVE_PASS');
 console.log('GL05BG_RETURN_AP_OFFSET_CLAIM_WAC_VARIANCE_CONCURRENT_REPLAY_PASS');
 const sourceJournal=await call('g17_supplier_ap_gl_reconcile',receiptId);
 assert.equal(sourceJournal.status,'RECORDED_NONCASH_NOT_BANK_VERIFIED',JSON.stringify(sourceJournal));
 assert.equal(sourceJournal.source_consistent,true);
 assert.equal(sourceJournal.linked_journals_valid,true);
 assert.deepEqual([
  sourceJournal.original_minor,sourceJournal.recorded_due_minor,
  sourceJournal.posted_ap_remaining_minor,sourceJournal.operational_gl_gap_minor,
  sourceJournal.recorded_noncash_minor,sourceJournal.refund_claim_remaining_minor
 ],['500','0','100','100','100','40']);
 assert.equal(sourceJournal.linked_journal_count,'5');
 assert.deepEqual([sourceJournal.source_payment_count,sourceJournal.source_return_count,
 sourceJournal.source_refund_count],['2','2','1']);
 assert.deepEqual([sourceJournal.missing_cash_journal_count,sourceJournal.missing_return_journal_count,
 sourceJournal.missing_refund_journal_count],['0','0','0']);
 const unrecorded=await call('g17_supplier_ap_gl_reconcile',randomUUID());
 assert.equal(unrecorded.status,'RECEIPT_OR_PAYABLE_MISSING');
 assert.equal(unrecorded.linked_journals_valid,false);
 await assert.rejects(call('g17_supplier_ap_gl_reconcile',receiptId,'invalid'),/G17_OWNER_AUTH_REQUIRED/);
 assert.equal((await db.query("SELECT has_function_privilege('ozzyl_app','public.g17_supplier_ap_gl_reconcile(uuid,uuid)','EXECUTE') allowed")).rows[0].allowed,true);
 const publicRead=ok(await send('/accounting/supplier-ap-reconciliation/'+receiptId));
 assert.equal(publicRead.mode,'SUPPLIER_AP_SOURCE_LINKED_RECONCILIATION_READONLY');
 assert.equal(publicRead.status,'RECORDED_NONCASH_NOT_BANK_VERIFIED');
 assert.equal(publicRead.postedApRemainingMinor,'100');
 assert.equal(publicRead.operationalGlGapMinor,'100');
 assert.equal(publicRead.refundClaimRemainingMinor,'40');
 assert.equal(publicRead.canPostJournal,false);
 assert.equal(publicRead.bankSettlementVerified,false);
 const anonymous=await server.inject({method:'GET',
 url:'/api/shops/'+shop+'/accounting/supplier-ap-reconciliation/'+receiptId});
 assert.equal(anonymous.statusCode,401);
 const otherTenant=await server.inject({method:'GET',
 url:'/api/shops/'+randomUUID()+'/accounting/supplier-ap-reconciliation/'+receiptId,
 headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
 assert.equal(otherTenant.statusCode,403);
 console.log('GL05BJ_OWNER_HTTP_AUTH_BOUNDARY_SOURCE_GL_RECONCILIATION_PASS');
 console.log('GL05BJ_SOURCE_TO_GL_JOURNAL_PARITY_BANK_GAP_AND_REFUND_CLAIM_285PLUS_PASS');
 // GL05BM: only in the disposable PG18 QA container. Simulate receipt
 // corruption by bypassing immutable triggers in a rolled-back transaction.
 const tamperCases=[
  [original.journal_id,'ORIGINAL_GRN_JOURNAL_CONFLICT',null],
  [posted[0].journal_id,'LINKED_JOURNAL_CONFLICT','CASH_PAYMENT_JOURNAL_INVALID'],
  [returns[0].journal_id,'LINKED_JOURNAL_CONFLICT','SUPPLIER_RETURN_JOURNAL_INVALID'],
  [postedRefund[0].journal_id,'LINKED_JOURNAL_CONFLICT','CASH_REFUND_JOURNAL_INVALID']
 ];
 for(const [journalId,expected,reason] of tamperCases){
  const corrupt=await db.connect();
  try{
   await corrupt.query('BEGIN');
   await corrupt.query("SET LOCAL session_replication_role='replica'");
   await corrupt.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",[shop,token]);
   const altered=await corrupt.query("UPDATE gl_journal_entries SET receipt_digest=repeat('0',64) WHERE shop_id=$1 AND id=$2 RETURNING id",[shop,journalId]);
   assert.equal(altered.rowCount,1);
   const result=(await corrupt.query('SELECT status,reason FROM public.g17_supplier_ap_gl_reconcile($1,$2)',[shop,receiptId])).rows[0];
   assert.equal(result.status,expected,JSON.stringify(result));
   if(reason)assert.equal(result.reason,reason);
  }finally{
   await corrupt.query('ROLLBACK').catch(()=>{});
   corrupt.release();
  }
  const clean=await call('g17_supplier_ap_gl_reconcile',receiptId);
  assert.equal(clean.status,'RECORDED_NONCASH_NOT_BANK_VERIFIED');
  assert.equal(clean.linked_journals_valid,true);
 }
 const corruptAudit=await db.connect();
 try{
  await corruptAudit.query('BEGIN');
  await corruptAudit.query("SET LOCAL session_replication_role='replica'");
  await corruptAudit.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",[shop,token]);
  const changed=await corruptAudit.query("UPDATE gl_journal_source_audit SET source_digest=repeat('0',64) WHERE shop_id=$1 AND journal_id=$2 RETURNING journal_id",[shop,postedRefund[0].journal_id]);
  assert.equal(changed.rowCount,1);
  const damaged=(await corruptAudit.query('SELECT status,reason FROM public.g17_supplier_ap_gl_reconcile($1,$2)',[shop,receiptId])).rows[0];
  assert.equal(damaged.status,'LINKED_JOURNAL_CONFLICT');
  assert.equal(damaged.reason,'CASH_REFUND_JOURNAL_INVALID');
 }finally{
  await corruptAudit.query('ROLLBACK').catch(()=>{});
  corruptAudit.release();
 }
 assert.equal((await call('g17_supplier_ap_gl_reconcile',receiptId)).status,'RECORDED_NONCASH_NOT_BANK_VERIFIED');
 console.log('GL05BM_ISOLATED_RECEIPT_AND_AUDIT_TAMPER_5_NEGATIVE_CASES_PASS');
 const noPosting=(await db.query("SELECT (SELECT count(*)::int FROM gl_journal_entries WHERE shop_id=$1) journals, (SELECT count(*)::int FROM gl_journal_source_audit WHERE shop_id=$1) audit,has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE') writer",[shop])).rows[0];
 assert.deepEqual(noPosting,{journals:5,audit:5,writer:false});
 console.log('GL05BE_CANONICAL_PAYMENT_RETURN_REFUND_DRAWER_AND_AP_RECORDED_RECONCILIATION_PASS');
 console.log('GL05BF_CASH_PAYMENT_JOURNAL_CONCURRENT_REPLAY_BANK_DENIED_PRIVATE_GRANTS_PASS');
 console.log('GL05BH_CANDIDATE_ONLY_BANK_UNVERIFIED_POSTING_NOT_LIVE');
}finally{
 await server?.close().catch(()=>{});
 await g16db?.endG16Pool().catch(()=>{});
 await database?.pool.end().catch(()=>{});
 await db?.end().catch(()=>{});
 await admin?.end().catch(()=>{});
 if(started)run(['rm','-f',container]);
}
