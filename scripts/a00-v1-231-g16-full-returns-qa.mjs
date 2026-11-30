/** Reuse the original Agent6 authenticated sealed/loose return cases on
 * A00's numbered 231 proposal; never apply the alternative guard sidecar.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const numbered232=process.env.A00_G16_232_FULL_RETURN_QA==='YES';
assert.ok(numbered232?process.env.A00_G16_231_FULL_RETURN_QA!=='YES':process.env.A00_G16_231_FULL_RETURN_QA==='YES','Exactly one scoped G16 full-return QA mode required');
const target=numbered232?232:231;
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
assert.ok(!process.env.AGENT6_G11_G16_RESTRICTED_FIX_QA,'Alternative sidecar prohibited');
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[name],'Existing DB denied: '+name);
const root=resolve(new URL('..',import.meta.url).pathname);
const temp=join(root,'scripts','.a00-'+target+'-g16-full-'+randomBytes(7).toString('hex')+'.mjs');
let source=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
for(const [from,to] of [
 ['scripts/agent6-entire-v1-migration-package.mjs',numbered232?'scripts/a00-g11-owner-232-review-package.mjs':'scripts/a00-g11-g16-231-review-package.mjs'],
 ['assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,'+(target-87)+');'],
 ['assert.equal(names.length,230);','assert.equal(names.length,'+target+');'],
 ['"ledgerEntries":230','"ledgerEntries":'+target],
 ["assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
  "assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,"+target+");"],
 ["original.replace(ledger,'assert.equal(proof.rows[0].ledger,230);')",
  "original.replace(ledger,'assert.equal(proof.rows[0].ledger,"+target+");')"],
 ['AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS',
  'A00_G16_FULL_'+target+'_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS'],
 ['fullNumberedSchema:230','fullNumberedSchema:'+target]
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
 assert.ok(output.includes('A00_G16_FULL_'+target+'_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS'));
 assert.ok(output.includes('"fullNumberedSchema":'+target));
 assert.match(output,/"originalAuthenticatedCases":11/);
 assert.match(output,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 assert.doesNotMatch(output,/GUARD_LEAST_PRIVILEGE_QA_SIDECAR_APPLIED/);
}catch(error){process.exitCode=1;console.error(String(error))}
finally{try{unlinkSync(temp)}catch{}}
