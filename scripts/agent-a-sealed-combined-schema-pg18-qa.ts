/** Stage Agent A candidates ONLY after exact A00 fresh 21-candidate QA.
 * No numbered migration, deployed database or schema_migrations mutation.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const manifest=JSON.parse(await readFile(new URL('../docs/coordination/tasks/AGENT-A-SEALED-COMBINED-MANIFEST-20261121.json',import.meta.url),'utf8'));
assert.equal(manifest.status,'QA_ONLY_NOT_ADMITTED');assert.equal(manifest.prerequisiteCandidates,21);
const db=new pg.Client({connectionString:'postgres://postgres@127.0.0.1:'+port+'/g16qa'});
try{
 await db.connect();
 const identity=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,to_regprocedure('public.g16_serial_assert_custody_conservation(uuid,uuid)') transfer,to_regclass('public.electronics_serial_pack_invoice_groups') existing")).rows[0];
 assert.equal(identity.db,'g16qa');assert.equal(Math.floor(identity.v/10000),18);assert.ok(identity.transfer);assert.equal(identity.existing,null);
 const ledger=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;assert.equal(ledger.length,87);
 await db.query('BEGIN');
 try{
 for(const [i,c] of manifest.candidates.entries()){
 assert.equal(c.order,22+i);assert.equal(c.admission,'NOT_ADMITTED');assert.match(c.path,/^sql\/candidates\/serial_p0_[a-z0-9_]+_UNNUMBERED\.sql$/);
 const bytes=await readFile(new URL('../'+c.path,import.meta.url));assert.equal(createHash('sha256').update(bytes).digest('hex'),c.sha256,c.path);
 await db.query(bytes.toString('utf8'));console.log('AGENT_A_CANDIDATE_APPLIED',c.path);
 }
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,ledger);
 const acl=(await db.query(`SELECT relname,relforcerowsecurity rls,has_table_privilege('ozzyl_app',oid,'INSERT,UPDATE,DELETE') dml
 FROM pg_class WHERE oid IN('electronics_serial_pack_invoice_groups'::regclass,'electronics_serial_pack_return_inspections'::regclass) ORDER BY relname`)).rows;
 assert.equal(acl.length,2);assert.ok(acl.every(x=>x.rls&&!x.dml));
 await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}
 console.log('AGENT_A_COMBINED_SCHEMA_PASS 5 overlays after A00 21; 87 ledger unchanged; no admission');
}finally{await db.end();}
