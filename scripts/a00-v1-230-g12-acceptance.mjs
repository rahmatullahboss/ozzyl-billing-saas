/**
 * A00: real G12 held-cart / tenant / concurrency acceptance on the complete
 * QA-only 230-entry numbered PostgreSQL18 schema.
 *
 * Reuses Agent06's original asserted G12 fixture. Replaces only its
 * 87 + provisional-070 schema setup with the staged 230 canonical migrator.
 * Removes the unrelated obsolete G10 synthetic stand-in (not G10 acceptance).
 *
 * No registered SQL, source QA tests, live database, provider or SMS changes.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,mkdtempSync,
  symlinkSync,realpathSync,rmSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';

assert.equal(process.env.A00_G12_NUMBERED_230_QA,'YES','Explicit QA opt-in required');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'No hosted QA');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL']){
  assert.ok(!process.env[k],'Existing database prohibited: '+k);
}
const root=resolve(new URL('..',import.meta.url).pathname);
const tag=randomBytes(7).toString('hex');
const temp=mkdtempSync(join(tmpdir(),'ozzyl-agent6-a00-g12-'));
const stage=join(temp,'stage'),runtime=join(temp,'runtime');
const generated=join(root,'scripts','.a00-g12-230-'+tag+'.mjs');
const command=(bin,args,options={})=>spawnSync(bin,args,{cwd:root,encoding:'utf8',
  timeout:120000,maxBuffer:16*1024*1024,...options});
const must=(bin,args,options={})=>{
  const result=command(bin,args,options);
  assert.equal(result.status,0,String(result.stderr||result.stdout||result.error).slice(-10000));
  return result.stdout.trim();
};

try{
  mkdirSync(stage);
  must(process.execPath,['scripts/agent6-entire-v1-migration-package.mjs','--stage='+stage],
    {env:{...process.env,NODE_ENV:'test'}});
  const m=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));
  assert.equal(m.registered.length,87);
  assert.equal(m.forward.length,143);
  assert.equal(m.decision,'ADMISSION_HOLD');
  assert.equal(m.productionSqlAuthorized,false);
  const names=[...m.registered.map(x=>x.filename),...m.forward.map(x=>x.proposedFilename)];
  assert.equal(names.length,230);
  mkdirSync(join(runtime,'src'),{recursive:true});
  mkdirSync(join(runtime,'sql'),{recursive:true});
  writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
  symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
  for(const file of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',file),join(runtime,'src',file));
  for(const file of names)copyFileSync(join(stage,'sql',file),join(runtime,'sql',file));
  const sourceManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
  const pattern=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
  assert.equal((sourceManifest.match(pattern)||[]).length,1);
  writeFileSync(join(runtime,'src/migration-manifest.ts'),
    sourceManifest.replace(pattern,'export const MIGRATION_FILES='+JSON.stringify(names,null,1)+' as const;'));

  const original=readFileSync(join(root,'scripts/agent06-g12-070-pg18.mjs'),'utf8');
  const migrateStart="  stage='MIGRATE_MAIN';";
  const migrateEnd="  const force=(await owner.query(";
  assert.equal(original.split(migrateStart).length,2,'Original source migration anchor changed');
  assert.equal(original.split(migrateEnd).length,2,'Original FORCE RLS anchor changed');
  const migrationReplacement=`
  stage='MIGRATE_ACTUAL_230';
  const numbered=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
    cwd:${JSON.stringify(runtime)},encoding:'utf8',timeout:120000,
    env:{...env,DATABASE_URL:ownerUrl,DATABASE_OWNER_URL:ownerUrl}});
  assert.equal(numbered.status,0,'230 canonical migration failed: '+String(numbered.stderr||numbered.stdout).slice(-4000));
  assert.match(numbered.stdout,/"ledgerEntries":230/);
  const migratedCount=(await owner.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n;
  assert.equal(migratedCount,230,'Must test combined numbered schema, not 87+unregistered 070');
  const output={ledgerEntries:230}; // original final success receipt reads this local value
  check('actual 230 canonical schema installed with G11/G12/G13 and preserved historical ledger');
  stage='G12_FULL_NUMBERED_SCHEMA';
  `;
  let copied=original.slice(0,original.indexOf(migrateStart))+
    migrationReplacement+original.slice(original.indexOf(migrateEnd));
  const staleG10="  stage='G10_PG18_TX_ORCHESTRATION';";
  const resume="  stage='FINANCIAL_ZERO';";
  assert.equal(copied.split(staleG10).length,2,'Unexpected G10 fixture start');
  assert.equal(copied.split(resume).length,2,'Unexpected finance-zero fixture start');
  assert.match(copied.slice(copied.indexOf(staleG10),copied.indexOf(resume)),
    /EXCHANGE_SETTLEMENT_POST_MISMATCH|collectionEventIds:\[\]/);
  copied=copied.slice(0,copied.indexOf(staleG10))+
    "  console.log('A00_G12_LEGACY_G10_SYNTHETIC_STUB_EXCLUDED');\n"+
    copied.slice(copied.indexOf(resume));
  writeFileSync(generated,copied);
  const sourceSha=must('git',['rev-parse','HEAD']);
  const result=command(process.execPath,['--import','tsx','scripts/'+generated.split('/').at(-1),
    '--isolated-only',sourceSha],{env:{...process.env,NODE_ENV:'test'},timeout:120000});
  const output=String(result.stdout||'')+'\n'+String(result.stderr||'');
  assert.equal(result.status,0,'Numbered 230 G12 acceptance failure '+output.slice(-13000));
  assert.match(output,/"status":"AGENT06_G12_PG18_PASS"/);
  assert.match(output,/A00_G12_LEGACY_G10_SYNTHETIC_STUB_EXCLUDED/);
  const checks=output.split('\n').filter(x=>x.includes('"kind":"AGENT06_G12_PG18"')&&
    x.includes('"result":"PASS"'));
  assert.equal(checks.length,18,'All original G12 positive/negative business assertions required');
  assert.match(output,/230 canonical schema installed/);
  console.log('A00_G12_FULL_NUMBERED_230_SESSION_BOUND_PG18_PASS '+JSON.stringify({
    sourceSha,sqlLedger:230,actualG12Checks:checks.length,
    originalG12BusinessAssertions:true,tenantCashierBearerAndRls:true,
    concurrencyAndExpiration:true,financialZero:true,
    g10SyntheticStub:'EXCLUDED_NOT_CERTIFIED',providerCalls:false,
    productionDatabaseTouched:false,migrationAdmitted:false}));
}catch(e){
  process.exitCode=1;
  console.error('A00_G12_FULL_NUMBERED_230_QA_FAIL '+String(e).slice(0,14000));
}finally{
  try{unlinkSync(generated)}catch{}
  rmSync(temp,{recursive:true,force:true});
}
