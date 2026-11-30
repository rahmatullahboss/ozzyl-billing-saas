import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const root=process.cwd();
if(process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS)
  throw Error('A00_232_ONE_SIDED_SERIAL_LOCAL_ONLY');
if(process.env.NODE_ENV!=='test'||process.env.A00_232_ONE_SIDED_SERIAL_QA!=='YES'||
   process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')
  throw Error('A00_232_ONE_SIDED_SERIAL_QA_GUARD_REQUIRED');
if(!process.env.G16_QA_PORT||!/^55[0-9]{3}$/.test(process.env.G16_QA_PORT))
  throw Error('A00_232_ONE_SIDED_SERIAL_DISPOSABLE_PORT_REQUIRED');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
  if(process.env[key])throw Error('A00_232_ONE_SIDED_SERIAL_EXTERNAL_DATABASE_DENIED:'+key);

const sourcePath=join(root,'scripts/agent-b-g16-exact-transfer-pg18-qa.ts');
const original=readFileSync(sourcePath,'utf8');
assert.equal((original.match(/ledger,87/g)||[]).length,1,
  'Original Agent B test must have exactly one 87-entry ledger assertion');
assert.ok(original.includes('g16qa'),'Original Agent B test must target its original private g16qa database');
assert.ok(original.includes('AGENT1_ONE_SIDED_SERIAL_QA'),
  'Original Agent B test must include the one-sided serial authority assertions');

const adapted=original.replace('ledger,87','ledger,232').replace('unmodified 87-entry migration ledger','reviewed 232-entry migration ledger');
assert.notEqual(adapted,original,'The 232 adapter must change only the expected ledger and its case label');
assert.equal((adapted.match(/ledger,232/g)||[]).length,1);
assert.ok(adapted.includes("assert.equal(q.rows[0].db,'g16qa')"));

const tempPath=join(root,'scripts','.a00-232-one-sided-serial-'+process.pid+'.ts');
writeFileSync(tempPath,adapted,{flag:'wx'});
try{
  const result=spawnSync(process.execPath,['--import','tsx',tempPath],{
    cwd:root,
    env:{...process.env,NODE_ENV:'test',AGENT1_ONE_SIDED_SERIAL_QA:'YES'},
    encoding:'utf8',
    timeout:108000,
    maxBuffer:8*1024*1024
  });
  const output=(result.stdout||'')+(result.stderr||'');
  if(result.error)throw result.error;
  assert.equal(result.status,0,output);
  assert.match(output,/EXACT_TRANSFER_PG18_PASS\s+9/,
    'Original one-sided serial transfer test must report all nine authenticated cases');
  console.log('A00_232_ORIGINAL_ONE_SIDED_SERIAL_CUSTODY_9_OF_9_PASS');
  console.log(output);
}finally{
  try{unlinkSync(tempPath);}catch{}
}
