/**
 * Actual authenticated G11 27-case Fastify/PG18 checkout on full proposed
 * 231 schema, reusing the source-owned 230 fixture with only migration-stage
 * and immutable expected ledger-number adaptations.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const numbered232=process.env.A00_G11_AUTH_232_QA==='YES';
assert.ok(numbered232?process.env.A00_G11_AUTH_231_QA!=='YES':process.env.A00_G11_AUTH_231_QA==='YES','Exactly one G11 source QA mode required');
const target=numbered232?232:231;
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[name],'Existing DB denied: '+name);
const root=resolve(new URL('..',import.meta.url).pathname);
const tag=randomBytes(7).toString('hex');
const temp=join(root,'scripts','.a00-g11-'+target+'-auth-'+tag+'.mjs');
const original=readFileSync(join(root,'scripts/agent6-v1-230-auth-g11-qa.mjs'),'utf8');
function replaceOnce(text,from,to){
 assert.equal(text.split(from).length,2,'G11 original fixture changed: '+from);
 return text.replace(from,to);
}
let source=original;
source=replaceOnce(source,'scripts/agent6-entire-v1-migration-package.mjs',
 numbered232?'scripts/a00-g11-owner-232-review-package.mjs':'scripts/a00-g11-g16-231-review-package.mjs');
source=replaceOnce(source,'assert.equal(manifest.registered.length+manifest.forward.length,230);',
 'assert.equal(manifest.registered.length+manifest.forward.length,'+target+');');
source=replaceOnce(source,"assert.match(applied,/\"ledgerEntries\":230/);",
 'assert.match(applied,/"ledgerEntries":'+target+'/);');
source=replaceOnce(source,
 "assert.equal((await admin.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
 "assert.equal((await admin.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,"+target+");");
source=replaceOnce(source,"'AGENT6_V1_230_AUTHENTICATED_FASTIFY_G11_PASS '",
 "'A00_G11_"+target+"_AUTHENTICATED_FASTIFY_PASS '");
source=replaceOnce(source,'sqlLedger:230,actualAuthenticatedCases:', 'sqlLedger:'+target+',actualAuthenticatedCases:');
source=replaceOnce(source,"console.error('AGENT6_V1_230_AUTH_FAIL '+String(e).slice(0,15000));",
 "console.error('AGENT6_V1_230_AUTH_FAIL '+String(e?.stack??e).slice(0,15000));");
source=replaceOnce(source,"const applied=run(process.execPath," ,
 "  console.log('A00_G11_"+target+"_POSTGRES_CONNECTED_BEFORE_MIGRATE');\n  const applied=run(process.execPath,");
source=replaceOnce(source,"const admin=await connect(owner);" ,
 "  console.log('A00_G11_"+target+"_LEDGER_MIGRATED');\n  const admin=await connect(owner);");
source=replaceOnce(source,"const harnessEnv={...process.env,NODE_ENV:'test',",
 "  const {waitForLocalMailpit}=await import('./a00-g11-mailpit-ready.mjs');\n"+
 "  await waitForLocalMailpit({smtpPort:mailSmtp,httpPort:mailHttp});\n"+
 "  console.log('A00_G11_"+target+"_MAILPIT_SMTP_HTTP_READY_PASS');\n"+
 "  const harnessEnv={...process.env,NODE_ENV:'test',");
try{
 writeFileSync(temp,source);
 const run=spawnSync(process.execPath,['--import','tsx','scripts/'+temp.split('/').at(-1)],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:15*1024*1024,
  env:{...process.env,NODE_ENV:'test',AGENT6_V1_AUTH_230_QA:'YES'}});
 const output=String(run.stdout||'')+'\n'+String(run.stderr||'');
 for(const line of output.split('\n').filter(x=>/A00_G11_23[12]|CLEANUP|ERROR|Error/.test(x)).slice(-25))
  console.log(line.slice(0,1200));
 assert.equal(run.status,0,'G11 authenticated '+target+' QA failed: '+output.slice(-12500));
 assert.ok(output.includes('A00_G11_'+target+'_MAILPIT_SMTP_HTTP_READY_PASS'));
 assert.ok(output.includes('A00_G11_'+target+'_AUTHENTICATED_FASTIFY_PASS'));
 assert.match(output,/"actualAuthenticatedCases":27/);
 assert.ok(output.includes('"sqlLedger":'+target));
 console.log('A00_'+target+'_G11_FINANCE_COMPAT_AUTHENTICATED_27_PASS');
}catch(e){process.exitCode=1;console.error('A00_231_G11_AUTH_FAIL '+String(e).slice(0,13500))}
finally{try{unlinkSync(temp)}catch{}}
