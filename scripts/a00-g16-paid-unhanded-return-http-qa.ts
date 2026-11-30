/** Real original HTTP writes on the existing isolated combined candidate PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,branch,location,product,refundBranch]=Array.from({length:6},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.pack);
 if(process.env.A00_FINAL_COMBINED_QA==='YES')assert.equal((await db.query("SELECT to_regprocedure('public.g16_release_original_paid_unhanded_return(uuid,uuid,uuid,uuid,text,bigint,uuid)') IS NOT NULL AS installed")).rows[0].installed,true,'combined installed original writer required');
 else await db.query(await readFile(new URL('../sql/candidates/g16_paid_unhanded_return_UNNUMBERED.sql',import.meta.url),'utf8'));
 // Explicit synthetic initial stock provenance; not a claim of production opening certification.
 const tx=await db.connect();
 try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Order QA','synthetic',now())",[owner,owner+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Order QA',$3,now()+interval '30 days')",[shop,'orderqa-'+shop.slice(0,13),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3)",[shop,branch,owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'REF','Refund branch',$3)",[shop,refundBranch,owner]);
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
 const create=async(paid:number)=>ok(await send('/orders',{sourceLocationId:location,customer:{name:'Synthetic QA',phone:'01712345678'},
 lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
 handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:paid,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
 const stock=async()=> (await db.query(`SELECT p.stock_on_hand::int physical,p.reserved_pieces::int reserved,l.physical_base::int local,l.reserved_base::int local_reserved
 FROM catalog_products p JOIN location_stock l ON l.shop_id=p.shop_id AND l.product_id=p.id WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0];
 const o=await create(200),id=o.order.invoiceId,path='/orders/'+id+'/returns';
 const body={confirmed:true,scope:'FULL_UNDELIVERED',reason:'Synthetic prepaid return',expectedCreditMinor:200,refundAmountMinor:200,method:'MANUAL_BANK',branchId:refundBranch};
 assert.deepEqual(await stock(),{physical:10,reserved:2,local:10,local_reserved:2});
 const missing=await send(path,{...body,branchId:undefined});assert.equal(missing.statusCode,422,missing.body);
 const wrong=await send(path,{...body,refundAmountMinor:199});assert.ok(wrong.statusCode>=400,wrong.body);
 assert.deepEqual(await stock(),{physical:10,reserved:2,local:10,local_reserved:2});
 const idem=randomUUID(),pair=await Promise.all([send(path,body,idem),send(path,body,idem)]);
 const a=ok(pair[0]),r=ok(pair[1]);assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201]);
 assert.equal(a.returnId,r.returnId);assert.equal(a.refundId,r.refundId);assert.equal(a.refundBranchId,refundBranch);
 assert.equal(a.physicalRestockedPieces,0);assert.deepEqual(a.releasedByProduct,[{productId:product,pieces:2}]);
 assert.deepEqual(await stock(),{physical:10,reserved:0,local:10,local_reserved:0});
 assert.equal((await send(path,body)).statusCode,409);
 console.log('PASS prepaid original release, no physical stock increase, concurrent replay, explicit refund branch');
 const o2=await create(100),id2=o2.order.invoiceId;
 const second=ok(await send('/orders/'+id2+'/returns',{...body,scope:'FULL_RETURN',refundAmountMinor:100,receivedItems:[]}));
 assert.equal(second.scope,'FULL_RETURN');assert.equal(second.refundAmountMinor,100);assert.equal(second.dueMinor,0);assert.deepEqual(second.restockedByProduct,[]);
 assert.deepEqual(await stock(),{physical:10,reserved:0,local:10,local_reserved:0});
 console.log('PASS partly paid unhanded full credit, actual collected refund only');
 const o3=await create(200),id3=o3.order.invoiceId,path3='/orders/'+id3+'/returns';
 const cash={...body,method:'CASH'};
 const noShift=await send(path3,cash);assert.equal(noShift.statusCode,409,noShift.body);assert.equal(noShift.json().code,'G16_FIN_CASH_SHIFT_REQUIRED');
 const shift=ok(await send('/cash-shifts/open',{branchId:refundBranch,openingFloatMinor:'1000'}));
 const cashResult=ok(await send(path3,{...cash,cashShiftId:shift.shiftId}));
 const proof2=(await db.query(`SELECT (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
 (SELECT count(*)::int FROM cash_refund_payouts WHERE shop_id=$1) payouts,
 (SELECT count(*)::int FROM cash_drawer_events WHERE shop_id=$1 AND event_kind='CASH_REFUND') cash_events,
 (SELECT count(*)::int FROM invoices WHERE shop_id=$1 AND status='REFUNDED') refunded_orders,
 (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1 AND source_kind='RELEASE') releases,
 (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND kind IN('RETURN','REFUND')) restock_events`,[shop])).rows[0];
 assert.equal(cashResult.recordedOnly,true);assert.deepEqual(proof2,{refunds:3,payouts:0,cash_events:0,refunded_orders:3,releases:3,restock_events:0});
 console.log('PASS cash origination requires exact open branch shift; no physical payout fabricated');
 const payoutPath='/cash-shifts/'+shift.shiftId+'/refund-payouts',payoutKey=randomUUID(),payoutBody={refundRecordId:cashResult.refundId,amountMinor:'200',confirmed:true,reason:'Synthetic separate physical handout'};
 const payouts=await Promise.all([send(payoutPath,payoutBody,payoutKey),send(payoutPath,payoutBody,payoutKey)]);
 assert.deepEqual(payouts.map(x=>x.statusCode).sort(),[200,201],payouts.map(x=>x.body).join('\n'));
 assert.equal(payouts[0].json().payoutId,payouts[1].json().payoutId);
 const payoutEvidence=(await db.query(`SELECT r.refund_branch_id,d.branch_id,d.amount_minor::text amount,(SELECT count(*)::int FROM cash_refund_payouts WHERE shop_id=$1 AND refund_record_id=$2) payouts FROM refund_records r JOIN cash_refund_payouts p ON p.shop_id=r.shop_id AND p.refund_record_id=r.id JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id WHERE r.shop_id=$1 AND r.id=$2`,[shop,cashResult.refundId])).rows[0];
 assert.deepEqual(payoutEvidence,{refund_branch_id:refundBranch,branch_id:refundBranch,amount:'200',payouts:1});
 assert.equal(ok(await send('/cash-shifts/'+shift.shiftId)).shift.expectedCashMinor,'800');
 console.log('PASS original HTTP refund followed by separately confirmed real drawer payout exactly once');
 const o4=await create(200),id4=o4.order.invoiceId;
 ok(await send('/orders/'+id4+'/handovers',{items:[{invoiceLineId:o4.order.lineItems[0].id,quantity:'1'}],handedOverOn:today}));
 const blocked=await send('/orders/'+id4+'/returns',body);assert.ok(blocked.statusCode>=400,blocked.body);
 assert.deepEqual(await stock(),{physical:9,reserved:1,local:9,local_reserved:1});
 console.log('PASS physical handover cannot be refunded through unhanded release');
 const acl=(await db.query("SELECT has_table_privilege('ozzyl_app','location_stock','UPDATE') app_write,has_function_privilege('ozzyl_app','g16_release_original_paid_unhanded_return(uuid,uuid,uuid,uuid,text,bigint,uuid)','EXECUTE') app_exec")).rows[0];
 assert.deepEqual(acl,{app_write:false,app_exec:true});
 const c=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{const tx=await c.connect();try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await assert.rejects(tx.query("SELECT public.g16_release_original_paid_unhanded_return($1,$2,$3,$4,$5,1,NULL)",[shop,id,a.returnId,owner,createHash('sha256').update(token).digest('hex')]));
  await tx.query('ROLLBACK');
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[randomUUID()]);
  await assert.rejects(tx.query("SELECT public.g16_release_original_paid_unhanded_return($1,$2,$3,$4,$5,1,NULL)",[shop,id4,a.returnId,owner,createHash('sha256').update(token).digest('hex')]),/G16_PAID_RETURN_PRINCIPAL_DENIED/);
  await tx.query('ROLLBACK');
 }finally{tx.release();}}finally{await c.end();}
 console.log('PASS restricted definer replay and cross-tenant forgery rejected');
 console.log('A00_G16_PAID_UNHANDED_RETURN 6/6 PASS');
}finally{if(app)await app.close();await db.end();}
