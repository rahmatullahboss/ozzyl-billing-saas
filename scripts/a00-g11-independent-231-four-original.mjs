/**
 * Execute Agent5's four original G11 skipped suites against the FULL
 * 87+144=231 review-only PostgreSQL18 schema. Strict ephemeral localhost DB.
 * Never authorizes production SQL, migration admission or merchant release.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,
  symlinkSync,realpathSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import pg from 'pg';

const numbered232=process.env.A00_G11_INDEPENDENT_232_FOUR==='YES';
assert.ok(numbered232?process.env.A00_G11_INDEPENDENT_231_FOUR!=='YES':process.env.A00_G11_INDEPENDENT_231_FOUR==='YES',
 'One and only one G11 independent original-suite review mode required');
const schemaTotal=numbered232?232:231;
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'Prohibited existing DB address: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
const sha=process.argv[2];
assert.equal(process.argv.length,3);
assert.match(sha??'',/^[a-f0-9]{40}$/);
function run(bin,args,{cwd=root,env=process.env,timeout=95000}={}){
 const r=spawnSync(bin,args,{cwd,env,encoding:'utf8',timeout,maxBuffer:15*1024*1024});
 if(r.status!==0||r.error)throw Error('QA_COMMAND_FAILURE '+bin+' '+args[0]+
  ' exit='+String(r.status)+' '+(r.stderr||r.stdout||r.error).slice(-12000));
 return r.stdout.trim();
}
assert.equal(run('git',['rev-parse','HEAD']),sha,'Frozen SHA not current HEAD');
assert.equal(run('git',['status','--porcelain','--untracked-files=normal']),'',
 'Dirty working tree, cannot certify exact source');
const temp=mkdtempSync(join(tmpdir(),'ozzyl-agent6-g11-independ-'));
const stage=join(temp,'stage'),runtime=join(temp,'runtime');
const container='ozzyl-agent09l-pg18-a00-'+randomBytes(6).toString('hex');
const label='ozzyl.qa=a00-g11-original-231';
const primaryDb='ozzyl_09l_realhttp_qa',ledgerDb='ozzyl_agent09l_ledgerqa';
let started=false;
function docker(args){return run('docker',args,{timeout:30000})}
function owned(){return docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]);}
async function connect(url){
 for(let i=0;i<80;i++){
  const c=new pg.Client({connectionString:url,connectionTimeoutMillis:900});
  try{
   await c.connect();
   const ver=Number((await c.query('SHOW server_version_num')).rows[0].server_version_num);
   assert.ok(ver>=180000&&ver<190000,'PostgreSQL 18 required');
   return c;
  }catch(e){
   await c.end().catch(()=>{});
   if(i===79)throw e;
   await new Promise(ok=>setTimeout(ok,125));
  }
 }
 throw Error('Disposable PG18 unavailable');
}
function runTest(file,extra,expected,port){
 const output=run(process.execPath,['--import','tsx','--test',file],{
  env:{...process.env,NODE_ENV:'test',G11_LOYALTY_PG18_QA_CONTAINER:container,
   G11_LOYALTY_PG18_QA_DATABASE:ledgerDb,AGENT5_G11_QA_PG_PORT:String(port),...extra}});
 const n=key=>Number((new RegExp('^# '+key+' (\\d+)$','m').exec(output)||[])[1]??-1);
 const result={file,pass:n('pass'),fail:n('fail'),skipped:n('skipped')};
 assert.ok(result.pass>=expected&&result.fail===0&&result.skipped===0,
  'Original suite failed/skipped: '+JSON.stringify(result)+' '+output.slice(-6500));
 console.log('A00_'+schemaTotal+'_G11_ORIGINAL_TEST_PASS '+JSON.stringify(result));
 return result;
}
try{
 mkdirSync(stage);
 run(process.execPath,[numbered232?'scripts/a00-g11-owner-232-review-package.mjs':'scripts/a00-g11-g16-231-review-package.mjs','--stage='+stage]);
 const manifest=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,schemaTotal-87);
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.equal(manifest.decision,'ADMISSION_HOLD');
 const names=[...manifest.registered.map(m=>m.filename),
  ...manifest.forward.map(m=>m.proposedFilename)];
 assert.equal(names.length,schemaTotal);
 mkdirSync(join(runtime,'src'),{recursive:true});
 mkdirSync(join(runtime,'sql'),{recursive:true});
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const name of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',name),join(runtime,'src',name));
 for(const name of names)copyFileSync(join(stage,'sql',name),join(runtime,'sql',name));
 const current=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const re=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((current.match(re)||[]).length,1,'Migration manifest format changed');
 writeFileSync(join(runtime,'src/migration-manifest.ts'),current.replace(re,
  'export const MIGRATION_FILES='+JSON.stringify(names,null,1)+' as const;'));
 docker(['run','-d','--rm','--pull=never','--name',container,
  '--label',label,'--publish','127.0.0.1::5432',
  '--tmpfs','/var/lib/postgresql:rw,size=1536m',
  '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB='+primaryDb,
  '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18-alpine']);
 started=true;assert.equal(owned(),'a00-g11-original-231');
 const address=docker(['port',container,'5432/tcp']);
 const match=/^127\.0\.0\.1:(\d+)$/.exec(address);
 assert.ok(match,'Only 127.0.0.1 disposable PG18 accepted');
 const port=Number(match[1]);
 const dbUrl='postgresql://ozzyl_owner@127.0.0.1:'+port+'/'+primaryDb;
 const pgUrl='postgresql://ozzyl_owner@127.0.0.1:'+port+'/postgres';
 let c=await connect(dbUrl);await c.end();
 const migration=run(process.execPath,['--import','tsx','src/migrate.ts'],{
  cwd:runtime,env:{...process.env,NODE_ENV:'test',DATABASE_URL:dbUrl,DATABASE_OWNER_URL:dbUrl}});
 assert.ok(migration.includes('"ledgerEntries":'+schemaTotal));
 c=await connect(dbUrl);
 try{
  const rows=(await c.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n;
  assert.equal(rows,schemaTotal);
  const fixture=readFileSync(join(root,'tests/fixtures/g11-loyalty-pg18-qa.sql'),'utf8');
  await c.query(fixture);
  await c.query('INSERT INTO invoice_sequences(shop_id,last_number) SELECT shop_id,MAX(invoice_no) FROM invoices GROUP BY shop_id ON CONFLICT(shop_id) DO UPDATE SET last_number=GREATEST(invoice_sequences.last_number,EXCLUDED.last_number)');
  const owners=(await c.query("SELECT COUNT(*)::int AS n FROM memberships WHERE role='OWNER' AND active")).rows[0].n;
  assert.equal(owners,2);
 }finally{await c.end()}
 c=await connect(pgUrl);
 try{await c.query('CREATE DATABASE "'+ledgerDb+'" TEMPLATE "'+primaryDb+'"')}
 finally{await c.end()}
 console.log('A00_G11_ORIGINAL_FOUR_'+schemaTotal+'_FIXED_SCHEMA_SEEDED_PASS');
 const suites=[
  ['tests/g11-loyalty-pg18.test.ts',{},14],
  ['tests/g11-loyalty-pg18-finance.test.ts',{},6],
  ['tests/g11-coupon-eligibility-pg18.test.ts',{G11_SCOPE_PG18_QA:'YES'},9],
  ['tests/g11-loyalty-owner-dashboard-pg18.test.ts',{G11_DASHBOARD_PG18_QA:'YES'},3]
 ];
 const results=suites.map(([f,e,min])=>runTest(f,e,min,port));
 assert.equal(results.length,4);
 const total=results.reduce((n,x)=>n+x.pass,0);
 assert.ok(total>=32);
 assert.equal(run('git',['rev-parse','HEAD']),sha);
 console.log('A00_G11_FROZEN_'+schemaTotal+'_ALL_FOUR_ORIGINAL_SKIPS_PASS '+JSON.stringify({
  sourceSha:sha,schemaLedger:schemaTotal,actualOriginalTests:total,
  originalSuites:4,skipped:0,financeBusinessRulesModified:false,
  sourceMigrationsModified:false,productionDatabaseTouched:false,
  releaseApproved:false,externalProviderUsed:false}));
}catch(e){
 process.exitCode=1;console.error('A00_G11_INDEPENDENT_231_FAIL '+String(e).slice(0,14000));
}finally{
 if(started)try{
  assert.equal(owned(),'a00-g11-original-231');
  docker(['rm','-f','-v',container]);
  console.log('A00_G11_ORIGINAL_231_DISPOSABLE_CLEANUP_PASS');
 }catch(e){process.exitCode=1;console.error('A00_G11_ORIGINAL_231_CLEANUP_FAILED '+String(e))}
 rmSync(temp,{recursive:true,force:true});
}
