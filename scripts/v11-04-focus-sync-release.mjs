/**
 * Reviewed V11-04 sync release. Uses canonical migrator and existing multi-overlay
 * Compose stack, not a fresh Postgres service. No secrets printed or persisted.
 * Dry-run by default; deploy only on pcare with explicit current owner request.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {loadEnvFile} from 'node:process';
import {existsSync,readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const image='ozzyl-billing:v11-04-sync-3acf382-20261204';
const sha='3acf3823dbd233723ca0f3cf8d0f66d4f397ae56';
const change='251_shop_business_focus.sql';
const override=root+'/ops/releases/v11-04-focus-sync-3acf382.image.yml';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const mode=process.argv[2]||'--dry-run';
assert.equal(hostname(),'pcare','Local host only');
assert.ok(mode==='--dry-run'||mode==='--deploy','Unsupported mode');
assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,'Never deploy in hosted CI');
if(mode==='--deploy'){
  assert.equal(process.env.OZZYL_V11_FOCUS_SYNC_DEPLOY,'YES','Explicit release approval missing');
  // Reuse the protected Compose environment for the dedicated, ephemeral
  // `migrate` service. It is deliberately NOT added to the running app.
  loadEnvFile(envFile);
  assert.ok(process.env.BILLING_DB_OWNER_PASSWORD&&process.env.BILLING_DB_APP_PASSWORD,
    'PROTECTED_COMPOSE_MIGRATOR_CONFIG_REQUIRED');
}

let environment=process.env;
function docker(args,timeout=45000){
  const r=spawnSync('docker',args,{cwd:root,env:environment,encoding:'utf8',timeout,maxBuffer:6*1024*1024});
  if(r.status!==0||r.error){
    const stderr=(r.stderr||'').toLowerCase(),stdout=(r.stdout||'').toLowerCase();
    const combined=stderr+' '+stdout;
    const category=[
      ['ENTRYPOINT',/entrypoint|exec format|executable file/],
      ['UNKNOWN_COMMAND',/unknown command|unknown flag|unknown shorthand/],
      ['DATABASE_CONNECTION',/econnrefused|connection refused|timeout|could not connect/],
      ['MISSING_CREDENTIAL',/missing.*(password|database|env)|password authentication failed/],
      ['MIGRATION_SQL',/migration_|syntax error|permission denied for (relation|schema)|insufficientprivilege/],
      ['COMPOSE_CONFIG',/config|volume|mount|no such service|invalid compose/],
      ['DOCKER_DAEMON',/daemon|network not found|container not found/]
    ].find(([,pattern])=>pattern.test(combined))?.[0]||'UNCLASSIFIED';
    throw Error('Docker '+args[0]+' failed '+String(r.error?.code??r.status)+' category='+category);
  }
  return r.stdout.trim();
}
function container(name){return JSON.parse(docker(['inspect',name]))[0];}
function ledger(){
  const output=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-F','\t',
    '-U','ozzyl_owner','-d','ozzyl_billing','-c',
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename'],12000);
  return new Map(output.split('\n').filter(Boolean).map(row=>{
    const pair=row.split('\t');
    assert.equal(pair.length,2,'Malformed ledger row');
    return pair;
  }));
}
function compareLedger(current,requireLatest){
  assert.equal(MIGRATION_FILES.length,237,'Unexpected canonical migration count');
  assert.equal(MIGRATION_FILES.at(-1),change);
  assert.ok(current.size===236||current.size===237,'Unexpected installed migration count');
  for(const file of MIGRATION_FILES){
    const body=readFileSync(root+'/sql/'+file);
    const expected=createHash('sha256').update(body).digest('hex');
    const recorded=current.get(file);
    if(recorded!==undefined)assert.equal(recorded,expected,'Migration checksum drift: '+file);
    else assert.ok(!requireLatest&&file===change,'Missing unexpected migration: '+file);
  }
  if(requireLatest)assert.equal(current.size,237,'Migration 251 not installed');
  for(const file of current.keys())assert.ok(MIGRATION_FILES.includes(file),'Unknown migration record');
}
const before=container('ozzyl-billing-app-1');
const postgres=container('ozzyl-billing-postgres-1');
assert.equal(before.State.Health?.Status,'healthy','Live app must start healthy');
assert.equal(postgres.State.Health?.Status,'healthy','Live Postgres must start healthy');
assert.equal(before.Config.Labels?.['com.docker.compose.project'],'ozzyl-billing');
const previous=before.Config.Image;
assert.ok(JSON.parse(docker(['image','inspect',previous]))[0].Id===before.Image,'Rollback image unavailable');
assert.equal(JSON.parse(docker(['image','inspect',image]))[0].Config.Labels?.['org.opencontainers.image.revision'],sha);
const paths=(before.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(paths.length>=8&&paths.every(p=>p.startsWith('/data/pos/')||p.startsWith('/opt/ozzyl-pos/releases/')));
assert.ok(paths.every(existsSync)&&existsSync(envFile)&&existsSync(override));
const envVariables=Object.fromEntries(before.Config.Env.map(item=>{
  const index=item.indexOf('=');return [item.slice(0,index),item.slice(index+1)];
}));
environment={...process.env};
for(const [k,v] of Object.entries(envVariables)){
  environment[k]=v;environment['BILLING_'+k]=v;
}
environment.BILLING_PUBLIC_ORIGIN=envVariables.APP_ORIGIN;
// Long-running App must never carry the PostgreSQL owner credential.
assert.ok(!Object.hasOwn(envVariables,'DATABASE_OWNER_URL'),'Owner credential leaked to HTTP App');
const appDb=new URL(envVariables.DATABASE_URL);
assert.ok(appDb.username==='ozzyl_app'&&appDb.hostname==='postgres'&&
  appDb.pathname==='/ozzyl_billing','Unexpected active application database identity');
const original=['compose','--env-file',envFile,...paths.flatMap(f=>['-f',f])];
const updated=[...original,'-f',override];
const oldConfig=JSON.parse(docker([...original,'--profile','setup','config','--format','json']));
const nextConfig=JSON.parse(docker([...updated,'--profile','setup','config','--format','json']));
assert.equal(oldConfig.name,'ozzyl-billing');
assert.equal(oldConfig.services.app.image,previous);
assert.ok(oldConfig.services.migrate?.environment?.DATABASE_OWNER_URL,
  'Canonical dedicated migrator is missing');
const migrateDb=new URL(oldConfig.services.migrate.environment.DATABASE_OWNER_URL);
assert.ok(migrateDb.protocol==='postgres:'&&migrateDb.hostname===appDb.hostname&&
  migrateDb.port===appDb.port&&migrateDb.pathname===appDb.pathname&&
  migrateDb.username==='ozzyl_owner','Canonical migrator must target identical production DB');
assert.ok(oldConfig.services.migrate.environment.DATABASE_APP_PASSWORD,
  'Migrator password missing');
assert.ok(JSON.stringify(oldConfig.services.migrate.command).includes('migrate.js'),
  'Unexpected migrator entrypoint');
const patched=structuredClone(oldConfig);
patched.services.app.image=image;
patched.services.migrate.image=image;
assert.deepEqual(nextConfig,patched,'Deployment would change a non-image Compose setting');
assert.deepEqual(
  Object.entries(oldConfig.services.app.environment||{}).filter(([k,v])=>String(envVariables[k]??'')!==String(v??'')),
  [],'Deployed env differs from rendered Compose env');
const expected=ledger();
compareLedger(expected,false);
if(mode==='--deploy'){
  const backup=spawnSync(process.execPath,
    ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
    {cwd:root,encoding:'utf8',timeout:12000,maxBuffer:1024*1024});
  assert.equal(backup.status,0,'FRESH_VERIFIED_DB_MEDIA_BACKUP_REQUIRED');
}
async function healthy(){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),2500);
  try{const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:controller.signal});return r.status===200&&(await r.json()).ok===true;}
  catch{return false;}finally{clearTimeout(timer);}
}
assert.ok(await healthy(),'Original readiness failed');
if(mode==='--dry-run'){
  console.log(JSON.stringify({status:'V11_FOCUS_SYNC_DRY_RUN_PASS',sourceSha:sha,
    previousImage:previous,nextImage:image,installedMigrations:expected.size,
    pending:expected.size===236?[change]:[],composeOverlays:paths.length,
    otherComposeFieldsUnchanged:true,postgresHealthy:true,changedProduction:false}));
}else{
  let deployed=false,rollbackHealthy=false;
  try{
    // Apply exactly one reviewed, additive schema migration through the normal
    // owner-only migrator. Never edit schema_migrations or run DDL as ozzyl_app.
    // Existing profile-scoped migration service already contains the protected
    // owner-only credential from canonical Compose; App never receives it.
    const migrator=docker([...updated,'--profile','setup','run','-T','--rm','--no-deps','migrate'],98000);
    assert.ok(migrator.includes('"status":"MIGRATION_PASS"'),'Canonical migrator did not confirm completion');
    compareLedger(ledger(),true);
    // Only app is replaced. Previously running image remains for rollback.
    deployed=true;
    docker([...updated,'up','-d','--no-deps','--no-build','app'],95000);
    let ok=false;
    for(let i=0;i<50;i++){
      const running=container('ozzyl-billing-app-1');
      if(running.Config.Image===image&&running.State.Health?.Status==='healthy'&&await healthy()){
        ok=true;break;
      }
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    assert.ok(ok,'New app not ready');
    assert.equal(container('ozzyl-billing-postgres-1').Id,postgres.Id,'PostgreSQL container unexpectedly restarted');
    const route=await fetch('http://127.0.0.1:18788/api/shops/'+randomUUID()+'/onboarding/business-focus');
    assert.equal(route.status,401,'Unauthenticated owner endpoint did not deny access');
    compareLedger(ledger(),true);
    console.log(JSON.stringify({status:'V11_FOCUS_SYNC_RELEASE_PASS',sourceSha:sha,
      previousImage:previous,nextImage:image,installedMigrations:237,
      appHealthy:true,unauthenticatedEndpoint:401,postgresContainerUnchanged:true,
      otherComposeFieldsUnchanged:true,changedProduction:true}));
  }catch(error){
    if(deployed)try{
      docker([...original,'up','-d','--no-deps','--no-build','app'],95000);
      for(let i=0;i<40;i++){
        if(container('ozzyl-billing-app-1').Config.Image===previous&&
          container('ozzyl-billing-app-1').State.Health?.Status==='healthy'&&await healthy()){
          rollbackHealthy=true;break;
        }
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
    }catch{/** preserve evidence and explicit rollback failure */}
    console.error(JSON.stringify({status:'V11_FOCUS_SYNC_HOLD',reason:String(error?.message??error).slice(0,300),
      rollbackHealthy,additiveMigrationMayRemainInstalled:true}));
    process.exitCode=1;
  }
}
