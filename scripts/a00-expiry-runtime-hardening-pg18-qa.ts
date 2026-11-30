/** Actual HTTP owner authorization and worker execution against isolated combined PG18 only. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {runAuthorizedReservationExpiry} from '../src/branch/g16-expiry-worker.js';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',OZZYL_G16_AUTO_EXPIRY_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,cashier,branch,location,product,foreign]=Array.from({length:7},()=>randomUUID());
const tokens=[randomUUID()+randomUUID(),randomUUID()+randomUUID()];let n=0,seq=0;
const pass=(msg:string)=>console.log('AUTO_EXPIRY_PASS',++n,msg);
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
let worker:pg.Pool|undefined;
let login='';
const scoped=async<T>(p:pg.Pool,s:string,fn:(q:pg.PoolClient)=>Promise<T>)=>{const c=await p.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[s]);const r=await fn(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}};
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger")).rows[0];
 assert.deepEqual([proof.db,Math.floor(proof.v/10000),proof.ledger],['g16qa',18,87]);
 login='g16_expiry_qa_'+randomUUID().replaceAll('-','').slice(0,12);
 await db.query('CREATE ROLE '+login+' LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION');
 await db.query('GRANT ozzyl_g16_expiry_executor TO '+login+' WITH INHERIT TRUE');
 worker=new pg.Pool({connectionString:'postgres://'+login+'@'+target,max:3});
 await scoped(db,shop,async c=>{
  for(const [i,id] of [owner,cashier].entries()){
   await c.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Expiry QA','synthetic',now())",[id,id+'@example.invalid']);
   await c.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(tokens[i]).digest('hex'),id]);
  }
  await c.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Expiry QA',$3,now()+interval '30 days')",[shop,'expiryqa-'+shop.slice(0,13),owner]);
  await c.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",[shop,owner,cashier]);
  await c.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3)",[shop,branch,owner]);
  await c.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branch,cashier,owner]);
  await c.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await c.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,30,0)",[shop,product]);
  await c.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,30,0)",[shop,location,product]);
  await c.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,30,30,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
  await c.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
 });
 // The isolated login group is insufficient without an explicit operator grant.
 const w=worker;
 await assert.rejects(runAuthorizedReservationExpiry(w,shop,10),/G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED/);
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Foreign QA',$3,now()+interval '30 days')",[foreign,'foreign-'+foreign.slice(0,13),owner]);
 await db.query("INSERT INTO g16_expiry_worker_assignments(shop_id,login_oid,login_name,valid_until,approval_reference) SELECT $1,oid,rolname,now()+interval '1 day','Synthetic operator grant' FROM pg_roles WHERE rolname=$2",[shop,login]);
 await db.query('GRANT pg_read_all_data TO '+login);
 await assert.rejects(runAuthorizedReservationExpiry(w,shop,1),/G16_AUTO_EXPIRY_WORKER_ROLE_UNSAFE/);
 await db.query('REVOKE pg_read_all_data FROM '+login);
 await assert.rejects(runAuthorizedReservationExpiry(w,foreign,10),/G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED/);
 await assert.rejects(scoped(w,foreign,c=>c.query("SELECT public.g16_expire_original_authorized_order($1,$2)",[foreign,randomUUID()])),/G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED/);
 await assert.rejects(scoped(w,shop,c=>c.query("SELECT public.g16_expire_original_authorized_order_private($1,$2)",[shop,randomUUID()])),/permission denied/);
 for(const table of ['g16_expiry_worker_assignments','g16_expiry_attempt_state'])
  await assert.rejects(scoped(w,shop,c=>c.query('SELECT * FROM public.'+table)),/permission denied/);
 // Real worker row lock blocks concurrent operator revocation until the queue transaction commits.
 await scoped(w,shop,async c=>{
  await c.query("SELECT * FROM public.g16_due_auto_expiry_orders($1,1)",[shop]);
  await assert.rejects(scoped(db,shop,async d=>{await d.query("SET LOCAL lock_timeout='150ms'");return d.query("UPDATE g16_expiry_worker_assignments SET enabled=false WHERE shop_id=$1",[shop]);}), (e:any)=>e.code==='55P03');
 });
 await db.query("UPDATE g16_expiry_worker_assignments SET enabled=false WHERE shop_id=$1",[shop]);
 await assert.rejects(runAuthorizedReservationExpiry(w,shop,1),/G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED/);
 await db.query("UPDATE g16_expiry_worker_assignments SET enabled=true,granted_at=now()-interval '2 days',valid_until=now()-interval '1 day' WHERE shop_id=$1",[shop]);
 await assert.rejects(runAuthorizedReservationExpiry(w,shop,1),/G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED/);
 await db.query("UPDATE g16_expiry_worker_assignments SET granted_at=now(),valid_until=now()+interval '1 day' WHERE shop_id=$1",[shop]);
 // Simulate an assignment restored with a stale cluster role OID; name alone never authorizes.
 await db.query("UPDATE g16_expiry_worker_assignments SET login_oid=0 WHERE shop_id=$1",[shop]);
 await assert.rejects(runAuthorizedReservationExpiry(w,shop,1),/G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED/);
 await db.query("UPDATE g16_expiry_worker_assignments SET login_oid=(SELECT oid FROM pg_roles WHERE rolname=$2) WHERE shop_id=$1",[shop,login]);
 pass('operator-bound tenant login, role escalation and stale OID denial, private command and metadata denial, concurrent revocation lock, expired grant denied');
 app=await (await import('../src/app.js')).buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 const send=(path:string,body?:object,who=0,key=randomUUID())=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.218.0.'+(++seq),headers:{cookie:'ozzyl_session='+tokens[who],'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:any)=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json()};
 const draft={sourceLocationId:location,customer:{name:'Synthetic expiry QA',phone:'01712345678'},lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[],reservationExpiresOn:today,autoReleaseReservation:true};
 const create=async(overrides:object={})=>ok(await send('/orders',{...draft,...overrides})).order;
 const state=async(id:string)=>(await db.query("SELECT status,paid_minor::int paid,reservation_auto_release_by,void_branch_id FROM invoices WHERE shop_id=$1 AND id=$2",[shop,id])).rows[0];
 const stock=async()=> (await db.query("SELECT p.stock_on_hand::int physical,p.reserved_pieces::int reserved,l.physical_base::int local,l.reserved_base::int local_reserved FROM catalog_products p JOIN location_stock l ON l.shop_id=p.shop_id AND l.product_id=p.id WHERE p.shop_id=$1 AND p.id=$2",[shop,product])).rows[0];
 for(const bad of [{...draft,reservationExpiresOn:undefined},{...draft,initialPayments:[{amountMinor:10,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}])assert.ok((await send('/orders',bad)).statusCode>=400);
 assert.equal((await send('/orders',draft,1)).statusCode,403);
 assert.deepEqual(await stock(),{physical:30,reserved:0,local:30,local_reserved:0});
 process.env.OZZYL_G16_AUTO_EXPIRY_ENABLED='false';
 assert.equal((await send('/orders',draft)).statusCode,409);
 process.env.OZZYL_G16_AUTO_EXPIRY_ENABLED='true';
 const idem=randomUUID();const e=ok(await send('/orders',draft,0,idem)).order;
 assert.equal(ok(await send('/orders',draft,0,idem)).order.invoiceId,e.invoiceId);
 assert.equal(e.autoReleaseReservation,true);assert.equal(e.reservationExpiresOn,today);assert.equal((await state(e.invoiceId)).reservation_auto_release_by,owner);
 pass('mounted explicit owner opt-in, invalid/paid/cashier denial and exact acknowledgement');
 const manual=await create({autoReleaseReservation:undefined}),paid=await create(),future=await create();
 assert.equal(manual.autoReleaseReservation,undefined);
 ok(await send('/orders/'+paid.invoiceId+'/payments',{amountMinor:10,method:'MANUAL_BANK',receivedOn:today,branchId:branch}));
 const call=(id:string,scope=shop)=>scoped(w,scope,async c=>(await c.query("SELECT public.g16_expire_original_authorized_order($1,$2) AS result",[shop,id])).rows[0].result);
 assert.equal(await call(e.invoiceId),'NOT_DUE');assert.equal(await call(manual.invoiceId),'NOT_AUTHORIZED');
 assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,10),[]);
 await assert.rejects(call(e.invoiceId,randomUUID()),/G16_AUTO_EXPIRY_WORKER_SCOPE_DENIED/);
 await assert.rejects(scoped(w,shop,c=>c.query('SELECT * FROM public.invoices')),/permission denied/);
 await assert.rejects(scoped(w,shop,c=>c.query("SELECT public.g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,NULL,'OWNER',1,'RELEASE',NULL,NULL)",[shop,e.invoiceId,e.lineItems[0].id,location,owner])),/permission denied/);
 const appPool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{await assert.rejects(runAuthorizedReservationExpiry(appPool,shop,10),/G16_AUTO_EXPIRY_DEDICATED_LOGIN_REQUIRED/);
 await assert.rejects(scoped(appPool,shop,c=>c.query("SELECT public.g16_expire_original_authorized_order($1,$2)",[shop,e.invoiceId])),/permission denied/);
 }finally{await appPool.end();}
 pass('worker privilege limited, no direct stock/line access, no early or manual release, tenant scope');
 // Only synthetic known fixtures; change calendar deadline as test administrator.
 await scoped(db,shop,async c=>{
  await c.query('ALTER TABLE invoices DISABLE TRIGGER g16_original_expiry_guard');
  await c.query("UPDATE invoices SET reservation_expires_on=((now() AT TIME ZONE 'Asia/Dhaka')::date-1) WHERE shop_id=$1 AND id=ANY($2::uuid[])",[shop,[e.invoiceId,manual.invoiceId,paid.invoiceId]]);
  await c.query('ALTER TABLE invoices ENABLE TRIGGER g16_original_expiry_guard');
 });
 assert.equal(await call(paid.invoiceId),'MANUAL_REVIEW');
 const before=await stock();const pair=await Promise.all([call(e.invoiceId),call(e.invoiceId)]);assert.deepEqual(pair.sort(),['CLOSED','EXPIRED']);
 assert.deepEqual(await state(e.invoiceId),{status:'VOIDED',paid:0,reservation_auto_release_by:owner,void_branch_id:branch});
 assert.deepEqual(await stock(),{physical:before.physical,reserved:before.reserved-2,local:before.local,local_reserved:before.local_reserved-2});
 const ev=(await db.query("SELECT detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_CANCELLED'",[shop,e.invoiceId])).rows;assert.equal(ev.length,1);assert.equal(ev[0].detail.automatic,true);assert.equal(ev[0].detail.authorizedBy,owner);assert.equal(ev[0].detail.executionPrincipal,login);
 assert.equal((await db.query("SELECT count(*)::int n FROM location_stock_events WHERE shop_id=$1 AND source_kind='RELEASE' AND source_id=$2",[shop,e.lineItems[0].id])).rows[0].n,1);
 assert.equal((await db.query("SELECT count(*)::int n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2",[shop,e.invoiceId])).rows[0].n,0);
 pass('concurrent release uses original stock transaction once and records actual worker principal, no refund or physical change');
 const second=await create();await scoped(db,shop,async c=>{await c.query('ALTER TABLE invoices DISABLE TRIGGER g16_original_expiry_guard');await c.query("UPDATE invoices SET reservation_expires_on=((now() AT TIME ZONE 'Asia/Dhaka')::date-1) WHERE shop_id=$1 AND id=$2",[shop,second.invoiceId]);await c.query('ALTER TABLE invoices ENABLE TRIGGER g16_original_expiry_guard');});
 await db.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
 const blocked=await runAuthorizedReservationExpiry(w,shop,10);assert.deepEqual(blocked,[{invoiceId:second.invoiceId,result:'ERROR',code:'G16_AUTO_EXPIRY_DELEGATION_REVOKED'}]);assert.equal((await state(second.invoiceId)).status,'POSTED');
 const failure=(await db.query("SELECT attempts,last_result,execution_login,retry_after>now() deferred FROM g16_expiry_attempt_state WHERE shop_id=$1 AND invoice_id=$2",[shop,second.invoiceId])).rows[0];
 assert.deepEqual(failure,{attempts:1,last_result:'ERROR:G16_AUTO_EXPIRY_DELEGATION_REVOKED',execution_login:login,deferred:true});
 await db.query("UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
 assert.equal(await call(second.invoiceId),'DEFERRED');
 assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,1),[]);
 const third=await create();
 await scoped(db,shop,async c=>{
  await c.query('ALTER TABLE invoices DISABLE TRIGGER g16_original_expiry_guard');
  await c.query("UPDATE invoices SET reservation_expires_on=((now() AT TIME ZONE 'Asia/Dhaka')::date-1) WHERE shop_id=$1 AND id=$2",[shop,third.invoiceId]);
  await c.query('ALTER TABLE invoices ENABLE TRIGGER g16_original_expiry_guard');
  await c.query("UPDATE g16_expiry_attempt_state SET last_attempt_at=now()-interval '1 hour',retry_after=now()-interval '1 minute' WHERE shop_id=$1 AND invoice_id=$2",[shop,second.invoiceId]);
 });
 // Both are due, but never-attempted work precedes a previous failure even after cooldown.
 assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,1),[{invoiceId:third.invoiceId,result:'EXPIRED'}]);
 assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,1),[{invoiceId:second.invoiceId,result:'EXPIRED'}]);assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,10),[]);
 pass('durable failure receipt, cooldown denial, healthy queue fairness and subsequent exact retry');
 assert.equal((await state(future.invoiceId)).status,'POSTED');assert.equal((await state(paid.invoiceId)).paid,10);assert.equal((await state(manual.invoiceId)).status,'POSTED');
 pass('bounded worker queue, owner revocation blocks release, retry after reauthorization, manual/paid/future preserved');
 // Inject a failure on the second original line, after the first release would have posted.
 // Only disposable QA; no production guards are disabled to perform worker writes.
 const multi=await create({lines:[{...draft.lines[0],quantity:'1'},{...draft.lines[0],quantity:'1'}]});
 const sorted=multi.lineItems.map((l:any)=>l.id as string).sort();assert.equal(sorted.length,2);
 await scoped(db,shop,async c=>{
  await c.query('ALTER TABLE invoices DISABLE TRIGGER g16_original_expiry_guard');
  await c.query("UPDATE invoices SET reservation_expires_on=((now() AT TIME ZONE 'Asia/Dhaka')::date-1) WHERE shop_id=$1 AND id=$2",[shop,multi.invoiceId]);
  await c.query('ALTER TABLE invoices ENABLE TRIGGER g16_original_expiry_guard');
 });
 const beforeFailure=await stock();
 await db.query("CREATE FUNCTION public.qa_expiry_fail_second_line() RETURNS trigger LANGUAGE plpgsql AS $qa$ BEGIN IF NEW.source_kind='RELEASE' AND NEW.source_id::text=TG_ARGV[0] THEN RAISE EXCEPTION 'G16_QA_INJECTED_SECOND_LINE' USING ERRCODE='23514'; END IF; RETURN NEW; END $qa$");
 try{
  assert.match(sorted[1],/^[0-9a-f-]{36}$/);
  await db.query("CREATE TRIGGER qa_expiry_fail_second_line BEFORE INSERT ON public.location_stock_events FOR EACH ROW EXECUTE FUNCTION public.qa_expiry_fail_second_line('"+sorted[1]+"')");
  assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,1),[{invoiceId:multi.invoiceId,result:'ERROR',code:'G16_QA_INJECTED_SECOND_LINE'}]);
  assert.deepEqual(await stock(),beforeFailure);
  assert.equal((await state(multi.invoiceId)).status,'POSTED');
  assert.equal((await db.query("SELECT count(*)::int n FROM location_stock_events WHERE shop_id=$1 AND source_kind='RELEASE' AND source_id=ANY($2::uuid[])",[shop,sorted])).rows[0].n,0);
  assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND action='ORDER_CANCELLED' AND target_id=$2",[shop,multi.invoiceId])).rows[0].n,0);
  assert.equal((await db.query("SELECT attempts FROM g16_expiry_attempt_state WHERE shop_id=$1 AND invoice_id=$2",[shop,multi.invoiceId])).rows[0].attempts,1);
 }finally{
  await db.query("DROP TRIGGER IF EXISTS qa_expiry_fail_second_line ON public.location_stock_events");
  await db.query("DROP FUNCTION public.qa_expiry_fail_second_line()");
 }
 assert.equal(await call(multi.invoiceId),'DEFERRED');
 assert.equal(ok(await send('/orders/'+multi.invoiceId+'/cancel',{reason:'Owner inspected failed test reservation',expireReservation:true})).order.status,'VOIDED');
 assert.deepEqual(await runAuthorizedReservationExpiry(w,shop,1),[]);
 pass('second-line failure rolls back first release and all business evidence; durable retry does not block manual owner cancellation');
 console.log('AUTO_EXPIRY_HARDENED_SUMMARY '+n+'/'+n+' PASS');
}finally{if(app)await app.close();if(worker)await worker.end();if(login)await db.query('DROP ROLE IF EXISTS '+login);await db.end();}
