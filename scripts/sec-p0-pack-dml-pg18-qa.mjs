/**
 * SEC-P0-001 direct SQL privilege regression for the review-only serial pack
 * candidate. Run against an EXISTING disposable PG18 QA instance after its
 * canonical 87 migrations and unnumbered candidates have been installed.
 *
 * This test NEVER installs SQL, inserts fixtures in production, or accepts an
 * arbitrary connection string. The fixed target is local loopback g16qa.
 *
 * Example: G16_QA_PORT=55888 node scripts/sec-p0-pack-dml-pg18-qa.mjs
 */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

if (process.env.NODE_ENV==='production' ||
    process.env.DATABASE_URL || process.env.DATABASE_OWNER_URL ||
    process.env.G16_DATABASE_URL || process.env.PGHOST ||
    process.env.PGPORT || process.env.PGDATABASE) {
  throw Error('SEC_P0_REFUSE_AMBIGUOUS_OR_PRODUCTION_DB');
}
const qaPort=process.env.G16_QA_PORT??'55718';
if(!/^[0-9]{4,5}$/.test(qaPort)||Number(qaPort)<1024||Number(qaPort)>65535)
  throw Error('SEC_P0_INVALID_LOOPBACK_PORT');
const owner=new pg.Client({
  connectionString:'postgres://postgres@127.0.0.1:'+qaPort+'/g16qa',
  connectionTimeoutMillis:2500
});
const app=new pg.Client({
  connectionString:'postgres://ozzyl_app@127.0.0.1:'+qaPort+'/g16qa',
  connectionTimeoutMillis:2500
});
const tables=[
  'electronics_serial_pack_events',
  'electronics_serial_pack_containers',
  'electronics_serial_pack_memberships'
];
try {
  await owner.connect();
  const metadata=(await owner.query(`SELECT current_database() db,
      current_setting('server_version_num') version,
      inet_server_addr()::text address
    `)).rows[0];
  assert.equal(metadata.db,'g16qa');
  assert.equal(Math.floor(Number(metadata.version)/10000),18);
  const roles=await owner.query(`SELECT rolname,rolcanlogin,rolsuper,rolbypassrls
    FROM pg_roles WHERE rolname IN
    ('ozzyl_g16_executor','ozzyl_g16_bill_poster','ozzyl_app')`);
  assert.equal(roles.rowCount,3);
  assert.ok(roles.rows.filter(r=>r.rolname!=='ozzyl_app')
    .every(r=>!r.rolcanlogin && !r.rolsuper && !r.rolbypassrls));
  assert.equal((await owner.query(`SELECT pg_has_role(
    'ozzyl_app','ozzyl_g16_executor','MEMBER') AS member`)).rows[0].member,false);
  const rls=await owner.query(`SELECT relname,relrowsecurity,relforcerowsecurity
    FROM pg_class WHERE relname=ANY($1::text[])`,[tables]);
  assert.equal(rls.rowCount,3);
  assert.ok(rls.rows.every(r=>r.relrowsecurity && r.relforcerowsecurity));
  for(const table of tables){
    for(const operation of ['INSERT','UPDATE','DELETE']){
      const privilege=await owner.query(
        'SELECT has_table_privilege($1,$2,$3) allowed',
        ['ozzyl_app','public.'+table,operation]);
      assert.equal(privilege.rows[0].allowed,false,
        table+' must never grant app direct '+operation);
    }
  }
  console.log('SEC-P0 PG18 ACL PASS three tables FORCE-RLS and app DML denied');

  await app.connect();
  const role=(await app.query('SELECT session_user,current_user')).rows[0];
  assert.equal(role.session_user,'ozzyl_app');
  assert.equal(role.current_user,'ozzyl_app');
  const shop=randomUUID(), product=randomUUID(), user=randomUUID(),
        receipt=randomUUID(),event=randomUUID(),container=randomUUID(),unit=randomUUID();
  const idempotency='sec-p0-'+randomUUID().replaceAll('-','');
  const hash=createHash('sha256').update(idempotency).digest('hex');
  await app.query('BEGIN');
  try {
    await app.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const probes=[
      {
        label:'fabricate a GRN event after the original transaction',
        sql:`INSERT INTO public.electronics_serial_pack_events
          (shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,
           receipt_line_id,before_state,after_state)
          VALUES($1,$2,$3,$4,'GRN',$5,$6,$7,'{}'::jsonb,'{}'::jsonb)`,
        args:[shop,event,product,user,idempotency,hash,receipt]
      },
      {
        label:'insert a fake SEALED container',
        sql:`INSERT INTO public.electronics_serial_pack_containers
          (shop_id,id,product_id,receipt_line_id,location_id,kind,state,capacity,last_event_id)
          VALUES($1,$2,$3,$4,$5,'BOX','SEALED',1,$6)`,
        args:[shop,container,product,receipt,randomUUID(),event]
      },
      {
        label:'insert a fake serial membership',
        sql:`INSERT INTO public.electronics_serial_pack_memberships
          (shop_id,unit_id,product_id,receipt_line_id,location_id,last_event_id)
          VALUES($1,$2,$3,$4,$5,$6)`,
        args:[shop,unit,product,receipt,randomUUID(),event]
      }
    ];
    for(const p of probes){
      await app.query('SAVEPOINT sec_probe');
      await assert.rejects(app.query(p.sql,p.args),
        e=>e?.code==='42501',p.label+' must be denied by ACL');
      await app.query('ROLLBACK TO SAVEPOINT sec_probe');
      await app.query('RELEASE SAVEPOINT sec_probe');
      console.log('SEC-P0 PG18 DENIED',p.label);
    }
  }finally{
    await app.query('ROLLBACK');
  }
  console.log('SEC-P0-001 PATCHED ACL PASS (not full serial activation certification)');
}catch(error){
  console.error('SEC-P0 PG18 HOLD',error.code??'',error.message);
  process.exitCode=1;
}finally{
  await app.end().catch(()=>{});
  await owner.end().catch(()=>{});
}
