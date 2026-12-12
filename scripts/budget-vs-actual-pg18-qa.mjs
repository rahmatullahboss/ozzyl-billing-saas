import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='budget-va-'+randomBytes(4).toString('hex'),db='budgetva';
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
 const shop='44444444-4444-4444-8444-444444444444', owner='11111111-1111-4111-8111-111111111111';
 const ownerTok='a'.repeat(64); const hashTok=s=>createHash('sha256').update(s).digest('hex');
 await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'o@example.com','O','x',now())`,[owner]);
 await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'s1','S1',$2,now()+interval '30 days')`,[shop,owner]);
 await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)`,[shop,owner]);
 await client.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')`,[hashTok(ownerTok),owner]);

 const cat='66666666-6666-4666-8666-666666666666';
 await client.query(`INSERT INTO expense_categories(id,shop_id,name,created_by) VALUES($1,$2,'Ops',$3)`,[cat,shop,owner]);
 await client.query(`INSERT INTO expenses(shop_id,category_id,title,amount_minor,paid_minor,spent_on,status,created_by) VALUES
   ($1,$2,'Tea',10000,0,'2026-12-05','ACTIVE',$3),
   ($1,$2,'Rent',50000,0,'2026-12-10','ACTIVE',$3),
   ($1,$2,'Old',99999,0,'2026-11-30','ACTIVE',$3)`,[shop,cat,owner]);
 await client.query(`INSERT INTO expenses(shop_id,category_id,title,amount_minor,paid_minor,spent_on,status,created_by,voided_at,voided_by,void_reason) VALUES
   ($1,$2,'Voided',7000,0,'2026-12-06','VOIDED',$3,now(),$3,'mistake entry')`,[shop,cat,owner]);

 const create=await app.inject({method:'POST',url:`/api/shops/${shop}/budgets`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{name:'Dec Ops',periodStart:'2026-12-01',periodEnd:'2026-12-31',amountMinor:100000,status:'active'}});
 assert.equal(create.statusCode,200);
 const budget=create.json();

 const vs=await app.inject({method:'GET',url:`/api/shops/${shop}/budgets/${budget.id}/vs-actual`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'}});
 assert.equal(vs.statusCode,200);
 const body=vs.json();
 assert.equal(body.budgetMinor,100000);
 assert.equal(body.actualExpenseMinor,60000); // Tea+Rent only
 assert.equal(body.varianceMinor,40000);
 assert.equal(body.actualSource,'expenses_active_spent_on');
 assert.equal(body.glCertified,false);

 console.log('BUDGET_VS_ACTUAL_PG18_PASS', JSON.stringify({budgetMinor:body.budgetMinor,actualExpenseMinor:body.actualExpenseMinor,varianceMinor:body.varianceMinor}));
 await app.close(); await pool.end();
} finally {
 if(client) await client.end().catch(()=>{});
 if(started) try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
