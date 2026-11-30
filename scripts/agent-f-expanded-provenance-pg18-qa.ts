// Independent read-only complement; never replaces strict function inventory.
import assert from 'node:assert/strict';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;
assert.match(port??'',/^55\d{3}$/);
const db=new pg.Client({connectionString:`postgres://postgres@127.0.0.1:${port}/g16qa`,connectionTimeoutMillis:2500});
try {
 await db.connect(); await db.query('BEGIN READ ONLY');
 const identity=(await db.query("SELECT current_database() db, current_setting('server_version_num')::int version, inet_server_port() port, (SELECT count(*)::int FROM schema_migrations) ledger")).rows[0];
 assert.equal(identity.db,'g16qa'); assert.equal(Math.floor(identity.version/10000),18); assert.equal(identity.port,5432); assert.equal(identity.ledger,87);
 const grn=(await db.query(`SELECT e.id, r.received_base_units::int qty, cardinality(e.affected_unit_ids) affected,
 (SELECT count(DISTINCT u.id)::int FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.receipt_line_id=u.receipt_line_id AND m.product_id=u.product_id WHERE u.shop_id=e.shop_id AND u.product_id=e.product_id AND u.receipt_line_id=e.receipt_line_id AND u.id=ANY(e.affected_unit_ids)) units,
 (SELECT count(*)::int FROM stock_movements s WHERE s.shop_id=e.shop_id AND s.product_id=e.product_id AND s.purchase_receipt_line_id=e.receipt_line_id AND s.kind='PURCHASE' AND s.delta_pieces=r.received_base_units) original_stock,
 (SELECT count(*)::int FROM location_stock_events s WHERE s.shop_id=e.shop_id AND s.product_id=e.product_id AND s.source_id=e.receipt_line_id AND s.source_kind='GRN' AND s.delta_physical_base=r.received_base_units) original_location
 FROM electronics_serial_pack_events e JOIN purchase_receipt_lines r ON r.shop_id=e.shop_id AND r.id=e.receipt_line_id WHERE e.kind='GRN'`)).rows;
 assert.ok(grn.length>=8); for(const g of grn){assert.ok(g.qty>0);assert.equal(g.affected,g.qty,g.id);assert.equal(g.units,g.qty,g.id);assert.equal(g.original_stock,1,g.id);assert.equal(g.original_location,1,g.id);}
 console.log('PASS exact original GRN serial membership, stock and location evidence',grn.length);
 const ops=(await db.query("SELECT kind,shop_id,product_id,affected_unit_ids,affected_container_ids,before_state,after_state FROM electronics_serial_pack_events WHERE kind IN ('OPEN_BOX','OPEN_CARTON','REPACK_BOX','REPACK_CARTON')")).rows;
 assert.equal(new Set(ops.map(x=>x.kind)).size,4);
 for(const o of ops){
  const b=o.before_state,a=o.after_state;
  for(const k of ['shopId','productId','locationId'])assert.equal(b[k],a[k]);
  assert.equal(a.shopId,o.shop_id);assert.equal(a.productId,o.product_id);
  const ids=(xs:any[],k:string)=>xs.map(x=>x[k]).sort();
  assert.deepEqual(ids(b.pieces,'unitId'),ids(a.pieces,'unitId'));
  assert.deepEqual(ids(b.containers,'id'),ids(a.containers,'id'));
  const changed=(x:any[],y:any[],key:string)=>x.filter(p=>JSON.stringify(p)!==JSON.stringify(y.find(q=>q[key]===p[key]))).map(p=>p[key]);
  for(const id of changed(b.pieces,a.pieces,'unitId'))assert.ok(o.affected_unit_ids.includes(id));
  for(const id of changed(b.containers,a.containers,'id'))assert.ok(o.affected_container_ids.includes(id));
  assert.ok(o.affected_unit_ids.length>0);
 }
 console.log('PASS pack open/repack snapshot identity conservation and changed-member attribution',ops.length);
 await db.query('ROLLBACK');
}finally{await db.end();}
