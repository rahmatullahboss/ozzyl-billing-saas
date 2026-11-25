/** Authorized read-only local production Docker ledger observation. No DDL, no backup. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_INSTALLED_LEDGER_READONLY,'YES','explicit read-only opt-in required');
const container='ozzyl-billing-postgres-1';
const call=(args)=>{
 const r=spawnSync('docker',args,{encoding:'utf8',timeout:20000,maxBuffer:5*1024*1024});
 if(r.status!==0||r.error)throw Error('Authorized Docker read-only audit unavailable');
 return r.stdout.trim();
};
assert.equal(call(['inspect','-f','{{index .Config.Labels "com.docker.compose.project"}}',container]),'ozzyl-billing');
assert.equal(call(['inspect','-f','{{.State.Status}}',container]),'running');
const sql="BEGIN TRANSACTION READ ONLY; SELECT coalesce(json_agg(json_build_object('filename',filename,'checksum',checksum,'baselined',baselined) ORDER BY applied_at,filename),'[]'::json)::text FROM public.schema_migrations; ROLLBACK;";
const response=call(['exec',container,'psql','-X','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',sql]);
const line=response.split(/\r?\n/).find(x=>x.startsWith('['));
assert.ok(line,'No read-only ledger JSON returned');
const rows=JSON.parse(line);
assert.ok(Array.isArray(rows));
const proposal=JSON.parse(readFileSync(join(root,'docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json'),'utf8'));
const known=new Map(proposal.registered.map(x=>[x.filename,x.sha256]));
const canonical=new Map(proposal.registered.map(x=>[Number(x.filename.slice(0,3)),x.filename]));
const unknown=[],mismatched=[],collision=[],observed=new Set();
for(const r of rows){
 assert.match(r.filename,/^[a-z0-9_]+\.sql$/);
 assert.match(r.checksum,/^[a-f0-9]{64}$/);
 assert.ok(!observed.has(r.filename),'duplicate installed file');
 observed.add(r.filename);
 if(!known.has(r.filename))unknown.push(r.filename);
 else if(known.get(r.filename)!==r.checksum)mismatched.push(r.filename);
 const n=Number(r.filename.slice(0,3));
 if(canonical.has(n)&&canonical.get(n)!==r.filename)
  collision.push({number:n,expected:canonical.get(n),installed:r.filename});
}
const appliedSequenceCanonical=proposal.registered.slice(0,rows.length).every((r,i)=>rows[i]?.filename===r.filename);
const prefix=proposal.registered.slice(0,rows.length).every(r=>observed.has(r.filename)) && rows.length<=proposal.registered.length;
const missing=proposal.registered.filter(x=>!observed.has(x.filename)).length;
const report={schemaVersion:1,observedAtUtc:new Date().toISOString(),source:'canonical Docker ozzyl-billing-postgres-1 READ ONLY',
  productionDatabaseChanged:false,readOnlyTransaction:true,registeredExpected:87,
  installedRows:rows.length,canonicalPrefixBySet:prefix,appliedSequenceCanonical,missing,unknown,mismatched,collision,
  installedLastFilename:rows.at(-1)?.filename??null,
  allInstallationsInspected:false,productionSqlAuthorized:false,
  admission:'A00_HOLD_UNTIL_ALL_INSTALLATIONS_RECONCILED'};
const file=join(root,'docs/coordination/tasks/AGENT6-FINAL-INSTALLED-LINEAGE-EVIDENCE-20261125.json');
writeFileSync(file,JSON.stringify(report,null,2)+'\n');
console.log('AGENT6_INSTALLED_LEDGER_READONLY '+JSON.stringify(report));
