/** A00 exact candidate installation QA only; never use a deployed database. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_APP_PASSWORD:'qa'});
const m=JSON.parse(await readFile(new URL('../docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json',import.meta.url),'utf8'));
assert.equal(m.status,'QA_ONLY_NOT_ADMITTED');assert.equal(m.baselineLedgerEntries,87);
const seen=new Set<string>();
const sqls:Array<{path:string;sql:string}>=[];
for(const [i,c] of m.candidates.entries()){
 assert.equal(c.order,i+1);assert.equal(c.admission,'NOT_ADMITTED');assert.match(c.path,/^sql\/candidates\/[a-z0-9_]+_UNNUMBERED\.sql$/);
 assert.ok(!seen.has(c.path));seen.add(c.path);
 const bytes=await readFile(new URL('../'+c.path,import.meta.url));assert.equal(createHash('sha256').update(bytes).digest('hex'),c.sha256,c.path);
 sqls.push({path:c.path,sql:bytes.toString('utf8')});
}
const admin=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
try{
 await admin.connect();
 const proof=(await admin.query("SELECT current_database() db,current_setting('server_version_num')::int v,to_regclass('public.schema_migrations') existing")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.existing,null,'fresh disposable database required');
 await admin.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 const {migrate}=await import('../src/migrate.js');await migrate();
 const before=(await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;assert.equal(before.length,87);
 await admin.query('BEGIN');
 try{
 for(const c of sqls){await admin.query(c.sql);console.log('CANDIDATE_APPLIED',c.path);}
 await admin.query('CREATE ROLE g16_writer LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
 await admin.query('GRANT ozzyl_g16_executor TO g16_writer WITH INHERIT TRUE');
 await admin.query('GRANT USAGE ON SCHEMA public TO g16_writer');
 await admin.query('CREATE ROLE g16_fin_refund_qa LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
 await admin.query('GRANT ozzyl_cash_refund_executor TO g16_fin_refund_qa WITH INHERIT TRUE');
 await admin.query('GRANT USAGE ON SCHEMA public TO g16_fin_refund_qa');
 assert.deepEqual((await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,before);
 await admin.query('COMMIT');
 }catch(e){await admin.query('ROLLBACK');throw e;}
 console.log('COMBINED_SCHEMA_QA_PASS',sqls.length,'candidates; 87 unchanged; no admission');
}finally{await admin.end();}
