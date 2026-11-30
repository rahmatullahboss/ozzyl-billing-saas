/**
 * Disposable PostgreSQL 18 forward/replay qualification for the two review-only
 * PG247/PG248 successors. Does NOT edit the canonical 232 manifest or any
 * numbered historical SQL. Runs the existing canonical migration engine with
 * a temporary 234-entry manifest in a disposable Docker PostgreSQL 18.
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces QA is forbidden');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
  assert.ok(!process.env[key],'External PostgreSQL target prohibited: '+key);

const replaceOnce=(source,needle,replacement,label)=>{
  assert.equal(source.split(needle).length,2,'A00-234 runner anchor drift: '+label);
  return source.replace(needle,replacement);
};
let runner=readFileSync(join(root,'scripts/agent6-final-migrator-pg18-qa.mjs'),'utf8');
runner=replaceOnce(runner,
  "import {randomBytes} from 'node:crypto';",
  "import {createHash,randomBytes} from 'node:crypto';",
  'crypto import');
runner=replaceOnce(runner,
  "assert.ok(['clean','upgrade87','upgrade72','rollback','rollback222','early080','business72','business222','business232','populated72','populated231','populated232'].includes(mode));",
  "assert.ok(['clean','upgrade87','upgrade72','rollback','rollback222','early080','business72','business222','business232','populated72','populated231','populated232','populated234'].includes(mode));",
  'mode list');
runner=replaceOnce(runner,
  "const populated231=mode==='populated231',populated232=mode==='populated232';",
  "const populated231=mode==='populated231',populated232=mode==='populated232',populated234=mode==='populated234';",
  'populated flags');
runner=replaceOnce(runner,
  "const fullReviewPacket=populated231||populated232;",
  "const fullReviewPacket=populated231||populated232||populated234;",
  'full review flag');
runner=replaceOnce(runner,
  "const totalMigrationFiles=business232?232:populated232?232:populated231?231:financeSuccessor?222:221;",
  "const totalMigrationFiles=populated234?234:business232?232:populated232?232:populated231?231:financeSuccessor?222:221;",
  'migration count');
runner=replaceOnce(runner,
  "run(process.execPath,[business232||populated232?'scripts/a00-g11-owner-232-review-package.mjs':populated231?'scripts/a00-g11-g16-231-review-package.mjs':financeSuccessor?'scripts/agent6-finance-successor-222-package.mjs':'scripts/agent6-final-migration-package.mjs','--stage='+stage],{cwd:root});",
  "run(process.execPath,[populated234||business232||populated232?'scripts/a00-g11-owner-232-review-package.mjs':populated231?'scripts/a00-g11-g16-231-review-package.mjs':financeSuccessor?'scripts/agent6-finance-successor-222-package.mjs':'scripts/agent6-final-migration-package.mjs','--stage='+stage],{cwd:root});",
  'stage package');

const manifestAnchor="const m=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));";
const manifestInsert=[
"const m=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));",
"if(populated234){",
" assert.equal(m.registered.length,87);",
" assert.equal(m.forward.length,145,'The canonical 232 review packet must remain byte-identical');",
" const additions=[",
"  {sourcePath:'sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql',",
"   proposedFilename:'247_a00_pg247_pharmacy_original_return_after_refund_236.sql',",
"   proposedNumber:247,sourceKind:'A00_PG247_PHARMACY_ORIGINAL_RETURN_FORWARD_REPAIR'},",
"  {sourcePath:'sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql',",
"   proposedFilename:'248_a00_pg248_serial_partial_return_trusted_writer.sql',",
"   proposedNumber:248,sourceKind:'A00_PG248_SERIAL_TRUSTED_WRITER_GUARD'}",
" ];",
" for(let i=0;i<additions.length;i++){",
"  const item=additions[i],bytes=readFileSync(join(root,item.sourcePath));",
"  const sql=bytes.toString('utf8');",
"  assert.doesNotMatch(sql,/(?:^|\\r?\\n)\\s*(?:BEGIN|COMMIT)\\s*;/i,",
"   'Review SQL must not contain a transaction wrapper: '+item.sourcePath);",
"  const sha256=createHash('sha256').update(bytes).digest('hex');",
"  const gitBlob=createHash('sha1').update(Buffer.concat([Buffer.from('blob '+bytes.length),Buffer.from([0]),bytes])).digest('hex');",
"  const entry={order:233+i,forwardOrder:146+i,proposedNumber:item.proposedNumber,",
"   proposedFilename:item.proposedFilename,sourcePath:item.sourcePath,",
"   sourceSha256:sha256,sha256,gitBlob,bytes:bytes.length,",
"   strippedSourceTransaction:false,sourceKind:item.sourceKind,",
"   admission:'A00_PG247_PG248_A2_ADMISSION_HOLD'};",
"  writeFileSync(join(stage,'sql',item.proposedFilename),bytes,{flag:'wx'});",
"  m.forward.push(entry);",
" }",
" m.targetRange={first:102,last:248};",
" m.reviewStatus='A00_PG247_PG248_FORWARD_ONLY_REVIEW_CANDIDATE';",
" m.decision='ADMISSION_HOLD';",
" m.productionSqlAuthorized=false;",
" m.a00NumberReservationApproved=false;",
" writeFileSync(join(stage,'ordered-manifest.json'),JSON.stringify(m,null,2)+'\\n');",
" console.log('A00_PG234_REVIEW_ONLY_STAGE_PASS '+JSON.stringify({",
"  registered:m.registered.length,forward:m.forward.length,total:m.registered.length+m.forward.length,",
"  order:m.forward.slice(-2).map(x=>({order:x.order,number:x.proposedNumber,filename:x.proposedFilename,sha256:x.sha256})),",
"  canonical232ManifestChanged:false,productionSqlAuthorized:false,admission:'HOLD'",
" }));",
"}"
].join('\n');
runner=replaceOnce(runner,manifestAnchor,manifestInsert,'append PG247/PG248 to disposable manifest');

const temp=join(root,'scripts','.a00-234-migrator-'+randomBytes(8).toString('hex')+'.mjs');
try{
  writeFileSync(temp,runner,{flag:'wx'});
  const child=spawnSync(process.execPath,[temp,'populated234'],{
    cwd:root,encoding:'utf8',timeout:115000,maxBuffer:12*1024*1024,
    env:{...process.env,NODE_ENV:'test',AGENT6_MIGRATOR_DISPOSABLE_QA:'YES'}
  });
  const output=(child.stdout??'')+'\n'+(child.stderr??'');
  for(const line of output.split('\n').filter(x=>/A00_PG234|A00_NUMBERED_234|AGENT6_CANONICAL_UPGRADE_REPLAY|PASS|FAIL|Error|AssertionError/.test(x)).slice(-80))
    console.log(line.slice(0,2200));
  if(child.error||child.status!==0)
    throw Error('A00 72->234 PG18 forward/replay qualification failed: '+output.slice(-10000));
  assert.match(output,/A00_PG234_REVIEW_ONLY_STAGE_PASS/);
  assert.match(output,/A00_NUMBERED_234_POPULATED_ATOMIC_ROLLBACK_162_PASS/);
  assert.match(output,/AGENT6_CANONICAL_UPGRADE_REPLAY_PASS/);
  assert.match(output,/A00_NUMBERED_234_POPULATED_72_HISTORY_AND_RESTORE_PASS/);
  assert.match(output,/AGENT6_CANONICAL_DISPOSABLE_DESTROYED/);
  console.log('A00_PG234_FORWARD_ROLLBACK_REPLAY_QUALIFICATION_PASS');
}finally{
  try{unlinkSync(temp)}catch{}
}