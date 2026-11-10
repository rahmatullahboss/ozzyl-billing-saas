/** A00: READ-ONLY, scoped audit of the running Ozzyl Billing Docker DB.
 * No migrations, backups, SQL writes or data row values; never reads secrets.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {config} from '../src/config.js';
import {MIGRATION_FILES,assertMigrationPrefix} from '../src/migration-manifest.js';
assert.equal(config.production,false,'audit must originate in local QA checkout');
const name='ozzyl-billing-postgres-1';
function run(args){
 const r=spawnSync('docker',args,{encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
 assert.equal(r.status,0,'docker read-only audit failed: '+(r.error?.message||r.stderr).slice(0,400));
 return r.stdout.trim();
}
assert.equal(run(['inspect','-f','{{ index .Config.Labels "com.docker.compose.project" }}',name]),
 'ozzyl-billing','refuse unexpected Docker project');
const sql="BEGIN TRANSACTION READ ONLY; SELECT filename||'|'||checksum FROM schema_migrations ORDER BY filename; ROLLBACK;";
const output=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
 '-X','-A','-t','-v','ON_ERROR_STOP=1','-c',sql]);
const rows=output.split(/\r?\n/).filter(s=>s.includes('|')).map(s=>{
 const [filename,checksum,...rest]=s.split('|');
 assert.equal(rest.length,0);
 assert.match(filename,/^[0-9]{3}_[A-Za-z0-9_\-]+\.sql$/);
 assert.match(checksum,/^[a-f0-9]{64}$/);
 return {filename,checksum};
});
assert.equal(new Set(rows.map(r=>r.filename)).size,rows.length,'duplicate migration filenames');
const expected=new Map();
for(const filename of MIGRATION_FILES){
 const sql=await readFile(new URL('../sql/'+filename,import.meta.url));
 expected.set(filename,createHash('sha256').update(sql).digest('hex'));
}
const unknown=rows.filter(r=>!expected.has(r.filename)).map(r=>r.filename);
const mismatch=rows.filter(r=>expected.has(r.filename)&&expected.get(r.filename)!==r.checksum)
 .map(r=>({file:r.filename,recorded:r.checksum,source:expected.get(r.filename)}));
const recorded=new Set(rows.map(r=>r.filename));
let prefix='PASS';
try{assertMigrationPrefix(recorded);}catch(e){prefix='FAIL: '+String(e.message).slice(0,170);}
const pending=MIGRATION_FILES.filter(filename=>!recorded.has(filename));
const target=['031_label_print_preferences.sql','038_physical_cash_refund_evidence.sql',
 '039_supplier_paid_return_receivables.sql'].map(filename=>({
 filename,recorded:recorded.has(filename),
 checksum:recorded.has(filename)?(mismatch.some(m=>m.file===filename)?'MISMATCH':'MATCH'):'NOT_APPLIED'
}));
const result={status:unknown.length||mismatch.length||prefix!=='PASS'?'HOLD_LEDGER_INVALID':'READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS',
 source:'running Docker container ozzyl-billing-postgres-1; compose project ozzyl-billing',
 database:'ozzyl_billing',recorded:rows.length,manifest:MIGRATION_FILES.length,
 unknown,mismatch,prefix,pendingCount:pending.length,pending,target,
 otherProductionLedgersInspected:false,changedDatabase:false,
 archiveRestoreCertified:false,productionGo:false};
console.log(JSON.stringify(result));
if(result.status!=='READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS')process.exitCode=1;
