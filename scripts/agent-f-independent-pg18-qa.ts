// Independent Agent F catalog and loose-GRN provenance acceptance.
// Run ONLY after the existing G16 runtime, tracked-order, combined DDL,
// original GRN and serial-loose suites on a fresh task-owned disposable PG18.
import assert from 'node:assert/strict';
import pg from 'pg';

if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL ||
    process.env.DATABASE_OWNER_URL || process.env.G16_DATABASE_URL ||
    process.env.PGHOST || process.env.PGPORT || process.env.PGDATABASE ||
    process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS) throw Error('AGENT_F_EXISTING_DB_DENIED');
const port = process.env.G16_QA_PORT;
if (!port || !/^55\d{3}$/.test(port)) throw Error('AGENT_F_EXPLICIT_QA_PORT_REQUIRED');
const db = new pg.Client({connectionString: 'postgres://postgres@127.0.0.1:'+port+'/g16qa', connectionTimeoutMillis:2500});
const tables = [
  'branches','branch_memberships','branch_transfer_events','branch_transfer_lines','branch_transfers',
  'electronics_serial_pack_containers','electronics_serial_pack_events','electronics_serial_pack_memberships',
  'g16_branch_access_events','g16_command_replays','g16_opening_counts','g16_opening_witnesses',
  'g16_shop_authority','inventory_locations','location_stock','location_stock_events'
];
const writers = [
  'electronics_pack_lock_source','electronics_pack_post_original_loose_grn',
  'g16_apply_original_tracked_order_line','g16_post_canonical_grn',
  'g16_post_canonical_immediate_sale','g16_stamp_canonical_invoice_payment'
];
const helpers = ['g16_assert_actor','g16_assert_opening_participant','g16_assert_target_cashier','g16_lock_active_branch'];
let passed = 0;
const pass = (name:string) => console.log('AGENT_F_PG18_PASS', ++passed, name);
try {
  await db.connect();
  await db.query('BEGIN READ ONLY');
  const identity = await db.query("SELECT current_database() db, current_setting('server_version_num')::int version, inet_server_port() port");
  assert.equal(identity.rows[0].db,'g16qa');
  assert.equal(Math.floor(identity.rows[0].version/10000),18);
  assert.equal(Number(identity.rows[0].port),5432);
  assert.equal((await db.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,87);
  pass('isolated PG18 and canonical 87-entry ledger');
  const roles = (await db.query(`SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication,
      pg_has_role('ozzyl_app',oid,'MEMBER') app_member
      FROM pg_roles WHERE rolname=ANY($1::text[])`,[['ozzyl_app','ozzyl_g16_bill_poster','ozzyl_g16_executor']])).rows;
  assert.equal(roles.length,3);
  for (const r of roles) {
    assert.equal(r.rolcanlogin,r.rolname==='ozzyl_app',r.rolname);
    for (const flag of ['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication']) assert.equal(r[flag],false,r.rolname+' '+flag);
    if(r.rolname!=='ozzyl_app') assert.equal(r.app_member,false,r.rolname);
  }
  pass('runtime nonprivileged and two NOLOGIN roles unreachable via app membership');
  const protectedTables = (await db.query(`SELECT relname,relrowsecurity,relforcerowsecurity,
      pg_get_userbyid(relowner) owner,
      has_any_column_privilege('ozzyl_app',oid,'INSERT') ins,
      has_any_column_privilege('ozzyl_app',oid,'UPDATE') upd,
      has_table_privilege('ozzyl_app',oid,'DELETE') del,
      has_table_privilege('ozzyl_app',oid,'TRUNCATE') trunc
      FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname=ANY($1::text[])`,[tables])).rows;
  assert.equal(protectedTables.length,tables.length);
  for (const r of protectedTables) {
    assert.equal(r.relrowsecurity,true,r.relname); assert.equal(r.relforcerowsecurity,true,r.relname);
    assert.notEqual(r.owner,'ozzyl_app',r.relname);
    for (const flag of ['ins','upd','del','trunc']) assert.equal(r[flag],false,r.relname+' '+flag);
  }
  pass('16 branch/stock/pack/authority tables FORCE RLS and no direct app DML including column grants');
  const funcs = (await db.query(`SELECT p.proname, pg_get_userbyid(p.proowner) owner, p.proconfig,
      has_function_privilege('ozzyl_app',p.oid,'EXECUTE') app_execute,
      EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
        WHERE a.grantee=0 AND a.privilege_type='EXECUTE') public_execute
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.prosecdef AND (p.proname LIKE 'g16_%' OR p.proname LIKE 'electronics_pack_%')`)).rows;
  assert.deepEqual(funcs.map(r=>r.proname).sort(), [...writers,...helpers].sort());
  for (const r of funcs) {
    assert.ok(r.proconfig?.includes('search_path=pg_catalog, public'),r.proname);
    assert.equal(r.public_execute,false,r.proname);
    if (writers.includes(r.proname)) {assert.equal(r.owner,'ozzyl_g16_bill_poster',r.proname);assert.equal(r.app_execute,true,r.proname);}
    else assert.equal(r.app_execute,['g16_assert_actor','g16_lock_active_branch'].includes(r.proname),r.proname);
  }
  pass('10 SECURITY DEFINER functions pinned search path, zero PUBLIC EXECUTE and six restricted writer owners');
  const receipts = (await db.query(`SELECT e.id, rl.received_base_units::int qty,
      cardinality(e.affected_unit_ids) affected,
      (SELECT count(*)::int FROM electronics_serial_pack_memberships m WHERE m.shop_id=e.shop_id AND m.receipt_line_id=e.receipt_line_id AND m.last_event_id=e.id AND m.box_id IS NULL) memberships,
      (SELECT count(*)::int FROM electronics_serial_units u WHERE u.shop_id=e.shop_id AND u.receipt_line_id=e.receipt_line_id AND u.product_id=e.product_id AND u.id=ANY(e.affected_unit_ids)) original_units,
      (SELECT count(*)::int FROM stock_movements s WHERE s.shop_id=e.shop_id AND s.purchase_receipt_line_id=e.receipt_line_id AND s.product_id=e.product_id AND s.kind='PURCHASE' AND s.delta_pieces=rl.received_base_units) stock_events,
      (SELECT count(*)::int FROM location_stock_events s WHERE s.shop_id=e.shop_id AND s.source_id=e.receipt_line_id AND s.source_kind='GRN' AND s.product_id=e.product_id AND s.delta_physical_base=rl.received_base_units) location_events
      FROM electronics_serial_pack_events e JOIN purchase_receipt_lines rl ON rl.shop_id=e.shop_id AND rl.id=e.receipt_line_id
      WHERE e.kind='GRN'`)).rows;
  assert.ok(receipts.length>=2,'expected at least two original loose GRN fixtures');
  for (const r of receipts) {
    assert.ok(r.qty>0); assert.equal(r.affected,r.qty);assert.equal(r.memberships,r.qty);
    assert.equal(r.original_units,r.qty);assert.equal(r.stock_events,1);assert.equal(r.location_events,1);
  }
  pass('committed loose-GRN memberships reconcile to exact original serial and both original stock authorities');
  await db.query('ROLLBACK');
  console.log('AGENT_F_PG18_SUMMARY '+passed+'/'+passed+' PASS (incremental checkpoint only)');
} finally {await db.end();}
