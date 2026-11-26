/** Reuse the original Agent6 authenticated sealed/loose return cases on
 * A00's numbered 231 proposal; never apply the alternative guard sidecar.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.A00_G16_231_FULL_RETURN_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.GITHUB_ACTIONS);
assert.ok(!process.env.AGENT6_G11_G16_RESTRICTED_FIX_QA,'Alternative sidecar prohibited');
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[name],'Existing DB denied: '+name);
const root=resolve(new URL('..',import.meta.url).pathname);
const temp=join(root,'scripts','.a00-231-g16-full-'+randomBytes(7).toString('hex')+'.mjs');
let source=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
for(const [from,to] of [
 ['scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-g16-231-review-package.mjs'],
 ['assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,144);'],
 ['assert.equal(names.length,230);','assert.equal(names.length,231);'],
 ['"ledgerEntries":230','"ledgerEntries":231'],
 ["assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
  "assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,231);"],
 ["original.replace(ledger,'assert.equal(proof.rows[0].ledger,230);')",
  "original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')"],
 ['AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS',
  'A00_G16_FULL_231_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS'],
 ['fullNumberedSchema:230','fullNumberedSchema:231']
]){
 assert.equal(source.split(from).length,2,'Original QA source drift: '+from);
 source=source.replace(from,to);
}
try{
 writeFileSync(temp,source);
 const r=spawnSync(process.execPath,[temp],{
 cwd:root,encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,
 env:{...process.env,AGENT6_G16_230_FULL_RETURN_QA:'YES'}});
 const output=(r.stdout||'')+'\n'+(r.stderr||'');
 process.stdout.write(output);
 assert.equal(r.status,0,'Original sealed/loose return suite failed');
 assert.match(output,/A00_G16_FULL_231_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS/);
 assert.match(output,/"fullNumberedSchema":231/);
 assert.match(output,/"originalAuthenticatedCases":11/);
 assert.match(output,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 assert.doesNotMatch(output,/GUARD_LEAST_PRIVILEGE_QA_SIDECAR_APPLIED/);
}catch(error){process.exitCode=1;console.error(String(error))}
finally{try{unlinkSync(temp)}catch{}}
