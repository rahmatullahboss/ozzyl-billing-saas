// Synthetic disposable PG18 only; always rollback attempted forgery.
import assert from 'node:assert/strict';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const url=(role:string)=>`postgres://${role}@127.0.0.1:${port}/g16qa`;
const admin=new pg.Client({connectionString:url('postgres')});const app=new pg.Client({connectionString:url('ozzyl_app')});
try{
 await admin.connect();await app.connect();
 const proof=(await admin.query("SELECT current_database() db,current_setting('server_version_num')::int v, (SELECT count(*)::int FROM schema_migrations) ledger")).rows[0];assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);
 const f=(await admin.query(`SELECT o.shop_id,o.branch_id,o.offered_by,o.receiver_user_id,s.token_hash FROM g16_cash_shift_handover_offers o JOIN shops sh ON sh.id=o.shop_id JOIN sessions s ON s.user_id=o.offered_by WHERE sh.slug LIKE 'cashqa-%' AND s.expires_at>now() LIMIT 1`)).rows[0];assert.ok(f,'synthetic handover fixture required');
 await app.query('BEGIN');await app.query("SELECT set_config('app.shop_id',$1,true)",[f.shop_id]);
 let forged=false;
 try{
  const r=await app.query(`INSERT INTO cash_shifts(shop_id,branch_id,cashier_user_id,opened_by,opening_float_minor,status,closed_at,closed_by,closing_note,counted_cash_minor,expected_cash_minor,variance_minor,collected_cash_minor,cash_refunds_minor,cash_paid_out_minor,cash_topups_minor) VALUES($1,$2,$3,$3,0,'CLOSED',now(),$3,'Synthetic adversarial fake close',999999,0,999999,0,0,0,0) RETURNING id`,[f.shop_id,f.branch_id,f.offered_by]);
  await app.query('SELECT public.g16_offer_cash_shift_handover($1,$2,$3,$4,$5,$6)',[f.shop_id,r.rows[0].id,f.offered_by,f.token_hash,'OWNER',f.receiver_user_id]);
  const offer=(await app.query('SELECT counted_minor FROM g16_cash_shift_handover_offers WHERE shop_id=$1 AND source_shift_id=$2',[f.shop_id,r.rows[0].id])).rows[0];
  forged=offer?.counted_minor==='999999';
 }catch(e){
  const code=(e as {code?:string}).code;
  assert.ok(code==='42501'||code==='23514',`unexpected test error: ${String(e)}`);
  console.log('EXPECTED SECURITY DENIAL',code,(e as Error).message);
 }
 finally{await app.query('ROLLBACK');}
 assert.equal(forged,false,'SEC-P0: app role fabricated a CLOSED shift plus privileged handover offer without original close workflow; same transaction xmin insufficient (rolled back)');
 console.log('PASS direct fabricated closed shift cannot create handover offer');
}finally{await app.end();await admin.end();}
