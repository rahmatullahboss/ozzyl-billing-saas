import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

test('per-shop invoice counter has forced RLS and remains atomic without deleting historical numbers',{timeout:30000},async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(config.production||process.env.OZZYL_INTEGRATION_QA!=='1'||
    appUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'||
    ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))){
    t.skip('Disposable localhost PostgreSQL runner required');return;
  }
  const owner=new pg.Client({connectionString:config.ownerUrl});
  const {scopedTx,pool}=await import('../src/db.js');
  await owner.connect();
  t.after(async()=>{await owner.end();await pool.end();});
  const userId=randomUUID(),a=randomUUID(),b=randomUUID(),tag=randomUUID().slice(0,8);
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Counter QA','!LOCAL!',now())",
    [userId,'counter-'+tag+'@example.invalid']);
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$3,$5,$2,now()+interval '7 days'),($4,$6,$7,$2,now()+interval '7 days')",
    [a,userId,'counter-a-'+tag,b,'Counter A','counter-b-'+tag,'Counter B']);
  const rls=await owner.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='invoice_sequences'::regclass");
  assert.deepEqual([rls.rows[0].relrowsecurity,rls.rows[0].relforcerowsecurity],[true,true]);
  const issued=(shop:string)=>scopedTx(shop,async tx=>{
    const result=await tx.query("INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1) ON CONFLICT(shop_id) DO UPDATE SET last_number=invoice_sequences.last_number+1 RETURNING last_number",[shop]);
    return Number(result.rows[0].last_number);
  });
  assert.deepEqual(await Promise.all([issued(a),issued(b)]),[1,1]);
  const concurrent=await Promise.all([issued(a),issued(a),issued(a)]);
  assert.deepEqual(concurrent.sort((x,y)=>x-y),[2,3,4]);
  assert.equal((await scopedTx(a,tx=>tx.query('SELECT last_number FROM invoice_sequences WHERE shop_id=$1',[b]))).rowCount,0);
  assert.equal((await scopedTx(a,tx=>tx.query('UPDATE invoice_sequences SET last_number=20 WHERE shop_id=$1',[b]))).rowCount,0);
  await assert.rejects(
    scopedTx(a,tx=>tx.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,22)',[b])),
    /row-level security/);
  assert.equal((await pool.query('SELECT * FROM invoice_sequences')).rowCount,0);
  assert.equal((await owner.query('SELECT last_number FROM invoice_sequences WHERE shop_id=$1',[a])).rows[0].last_number,'4');
});
