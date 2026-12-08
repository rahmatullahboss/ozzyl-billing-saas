/** COM-02 read-only Dealer Portal member picker, isolated PostgreSQL 18 QA. */
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('DISPOSABLE_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','DEALER_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])if(process.env[k])throw Error('EXTERNAL_TARGET_DENIED_'+k);
const suffix=randomBytes(5).toString('hex'),container='com02-portal-'+suffix,db='dealerportalsandbox';
const pass=randomBytes(24).toString('hex'),appPass=randomBytes(24).toString('hex'),dealerPass=randomBytes(24).toString('hex');
const d=a=>execFileSync('docker',a,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,client;
const admin='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',outsider='44444444-4444-4444-8444-444444444444';
const dealerA='33333333-3333-4333-8333-333333333333',dealerB='55555555-5555-4555-8555-555555555555';
const cookie='com02-member-real-cookie',hash=s=>createHash('sha256').update(s).digest('hex');
try{
 d(['run','--rm','-d','--pull=never','--name',container,'--label','ozzyl.qa=dealer-portal-choice','--publish','127.0.0.1::5432','-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+pass,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(d(['port',container,'5432/tcp']))?.[1];assert.ok(port);
 const owner='postgres://postgres:'+pass+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<70;i++){const c=new pg.Client({connectionString:owner,connectionTimeoutMillis:1000});
  try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await delay(300);}}
 assert.ok(client);
 const probe=(await client.query("SELECT current_database() db,current_setting('server_version_num')::int ver,to_regclass('public.schema_migrations') as existing")).rows[0];
 assert.equal(probe.db,db);assert.equal(Math.floor(probe.ver/10000),18);assert.equal(probe.existing,null);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/'+db,
  DATABASE_OWNER_URL:owner,DATABASE_APP_PASSWORD:appPass,DEALER_PLATFORM_ENABLED:'true',
  DEALER_DATABASE_URL:'postgres://com02_portal_runtime:'+dealerPass+'@127.0.0.1:'+port+'/'+db});
 const {migrate}=await import('../src/migrate.ts'),{MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'280_dealer_portal_verified_member_choices.sql');
 await migrate();
 const receipts=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(receipts.length,266);
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,receipts);
 console.log('COM02_PORTAL_PG18_266_APPLY_REPLAY_PASS');
 const users=[
  [admin,'admin-com02@example.invalid','Admin QA'],
  [member,'member-com02@example.invalid','Dealer QA'],
  [outsider,'outsider-com02@example.invalid','Other QA']
 ];
 for(const u of users)await client.query('INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,\'qa\',now())',u);
 await client.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'1 hour\')',[hash(cookie),member]);
 await client.query("INSERT INTO dealers(id,display_name,legal_name,phone,status,created_by) VALUES($1,'Alpha','Alpha Legal','01700000111','ACTIVE',$3),($2,'Beta','Beta Legal','01700000222','ACTIVE',$3)",[dealerA,dealerB,admin]);
 await client.query("INSERT INTO dealer_memberships(dealer_id,user_id,status,approved_by) VALUES($1,$3,'ACTIVE',$4),($2,$3,'ACTIVE',$4)",[dealerA,dealerB,member,admin]);
 assert.equal((await client.query("SELECT has_function_privilege('ozzyl_app','public.dealer_portal_member_choices(uuid,text)','EXECUTE') denied")).rows[0].denied,false);
 await client.query("CREATE ROLE com02_portal_runtime LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+dealerPass+"'");
 await client.query('GRANT ozzyl_dealer_platform TO com02_portal_runtime WITH INHERIT TRUE');
 await client.query('SET ROLE ozzyl_dealer_platform');
 const own=(await client.query('SELECT dealer_id,dealer_name FROM public.dealer_portal_member_choices($1,$2)',[member,hash(cookie)])).rows;
 assert.equal(own.length,2);assert.deepEqual(own.map(x=>x.dealer_name),['Alpha','Beta']);
 await assert.rejects(client.query('SELECT * FROM public.dealer_portal_member_choices($1,$2)',[outsider,hash(cookie)]),/DEALER_CURRENT_SESSION_REQUIRED/);
 await assert.rejects(client.query('SELECT * FROM public.dealer_portal_member_choices($1,$2)',[member,hash('wrong')]),/DEALER_CURRENT_SESSION_REQUIRED/);
 await client.query('RESET ROLE');
 // Real HTTP boot without migration owner URL, no direct POS SQL role fallback.
 delete process.env.DATABASE_OWNER_URL;
 const {buildApp}=await import('../src/app.ts');
 const {pool}=await import('../src/db.ts'),{closeDealerPool}=await import('../src/dealer/platform-db.ts');
 const app=await buildApp();
 const endpoint='/api/dealer/memberships',header={cookie:'ozzyl_session='+cookie,'x-ozzyl-client':'1'};
 try{
  assert.equal((await app.inject({method:'GET',url:endpoint})).statusCode,401);
  const list=await app.inject({method:'GET',url:endpoint,headers:header});
  assert.equal(list.statusCode,200,list.body);assert.equal(list.json().choices.length,2);
  const one=await app.inject({method:'GET',url:'/api/dealer/me',headers:{...header,'x-dealer-id':dealerA}});
  assert.equal(one.statusCode,200,one.body);assert.equal(one.json().dealerId,dealerA);
  const two=await app.inject({method:'GET',url:'/api/dealer/me',headers:{...header,'x-dealer-id':dealerB}});
  assert.equal(two.statusCode,200,two.body);assert.equal(two.json().dealerId,dealerB);
  const bad=await app.inject({method:'GET',url:'/api/dealer/me',headers:{...header,'x-dealer-id':'66666666-6666-4666-8666-666666666666'}});
  assert.equal(bad.statusCode,403,bad.body);
  assert.equal((await app.inject({method:'GET',url:'/api/dealer/commissions',headers:{...header,'x-dealer-id':dealerA}})).json().available,false);
  const program=await app.inject({method:'GET',url:'/api/public/dealer-program'});
  assert.equal(program.json().dealerPortalEnabled,true);
  assert.equal(program.json().applicationEnabled,false);
  // Revoking the cookie session revokes the choice endpoint and the member rows.
  await client.query('DELETE FROM sessions WHERE token_hash=$1',[hash(cookie)]);
  assert.equal((await app.inject({method:'GET',url:endpoint,headers:header})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url:'/api/dealer/me',headers:{...header,'x-dealer-id':dealerA}})).statusCode,401);
  console.log('COM02_PORTAL_REAL_FASTIFY_HTTP_MEMBER_ISOLATION_PASS');
 }finally{await app.close();await closeDealerPool();await pool.end();}
}finally{await client?.end().catch(()=>{});if(started)d(['rm','-f',container]);}
