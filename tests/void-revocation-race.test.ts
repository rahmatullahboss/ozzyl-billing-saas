import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

// Only A00's fresh throwaway PostgreSQL runner may execute this money/security test.
test('void: revoked Owner at invoice-lock wait cannot commit stale authorization', {timeout:30_000}, async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(process.env.OZZYL_INTEGRATION_QA!=='1'||process.env.NODE_ENV!=='test'||config.production||
    appUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'||appUrl.username!=='ozzyl_app'||
    ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||ownerUrl.username!=='ozzyl_owner'||
    !/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(appUrl.pathname)||appUrl.pathname!==ownerUrl.pathname){
    t.skip('Only fresh disposable localhost PostgreSQL is eligible');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const owner=new pg.Client({connectionString:config.ownerUrl});
  const blocker=new pg.Client({connectionString:config.ownerUrl});
  const observer=new pg.Client({connectionString:config.ownerUrl});
  await Promise.all([owner.connect(),blocker.connect(),observer.connect()]);
  const app=await buildApp();
  t.after(async()=>{await blocker.query('ROLLBACK').catch(()=>{});await app.close();await pool.end();
    await Promise.all([owner.end(),blocker.end(),observer.end()]);});
  const user=randomUUID(),shop=randomUUID(),invoice=randomUUID(),token=randomUUID()+randomUUID();
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Void QA','!QA!',now())",
    [user,user+'@example.invalid']);
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Void QA',$3,now()+interval '30 days')",
    [shop,'void-'+user,user]);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [createHash('sha256').update(token).digest('hex'),user]);
  await owner.query("INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,$2,1,$3,1000,1000)",
    [invoice,shop,user]);
  await owner.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',1000)",
    [shop,invoice]);

  await blocker.query('BEGIN');
  await blocker.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,invoice]);
  const request=app.inject({method:'POST',url:'/api/shops/'+shop+'/bills/'+invoice+'/void',
    headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'},
    payload:{reason:'Synthetic revocation race'}});

  // Detect the actual app waiter by PG transaction lock, not by arbitrary sleep.
  let waiting=false;
  for(let n=0;n<100;n++){
    const r=await observer.query(`SELECT count(*)::int AS n FROM pg_locks l
      JOIN pg_stat_activity a ON a.pid=l.pid
      WHERE a.datname=current_database() AND l.locktype='transactionid' AND NOT l.granted`);
    if(r.rows[0].n>0){waiting=true;break;}
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.equal(waiting,true,'void did not reach invoice row lock before revocation');
  await owner.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,user]);
  await blocker.query('COMMIT');
  const response=await request;
  assert.equal(response.statusCode,403,response.body);
  const state=await owner.query('SELECT status FROM invoices WHERE shop_id=$1 AND id=$2',[shop,invoice]);
  assert.equal(state.rows[0].status,'POSTED');
  const audit=await owner.query("SELECT count(*)::int AS n FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='BILL_VOIDED'",[shop,invoice]);
  assert.equal(audit.rows[0].n,0);
});
