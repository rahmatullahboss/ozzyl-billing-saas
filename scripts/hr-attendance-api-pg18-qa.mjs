import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-att-api-'+randomBytes(4).toString('hex'),db='hrattapi';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex');
const d=args=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
let started=false,client;
try{
 d(['run','--rm','-d','--pull=never','--name',tag,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(d(['port',tag,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}}
 assert.ok(client);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+db,
  DATABASE_APP_PASSWORD:appPassword,DATABASE_APP_POOL_MAX:'2'});
 const {migrate}=await import('../src/migrate.ts');
 await migrate();
 const {pool}=await import('../src/db.ts');
 const {buildApp}=await import('../src/app.ts');
 const app=await buildApp();
 const shop='44444444-4444-4444-8444-444444444444', otherShop='55555555-5555-4555-8555-555555555555';
 const owner='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
 const ownerTok='a'.repeat(64), otherTok='b'.repeat(64);
 const hashTok=s=>createHash('sha256').update(s).digest('hex');
 await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'o@example.com','O','x',now()),($2,'o2@example.com','O2','x',now())`,[owner,other]);
 await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'s1','S1',$2,now()+interval '30 days'),($3,'s2','S2',$4,now()+interval '30 days')`,[shop,owner,otherShop,other]);
 await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($3,$4,'OWNER',true)`,[shop,owner,otherShop,other]);
 await client.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour'),($3,$4,now()+interval '1 hour')`,[hashTok(ownerTok),owner,hashTok(otherTok),other]);

 const empRes=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/employees`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{name:'Rahim',phone:'+8801711000000',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'}});
 assert.equal(empRes.statusCode,200);
 const emp=empRes.json();

 const noAuth=await app.inject({method:'GET',url:`/api/shops/${shop}/hr/attendance?from=2026-12-01&to=2026-12-31`});
 assert.equal(noAuth.statusCode,401);

 const put=await app.inject({method:'PUT',url:`/api/shops/${shop}/hr/attendance`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{employeeId:emp.id,attendanceDate:'2026-12-11',status:'PRESENT',note:'On time'}});
 assert.equal(put.statusCode,200);
 assert.equal(put.json().status,'PRESENT');

 const put2=await app.inject({method:'PUT',url:`/api/shops/${shop}/hr/attendance`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{employeeId:emp.id,attendanceDate:'2026-12-11',status:'LATE'}});
 assert.equal(put2.statusCode,200);
 assert.equal(put2.json().status,'LATE');

 const list=await app.inject({method:'GET',url:`/api/shops/${shop}/hr/attendance?from=2026-12-01&to=2026-12-31`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'}});
 assert.equal(list.statusCode,200);
 assert.equal(list.json().length,1);
 assert.equal(list.json()[0].status,'LATE');

 const cross=await app.inject({method:'GET',url:`/api/shops/${shop}/hr/attendance?from=2026-12-01&to=2026-12-31`,headers:{cookie:`ozzyl_session=${otherTok}`,'x-ozzyl-client':'1'}});
 assert.equal(cross.statusCode,403);

 console.log('HR_ATTENDANCE_API_PG18_PASS', JSON.stringify({count:list.json().length,status:list.json()[0].status}));
 await app.close();
 await pool.end();
} finally {
 if(client) await client.end().catch(()=>{});
 if(started) try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
