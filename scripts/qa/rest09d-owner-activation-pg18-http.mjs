/** REST09 QA ONLY. Real Fastify inject + disposable loopback Docker PG18.
 * Never talks to live endpoints/databases; never publishes money or deploys.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hostname} from 'node:os';

if(hostname()!=='pcare'||process.env.OZZYL_LOCAL_CI!=='1'||
   process.env.OZZYL_LOCAL_CI_HOST!=='pcare')
 throw Error('LOCAL_ONLY_QA_HOST_REQUIRED');

// A separate, already-started QA-only PG18 container avoids repeated Docker
// init races on loaded hosts. Never re-use any production or unrelated service.
const borrowed=process.env.REST09_LOCAL_QA_PG_CONTAINER??'';
if(borrowed&&!/^rest09f-probe-pg18-[0-9]{8}$/.test(borrowed))
 throw Error('QA_PRESTARTED_CONTAINER_NAME_NOT_OWNED');
const name=borrowed||'rest09d-activation-pg18-'+process.pid+'-'+randomUUID().slice(0,8);
let started=false,app=null,owner=null,connectionPool=null,closeAuthControl=null;
const docker=(args,input,allowError=false)=>{
 const x=spawnSync('docker',args,{input,encoding:'utf8',timeout:110000,maxBuffer:64*1024*1024});
 if(x.error||(!allowError&&x.status!==0))
  throw Error('QA_DOCKER_FAILURE '+JSON.stringify({command:args.slice(0,3),code:x.status,
   error:x.error?.message,stderr:x.stderr?.slice(-3500),stdout:x.stdout?.slice(-500)}));
 return x;
};
const q=(sql,user='postgres')=>docker(['exec','-i',name,'psql','-X','-q','-A','-t',
 '-v','ON_ERROR_STOP=1','-U',user,'-d','postgres'],sql);
const shop='00000000-0000-4000-8000-000000000001';
const invoice='00000000-0000-4000-8000-000000000025';
const cashier='00000000-0000-4000-8000-000000000041';
const foreignOwner='00000000-0000-4000-8000-000000000042';
const foreignShop='00000000-0000-4000-8000-000000000043';
const ownerToken='r'.repeat(48),cashierToken='c'.repeat(48),foreignToken='t'.repeat(48);
const key='rest09_http_same_key_0001';
const body={expectedTotalMinor:1000,method:'CASH',
 reason:'Owner-approved recorded-only food refund',reference:null};

try{
 if(borrowed){
  const inspected=JSON.parse(docker(['inspect',name]).stdout)[0];
  if(inspected.Config?.Image!=='postgres:18-alpine'||
     inspected.State?.Running!==true||
     inspected.HostConfig?.NetworkMode!=='bridge'||
     inspected.HostConfig?.AutoRemove!==true||
     (inspected.Mounts??[]).length!==1||
     inspected.Mounts[0].Type!=='volume'||
     inspected.Mounts[0].Destination!=='/var/lib/postgresql'||
     !/^[a-f0-9]{64}$/.test(inspected.Mounts[0].Name))
   throw Error('QA_PRESTARTED_CONTAINER_NOT_ISOLATED_PG18');
  const fresh=docker(['exec',name,'psql','-X','-qAt','-U','postgres','-d','postgres',
   '-c',"SELECT (to_regclass('public.schema_migrations') IS NULL)::text"]);
  if(fresh.stdout.trim()!=='true')
   throw Error('QA_PRESTARTED_CONTAINER_NOT_EMPTY');
  // We own this named, ephemeral container; ensure cleanup after local QA.
  started=true;
 }else{
  docker(['run','-d','--rm','--network','bridge','-p','127.0.0.1::5432','--name',
   name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18-alpine']);
  started=true;
 }
 // pg_isready can briefly succeed against the disposable init server.
 // Require the official image's init-complete marker and a live final-server
 // psql probe before starting the large transactional migration payload.
 let ready=false;
 for(let i=0;i<150;i++){
  const logs=docker(['logs',name],undefined,true);
  const initialized=(logs.stdout+logs.stderr).includes('PostgreSQL init process complete; ready for start up.');
  if(initialized){
   const probe=docker(['exec',name,'psql','-X','-q','-A','-t',
    '-U','postgres','-d','postgres','-c','SELECT 1'],undefined,true);
   if(probe.status===0&&probe.stdout.trim()==='1'){
    ready=true;break;
   }
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,200);
 }
 if(!ready)throw Error('QA_PG18_NOT_READY');
 const mapped=docker(['port',name,'5432/tcp']).stdout.trim();
 const match=mapped.match(/127\.0\.0\.1:(\d+)/);
 if(!match)throw Error('QA_LOCALHOST_BINDING_NOT_VERIFIED');
 const port=Number(match[1]);
 console.log('REST09_HTTP_DISPOSABLE_LOOPBACK_PORT_VERIFIED');

 const manifest=readFileSync('src/migration-manifest.ts','utf8');
 const a=manifest.indexOf('export const MIGRATION_FILES=['),b=manifest.indexOf('] as const;',a);
 if(a<0||b<a)throw Error('REST09_MANIFEST_MISSING');
 const files=[...manifest.slice(a,b).matchAll(/'([0-9]{3}_[^']+\.sql)'/g)].map(v=>v[1]);
 if(files.length!==336||files.at(-1)!=='350_g16_restaurant_preparation_location_custody_read.sql')
  throw Error('REST09_MANIFEST_NOT_ACCEPTED');
 let ddl="BEGIN;\nSET client_min_messages=warning;\n"+
  "CREATE ROLE ozzyl_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;\n"+
  "CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS;\n"+
  "CREATE TABLE public.schema_migrations(filename text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz DEFAULT now(), baselined boolean DEFAULT false);\n";
 for(const file of files){
  const sql=readFileSync('sql/'+file,'utf8');
  ddl+='-- REST09 '+file+'\n'+sql+'\n';
  ddl+="INSERT INTO public.schema_migrations(filename,checksum) VALUES('"+file+"','accepted-by-exact-qa-fixture');\n";
 }
 ddl+="COMMIT;\n";
 q(ddl);
 const n=Number(q('SELECT count(*) FROM public.schema_migrations;').stdout.trim());
 assert.equal(n,336);
 console.log('REST09D_PG18_336_MIGRATIONS_PASS');

 q("CREATE ROLE rest09_http_auth_control LOGIN PASSWORD 'qa_control_unique_pw';\n"+
   "GRANT ozzyl_auth_control_writer TO rest09_http_auth_control;");
 // Make the synthetic fixture's published Recipe SHA real for KOT-time proof.
  const recipeDigest=createHash('sha256').update(JSON.stringify({
   menuProductId:'00000000-0000-4000-8000-000000000006',version:1,
   components:[{ingredientProductId:'00000000-0000-4000-8000-000000000005',
    unitCode:'G',baseUnitsPerPortion:'100'}]
  })).digest('hex');
  const fixture=readFileSync('scripts/qa/rest09-full-real-recorded-refund-pg18.sql','utf8')
   .replaceAll("repeat('b',64)","'"+recipeDigest+"'");
 const marker='\\echo REST09_ORIGINAL_ISSUE_AND_PAYMENT_GL_VERIFIED';
 const cut=fixture.indexOf(marker);
 if(cut<0)throw Error('ORIGINAL_INVOICE_FIXTURE_MARKER_MISSING');
 q(fixture.slice(0,cut+marker.length)+'\n');
 console.log('REST09_HTTP_REAL_ORIGINAL_INVOICE_PAYMENT_GL_SEEDED');

 const extra=
 "INSERT INTO public.users(id,email,display_name,password_hash,email_verified_at) VALUES"+
 "('"+cashier+"','cashier@invalid.example','Synthetic cashier',repeat('x',128),now()),"+
 "('"+foreignOwner+"','foreign@invalid.example','Synthetic foreign owner',repeat('x',128),now());\n"+
 "INSERT INTO public.memberships(shop_id,user_id,role,active) VALUES('"+shop+"','"+cashier+"','CASHIER',true);\n"+
 "INSERT INTO public.shops(id,slug,name,owner_user_id,active_until,subscription_mode) VALUES"+
 "('"+foreignShop+"','rest09-other-qa','Other QA shop','"+foreignOwner+"',now()+interval '30 days','ONGOING');\n"+
 "INSERT INTO public.memberships(shop_id,user_id,role,active) VALUES('"+foreignShop+"','"+foreignOwner+"','OWNER',true);\n"+
 "INSERT INTO public.sessions(token_hash,user_id,expires_at) VALUES"+
 "(encode(sha256(convert_to(repeat('c',48),'UTF8')),'hex'),'"+cashier+"',now()+interval '2 hours'),"+
 "(encode(sha256(convert_to(repeat('t',48),'UTF8')),'hex'),'"+foreignOwner+"',now()+interval '2 hours');\n";
 q(extra);
 console.log('REST09_HTTP_TWO_SHOP_OWNER_CASHIER_SEEDED');

 // Original synthetic Restaurant/GL fixture was activated to create verified
 // original source evidence. Turn only its synthetic authorities OFF before the
 // Owner control workflow, without touching historical ingredient/GL sources.
 q("UPDATE public.restaurant_ingredient_posting_authority SET enabled=false,approved_at=NULL,approved_by=NULL WHERE shop_id='"+shop+"';"+
   "UPDATE public.restaurant_prepared_refund_authority SET enabled=false,approved_at=NULL,approved_by=NULL WHERE shop_id='"+shop+"';");
 console.log('REST09D_SYNTHETIC_SHOP_DEFAULT_OFF_PASS');


 const pgbase='127.0.0.1:'+port+'/postgres';
 process.env.DATABASE_URL='postgres://ozzyl_app:qa_app_unique_pw@'+pgbase;
 process.env.DATABASE_OWNER_URL='postgres://postgres:qa_owner_unique_pw@'+pgbase;
 process.env.AUTH_CONTROL_DATABASE_URL='postgres://rest09_http_auth_control:qa_control_unique_pw@'+pgbase;
 process.env.OZZYL_RESTAURANT_ENABLED='true';
 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED='true';
 process.env.OZZYL_RESTAURANT_INGREDIENT_READINESS_ENABLED='true';
 process.env.OZZYL_RESTAURANT_RECIPE_ENABLED='true';
 process.env.OZZYL_RESTAURANT_KITCHEN_ENABLED='true';
  process.env.OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED='true';
 process.env.OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED='true';
 process.env.OZZYL_RESTAURANT_PREPARED_BILLING_ENABLED='true';
 process.env.APP_ORIGIN='http://127.0.0.1:5175';
 process.env.AUTH062_LOCAL_ONLY='YES';
 process.env.NODE_ENV='test';
 const [{buildApp},{pool},{closeAuthControlPoolForLocalQa},pg]=await Promise.all([
  import('../../src/app.ts'),import('../../src/db.ts'),import('../../src/auth-control-db.ts'),import('pg')
 ]);
 connectionPool=pool;closeAuthControl=closeAuthControlPoolForLocalQa;
 const PgClient=pg.default.Client;
 owner=new PgClient({connectionString:process.env.DATABASE_OWNER_URL});
 await owner.connect();
 app=await buildApp();

 // REST09F: actual authenticated Catalog -> Ticket -> immutable Kitchen KOT.
 // This synthetic Owner and Shop only exist in a disposable PostgreSQL 18.
 const catalogUrl='/api/shops/'+shop+'/restaurant/menu-catalog';
 const header={cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'};
 const menu=await app.inject({method:'GET',url:catalogUrl+'?search=cooked&limit=50',headers:header});
 assert.equal(menu.statusCode,200,menu.body);
 assert.equal(menu.headers['cache-control'],'private, no-store');
 assert.equal(menu.json().menuProducts.length,1);
 assert.deepEqual(menu.json().menuProducts[0],{
  id:'00000000-0000-4000-8000-000000000006',
  name:'QA cooked food',unitPriceMinor:500,recipeMapped:true});
 const ingredient=await app.inject({method:'GET',url:catalogUrl+'?search=rice',headers:header});
 assert.equal(ingredient.statusCode,200,ingredient.body);
 assert.equal(ingredient.json().menuProducts.length,0,'TRACKED_RAW_INGREDIENT_LEAK');
 const noAuthMenu=await app.inject({method:'GET',url:catalogUrl});
 assert.equal(noAuthMenu.statusCode,401,noAuthMenu.body);
 const crossMenu=await app.inject({method:'GET',url:catalogUrl,
  headers:{cookie:'ozzyl_session='+foreignToken,'x-ozzyl-client':'1'}});
 assert.equal(crossMenu.statusCode,403,crossMenu.body);
 const invalidMenu=await app.inject({method:'GET',url:catalogUrl+'?limit=101',headers:header});
 assert.equal(invalidMenu.statusCode,422,invalidMenu.body);
 const ownerNew=await app.inject({method:'POST',
  url:'/api/shops/'+shop+'/restaurant/tickets',headers:{...header,'content-type':'application/json'},
  payload:{tableId:'00000000-0000-4000-8000-000000000008'}});
 assert.equal(ownerNew.statusCode,200,ownerNew.body);
 const newTicket=ownerNew.json();
 const itemCreate=await app.inject({method:'POST',
  url:'/api/shops/'+shop+'/restaurant/tickets/'+newTicket.id+'/items',
  headers:{...header,'content-type':'application/json'},
  payload:{productId:menu.json().menuProducts[0].id,
   nameSnapshot:menu.json().menuProducts[0].name,qty:1}});
 assert.equal(itemCreate.statusCode,200,itemCreate.body);
 assert.equal(itemCreate.json().productId,menu.json().menuProducts[0].id);
 const current=await app.inject({method:'GET',
  url:'/api/shops/'+shop+'/restaurant/tickets/'+newTicket.id,headers:header});
 assert.equal(current.statusCode,200,current.body);
 assert.equal(current.json().items[0].productId,menu.json().menuProducts[0].id);
 const publish=await app.inject({method:'POST',
  url:'/api/shops/'+shop+'/restaurant/tickets/'+newTicket.id+'/kitchen-dispatch',
  headers:{...header,'content-type':'application/json'},
  payload:{expectedVersion:current.json().ticket.version,requestKey:'rest09f_new_ticket_kot_0001'}});
 assert.equal(publish.statusCode,200,publish.body);
 assert.equal(publish.json().snapshot.ingredientEvidence.plan.complete,true);
 assert.equal(publish.json().snapshot.ingredientEvidence.plan.recipes.length,1);
 assert.equal(publish.json().snapshot.ingredientEvidence.plan.recipes[0].menuProductId,
  menu.json().menuProducts[0].id);
 const replayKot=await app.inject({method:'POST',
  url:'/api/shops/'+shop+'/restaurant/tickets/'+newTicket.id+'/kitchen-dispatch',
  headers:{...header,'content-type':'application/json'},
  payload:{expectedVersion:current.json().ticket.version,requestKey:'rest09f_new_ticket_kot_0001'}});
 assert.equal(replayKot.statusCode,200,replayKot.body);
 assert.equal(replayKot.json().replayed,true,'KOT_DUPLICATE_REPLAY_NOT_IDEMPOTENT');
 assert.equal(replayKot.json().id,publish.json().id);
 const savedKot=await owner.query(
  'SELECT snapshot_json,snapshot_sha256 FROM restaurant_kitchen_dispatches WHERE shop_id=$1 AND ticket_id=$2',
  [shop,newTicket.id]);
 assert.equal(savedKot.rows.length,1,'KOT_PERSISTED_TWICE_OR_MISSING');
 assert.equal(savedKot.rows[0].snapshot_json.items[0].productId,
  menu.json().menuProducts[0].id);
 assert.equal(savedKot.rows[0].snapshot_json.ingredientEvidence.plan.recipes[0].menuProductId,
  menu.json().menuProducts[0].id);
 assert.equal(savedKot.rows[0].snapshot_sha256,publish.json().snapshotSha256);
 console.log('REST09F_REAL_OWNER_MENU_PRODUCT_TICKET_KOT_RECIPE_LINEAGE_PASS');
 console.log('REST09F_SAVED_KOT_PRODUCT_ID_PERSISTENCE_AND_REPLAY_PASS');


 
 const activation='/api/shops/'+shop+'/restaurant-finance-activation';
 const act=(cookie,payload)=>app.inject({method:'POST',url:activation,headers:{
  'content-type':'application/json','x-ozzyl-client':'1',
  ...(cookie?{cookie:'ozzyl_session='+cookie}:{})},payload});
 const status=(cookie,shopID=shop)=>app.inject({method:'GET',
  url:'/api/shops/'+shopID+'/restaurant-finance-activation',
  headers:{'x-ozzyl-client':'1',...(cookie?{cookie:'ozzyl_session='+cookie}:{})}});
 const fresh=await status(ownerToken);
 assert.equal(fresh.statusCode,200,fresh.body.slice(0,350));
 assert.deepEqual({version:fresh.json().version,prepared:fresh.json().preparedEnabled,
  refund:fresh.json().refundEnabled,restaurant:fresh.json().restaurantEnabled,
  g16:fresh.json().g16Active},{version:0,prepared:false,refund:false,
  restaurant:true,g16:true});
 assert.equal(fresh.json().platformPreparedAvailable,true);
 assert.equal(fresh.json().platformRefundAvailable,true);
 assert.equal((await status(cashierToken)).statusCode,403);
 assert.equal((await status(foreignToken)).statusCode,403);
 const foreign=await status(foreignToken,foreignShop);
 assert.equal(foreign.statusCode,200,foreign.body);
 assert.equal(foreign.json().preparedEnabled,false);
 assert.equal((await status('')).statusCode,401);

 const foreignAct=await app.inject({method:'POST',
  url:'/api/shops/'+foreignShop+'/restaurant-finance-activation',
  headers:{'content-type':'application/json','x-ozzyl-client':'1',
   cookie:'ozzyl_session='+foreignToken},
  payload:{kind:'PREPARED',enabled:true,expectedVersion:0,requestKey:'rest09d_foreign_not_ready_001'}});
 assert.equal(foreignAct.statusCode,409,foreignAct.body);
 const access=new pg.default.Client({connectionString:process.env.DATABASE_URL});
 await access.connect();
 try{
  await assert.rejects(access.query(
   "UPDATE public.restaurant_finance_activation_state SET prepared_enabled=true WHERE shop_id=$1",
   [shop]),e=>e.code==='42501');
 }finally{await access.end();}
 console.log('REST09D_SHOP_NOT_READY_AND_DIRECT_APP_DML_DENIED_PASS');

 const prepared={kind:'PREPARED',enabled:true,expectedVersion:0,requestKey:'rest09d_prepare_once_0001'};
 assert.equal((await act(cashierToken,prepared)).statusCode,403);
 assert.equal((await act(foreignToken,prepared)).statusCode,403);
 assert.equal((await act('',prepared)).statusCode,401);
 const firstSwitch=await act(ownerToken,prepared);
 assert.equal(firstSwitch.statusCode,200,firstSwitch.body);
 assert.equal(firstSwitch.json().version,1);
 assert.equal(firstSwitch.json().preparedEnabled,true);
 assert.equal(firstSwitch.json().refundEnabled,false);
 assert.equal(firstSwitch.json().exactReplay,false);
 const replay=await act(ownerToken,prepared);
 assert.equal(replay.statusCode,200,replay.body);
 assert.equal(replay.json().exactReplay,true);
 const conflict=await act(ownerToken,{...prepared,enabled:false});
 assert.equal(conflict.statusCode,409,conflict.body);
 const simultaneous=await Promise.all([
  act(ownerToken,{kind:'REFUND',enabled:true,expectedVersion:1,requestKey:'rest09d_race_refund_a_0002'}),
  act(ownerToken,{kind:'REFUND',enabled:true,expectedVersion:1,requestKey:'rest09d_race_refund_b_0003'})
 ]);
 assert.deepEqual(simultaneous.map(x=>x.statusCode).sort(),[200,409],
  'REST09D_RACE '+JSON.stringify(simultaneous.map(x=>[x.statusCode,x.body.slice(0,200)])));
 const winner=simultaneous[0].statusCode===200?'rest09d_race_refund_a_0002':'rest09d_race_refund_b_0003';
 const again=await act(ownerToken,{kind:'REFUND',enabled:true,expectedVersion:1,requestKey:winner});
 assert.equal(again.statusCode,200,again.body);
 assert.equal(again.json().exactReplay,true);
 const after=await status(ownerToken);
 assert.equal(after.statusCode,200,after.body);
 assert.equal(after.json().version,2);
 assert.equal(after.json().preparedEnabled,true);
 assert.equal(after.json().refundEnabled,true);
 const events=await owner.query('SELECT kind,version FROM public.restaurant_finance_activation_events WHERE shop_id=$1 ORDER BY version',[shop]);
 assert.deepEqual(events.rows.map(r=>[r.kind,Number(r.version)]),[['PREPARED',1],['REFUND',2]]);
 console.log('REST09D_OWNER_READ_CASHIER_FOREIGN_DENIAL_IDEMPOTENT_CONCURRENT_TOGGLE_PASS');

 const path='/api/shops/'+shop+'/restaurant/bills/'+invoice+'/recorded-refund';
 const common={'content-type':'application/json','x-ozzyl-client':'1',
  'idempotency-key':key};
 const send=(cookie,requestKey=key,data=body)=>app.inject({
  method:'POST',url:path,headers:{...common,'idempotency-key':requestKey,
   ...(cookie?{cookie:'ozzyl_session='+cookie}:{})},payload:data
 });
 const negative=[['none',await send(''),401],
  ['cashier',await send(cashierToken),403],
  ['foreign-owner',await send(foreignToken),403]];
 for(const [label,response,expected] of negative){
  assert.equal(response.statusCode,expected,
   'DENIAL_'+label+':'+response.statusCode+' '+response.body.slice(0,220));
 }
 console.log('REST09_HTTP_UNAUTH_CASHIER_FOREIGN_OWNER_DENIED_PASS');
 const cap=await app.inject({method:'GET',
  url:'/api/shops/'+shop+'/restaurant/refund-capability',
  headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'}});
 assert.equal(cap.statusCode,200,cap.body.slice(0,300));
 assert.equal(cap.json().recordingAvailable,true);
 console.log('REST09_HTTP_OWNER_RESTRICTED_CAPABILITY_PASS');

 const [first,second]=await Promise.all([send(ownerToken),send(ownerToken)]);
 const statuses=[first.statusCode,second.statusCode].sort((a,b)=>a-b);
 assert.deepEqual(statuses,[200,201],
  'CONCURRENT_REFUND_RESPONSES '+JSON.stringify([first.statusCode,first.body.slice(0,300),second.statusCode,second.body.slice(0,300)]));
 const r1=first.json(),r2=second.json();
 assert.equal(r1.refundId,r2.refundId);
 assert.equal(r1.recordedRefundJournalId,r2.recordedRefundJournalId);
 assert.equal(r1.rawIngredientRestored,false);
 assert.equal(r2.rawIngredientRestored,false);
 assert.equal(r1.externalBankOrCashSettlementConfirmed,false);
 assert.equal(r2.externalBankOrCashSettlementConfirmed,false);
 console.log('REST09_HTTP_CONCURRENT_SAME_KEY_ONE_POST_ONE_REPLAY_PASS');
 const third=await send(ownerToken);
 assert.equal(third.statusCode,200,third.body.slice(0,300));
 assert.equal(third.json().refundId,r1.refundId);
 console.log('REST09_HTTP_THIRD_EXACT_REPLAY_PASS');

 const conflicting=await send(ownerToken,'rest09_http_different_key_0002');
 assert.equal(conflicting.statusCode,409,conflicting.body.slice(0,300));
 console.log('REST09_HTTP_DIFFERENT_KEY_DENIED_PASS');

 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED='false';
 const disabled=await send(ownerToken);
 assert.equal(disabled.statusCode,503,disabled.body.slice(0,300));
 console.log('REST09_HTTP_DEFAULT_OFF_REJECTION_PASS');

 const totals=await owner.query(
 "SELECT (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) AS refund_count,"+
 "(SELECT count(*)::int FROM restaurant_prepared_refund_receipts WHERE shop_id=$1) AS receipt_count,"+
 "(SELECT count(*)::int FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='REFUND_RECORDED') AS gl_refund_count,"+
 "(SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id='00000000-0000-4000-8000-000000000005') AS ingredient_balance",[shop]);
 assert.deepEqual(totals.rows[0],{refund_count:1,receipt_count:1,gl_refund_count:1,ingredient_balance:300});
 console.log('REST09_HTTP_FINAL_EXACT_ONCE_GL_AND_NO_RAW_RESTOCK_PASS');

 const refundOff=await act(ownerToken,{kind:'REFUND',enabled:false,expectedVersion:2,
  requestKey:'rest09d_refund_off_0004'});
 assert.equal(refundOff.statusCode,200,refundOff.body);
 assert.equal(refundOff.json().refundEnabled,false);
 const preparedOff=await act(ownerToken,{kind:'PREPARED',enabled:false,expectedVersion:3,
  requestKey:'rest09d_prepared_off_0005'});
 assert.equal(preparedOff.statusCode,200,preparedOff.body);
 assert.equal(preparedOff.json().preparedEnabled,false);
 const afterStop=await status(ownerToken);
 assert.equal(afterStop.statusCode,200,afterStop.body);
 assert.equal(afterStop.json().version,4);
 assert.equal(afterStop.json().preparedEnabled,false);
 assert.equal(afterStop.json().refundEnabled,false);
 const audit=await owner.query('SELECT count(*)::int AS total FROM public.restaurant_finance_activation_events WHERE shop_id=$1',[shop]);
 assert.equal(audit.rows[0].total,4);
 console.log('REST09D_OWNER_OFF_SWITCHES_AUDIT_EVENTS_STOCK_GL_PRESERVED_PASS');

 const failedUpdate=docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','postgres','-d','postgres'],
  "UPDATE public.restaurant_finance_activation_events SET new_enabled=true WHERE shop_id='"+shop+"';",true);
 assert.notEqual(failedUpdate.status,0,'IMMUTABLE_OWNER_ACTIVATION_EVENT_UPDATED');
 const failedTruncate=docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','postgres','-d','postgres'],
  'TRUNCATE public.restaurant_finance_activation_events;',true);
 assert.notEqual(failedTruncate.status,0,'IMMUTABLE_ACTIVATION_EVENTS_TRUNCATED');
 q("UPDATE public.restaurant_ingredient_posting_authority SET enabled=true,approved_at=now(),approved_by='00000000-0000-4000-8000-000000000002' WHERE shop_id='"+shop+"';");
 const drift=await status(ownerToken);
 assert.equal(drift.statusCode,409,drift.body);
 q("UPDATE public.restaurant_ingredient_posting_authority SET enabled=false,approved_at=NULL,approved_by=NULL WHERE shop_id='"+shop+"';");
 const recovered=await status(ownerToken);
 assert.equal(recovered.statusCode,200,recovered.body);
 assert.equal(recovered.json().preparedEnabled,false);
 console.log('REST09D_AUDIT_IMMUTABLE_AND_OUT_OF_BAND_AUTHORITY_DRIFT_FAIL_CLOSED_PASS');


} finally {
 if(app)await app.close().catch(()=>undefined);
 if(owner)await owner.end().catch(()=>undefined);
 if(closeAuthControl)await closeAuthControl().catch(()=>undefined);
 if(connectionPool)await connectionPool.end().catch(()=>undefined);
 if(started)docker(['stop',name],undefined,true);
}
