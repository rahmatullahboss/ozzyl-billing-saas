/** OPS01 restricted commerce credential custody and application-only wiring.
 * No merchant activation, financial posting, schema changes, or secret output.
 * --check read-only; --provision and --deploy require explicit operator flag.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {readFileSync,writeFileSync,lstatSync,existsSync,realpathSync,openSync,closeSync,fstatSync,constants} from 'node:fs';
import {createHash,createHmac,randomBytes,pbkdf2Sync,randomUUID} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const mode=process.argv[2]??'--check';
const ok=(v,e)=>{if(!v)throw Error(e);};
const app='ozzyl-billing-app-1',pg='ozzyl-billing-postgres-1';
const login='ozzyl_commerce_capability_login',group='ozzyl_commerce_capability_writer';
const secretFile='/data/pos/ozzyl-billing-production/.env.commerce-capability';
const baseEnv='/data/pos/ozzyl-billing-production/.env.production';
const overlay='/data/pos/ozzyl-ops01-commerce-writer-release.yml';
const canonical=root+'/ops/releases/ops01-commerce-writer.yml';
const envKey='COMMERCE_CAPABILITY_DATABASE_URL';
const targetSha='a9bbc9a02f3c7d514a0566f809fb18321af572ab';
const targetImage='ozzyl-billing:gl05aa-cumulative-cost-a9bbc9a-20261206';
ok(hostname()==='pcare'&&!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,'PCare_REQUIRED');
ok(['--check','--provision','--deploy','--verify'].includes(mode),'INVALID_MODE');
if(['--provision','--deploy'].includes(mode))
 ok(process.env.OZZYL_OPS01_COMMERCE_WRITER==='YES','EXPLICIT_OPERATOR_AUTH_REQUIRED');
const hash=b=>createHash('sha256').update(b).digest('hex');
function docker(args,{input,env,timeout=18000}={}){
 const r=spawnSync('docker',args,{cwd:root,input,env,timeout,encoding:'utf8',maxBuffer:8*1024*1024});
 ok(!r.error&&r.status===0,'DOCKER_'+args[0].toUpperCase()+'_FAILED_'+String(r.status??r.error?.code));
 return r.stdout.trim();
}
const inspect=n=>JSON.parse(docker(['inspect',n]))[0];
const sql=(s,timeout=18000)=>docker(['exec','-i',pg,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing'],{input:s,timeout});
const read=s=>sql('BEGIN READ ONLY; '+s+'; ROLLBACK;');
const bool=s=>read('SELECT ('+s+')')==='t';
const safeGroup="EXISTS(SELECT 1 FROM pg_roles WHERE rolname='"+group+"' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication) AND NOT pg_has_role('ozzyl_app','"+group+"','MEMBER')";
const func1='public.commerce_set_shop_capability(uuid,uuid,text,boolean,bigint,text,text)';
const func2='public.inventory_set_shop_module(uuid,uuid,text,boolean,bigint,text,text)';
const noTables=role=>"NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND has_table_privilege('"+role+"',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))";
const onlyFunctions=role=>"(SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND has_function_privilege('"+role+"',p.oid,'EXECUTE') AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))=ARRAY['commerce_set_shop_capability','inventory_set_shop_module']::text[]";
const loginExists=()=>bool("EXISTS(SELECT 1 FROM pg_roles WHERE rolname='"+login+"')");
const roleGuard=()=>bool(safeGroup+" AND "+noTables(group)+" AND "+onlyFunctions(group)+" AND NOT has_function_privilege('ozzyl_app','"+func1+"','EXECUTE') AND NOT has_function_privilege('ozzyl_app','"+func2+"','EXECUTE')");
const loginSafe=()=>bool("EXISTS(SELECT 1 FROM pg_roles WHERE rolname='"+login+"' AND rolcanlogin AND rolinherit AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication) AND pg_has_role('"+login+"','"+group+"','USAGE') AND NOT pg_has_role('ozzyl_app','"+login+"','MEMBER') AND NOT has_schema_privilege('"+login+"','public','CREATE') AND (SELECT count(*)=1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles g ON g.oid=m.roleid WHERE r.rolname='"+login+"' AND g.rolname='"+group+"' AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option) AND (SELECT count(*)=1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='"+login+"') AND "+noTables(login)+" AND "+onlyFunctions(login));
function ledger(){
 const rows=new Map(read('SELECT filename,checksum FROM schema_migrations ORDER BY filename').split('\n').filter(Boolean).map(x=>x.split('|')));
 ok(rows.size===262&&MIGRATION_FILES.length===262,'CANONICAL_LEDGER_COUNT_CHANGED');
 for(const f of MIGRATION_FILES)ok(rows.get(f)===hash(readFileSync(root+'/sql/'+f)),'MIGRATION_CHECKSUM_DRIFT');
}
function secureFile(){
 if(!existsSync(secretFile))return null;
 const fd=openSync(secretFile,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const st=fstatSync(fd);
  ok(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o777)===0o600&&st.nlink===1,'SECRET_FILE_UNSAFE');
  const raw=readFileSync(fd,'utf8');
  ok(new RegExp('^'+envKey+'=postgres://'+login+':[A-Za-z0-9_-]{64}@postgres:5432/ozzyl_billing\\n$').test(raw),'SECRET_FILE_FORMAT_UNSAFE');
  return raw.trim().slice(envKey.length+1);
 }finally{closeSync(fd);}
}
function writeSecret(){
 const password=randomBytes(48).toString('base64url');
 const url='postgres://'+login+':'+password+'@postgres:5432/ozzyl_billing';
 const fd=openSync(secretFile,'wx',0o600);
 try{writeFileSync(fd,envKey+'='+url+'\n',{encoding:'utf8'});}finally{closeSync(fd);}
 return url;
}
function verifier(password){
 const salt=randomBytes(16),rounds=4096;
 const salted=pbkdf2Sync(password,salt,rounds,32,'sha256');
 const mac=s=>createHmac('sha256',salted).update(s).digest();
 const stored=createHash('sha256').update(mac('Client Key')).digest('base64');
 const server=mac('Server Key').toString('base64');
 return 'SCRAM-SHA-256$'+rounds+':'+salt.toString('base64')+'$'+stored+':'+server;
}
const getEnv=a=>Object.fromEntries((a.Config.Env??[]).map(e=>{const i=e.indexOf('=');return [e.slice(0,i),e.slice(i+1)];}));
async function ready(){
 try{const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(3500)});return r.status===200&&(await r.json()).ok===true;}catch{return false;}
}
function backup(){
 const r=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],{cwd:root,encoding:'utf8',timeout:13000,maxBuffer:1024*1024});
 ok(r.status===0,'FRESH_BACKUP_REQUIRED');
}
function recoverySources(){
 const expected=readFileSync(root+'/scripts/pilot-restore-check.mjs');
 for(const p of ['/data/pos/pos-doc-roadmap-20261204/scripts/pilot-restore-check.mjs','/data/pos/ozzyl-billing-release-a00-20261114-57645113/scripts/pilot-restore-check.mjs']){
  ok(realpathSync(p)===p&&readFileSync(p).equals(expected),'SCHEDULED_RECOVERY_SOURCE_NOT_RECONCILED');
 }
 ok(expected.includes("'ozzyl_commerce_capability_login'"),'RECOVERY_LOGIN_PLACEHOLDER_MISSING');
}
function runtimeLogin(url,useEnv=false){
 // Send the secret through stdin only, not command arguments or output.
 const setup=useEnv?"process.env.COMMERCE_CAPABILITY_DATABASE_URL":JSON.stringify(url);
 const js="const {Client}=require('pg'); const db=new Client({connectionString:"+setup+",connectionTimeoutMillis:4000});(async()=>{await db.connect(); const q=await db.query(\"SELECT session_user=current_user AND session_user='ozzyl_commerce_capability_login' AND pg_has_role(session_user,'ozzyl_commerce_capability_writer','USAGE') AND NOT has_table_privilege(session_user,'public.inventory_shop_module_preferences','SELECT,INSERT,UPDATE,DELETE') AS safe\");if(q.rows[0]?.safe!==true)throw Error('ROLE');await db.query('BEGIN READ ONLY');await db.query(\"SELECT set_config('app.shop_id','00000000-0000-4000-8000-000000000007',true)\");let denied=false;try{await db.query(\"SELECT inventory_set_shop_module('00000000-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000009','G07',true,0,'ops01_negative_test_key','negative verification')\");}catch(e){denied=e.code==='42501'}await db.query('ROLLBACK');if(!denied)throw Error('TENANT');await db.end();console.log('RESTRICTED_LOGIN_VERIFIED');})().catch(async()=>{await db.end().catch(()=>{});process.exitCode=1;});";
 ok(docker(['exec','-i',app,'node'],{input:js,timeout:15000})==='RESTRICTED_LOGIN_VERIFIED','RESTRICTED_LOGIN_AUTH_OR_TENANT_CHECK_FAILED');
}
const a=inspect(app),p=inspect(pg),env=getEnv(a);
ok(a.Config.Image===targetImage&&a.Config.Labels?.['org.opencontainers.image.revision']===targetSha,'PRODUCTION_APP_SOURCE_CHANGED');
ok(a.State.Health?.Status==='healthy'&&p.State.Health?.Status==='healthy'&&a.Config.Labels?.['com.docker.compose.project']==='ozzyl-billing'&&p.Config.Labels?.['com.docker.compose.project']==='ozzyl-billing','PRODUCTION_IDENTITY_OR_HEALTH_FAILED');
ok(!Object.hasOwn(env,'DATABASE_OWNER_URL')&&env.ENABLE_G07_CYCLE_COUNT!=='true'&&env.ENABLE_G08_PRODUCT_VARIANTS!=='true','UNSAFE_RUNTIME_FLAGS');
ledger();ok(roleGuard(),'COMMERCE_GROUP_PRIVILEGES_CHANGED');
ok(await ready(),'APP_READINESS_FAILED');
let url=secureFile(),exists=loginExists();
if(exists)ok(loginSafe(),'EXISTING_LOGIN_PRIVILEGES_UNSAFE');
if(mode==='--check'){
 console.log(JSON.stringify({status:'OPS01_COMMERCE_WRITER_CHECK_PASS',schemaReceipts:262,roleSafe:true,loginExists:exists,protectedCredentialExists:!!url,runtimeConfigured:!!env[envKey],featureFlagsOff:true,productionChanged:false}));
}else if(mode==='--provision'){
 backup();recoverySources();
 ok(!exists&&!url&&!env[envKey],'REFUSE_EXISTING_LOGIN_OR_SECRET');
 url=writeSecret();
 const scram=verifier(new URL(url).password);
 // Role and membership created atomically; never send plaintext to PostgreSQL logs.
 sql("BEGIN; SET LOCAL lock_timeout='4000ms'; SELECT pg_advisory_xact_lock(2026,1106); DO $guard$ BEGIN IF NOT ("+safeGroup+") OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='"+login+"') THEN RAISE EXCEPTION 'ROLE_CONFLICT'; END IF; END $guard$; CREATE ROLE "+login+" LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+scram+"'; GRANT "+group+" TO "+login+" WITH INHERIT TRUE, SET FALSE, ADMIN FALSE; COMMIT;");
 ok(loginSafe(),'NEW_LOGIN_PRIVILEGES_UNSAFE');
 runtimeLogin(url);
 console.log(JSON.stringify({status:'OPS01_RESTRICTED_LOGIN_PROVISIONED',credentialMode:'0600',scram:true,onlyExistingSettingsCommands:true,foreignShopDenied:true,appDirectWriteDenied:true,featureFlagsOff:true,runtimeConfigured:false}));
}else{
 ok(exists&&url&&loginSafe(),'RESTRICTED_WRITER_NOT_READY');
 runtimeLogin(url,mode==='--verify');
 if(mode==='--verify'){
  ok(env[envKey]===url,'LIVE_WRITER_CONFIG_MISMATCH');
  const files=(a.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
  ok(files.includes(overlay),'CANONICAL_OVERLAY_NOT_LIVE');
  console.log(JSON.stringify({status:'OPS01_COMMERCE_WRITER_LIVE_VERIFY_PASS',schemaReceipts:262,roleSafe:true,credentialMode:'0600',liveWriterAuth:true,foreignShopDenied:true,featureFlagsOff:true}));
 }else{
  backup();recoverySources();
  ok(!env[envKey],'WRITER_ALREADY_CONFIGURED');
  ok(!existsSync(overlay)||readFileSync(overlay).equals(readFileSync(canonical)),'OVERLAY_CONFLICT');
  if(!existsSync(overlay))writeFileSync(overlay,readFileSync(canonical),{flag:'wx',mode:0o644});
  const files=(a.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
  ok(files.length>=30&&!files.includes(overlay)&&files.every(f=>(f.startsWith('/data/pos/')||f.startsWith('/opt/ozzyl-pos/releases/'))&&existsSync(f))&&existsSync(baseEnv),'COMPOSE_PROVENANCE_FAILED');
  const dockerEnv={...process.env};delete dockerEnv[envKey];delete dockerEnv['BILLING_'+envKey];
  for(const [k,v] of Object.entries(env)){dockerEnv[k]=v;dockerEnv['BILLING_'+k]=v;}
  dockerEnv.BILLING_PUBLIC_ORIGIN=env.APP_ORIGIN;
  const oldArgs=['compose','--env-file',baseEnv,...files.flatMap(f=>['-f',f])],nextArgs=[...oldArgs,'-f',overlay];
  const config=args=>JSON.parse(docker([...args,'--profile','setup','config','--format','json'],{env:dockerEnv}));
  const previous=config(oldArgs),candidate=config(nextArgs),expected=structuredClone(previous);
  ok(previous.name==='ozzyl-billing'&&previous.services.app.image===targetImage&&Object.entries(previous.services.app.environment??{}).every(([k,v])=>String(env[k]??'')===String(v??'')),'LIVE_COMPOSE_MISMATCH');
  expected.services.app.environment[envKey]=url;
  // Compose normalizes env_file into the service environment. If it retains
  // env_file metadata too, permit only this single exact appended file.
  if(!isDeepStrictEqual(candidate.services.app.env_file,previous.services.app.env_file)){
   const added=candidate.services.app.env_file;
   const before=previous.services.app.env_file??[];
   ok(Array.isArray(added)&&added.length===before.length+1&&isDeepStrictEqual(added.slice(0,-1),before)&&(added.at(-1)===secretFile||added.at(-1)?.path===secretFile),'ENV_FILE_DIFF_UNSAFE');
   expected.services.app.env_file=added;
  }
  ok(isDeepStrictEqual(candidate,expected),'UNEXPECTED_COMPOSE_DIFF');
  if(process.env.OZZYL_OPS01_COMMERCE_DEPLOY!=='YES'){
   console.log(JSON.stringify({status:'OPS01_WRITER_DEPLOY_DRY_RUN_PASS',appImageUnchanged:true,onlyRestrictedCredentialAdded:true,overlays:files.length,productionChanged:false}));
   process.exit(0);
  }
  const up=args=>docker([...args,'up','-d','--no-deps','--no-build','app'],{env:dockerEnv,timeout:90000});
  async function wait(){
   for(let i=0;i<45;i++){if(inspect(app).State.Health?.Status==='healthy'&&await ready())return true;await new Promise(r=>setTimeout(r,1000));}
   return false;
  }
  let rollback=false;
  try{
   up(nextArgs);ok(await wait(),'NEW_APP_READINESS_FAILED');
   const live=inspect(app);
   ok(live.Config.Image===targetImage&&getEnv(live)[envKey]===url&&inspect(pg).Id===p.Id,'RUNTIME_OR_PG_CHANGED');
   runtimeLogin(url,true);ledger();
   const base='http://127.0.0.1:18788/api/shops/'+randomUUID();
   for(const [path,code] of [['/inventory/pilot-modules/settings',401],['/inventory/pilot-modules',401],['/stock-counts',404],['/variant-groups',404]]){
    const r=await fetch(base+path,{signal:AbortSignal.timeout(4000)});await r.body?.cancel();ok(r.status===code,'HTTP_AUTH_BOUNDARY_CHANGED');
   }
   const smoke=spawnSync(process.execPath,['scripts/v11-02-live-storefront-public-readonly.mjs'],{cwd:root,env:dockerEnv,encoding:'utf8',timeout:18000,maxBuffer:1024*1024});
   ok(smoke.status===0,'STOREFRONT_PARITY_FAILED');
   console.log(JSON.stringify({status:'OPS01_COMMERCE_WRITER_LIVE_PASS',schemaReceipts:262,appImageUnchanged:true,postgresUnchanged:true,onlyRestrictedCredentialAdded:true,storefrontParity:true,foreignShopDenied:true,featureFlagsOff:true,shopActivation:false}));
  }catch(e){
   try{up(oldArgs);rollback=await wait()&&!getEnv(inspect(app))[envKey];}catch{}
   console.error(JSON.stringify({status:'OPS01_WRITER_RELEASE_HOLD',reason:String(e.message).slice(0,100),rollbackHealthy:rollback}));process.exitCode=1;
  }
 }
}
