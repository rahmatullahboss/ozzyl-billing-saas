// Test only in a disposable PG18 seeded by the independent handover suite.
// The attempted direct mutation is always rolled back.
import assert from 'node:assert/strict';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const url=(r:string)=>`postgres://${r}@127.0.0.1:${port}/g16qa`;
const admin=new pg.Client({connectionString:url('postgres')});const app=new pg.Client({connectionString:url('ozzyl_app')});
try{
 await admin.connect();await app.connect();
 const proof=(await admin.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger")).rows[0];assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);
 const f=(await admin.query(`SELECT s.shop_id,s.id,s.branch_id,s.cashier_user_id,sh.owner_user_id FROM cash_shifts s JOIN shops sh ON sh.id=s.shop_id JOIN g16_shop_authority a ON a.shop_id=s.shop_id AND a.mode='ACTIVE' WHERE sh.slug LIKE 'cashqa-%' AND s.status='OPEN' LIMIT 1`)).rows[0];assert.ok(f,'synthetic open drawer fixture required');
 await app.query('BEGIN');await app.query("SELECT set_config('app.shop_id',$1,true)",[f.shop_id]);
 let accepted=false;
 try{
  const r=await app.query(`INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,reason,branch_id) VALUES($1,$2,$3,$4,'CASH_TOPUP',12345,'Synthetic direct write denial QA',$5) RETURNING id`,[f.shop_id,f.id,f.cashier_user_id,f.owner_user_id,f.branch_id]);
  await app.query('SET CONSTRAINTS ALL IMMEDIATE');accepted=r.rowCount===1;
 }catch(e){assert.ok(['42501','23514'].includes((e as {code?:string}).code??''),`unexpected error: ${String(e)}`);console.log('EXPECTED SECURITY DENIAL',(e as {code?:string}).code);}
 finally{await app.query('ROLLBACK');}
 assert.equal(accepted,false,'SEC-P0-F-20261121-02: ACTIVE app direct manual drawer entry accepted without authenticated adjustment command; rolled back');
 console.log('PASS unauthenticated direct application-role drawer adjustment denied');
}finally{await app.end();await admin.end();}
