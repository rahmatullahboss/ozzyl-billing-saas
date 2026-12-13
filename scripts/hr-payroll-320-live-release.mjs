/** Owner-authorized nonposting monthly payroll register release. Never print connection strings or secrets. */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,statSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir,hostname} from 'node:os';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const phase=process.argv[2],apply=phase==='apply';
const parent='73f58054a1fce4e549798e4b578012f5cd302ca8';
const oldImage='ozzyl-billing:hr-entitlement-319-20261213';
const newImage='ozzyl-billing:hr-payroll-320-20261213';
const migration='320_hr_payroll_register.sql';
const prod='/data/pos/ozzyl-billing-production';
const secret=prod+'/.env.hr-payroll-320';
const overlay=prod+'/compose.hr-payroll-320.yml';
const rollback=prod+'/compose.hr-payroll-320-rollback.yml';
const login='ozzyl_hr_payroll_login',group='ozzyl_hr_payroll_writer';
const key='HR_PAYROLL_DATABASE_URL';
let step='preflight',schemaApplied=false,appAttempted=false;
let scratch,rollbackHealthy=false,base,env,app,pg;
function run(program,args,timeout=60000,input){
 const r=spawnSync(program,args,{cwd:root,env:env??process.env,encoding:'utf8',input,stdio:['pipe','pipe','pipe'],timeout,maxBuffer:24e6});
 if(r.status!==0||r.error)throw Error('GUARDED_COMMAND_FAILED_'+step);
 return r.stdout.trim();
}
const docker=(args,timeout,input)=>run('docker',args,timeout,input);
const git=(args)=>run('git',args,15000);
const inspect=n=>JSON.parse(docker(['inspect',n],20000))[0];
const image=n=>JSON.parse(docker(['image','inspect',n],20000))[0];
const sql=q=>docker(['exec','-i','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing'],30000,q);
const hash=p=>createHash('sha256').update(readFileSync(root+'/'+p)).digest('hex');
const envMap=items=>Object.fromEntries(items.map(x=>{const i=x.indexOf('=');assert.ok(i>0);return[x.slice(0,i),x.slice(i+1)];}));
const persist=(p,c)=>{assert.ok(!existsSync(p),'RELEASE_FILE_ALREADY_EXISTS');writeFileSync(p,c,{flag:'wx',mode:0o600});assert.equal(statSync(p).mode&0o777,0o600);};
function verifyLedger(n){
 const rows=sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename;').split('\n').map(l=>l.split('|'));
 assert.equal(rows.length,n,'LEDGER_COUNT');
 assert.deepEqual(rows.map(r=>r[0]),MIGRATION_FILES.slice(0,n),'LEDGER_PREFIX');
 for(const [f,h] of rows)assert.equal(h,hash('sql/'+f),'LEDGER_HASH_'+f);
}
const get=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(6500)});
async function ready(name,max=40){
 for(let i=0;i<max;i++){try{const a=inspect('ozzyl-billing-app-1');if(a.Config.Image===name&&a.State.Health?.Status==='healthy'){const r=await get('/api/ready');if(r.status===200&&(await r.json()).ok===true)return true;}}catch{}
 if(i+1<max)await new Promise(r=>setTimeout(r,1000));}
 return false;
}
function overlayText(path){return 'services:\n  app:\n    image: '+newImage+'\n    env_file:\n      - '+path+'\n  migrate:\n    image: '+newImage+'\n';}
function parse(extra=[]){return JSON.parse(docker([...base,...extra.flatMap(x=>['-f',x]),'--profile','setup','config','--format','json'],65000));}
function verifyCompose(path,value){
 const current=parse(),next=parse([path]),expected=structuredClone(current);
 expected.services.app.image=newImage;expected.services.migrate.image=newImage;
 expected.services.app.environment={...expected.services.app.environment,[key]:value};
 // Compose config may retain the env_file path in its canonical output.
 if(next.services.app.env_file){
  const entries=next.services.app.env_file;
  const prior=expected.services.app.env_file??[];
  const secretPath=path===overlay?secret:scratch+'/writer.env';
  assert.ok(entries.some(e=>(typeof e==='string'?e:e.path)===secretPath),'SECRET_ENV_FILE_NOT_MAPPED');
  assert.deepEqual(entries.filter(e=>(typeof e==='string'?e:e.path)!==secretPath),prior,'UNRELATED_ENV_FILE_CHANGE');
  expected.services.app.env_file=entries;
 }
 assert.ok(isDeepStrictEqual(next,expected),'UNRELATED_COMPOSE_DIFF');
 assert.equal(next.services.app.environment[key],value,'WRITER_ENV_NOT_MAPPED');
}
const writerProbe=`const pg=require('pg');(async()=>{const c=new pg.Client({connectionString:process.env.HR_PAYROLL_DATABASE_URL,connectionTimeoutMillis:3000});try{await c.connect();await c.query('BEGIN READ ONLY');const q=await c.query("SELECT session_user='ozzyl_hr_payroll_login' AND current_user=session_user AND pg_has_role(session_user,'ozzyl_hr_payroll_writer','USAGE') AND has_column_privilege(session_user,'public.hr_payroll_revisions','revision','INSERT') AND NOT has_any_column_privilege('ozzyl_app','public.hr_payroll_revisions','INSERT') AND NOT has_any_column_privilege('ozzyl_hr_leave_decision_writer','public.hr_payroll_revisions','INSERT') AND NOT has_any_column_privilege(session_user,'public.hr_payroll_revisions','UPDATE') AND NOT has_table_privilege(session_user,'public.hr_payroll_revisions','DELETE') AND NOT has_any_column_privilege('ozzyl_hr_roster_writer','public.hr_payroll_revisions','INSERT') AND NOT has_any_column_privilege('ozzyl_hr_entitlement_writer','public.hr_payroll_revisions','INSERT') AND NOT has_any_column_privilege(session_user,'public.hr_leave_entitlement_revisions','INSERT') AND NOT has_any_column_privilege(session_user,'public.hr_roster_revisions','INSERT') AND NOT has_any_column_privilege(session_user,'public.hr_leave_requests','UPDATE') AND NOT has_any_column_privilege(session_user,'public.hr_employees','UPDATE') AND NOT has_column_privilege(session_user,'public.hr_employees','base_salary_minor','SELECT') AND NOT has_column_privilege(session_user,'public.users','password_hash','SELECT') AND NOT EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname<>session_user AND r.rolname<>'ozzyl_hr_payroll_writer' AND pg_has_role(session_user,r.oid,'MEMBER')) AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname=session_user AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication) AS ok");if(q.rows[0]?.ok!==true)throw Error('WRITER_ACL');await c.query('ROLLBACK');console.log('HR_PAYROLL_WRITER_READONLY_PASS');}finally{await c.end();}})().catch(()=>{process.exitCode=1;});`;
try{
 assert.ok(['preflight','apply'].includes(phase)&&process.argv.length===3);
 assert.equal(hostname(),'pcare');
 assert.notEqual(process.env.NODE_ENV,'test');
 if(apply)assert.equal(process.env.HR320_OPERATOR_RELEASE,'YES');
 step='preflight_source';
 const source=git(['rev-parse','HEAD']);
 assert.equal(git(['status','--porcelain']),'','DIRTY_SOURCE');
 if(apply)assert.equal(source,git(['rev-parse','origin/main']),'MAIN_REQUIRED');
 else assert.equal(git(['merge-base','HEAD','origin/main']),git(['rev-parse','origin/main']),'STALE_MAIN');
 const changed=git(['diff','--name-only',parent,source]).split('\n').filter(Boolean);
 const runtime=changed.filter(x=>/^(src\/|web\/|sql\/|shared\/|package|vite\.config|tsconfig|public\/|android\/)/.test(x));
 assert.deepEqual(runtime.sort(),["sql/320_hr_payroll_register.sql","src/app.ts","src/hr/entitlement-writer.ts","src/hr/leave-decision-writer.ts","src/hr/payroll-repository.ts","src/hr/payroll-routes.ts","src/hr/payroll-schema.ts","src/hr/payroll-writer.ts","src/hr/roster-writer.ts","src/migration-manifest.ts","src/pharmacy/dgda-reference-review.mjs","web/AccountSettings.tsx","web/HrEmployeePanel.tsx","web/HrPayrollRegister.tsx"].sort(),'UNRELATED_RUNTIME_CHANGE');
 assert.equal(MIGRATION_FILES.length,306);assert.equal(MIGRATION_FILES.at(-1),migration);
 step='preflight_container';
 app=inspect('ozzyl-billing-app-1');pg=inspect('ozzyl-billing-postgres-1');
 assert.equal(app.Config.Image,oldImage);assert.equal(app.Config.Labels['org.opencontainers.image.revision'],parent);
 assert.equal(app.State.Health?.Status,'healthy');assert.equal(pg.State.Health?.Status,'healthy');
 assert.equal(app.Config.Labels['com.docker.compose.project'],'ozzyl-billing');
 assert.equal(pg.Config.Labels['com.docker.compose.project'],'ozzyl-billing');
 step='preflight_image';
 const old=image(oldImage),next=image(newImage);
 for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])assert.ok(isDeepStrictEqual(old.Config[k],next.Config[k]),'IMAGE_INHERITANCE_'+k);
 assert.equal(next.Config.Labels['org.opencontainers.image.revision'],source);
 for(const [k,v]of Object.entries(old.Config.Labels??{}))if(k.startsWith('org.ozzyl.'))assert.equal(next.Config.Labels[k],v,'IMAGE_LABEL_'+k);
 step='preflight_artifact';
 for(const f of ['dist/server/server.js','dist/server/migrate.js','dist/web/index.html','dist/sql/'+migration]){
  const digest=docker(['run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/'+f],45000).split(/\s+/)[0];
  assert.equal(digest,hash(f.startsWith('dist/sql/')?f.slice(5):f),'IMAGE_HASH_'+f);
 }
 step='preflight_environment';
 const live=envMap(app.Config.Env);assert.ok(!live[key]);assert.ok(!live.DATABASE_OWNER_URL);assert.ok(live.HR_LEAVE_DECISION_DATABASE_URL);assert.ok(live.HR_ROSTER_DATABASE_URL);assert.ok(live.HR_ENTITLEMENT_DATABASE_URL);
 const url=new URL(live.DATABASE_URL);assert.equal(url.username,'ozzyl_app');assert.equal(url.hostname,'postgres');assert.equal(url.pathname,'/ozzyl_billing');assert.equal(url.search,'');
 const envFile=prod+'/.env.production';process.loadEnvFile(envFile);env={...process.env};
 for(const [k,v]of Object.entries(live)){env[k]=v;env['BILLING_'+k]=v;}env.BILLING_PUBLIC_ORIGIN=live.APP_ORIGIN;
 const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
 assert.ok(files.length>=90&&files.every(existsSync),'COMPOSE_LINEAGE');
 base=['compose','--env-file',envFile,...files.flatMap(x=>['-f',x])];
 assert.equal(docker([...base,'--profile','setup','config','--hash','postgres'],65000).match(/[a-f0-9]{64}/)?.[0],pg.Config.Labels['com.docker.compose.config-hash'],'POSTGRES_COMPOSE_HASH');
 step='preflight_ledger';
 verifyLedger(305);
 assert.equal(sql("SELECT to_regclass('public.hr_payroll_revisions') IS NULL;"),'t','PAYROLL_ALREADY_EXISTS');
 assert.equal(sql("SELECT count(*) FROM pg_roles WHERE rolname IN ('"+login+"','"+group+"');"),'0','HR_ROLE_ALREADY_EXISTS');
 assert.equal(sql("SELECT count(*) FROM pg_extension WHERE extname='btree_gist';"),'1');
 assert.ok(![secret,overlay,rollback].some(existsSync),'EXISTING_HR_RELEASE_FILES');
 step='preflight_backup';
 const proof=JSON.parse(run(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],25000));
 assert.equal(proof.status,'FRESH_DB_MEDIA_RESTORE_MARKER');assert.equal(proof.privateMediaJoinedRestoreEvidence,true);
 assert.ok(Date.now()-Date.parse(proof.latestUtc)<12*3600_000,'BACKUP_STALE');
 assert.ok(await ready(oldImage,1),'PARENT_NOT_READY');
 scratch=mkdtempSync(resolve(tmpdir(),'ozzyl-hr320-'));
 const placeholder='postgres://ozzyl_hr_payroll_login:preflight-placeholder@postgres:5432/ozzyl_billing';
 persist(scratch+'/writer.env',key+'='+placeholder+'\n');persist(scratch+'/compose.yml',overlayText(scratch+'/writer.env'));
 step='preflight_compose';
 verifyCompose(scratch+'/compose.yml',placeholder);
 if(!apply){console.log(JSON.stringify({status:'HR320_PREFLIGHT_PASS',source,ledger:305,backupAt:proof.latestUtc,productionChanged:false}));}
 else{
  assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'APP_CHANGED');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PG_CHANGED');
  step='prepare_login';
  const pw=randomBytes(48).toString('base64url');
  const dsn=new URL(url);dsn.username=login;dsn.password=pw;const value=dsn.toString();
  persist(secret,key+'='+value+'\n');persist(overlay,overlayText(secret));persist(rollback,'services:\n  app:\n    image: '+oldImage+'\n');
  verifyCompose(overlay,value);
  sql("CREATE ROLE "+login+" NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+pw+"';");
  step='schema';verifyLedger(305);
  const out=docker([...base,'-f',overlay,'--profile','setup','run','--rm','--no-deps','--pull','never','migrate'],120000);
  assert.ok(out.includes('MIGRATION_PASS'),'MIGRATION_FAILED');schemaApplied=true;verifyLedger(306);console.log('HR320_SCHEMA_VERIFIED');
  step='activate_login';
  sql('BEGIN; GRANT '+group+' TO '+login+' WITH INHERIT TRUE, SET FALSE; ALTER ROLE '+login+' LOGIN; COMMIT;');
  step='writer_probe';console.log('HR320_LOGIN_ACTIVATED');
  assert.equal(docker(['run','--rm','--network','ozzyl-billing_private','--env-file',secret,'--entrypoint','node',newImage,'-e',writerProbe],30000),'HR_PAYROLL_WRITER_READONLY_PASS');
  step='app';appAttempted=true;console.log('HR320_WRITER_PROBE_PASS');
  docker([...base,'-f',overlay,'up','-d','--no-deps','--no-build','--pull','never','app'],120000);
  assert.ok(await ready(newImage),'APP_NOT_READY');
  const deployed=inspect('ozzyl-billing-app-1');
  assert.equal(deployed.Config.Labels['org.opencontainers.image.revision'],source);
  assert.ok(isDeepStrictEqual(envMap(deployed.Config.Env),{...live,[key]:value}),'LIVE_ENV_DRIFT');
  for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt','RestartPolicy','PortBindings','NetworkMode','Tmpfs'])assert.ok(isDeepStrictEqual(deployed.HostConfig[k],app.HostConfig[k]),'HOST_DRIFT_'+k);
  assert.deepEqual(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),app.Mounts.map(x=>[x.Source,x.Destination,x.RW]));
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'PG_CHANGED');verifyLedger(306);
  assert.equal(docker(['exec','ozzyl-billing-app-1','node','-e',writerProbe],30000),'HR_PAYROLL_WRITER_READONLY_PASS');
  const r=await get('/api/shops/44444444-4444-4444-8444-444444444444/hr/payroll?employeeId=55555555-5555-4555-8555-555555555555&period=2026-12');assert.ok([401,403].includes(r.status));
  const mut=await fetch('http://127.0.0.1:18788/api/shops/44444444-4444-4444-8444-444444444444/hr/payroll/approve',{method:'PUT',headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify({employeeId:'55555555-5555-4555-8555-555555555555',period:'2026-12',expectedRevision:1,requestId:'66666666-6666-4666-8666-666666666666',reason:'anonymous security probe'}),signal:AbortSignal.timeout(6500)});assert.ok([401,403].includes(mut.status));
  console.log(JSON.stringify({status:'HR320_LIVE_VERIFIED',source,image:newImage,ledger:306,writerProbe:'PASS',anonymousRead:r.status,anonymousDecision:mut.status,postgresContainerUnchanged:true,existingCredentialsUnchanged:true,rollbackRequired:false}));
 }
}catch(error){
 if(appAttempted&&base)try{docker([...base,'up','-d','--no-deps','--no-build','--pull','never','app'],120000);rollbackHealthy=await ready(oldImage);}catch{}
 console.error(JSON.stringify({status:'HR320_RELEASE_HOLD',step,reason:typeof error?.message==='string'&&/^[A-Z0-9_]+$/.test(error.message)?error.message:'CHECK_FAILED',schemaApplied,appAttempted,rollbackHealthy,existingCredentialsUnchanged:true,manualRecoveryRequired:apply&&!step.startsWith('preflight')}));process.exitCode=2;
}finally{if(scratch)rmSync(scratch,{recursive:true,force:true});}
