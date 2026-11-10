/** A00: strictly READ-ONLY inspection of LOCAL DEFAULT PostgreSQL 18 ledger.
 *  Never contacts production/staging/remote hosts or applies migrations.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
assert.equal(config.production,false);
assert.notEqual(process.env.NODE_ENV,'production');
const owner=new URL(config.ownerUrl);
assert.equal(owner.protocol,'postgres:');
assert.equal(owner.hostname,'127.0.0.1');
assert.equal(owner.port,'55492');
assert.equal(owner.pathname,'/ozzyl_billing');
assert.equal(owner.username,'ozzyl_owner');
const client=new pg.Client({connectionString:owner.toString()});
let open=false;
try{
 await client.connect();
 const meta=(await client.query("SELECT current_setting('server_version_num')::int version,current_database() database,current_user actor")).rows[0];
 assert.ok(meta.version>=180000&&meta.version<190000);
 assert.equal(meta.database,'ozzyl_billing');
 assert.equal(meta.actor,'ozzyl_owner');
 await client.query('BEGIN READ ONLY');open=true;
 const present=(await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present")).rows[0].present;
 let records=[];
 if(present)records=(await client.query("SELECT filename,checksum,baselined FROM schema_migrations ORDER BY filename")).rows;
 const expected=new Map();
 for(const filename of MIGRATION_FILES){
  const sql=await readFile(new URL('../sql/'+filename,import.meta.url));
  expected.set(filename,createHash('sha256').update(sql).digest('hex'));
 }
 const mapped=new Map(records.map(x=>[x.filename,x.checksum]));
 const unknown=records.filter(x=>!expected.has(x.filename)).map(x=>x.filename);
 const mismatched=records.filter(x=>expected.has(x.filename)&&expected.get(x.filename)!==x.checksum)
    .map(x=>({filename:x.filename,recorded:x.checksum,expected:expected.get(x.filename)}));
 const missing=MIGRATION_FILES.filter(x=>!mapped.has(x));
 const target=['031_label_print_preferences.sql','038_physical_cash_refund_evidence.sql',
               '039_supplier_paid_return_receivables.sql'].map(filename=>({
   filename,status:!mapped.has(filename)?'NOT_RECORDED':mapped.get(filename)===expected.get(filename)?'MATCH':'MISMATCH',
   ledgerChecksum:mapped.get(filename)??null,sourceChecksum:expected.get(filename)
 }));
 console.log(JSON.stringify({status:'READ_ONLY_LOCAL_LEDGER_AUDIT',localOnly:true,
   database:meta.database,postgresMajor:Math.floor(meta.version/10000),
   tablePresent:present,recorded:records.length,manifest:MIGRATION_FILES.length,
   expectedNotRecorded:missing.length,unknown,mismatched,target,
   productionLedgersInspected:false,productionReleaseGo:false}));
 await client.query('ROLLBACK');open=false;
}finally{
 if(open)await client.query('ROLLBACK').catch(()=>{});
 await client.end().catch(()=>{});
}
