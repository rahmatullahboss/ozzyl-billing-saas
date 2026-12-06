/**
 * OPS01 source-pinned Settings retry/readback hardening; no new SQL or financial posting. G07/G08 OFF.
 * This image rollout performs no migrations; no Postgres/container/network/env changes. Dry-run by default.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {existsSync,readFileSync,writeFileSync,lstatSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const mode=process.argv[2]||'--dry-run';
const oldImage='ozzyl-billing:gl05ac-tracked-origin-2ddc8481-20261206';
const nextImage='ozzyl-billing:ops01-settings-retry-e6695827-20261206';
const sha='e66958273017a44c67956608066db8377b713325';
const override='/data/pos/ozzyl-ops01-settings-retry-e6695827-release.yml';
const canonicalOverride=root+'/ops/releases/ops01-settings-retry-e6695827.image.yml';
const envFile='/data/pos/ozzyl-billing-production/.env.production';

if(hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
  throw Error('LOCAL_PRODUCTION_HOST_ONLY');
if(!['--dry-run','--deploy'].includes(mode))throw Error('INVALID_RELEASE_MODE');
if(mode==='--deploy'&&process.env.OZZYL_OPS01_SETTINGS_RETRY_DEPLOY!=='YES')
  throw Error('EXPLICIT_OPERATOR_RELEASE_FLAG_REQUIRED');

let dockerEnv={...process.env};
function docker(args,timeout=35000){
  const r=spawnSync('docker',args,{cwd:root,env:dockerEnv,
    encoding:'utf8',timeout,maxBuffer:4*1024*1024});
  if(r.error||r.status!==0)throw Error('DOCKER_'+args[0].toUpperCase()+'_FAILED_'+String(r.status??r.error?.code));
  return r.stdout.trim();
}
function inspect(name){return JSON.parse(docker(['inspect',name]))[0];}
function assertSafe(condition,message){if(!condition)throw Error(message);}
function readLedger(){
  const lines=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-F','\t',
    '-U','ozzyl_owner','-d','ozzyl_billing','-c',
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename'],12000);
  const records=new Map();
  for(const line of lines.split('\n')){
    if(!line)continue;
    const pair=line.split('\t');
    assertSafe(pair.length===2,'INVALID_MIGRATION_LEDGER_ROW');
    records.set(pair[0],pair[1]);
  }
  const target=MIGRATION_FILES;
  assertSafe(MIGRATION_FILES.length===262&&records.size===target.length,'EXPECTED_GL276_MIGRATION_BOUNDARY');
  for(const file of target){
    const actual=records.get(file);
    const expected=createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
    assertSafe(actual===expected,'IMMUTABLE_MIGRATION_LEDGER_DRIFT');
  }
  for(const file of records.keys())
    assertSafe(target.includes(file),'UNKNOWN_PRODUCTION_MIGRATION');
}
async function readiness(){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),2800);
  try{
    const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:controller.signal});
    return r.status===200&&(await r.json()).ok===true;
  }catch{return false;}finally{clearTimeout(timer);}
}
async function gate(){
  const app=inspect('ozzyl-billing-app-1');
  const postgres=inspect('ozzyl-billing-postgres-1');
  const alreadyLive=app.Config.Image===nextImage;
  assertSafe(alreadyLive||app.Config.Image===oldImage,'PRODUCTION_APP_IMAGE_CHANGED');
  assertSafe(app.State.Health?.Status==='healthy','PRODUCTION_APP_NOT_HEALTHY');
  assertSafe(postgres.State.Health?.Status==='healthy','PRODUCTION_POSTGRES_NOT_HEALTHY');
  assertSafe(app.Config.Labels?.['com.docker.compose.project']==='ozzyl-billing',
    'PRODUCTION_COMPOSE_PROJECT_MISMATCH');
  assertSafe(JSON.parse(docker(['image','inspect',nextImage]))[0].Config.Labels?.['org.opencontainers.image.revision']===sha,
    'TARGET_IMAGE_SHA_MISMATCH');
  const previousImage=JSON.parse(docker(['image','inspect',oldImage]))[0];
  const liveImage=JSON.parse(docker(['image','inspect',app.Config.Image]))[0];
  assertSafe(previousImage.Id&&liveImage.Id===app.Image,
    'OLD_ROLLBACK_IMAGE_NOT_AVAILABLE_OR_RUNNING_IMAGE_CHANGED');

  const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
  assertSafe(files.length>=30&&files.every(file=>file.startsWith('/data/pos/')||
    file.startsWith('/opt/ozzyl-pos/releases/')),'UNEXPECTED_COMPOSE_FILE_PROVENANCE');
  if(!existsSync(override))writeFileSync(override,readFileSync(canonicalOverride),{flag:'wx',mode:0o644});
  assertSafe(files.every(existsSync)&&existsSync(envFile)&&lstatSync(override).isFile()&&!lstatSync(override).isSymbolicLink(),
    'MISSING_PROTECTED_COMPOSE_SOURCE');

  assertSafe(readFileSync(override).equals(readFileSync(canonicalOverride)),
    'DEPLOYMENT_OVERRIDE_NOT_CANONICAL');
  // Existing verified environment values are reused; no secret value is
  // rendered in logs, CLI arguments, or the app image.
  const env=Object.fromEntries((app.Config.Env??[]).map(entry=>{
    const sep=entry.indexOf('=');return [entry.slice(0,sep),entry.slice(sep+1)];
  }));
  assertSafe(!Object.hasOwn(env,'DATABASE_OWNER_URL')&&!!env.COMMERCE_CAPABILITY_DATABASE_URL,'RESTRICTED_WRITER_OR_OWNER_CREDENTIAL_UNSAFE');
  // The first image rollout must not turn on globally mounted feature routes.
  assertSafe(env.ENABLE_G07_CYCLE_COUNT!=='true'&&
    env.ENABLE_G08_PRODUCT_VARIANTS!=='true'&&!env.OZZYL_G07_PILOT_SHOPS&&!env.OZZYL_G08_PILOT_SHOPS,
    'GLOBAL_G07_G08_PRODUCTION_FEATURE_MUST_REMAIN_OFF');
  for(const [name,value] of Object.entries(env)){
    dockerEnv[name]=value;
    dockerEnv['BILLING_'+name]=value;
  }
  dockerEnv.BILLING_PUBLIC_ORIGIN=env.APP_ORIGIN;
  const oldArgs=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
  const updatedArgs=files.includes(override)?oldArgs:[...oldArgs,'-f',override];
  const previous=JSON.parse(docker([...oldArgs,'--profile','setup','config','--format','json']));
  const candidate=JSON.parse(docker([...updatedArgs,'--profile','setup','config','--format','json']));
  assertSafe(previous.name==='ozzyl-billing'&&previous.services.app.image===app.Config.Image,
    'EXISTING_COMPOSE_CONFIG_MISMATCH');
  const expected=structuredClone(previous);
  expected.services.app.image=nextImage;
  assertSafe(isDeepStrictEqual(candidate,expected),'NEW_COMPOSE_CHANGES_OTHER_FIELDS');
  assertSafe(Object.entries(previous.services.app.environment||{})
    .every(([k,v])=>String(env[k]??'')===String(v??'')),
    'LIVE_ENV_DIFFERS_FROM_ORIGINAL_COMPOSE');
  readLedger();
  const backup=spawnSync(process.execPath,
    ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
    {cwd:root,encoding:'utf8',timeout:12000,maxBuffer:1024*1024});
  assertSafe(backup.status===0,'FRESH_ENCRYPTED_DB_MEDIA_RECOVERY_REQUIRED');
  assertSafe(await readiness(),'CURRENT_READINESS_FAILED');
  return {oldArgs,updatedArgs,postgresId:postgres.Id,fileCount:files.length,alreadyLive,appId:app.Id,appImageId:app.Image,env};
}

const info=await gate();
if(mode==='--dry-run'){
  console.log(JSON.stringify({status:'OPS01_SETTINGS_RETRY_IMAGE_DRY_RUN_PASS',
    targetSourceSha:sha,previousImage:oldImage,newImage:nextImage,
    ledger:262,composeBaseOverlays:info.fileCount,unchangedExceptAppImage:true,
    backupVerified:true,appAndPostgresHealthy:true,alreadyLive:info.alreadyLive,
    productionChanged:false}));
}else if(info.alreadyLive){
  console.log(JSON.stringify({status:'OPS01_SETTINGS_RETRY_IMAGE_ALREADY_LIVE_PASS',
    sourceSha:sha,newImage:nextImage,ledger:262,appAndPostgresHealthy:true,
    otherComposeFieldsUnchanged:true,productionChanged:false}));
}else{
  let rolloutAttempted=false;
  let rolledBackHealthy=false;
  let failureRuntime=null;
  try{
    assertSafe(inspect('ozzyl-billing-app-1').Id===info.appId&&inspect('ozzyl-billing-postgres-1').Id===info.postgresId,'CONCURRENT_RUNTIME_CHANGED');
    rolloutAttempted=true;
    docker([...info.updatedArgs,'up','-d','--no-deps','--no-build','app'],100000);
    let ready=false;
    for(let i=0;i<50;i++){
      const running=inspect('ozzyl-billing-app-1');
      if(running.Config.Image===nextImage&&running.State.Health?.Status==='healthy'&&
        await readiness()){ready=true;break;}
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    assertSafe(ready,'NEW_APP_READINESS_FAILED');
    assertSafe(inspect('ozzyl-billing-postgres-1').Id===info.postgresId,
      'POSTGRES_CONTAINER_RESTARTED');
    const deployed=inspect('ozzyl-billing-app-1');
    assertSafe(isDeepStrictEqual(Object.fromEntries((deployed.Config.Env??[]).map(e=>{const i=e.indexOf('=');return [e.slice(0,i),e.slice(i+1)];})),info.env),'LIVE_ENV_CHANGED');
    readLedger();
    const fakeShop=randomUUID();
    const origin='http://127.0.0.1:18788/api/shops/'+fakeShop;
    const anonymous=await fetch(origin+'/inventory/pilot-modules');
    assertSafe(anonymous.status===401,'OWNER_ONLY_PILOT_READBACK_NOT_DENIED');
    const settings=await fetch(origin+'/inventory/pilot-modules/settings');
    assertSafe(settings.status===401,'OWNER_SETTINGS_ANONYMOUS_ACCESS');
    const noG07=await fetch(origin+'/stock-counts');
    const noG08=await fetch(origin+'/variant-groups');
    assertSafe(noG07.status===404&&noG08.status===404,
      'GLOBAL_G07_G08_ROUTES_EXPOSED');
    const publicSmoke=spawnSync(process.execPath,
      ['scripts/v11-02-live-storefront-public-readonly.mjs'],
      {cwd:root,env:dockerEnv,encoding:'utf8',timeout:18000});
    assertSafe(publicSmoke.status===0,'STOREFRONT_PUBLIC_PARITY_FAILED');
    console.log(JSON.stringify({status:'OPS01_SETTINGS_RETRY_IMAGE_RELEASE_PASS',
      sourceSha:sha,previousImage:oldImage,newImage:nextImage,
      appHealthy:true,ledger:262,postgresUnchanged:true,
      otherComposeFieldsUnchanged:true,storefrontParity:true,ownerAnonymousDenied401:true,g07G08GlobalRoutesDisabled404:true}));
  }catch(error){
    if(rolloutAttempted){
      try{
        const candidate=inspect('ozzyl-billing-app-1');
        const logs=spawnSync('docker',['logs','--tail','60','ozzyl-billing-app-1'],
          {cwd:root,encoding:'utf8',timeout:3000,maxBuffer:512*1024});
        const combined=String(logs.stdout??'')+'\n'+String(logs.stderr??'');
        failureRuntime={
          candidateImage: candidate.Config.Image===nextImage,
          state: candidate.State.Status,
          health: candidate.State.Health?.Status??null,
          exitCode: candidate.State.ExitCode,
          latestHealthExitCode:candidate.State.Health?.Log?.at(-1)?.ExitCode??null,
          errorSignals:{
            moduleLoad:/ERR_MODULE_NOT_FOUND|Cannot find module/.test(combined),
            syntax:/SyntaxError/.test(combined),
            bind:/EADDRINUSE/.test(combined),
            dbConnection:/ECONNREFUSED|ENOTFOUND|ETIMEDOUT/.test(combined),
            runtimeException:/uncaughtException|UnhandledPromiseRejection|Error:/.test(combined)
          }
        };
      }catch{/* Never dump raw logs, credentials or tenant data. */}
      try{
        docker([...info.oldArgs,'up','-d','--no-deps','--no-build','app'],100000);
        for(let i=0;i<45;i++){
          const running=inspect('ozzyl-billing-app-1');
          if(running.Config.Image===oldImage&&running.State.Health?.Status==='healthy'&&
            await readiness()){rolledBackHealthy=true;break;}
          await new Promise(resolve=>setTimeout(resolve,1000));
        }
      }catch{/** log only safe rollout outcome; never expose env */}
    }
    console.error(JSON.stringify({status:'OPS01_SETTINGS_RETRY_IMAGE_RELEASE_HOLD',
      reason:String(error?.message??error).slice(0,130),
      rolledBackHealthy,failureRuntime,migrationReceiptsRemain262:true}));
    process.exitCode=1;
  }
}
