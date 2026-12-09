/** GL-05BE / GL-05 test-only claim: authenticated canonical G16 receipt, payment, return and cash evidence on a new disposable PG18 instance. Base 51e50adad6875f0eff51c766c43684d6ab3c5045. Reuses GL05BD isolated canonical migrator and Agent-C HTTP fixture; never calls live DB or the journal writer. No shared runtime files owned. */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import pg from 'pg';

if(process.env.NODE_ENV==='production'||process.env.CI||
 process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('GL05AY_ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT',
 'PGDATABASE','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL']){
 if(process.env[k])throw Error('GL05AY_EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
}
const container='gl05av-owner-'+randomBytes(5).toString('hex');
const dbName='gl05avqa',rootPassword=randomBytes(24).toString('hex');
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
 db=new pg.Pool({connectionString:root,max:2});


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
 ok(await send('/retail/cogs/opening-evidence',{productId:product,physicalBaseUnits:'10',approvedAssetMinor:'700',affirmative:true,evidenceReference:'Synthetic approved opening for return WAC'}));
 const supplier=ok(await send('/suppliers',{name:'Return QA Supplier'})).supplier;
 const po=ok(await send('/purchases',{supplierId:supplier.id,reference:'QA return',lines:[{productId:product,packageLabel:'Box',packQuantity:'5',contentQuantity:'2',unitCostMinor:100}]})).orderId;
 ok(await send('/purchases/'+po+'/confirm',{}));
 const detail=ok(await send('/purchases/'+po)).order;
 const grn=ok(await send('/purchases/'+po+'/receipts',{destinationLocationId:location,lines:[{purchaseOrderLineId:detail.lines[0].purchaseOrderLineId,receivePacks:'5'}]}));
 const ap=grn.payableId;
 const apRow=(await db.query('SELECT receipt_id FROM purchase_payables WHERE shop_id=$1 AND id=$2',[shop,ap])).rows[0];
 assert.ok(apRow?.receipt_id);
 const auditPath='/accounting/grn-ap-journal/'+apRow.receipt_id;
 const line=ok(await send('/purchases/'+po+'/payables')).payables.find(p=>p.payableId===ap).lines[0].receiptLineId;
 const path='/purchase-payables/'+ap+'/returns',paymentPath='/purchase-payables/'+ap+'/payments';
 const retBody={purchaseReceiptLineId:line,returnBaseUnits:'2',reason:'Synthetic canonical G16 return'};
 const key=randomUUID();
 const pair=await Promise.all([send(path,retBody,key),send(path,retBody,key)]);
 assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
 const a=ok(pair[0]);assert.equal(a.returnId,ok(pair[1]).returnId);assert.equal(a.apOffsetMinor,'100');
 const initial=ok(await send(auditPath));
 assert.equal(initial.supplierReturnCost.status,'CARRYING_COST_CREDIT_VARIANCE',JSON.stringify(initial.supplierReturnCost));
 assert.equal(initial.supplierReturnCost.verifiedCarryingCostMinor,'120');
 assert.equal(initial.supplierReturnCost.returnCreditMinor,'100');
 assert.equal(initial.supplierReturnCost.carryingCostMinusCreditMinor,'20');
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
 assert.deepEqual([cost.returnCreditMinor,cost.verifiedCarryingCostMinor,cost.carryingCostMinusCreditMinor],['300','360','60'],JSON.stringify(cost));
 assert.equal(final.canPostJournal,false);
 const noPosting=(await db.query("SELECT (SELECT count(*)::int FROM gl_journal_entries WHERE shop_id=$1) journals, (SELECT count(*)::int FROM gl_journal_source_audit WHERE shop_id=$1) audit,has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE') writer",[shop])).rows[0];
 assert.deepEqual(noPosting,{journals:0,audit:0,writer:false});
 console.log('GL05BE_CANONICAL_PAYMENT_RETURN_REFUND_DRAWER_AND_AP_RECORDED_RECONCILIATION_PASS');
 console.log('GL05BE_BANK_PROVIDER_AND_GL_NOT_CERTIFIED');
}finally{
 await server?.close().catch(()=>{});
 await g16db?.endG16Pool().catch(()=>{});
 await database?.pool.end().catch(()=>{});
 await db?.end().catch(()=>{});
 await admin?.end().catch(()=>{});
 if(started)run(['rm','-f',container]);
}
