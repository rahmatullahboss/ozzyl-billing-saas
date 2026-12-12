import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-roster-'+randomBytes(4).toString('hex'),db='hrrosterqa';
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
 // Candidate applied ONLY to the disposable loopback database after canonical migrations.
 await client.query(readFileSync(new URL('../sql/candidates/hr_roster_revisions_UNNUMBERED.sql',import.meta.url),'utf8'));
 // The production candidate must deny the generic app SQL role INSERT.
 const grants=(await client.query("SELECT has_table_privilege('ozzyl_app','public.hr_roster_revisions','SELECT') AS can_read, has_table_privilege('ozzyl_app','public.hr_roster_revisions','INSERT') AS can_insert")).rows[0];
 assert.equal(grants.can_read,true);
 assert.equal(grants.can_insert,false);
 // Isolated QA-only grant exercises repository logic. Not a production admission proof.
 await client.query('GRANT INSERT ON public.hr_roster_revisions TO ozzyl_app');
 const {pool}=await import('../src/db.ts');
 const {createHrEmployee}=await import('../src/hr/employee-repository.ts');
 const {assignRoster,listRoster}=await import('../src/hr/roster-repository.ts');
 const shop='44444444-4444-4444-8444-444444444444', other='55555555-5555-4555-8555-555555555555', owner='11111111-1111-4111-8111-111111111111';
 await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'o@example.com','O','x',now())`,[owner]);
 await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'s1','S1',$2,now()+interval '30 days'),($3,'s2','S2',$2,now()+interval '30 days')`,[shop,owner,other]);
 await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)`,[shop,owner]);
 const token='r'.repeat(64),hash=createHash('sha256').update(token).digest('hex');
 await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash,owner]);
 const actor={shopId:shop,id:owner,role:'OWNER',active:true,sessionTokenHash:hash};
 const emp=await createHrEmployee(actor,{shopId:shop,name:'Rahim',phone:'+8801711000000',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'});
 const shift=(startMinute,endMinute,endDayOffset=0)=>({kind:'SHIFT',startMinute,endMinute,endDayOffset});
 const off={kind:'OFF',startMinute:null,endMinute:null,endDayOffset:0};
 const input=(date,shift,expectedRevision=0)=>({employeeId:emp.id,date,shift,expectedRevision,requestId:randomUUID()});
 const a=input('2026-12-12',shift(1200,480,1));
 const first=await assignRoster(actor,a);
 assert.equal(first.revision,1);
 assert.deepEqual(await assignRoster(actor,a),first);
 await assert.rejects(assignRoster(actor,{...a,shift:off}),/ROSTER_REQUEST_CONFLICT/);
 await assert.rejects(assignRoster(actor,input('2026-12-12',off)),/ROSTER_STALE_REVISION/);
 await assert.rejects(assignRoster(actor,input('2026-12-13',shift(420,960))),/ROSTER_OVERLAP/);
 const adjacent=await assignRoster(actor,input('2026-12-13',shift(480,960)));
 assert.equal(adjacent.revision,1);
 const changed=await assignRoster(actor,input('2026-12-12',off,1));
 assert.equal(changed.revision,2);
 const items=await listRoster(actor,{from:'2026-12-12',to:'2026-12-13'});
 assert.equal(items.items.length,2);
 assert.equal(items.items[0].shift.kind,'OFF');
 assert.equal(items.truncated,false);
 const history=await client.query('SELECT count(*)::int AS n FROM hr_roster_revisions WHERE shop_id=$1 AND employee_id=$2',[shop,emp.id]);
 assert.equal(history.rows[0].n,3);
 const concurrent=await Promise.allSettled([
   assignRoster(actor,input('2026-12-20',shift(1200,480,1))),
   assignRoster(actor,input('2026-12-21',shift(420,960)))
 ]);
 assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(concurrent.filter(r=>r.status==='rejected'&&String(r.reason).includes('ROSTER_OVERLAP')).length,1);
 const cross={...actor,shopId:other};
 await assert.rejects(listRoster(cross,{from:'2026-12-12',to:'2026-12-31'}),/ROSTER_OWNER_SESSION_OR_SUBSCRIPTION_REVOKED/);
 await assert.rejects(assignRoster(cross,input('2026-12-15',off)),/ROSTER_OWNER_SESSION_OR_SUBSCRIPTION_REVOKED/);
 await assert.rejects(assignRoster({...actor,role:'CASHIER'},input('2026-12-15',off)),/ROSTER_OWNER_REQUIRED/);
 await assert.rejects(assignRoster(actor,input('2026-11-30',off)),/ROSTER_EMPLOYEE_INELIGIBLE/);
 await assert.rejects(assignRoster({...actor,sessionTokenHash:''},input('2026-12-15',off)),/ROSTER_SESSION_REQUIRED/);
 await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
 await assert.rejects(listRoster(actor,{from:'2026-12-12',to:'2026-12-13'}),/ROSTER_OWNER_SESSION_OR_SUBSCRIPTION_REVOKED/);
 await assert.rejects(assignRoster(actor,input('2026-12-15',off)),/ROSTER_OWNER_SESSION_OR_SUBSCRIPTION_REVOKED/);
 await client.query("UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
 await client.query("UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE token_hash=$1",[hash]);
 await assert.rejects(assignRoster(actor,input('2026-12-15',off)),/ROSTER_OWNER_SESSION_OR_SUBSCRIPTION_REVOKED/);
 await client.query("UPDATE sessions SET expires_at=now()+interval '1 hour' WHERE token_hash=$1",[hash]);
 await client.query("UPDATE shops SET subscription_disabled_at=now() WHERE id=$1",[shop]);
 await assert.rejects(assignRoster(actor,input('2026-12-15',off)),/ROSTER_OWNER_SESSION_OR_SUBSCRIPTION_REVOKED/);
 await client.query("UPDATE shops SET subscription_disabled_at=NULL WHERE id=$1",[shop]);
 console.log('HR_ROSTER_CANDIDATE_PG18_PASS',JSON.stringify({revision:changed.revision,concurrentOverlapRejected:true,otherShopEmpty:true}));
 await pool.end();
} finally {
 if(client) await client.end().catch(()=>{});
 if(started) try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
