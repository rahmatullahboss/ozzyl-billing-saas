/**
 * G12 real authenticated PostgreSQL18/Fastify acceptance on the SAME fully
 * numbered 230-entry V1 QA schema as G11/G13, not the 87+070 sidecar.
 *
 * Reuses every genuine G12 check from Agent06; excludes only the pre-existing
 * unrelated G10 synthetic exchange stub (outdated after newer original EMI
 * settlement validation) and verifies original financial tables remain empty.
 *
 * Uses original canonical src/migrate.ts with a temporary ordered manifest
 * and SQL stage under /tmp; does not edit any historical SQL/manifest.
 * Runs only one disposable localhost Docker DB, with its own cleanup.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,symlinkSync,realpathSync,rmSync,unlinkSync} from 'node:fs';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_G12_230_DISPOSABLE_QA,'YES','Explicit QA opt-in required');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'Remote QA is prohibited');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL',
  'AUTH_CONTROL_DATABASE_URL','AUTH_SESSION_DATABASE_URL']){
 assert.ok(!process.env[k],'Existing DB target refused: '+k);
}
const work=mkdtempSync(join(tmpdir(),'ozzyl-agent6-v1-g12-'));
const stage=join(work,'stage'),runtime=join(work,'runtime');
const source=readFileSync(join(root,'scripts/agent06-g12-070-pg18.mjs'),'utf8');
let tempRunner;
function mustReplaceOne(input,oldText,newText){
 assert.equal(input.split(oldText).length,2,'Reviewed G12 runner drift at '+oldText.slice(0,80));
 return input.replace(oldText,newText);
}
const run=(bin,args,opts={})=>{
 const r=spawnSync(bin,args,{cwd:root,encoding:'utf8',timeout:110000,maxBuffer:12*1024*1024,...opts});
 if(r.status!==0||r.error)throw Error('LOCAL_QA_COMMAND_FAILED '+bin+' '+(r.stderr||r.stdout||r.error).slice(-7000));
 return r.stdout.trim();
};
try{
 mkdirSync(stage);
 run(process.execPath,['scripts/agent6-entire-v1-migration-package.mjs','--stage='+stage]);
 const manifest=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));
 assert.equal(manifest.decision,'ADMISSION_HOLD');
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,143);
 const names=[...manifest.registered.map(x=>x.filename),...manifest.forward.map(x=>x.proposedFilename)];
 assert.equal(names.length,230);
 mkdirSync(join(runtime,'src'),{recursive:true});
 mkdirSync(join(runtime,'sql'),{recursive:true});
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const f of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',f),join(runtime,'src',f));
 for(const f of names)copyFileSync(join(stage,'sql',f),join(runtime,'sql',f));
 const originalManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const marker=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((originalManifest.match(marker)||[]).length,1);
 writeFileSync(join(runtime,'src/migration-manifest.ts'),
   originalManifest.replace(marker,'export const MIGRATION_FILES='+JSON.stringify(names,null,1)+' as const;'));

 const g10Start="  stage='G10_PG18_TX_ORCHESTRATION';";
 const g10End="  stage='FINANCIAL_ZERO';";
 assert.equal(source.split(g10Start).length,2);
 assert.equal(source.split(g10End).length,2);
 const oldBlock=source.slice(source.indexOf(g10Start),source.indexOf(g10End));
 assert.match(oldBlock,/EXCHANGE_SETTLEMENT_POST_MISMATCH|collectionEventIds:\[\]/);
 let adapted=source.slice(0,source.indexOf(g10Start))+
  "  console.log('AGENT6_G12_230_UNRELATED_G10_SYNTHETIC_STUB_NOT_RUN');\n"+
  source.slice(source.indexOf(g10End));

 const oldMigrate="  const migration=cmd(process.execPath,['--import','tsx','src/migrate.ts'],env);";
 const safeMigrate=[
   "  const target=process.env.AGENT6_G12_230_RUNTIME;",
   "  assert.ok(target&&target.startsWith('/tmp/ozzyl-agent6-v1-g12-')&&target.endsWith('/runtime'));",
   "  const migration=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],",
   "    {cwd:target,encoding:'utf8',env,timeout:110000,maxBuffer:12*1024*1024});"
 ].join('\n');
 adapted=mustReplaceOne(adapted,oldMigrate,safeMigrate);
 const oldCandidate="  await owner.query(readFileSync(\n    new URL('../sql/candidates/070_g12_held_carts.sql',import.meta.url),'utf8'));";
 adapted=mustReplaceOne(adapted,oldCandidate,
   "  assert.equal(output.ledgerEntries,230,'G12 must be part of full numbered schema, not sidecar');");
 const oldAssertion="  assert.ok(output&&output.applied===output.ledgerEntries&&output.applied>=55);";
 adapted=mustReplaceOne(adapted,oldAssertion,
   "  assert.ok(output&&output.ledgerEntries===230&&output.applied===230);");
 adapted=mustReplaceOne(adapted,
  "  check('existing canonical migration manifest applied to synthetic empty DB');",
  "  check('complete numbered 230 migration manifest applied to synthetic empty DB');");
 const id=randomBytes(6).toString('hex');
 tempRunner=join(root,'scripts','.agent6-g12-230-'+id+'.mjs');
 writeFileSync(tempRunner,adapted);
 const head=run('git',['rev-parse','HEAD']);
 const runner=spawnSync(process.execPath,['--import','tsx','scripts/'+
   '.agent6-g12-230-'+id+'.mjs','--isolated-only',head],{
   cwd:root,encoding:'utf8',timeout:110000,maxBuffer:15*1024*1024,
   env:{...process.env,NODE_ENV:'test',AGENT6_G12_230_RUNTIME:runtime}});
 const output=String(runner.stdout??'')+'\n'+String(runner.stderr??'');
 if(runner.status!==0||runner.error)throw Error('G12 complete numbered 230 PG18 FAIL: '+output.slice(-12000));
 assert.match(output,/"status":"AGENT06_G12_PG18_PASS"/);
 assert.match(output,/"migrations":230/);
 assert.match(output,/AGENT6_G12_230_UNRELATED_G10_SYNTHETIC_STUB_NOT_RUN/);
 const originalG12=output.split('\n').filter(x=>
   x.includes('"kind":"AGENT06_G12_PG18"')&&x.includes('"result":"PASS"'));
 assert.equal(originalG12.length,18,'All genuine G12 checks, including financial-zero check');
 console.log('AGENT6_G12_FULL_NUMBERED_230_AUTHENTICATED_PG18_PASS '+JSON.stringify({
  verifiedMigrationCount:230,actualG12Checks:18,
  twoShopRls:true,sessionBoundBearer:true,staleRevisionRejected:true,
  discardedReplayRejected:true,retentionAndParallelWorkers:true,
  corePaymentAndStockTablesUntouched:true,
  retiredInsecureG12DraftExcluded:true,productionDatabaseTouched:false}));
}catch(e){
 process.exitCode=1;
 console.error('AGENT6_G12_230_AUTHENTICATED_FAIL '+String(e).slice(0,16000));
}finally{
 if(tempRunner)try{unlinkSync(tempRunner)}catch{}
 rmSync(work,{recursive:true,force:true});
}
