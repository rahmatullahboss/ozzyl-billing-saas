/**
 * Exact numbered manifest migration + replay on a private disposable PostgreSQL 18.
 * No production target, credentials, network service or actual merchant data.
 */
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('DISPOSABLE_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL','DEALER_DATABASE_URL'])
 if(process.env[k])throw Error('EXTERNAL_TARGET_DENIED '+k);
const tag=randomBytes(6).toString('hex'),name='pos-com02-migrate-'+tag,db='com02qa';
const secret=randomBytes(24).toString('hex'),appSecret=randomBytes(24).toString('hex'),dealerSecret=randomBytes(24).toString('hex');
const docker=(args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,client;
const actor='11111111-1111-4111-8111-111111111111',partner='33333333-3333-4333-8333-333333333333';
const token='a'.repeat(64);
try{
 docker(['run','--rm','-d','--pull=never','--name',name,'--label','ozzyl.qa=com02-canonical','--publish','127.0.0.1::5432','-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+secret,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',name,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+secret+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<80;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});
  try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await delay(300);}
 }
 assert.ok(client);
 const proof=(await client.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS v,to_regclass('public.schema_migrations') AS existing")).rows[0];
 assert.equal(proof.db,db);assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.existing,null);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:'postgres://ozzyl_app:'+appSecret+'@127.0.0.1:'+port+'/'+db,DATABASE_APP_PASSWORD:appSecret,DEALER_PLATFORM_ENABLED:'true',DEALER_DATABASE_URL:'postgres://com02_dealer_login:'+dealerSecret+'@127.0.0.1:'+port+'/'+db});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'278_dealer_contract_variable_percentage.sql');
 await migrate();
 const first=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(first.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,first);
 console.log('COM02_CANONICAL_MIGRATION_REPLAY_PASS',first.length);
 await client.query("INSERT INTO public.users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'com02@example.invalid','QA admin','qa-only',now())",[actor]);
 await client.query("INSERT INTO public.sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[token,actor]);
 await client.query("INSERT INTO public.platform_admins(user_id,enabled) VALUES($1,true)",[actor]);
 await client.query("INSERT INTO public.dealers(id,display_name,legal_name,phone,status,created_by) VALUES($1,'QA partner','QA partner','01700000000','ACTIVE',$2)",[partner,actor]);
 const privileges=(await client.query("SELECT has_function_privilege('ozzyl_app','public.dealer_publish_commission_policy_set(uuid,text,bigint,bigint,text,text,jsonb)','EXECUTE') AS app_exec,has_table_privilege('ozzyl_dealer_platform','public.dealer_commission_policy_sets','SELECT,INSERT,UPDATE,DELETE') AS group_dml")).rows[0];
 assert.deepEqual(privileges,{app_exec:false,group_dml:false});
 await client.query('SET ROLE ozzyl_dealer_platform');
 try{
  const repo=await import('../src/dealer/configured-commission-repository.ts');
  const identity={actorId:actor,tokenHash:token},effectiveFromMs=Date.now()+300000;
  const input={expectedVersion:0,effectiveFromMs,requestKey:'com02_canonical_request_1',reason:'Synthetic commission setup',rules:[{policyId:'global',terms:{mode:'PERCENT',rateBps:5000},rounding:'HALF_UP'},{policyId:'partner',partnerId:partner,terms:{mode:'PERCENT',rateBps:1250},rounding:'HALF_UP'}]};
  assert.equal((await repo.publishConfiguredCommissionSettings(client,identity,input)).version,1);
  assert.equal((await repo.publishConfiguredCommissionSettings(client,identity,input)).version,1);
  const settings=await repo.readConfiguredCommissionSettings(client,identity,Date.now());assert.equal(settings.active,null);assert.equal(settings.head.version,1);
  const result=await repo.previewStoredCommissionSettings(client,identity,{partnerId:partner,groupIds:[],planId:'business',event:'FIRST',settledAtMs:effectiveFromMs,eligibleMinor:'149900'});
  assert.equal(result.status,'PREVIEW');assert.equal(result.commissionMinor,'18738');assert.equal(result.earningPosted,false);
  await assert.rejects(repo.readConfiguredCommissionSettings(client,{...identity,tokenHash:'b'.repeat(64)},Date.now()),/COMMISSION_ADMIN_REQUIRED/);
 }finally{await client.query('RESET ROLE');}
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.dealer_commission_policy_sets')).rows[0].n,1);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM public.dealer_commission_eligibility_previews')).rows[0].n,0);
 console.log('COM02_CANONICAL_REPOSITORY_AND_ROLE_PASS');
 // Actual authenticated Fastify HTTP routes, separate restricted LOGIN, actual PG18.
 await client.query("CREATE ROLE com02_dealer_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+dealerSecret+"'");
 await client.query('GRANT ozzyl_dealer_platform TO com02_dealer_login WITH INHERIT TRUE');
 const ordinary='22222222-2222-4222-8222-222222222222',adminCookie='com02-synthetic-admin',ordinaryCookie='com02-synthetic-ordinary';
 const hash=t=>createHash('sha256').update(t).digest('hex');
 await client.query("INSERT INTO public.users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'ordinary@example.invalid','Ordinary QA','qa-only',now())",[ordinary]);
 await client.query("INSERT INTO public.sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour'),($3,$4,now()+interval '1 hour')",[hash(adminCookie),actor,hash(ordinaryCookie),ordinary]);
 // Production HTTP container intentionally has no DATABASE_OWNER_URL.
 delete process.env.DATABASE_OWNER_URL;
 const {buildApp}=await import('../src/app.ts');
 const {closeDealerPool}=await import('../src/dealer/platform-db.ts');
 const {pool}=await import('../src/db.ts');
 const app=await buildApp();
 const url='/api/platform/dealer-commission-settings';
 const headers={cookie:'ozzyl_session='+adminCookie,'x-ozzyl-client':'1'};
 try{
  const capability=await app.inject({method:'GET',url:'/api/platform/dealer-capabilities',headers});
  assert.equal(capability.statusCode,200,capability.body);assert.deepEqual(capability.json(),{adminReady:true,writesReady:true,privateContractsReady:true});
  const publicInfo=await app.inject({method:'GET',url:'/api/public/dealer-program'});assert.equal(publicInfo.json().applicationEnabled,false);assert.equal(publicInfo.json().dealerPortalEnabled,false);
  assert.equal((await app.inject({method:'POST',url:'/api/platform/manual-subscription-claims',headers,payload:{}})).statusCode,503);
  assert.equal((await app.inject({method:'GET',url})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url,headers:{cookie:'ozzyl_session='+ordinaryCookie}})).statusCode,403);
  const get=await app.inject({method:'GET',url,headers});assert.equal(get.statusCode,200,get.body);assert.equal(get.json().head.version,1);
  const next={expectedVersion:1,effectiveFromMs:get.json().head.effectiveFromMs+60000,requestKey:'com02_canonical_http_2',reason:'Synthetic HTTP version 2',rules:[{policyId:'global',terms:{mode:'PERCENT',rateBps:5000},rounding:'HALF_UP'},{policyId:'partner',partnerId:partner,terms:{mode:'PERCENT',rateBps:3500},rounding:'HALF_UP'}]};
  const publish=await app.inject({method:'POST',url,headers,payload:next});assert.equal(publish.statusCode,200,publish.body);assert.equal(publish.json().version,2);
  assert.equal((await app.inject({method:'POST',url,headers,payload:next})).json().version,2);
  const preview=await app.inject({method:'POST',url:url+'/preview',headers,payload:{partnerId:partner,groupIds:[],planId:'business',event:'RENEWAL',settledAtMs:next.effectiveFromMs,eligibleMinor:'149900'}});
  assert.equal(preview.statusCode,200,preview.body);assert.equal(preview.json().commissionMinor,'52465');assert.equal(preview.json().earningPosted,false);
  assert.equal((await app.inject({method:'POST',url,headers,payload:{...next,requestKey:'com02_stale_http_request'}})).statusCode,409);
  await client.query('UPDATE public.platform_admins SET enabled=false WHERE user_id=$1',[actor]);
  assert.equal((await app.inject({method:'GET',url,headers})).statusCode,403);
  console.log('COM02_AUTHENTICATED_HTTP_PG18_PASS_OWNERLESS_FULL_APP');
 }finally{await app.close();await closeDealerPool();await pool.end();}
 // 278: signed contract must snapshot an effective matching partner policy.
 const activeRules=[{policyId:'global50',terms:{mode:'PERCENT',rateBps:5000},rounding:'HALF_UP'},
  {policyId:'partner125',partnerId:partner,terms:{mode:'PERCENT',rateBps:1250},rounding:'HALF_UP'}];
 await client.query("INSERT INTO public.dealer_commission_policy_sets(version,effective_from_ms,actor_id,request_key,reason,rules) VALUES(3,$1,$2,'com02_active_policy_0003','Disposable signed contract policy',$3::jsonb)",
  [Date.now()-3000,actor,JSON.stringify(activeRules)]);
 const insertContract=(bps,version,status='SIGNED')=>client.query(
  "INSERT INTO dealer_contracts(dealer_id,version,term_start,term_end,terms_hash,fee_quote_minor,commission_bps,status,approved_by) "+
  "VALUES($1,$2,now()-interval '1 day',now()+interval '30 days',$3,0,$4,$5,$6) "+
  "RETURNING commission_bps,commission_policy_version,commission_policy_id",
  [partner,version,'c'.repeat(64),bps,status,actor]);
 await assert.rejects(insertContract(3500,5),/COMMISSION_CONTRACT_RATE_MISMATCH/);
 const accepted=(await insertContract(1250,6)).rows[0];
 assert.equal(accepted.commission_bps,1250);
 assert.equal(String(accepted.commission_policy_version),'3');
 assert.equal(accepted.commission_policy_id,'partner125');
 const draft=(await insertContract(0,7,'DRAFT')).rows[0];
 assert.equal(draft.commission_policy_version,null);
 const attrs=(await client.query("SELECT column_name FROM information_schema.columns WHERE table_name='dealer_commission_eligibility_previews' AND column_name IN ('gross_half_floor_minor','commission_floor_minor','commission_fractional_bps') ORDER BY column_name")).rows;
 assert.equal(attrs.length,3);
 assert.equal((await client.query("SELECT has_table_privilege('ozzyl_app','public.dealer_contracts','UPDATE') AS able")).rows[0].able,false);
 console.log('COM02_VARIABLE_SIGNED_PERCENT_POLICY_PG18_PASS');


}finally{await client?.end().catch(()=>{});if(started)docker(['rm','-f',name]);}
