/** Canonical src/migrate.ts in disposable PG18 with temporary QA-only manifest. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,symlinkSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import pg from 'pg';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_MIGRATOR_DISPOSABLE_QA,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'external database target denied');
const mode=process.argv[2]||'clean';
assert.ok(['clean','upgrade87','upgrade72','rollback','early080'].includes(mode));
const stage=mkdtempSync(join(tmpdir(),'ozzyl-agent6-stage-'));
const container='agent6-final-mig-'+randomBytes(5).toString('hex'),label='agent6-final-only';
let started=false;
const run=(cmd,args,opts={})=>{
 const r=spawnSync(cmd,args,{encoding:'utf8',timeout:110000,maxBuffer:4*1024*1024,...opts});
 if(r.status!==0||r.error)throw Error(cmd+' failed '+(r.stderr||r.stdout||r.error).slice(-5000));
 return r.stdout.trim();
};
const server=createServer();
await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)});
const port=server.address().port;
await new Promise(ok=>server.close(ok));
const url=db=>{
 const u=new URL('postgresql://localhost');
 u.username='postgres';u.hostname='127.0.0.1';u.port=String(port);u.pathname='/'+db;
 return u.toString();
};
const qaMigrate=(dir,expectedSuccess=true)=>{
 const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:url('agent6qa'),DATABASE_URL:url('agent6qa')};
 const r=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{cwd:dir,env,encoding:'utf8',timeout:108000,maxBuffer:4*1024*1024});
 if(!expectedSuccess){assert.notEqual(r.status,0,'expected migrator failure');return r.stderr.slice(-900);}
 assert.equal(r.status,0,'canonical migration failed '+r.stderr.slice(-4000));
 const receipt=r.stdout.split(/\r?\n/).find(x=>x.includes('"MIGRATION_PASS"'));
 assert.ok(receipt,'canonical migrator receipt absent');
 return JSON.parse(receipt);
};
async function dbQuery(q,db='agent6qa'){
 const c=new pg.Client({connectionString:url(db),connectionTimeoutMillis:3000});
 await c.connect();try{return (await c.query(q)).rows;}finally{await c.end();}
}
try{
 run(process.execPath,['scripts/agent6-final-migration-package.mjs','--stage='+stage],{cwd:root});
 const m=JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8'));
 const originals=m.registered.map(x=>x.filename);
 const names=[...originals,...m.forward.map(x=>x.proposedFilename)];
 const runtime=join(stage,'runtime'),src=join(runtime,'src');
 mkdirSync(src,{recursive:true});mkdirSync(join(runtime,'sql'));
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const name of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',name),join(src,name));
 for(const name of names)copyFileSync(join(stage,'sql',name),join(runtime,'sql',name));
 const sourceManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const pattern=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((sourceManifest.match(pattern)||[]).length,1);
 const writeManifest=files=>writeFileSync(join(src,'migration-manifest.ts'),
   sourceManifest.replace(pattern,'export const MIGRATION_FILES='+JSON.stringify(files,null,1)+' as const;'));
 writeManifest(names);
 run('docker',['run','--rm','-d','--name',container,'--label','ozzyl.qa='+label,
 '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB=agent6qa',
 '-p','127.0.0.1:'+port+':5432','postgres:18-alpine']);
 started=true;
 let ready=false;
 for(let i=0;i<100;i++){
  const r=spawnSync('docker',['exec',container,'pg_isready','-U','postgres','-d','agent6qa'],{timeout:2000});
  if(r.status===0){ready=true;break;}await new Promise(ok=>setTimeout(ok,150));
 }
 assert.ok(ready,'disposable PG18 not ready');
 for(let i=0;i<100;i++){
  try{const v=await dbQuery("SELECT current_setting('server_version_num')::int AS v");
   assert.equal(Math.floor(v[0].v/10000),18);break;
  }catch(e){if(i===99)throw e;await new Promise(ok=>setTimeout(ok,150))}
 }
 await dbQuery('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 if(mode==='clean'){
  const first=qaMigrate(runtime);
  assert.deepEqual([first.ledgerEntries,first.applied],[221,221]);
  const replay=qaMigrate(runtime);
  assert.deepEqual([replay.applied,replay.skipped],[0,221]);
  const guard=await dbQuery("SELECT pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure) AS body");
  assert.match(guard[0].body,/G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/);
  run('docker',['restart',container]);
  const afterRestart=qaMigrate(runtime);
  assert.deepEqual([afterRestart.applied,afterRestart.skipped],[0,221]);
  // Real fail-closed migration history checks on this disposable database only.
  await dbQuery("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE filename='001_init.sql'");
  const tamper=qaMigrate(runtime,false);
  assert.match(tamper,/MIGRATION_CHECKSUM_MISMATCH/);
  await dbQuery("UPDATE schema_migrations SET checksum='"+m.registered[0].sha256+"' WHERE filename='001_init.sql'");
  await dbQuery("INSERT INTO schema_migrations(filename,checksum) VALUES('087_alternate_electronics.sql',repeat('a',64))");
  const collision=qaMigrate(runtime,false);
  assert.match(collision,/MIGRATION_NAMESPACE_CONFLICT/);
  await dbQuery("DELETE FROM schema_migrations WHERE filename='087_alternate_electronics.sql'");
  assert.equal((await dbQuery('SELECT count(*)::int n FROM schema_migrations'))[0].n,221);
  // Independent PostgreSQL18 local custom-format archive and restore.
  run('docker',['exec',container,'pg_dump','-U','postgres','-Fc','-f','/tmp/agent6.pgc','agent6qa']);
  run('docker',['exec',container,'createdb','-U','postgres','agent6restore']);
  run('docker',['exec',container,'pg_restore','-U','postgres','--no-owner','-d','agent6restore','/tmp/agent6.pgc']);
  assert.equal((await dbQuery('SELECT count(*)::int n FROM schema_migrations','agent6restore'))[0].n,221);
  const restoredGuard=await dbQuery("SELECT pg_get_functiondef('public.g16_tracked_refund_allocation_complete_guard()'::regprocedure) AS body",'agent6restore');
  assert.match(restoredGuard[0].body,/G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/);
  console.log('AGENT6_CANONICAL_CLEAN_221_REPLAY_PASS '+JSON.stringify({first,replay,afterRestart,strongGuard:true,
    checksumTamperDenied:true,namespaceCollisionDenied:true,disposableBackupRestoreLedger:221}));
 }else{
  const prefix=mode==='upgrade72'?72:mode==='early080'?61:87;
  writeManifest(originals.slice(0,prefix));
  const baseline=qaMigrate(runtime);
  assert.equal(baseline.ledgerEntries,prefix);
  if(mode==='early080'){
   const v=originals.indexOf('080_product_manufacturer_barcode_aliases.sql');
   assert.equal(v,65);
   const sql080=readFileSync(join(stage,'sql',originals[v]),'utf8');
   await dbQuery(sql080);
   const sha080=m.registered[v].sha256;
   await dbQuery("INSERT INTO public.schema_migrations(filename,checksum) VALUES ('080_product_manufacturer_barcode_aliases.sql','"+sha080+"')");
   const n=await dbQuery('SELECT COUNT(*)::int n FROM schema_migrations');
   assert.equal(n[0].n,62);
  }
  writeManifest(names);
  if(mode==='rollback'){
   const last=join(runtime,'sql',names.at(-1)),saved=readFileSync(last);
   writeFileSync(last,Buffer.concat([saved,Buffer.from('\nSELECT 1/0;\n')]));
   const error=qaMigrate(runtime,false);
   const n=await dbQuery('SELECT COUNT(*)::int n FROM schema_migrations');
   assert.equal(n[0].n,87,'rollback failure: non-atomic SQL');
   writeFileSync(last,saved);
   console.log('AGENT6_FORCED_ROLLBACK_RETAINED_87_PASS '+error.slice(-300));
  }
  const upgrade=qaMigrate(runtime);
  assert.equal(upgrade.ledgerEntries,221);
  assert.equal(upgrade.applied,221-prefix-(mode==='early080'?1:0));
  const replay=qaMigrate(runtime);
  assert.equal(replay.applied,0);
  console.log('AGENT6_CANONICAL_UPGRADE_REPLAY_PASS '+JSON.stringify({mode,baseline,upgrade,replay}));
 }
}finally{
 if(started){
  const own=spawnSync('docker',['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container],{encoding:'utf8',timeout:5000});
  if(own.status===0&&own.stdout.trim()===label)
   spawnSync('docker',['stop','--time','1',container],{encoding:'utf8',timeout:20000});
 }
 rmSync(stage,{recursive:true,force:true});
 console.log('AGENT6_CANONICAL_DISPOSABLE_DESTROYED');
}
