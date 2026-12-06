/** OPS01 first bounded G07/G08 pilot. No direct merchant/session/preference DML.
 * --check: safe preflight; --build: full paired image; --build-web-only: exact live server layers + offline Vite bundle; --deploy: explicit
 * approved selection + reviewed image + exact Compose delta; --verify: read-only.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {existsSync,readFileSync,writeFileSync,lstatSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
import {selectedPilot,pilotEnvironment,expectedCompose,pilotOverlay,qaEligible,buildArgs}
 from './ops01-g07g08-bounded-rollout-policy.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const mode=process.argv[2]??'--check';
const ok=(v,e)=>{if(!v)throw Error(e);};
const app='ozzyl-billing-app-1',pg='ozzyl-billing-postgres-1';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const writerKey='COMMERCE_CAPABILITY_DATABASE_URL';
const sourceKey='org.opencontainers.image.revision';
const g07Label='org.ozzyl.inventory.g07-build',g08Label='org.ozzyl.inventory.g08-build';
ok(hostname()==='pcare'&&!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,'PCARE_REQUIRED');
ok(['--check','--build','--build-web-only','--deploy','--verify'].includes(mode),'INVALID_MODE');
const selected=selectedPilot(process.env);
if(['--deploy','--verify'].includes(mode))ok(selected,'APPROVED_PILOT_SHOP_REQUIRED');
if(mode==='--deploy')ok(process.env.OZZYL_OPS01_PILOT_DEPLOY==='YES','EXPLICIT_PILOT_DEPLOY_REQUIRED');
const hash=b=>createHash('sha256').update(b).digest('hex');
function run(bin,args,{input,env,timeout=20000}={}){
 const r=spawnSync(bin,args,{cwd:root,input,env,timeout,encoding:'utf8',maxBuffer:12*1024*1024});
 ok(!r.error&&r.status===0,bin.toUpperCase()+'_COMMAND_FAILED_'+String(r.status??r.error?.code));
 return r.stdout.trim();
}
const docker=(args,options)=>run('docker',args,options);
const git=args=>run('git',args);
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const envOf=a=>Object.fromEntries((a.Config.Env??[]).map(e=>{const i=e.indexOf('=');return [e.slice(0,i),e.slice(i+1)];}));
const read=statement=>docker(['exec','-i',pg,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
 '-U','ozzyl_owner','-d','ozzyl_billing'],{input:'BEGIN READ ONLY; '+statement+'; ROLLBACK;'});
const bool=s=>read('SELECT ('+s+')')==='t';
function ledger(){
 const rows=new Map(read('SELECT filename,checksum FROM schema_migrations ORDER BY filename').split('\n').filter(Boolean).map(s=>s.split('|')));
 ok(rows.size===MIGRATION_FILES.length&&rows.size>=262,'CANONICAL_LEDGER_COUNT_CHANGED');
 for(const f of MIGRATION_FILES)ok(rows.get(f)===hash(readFileSync(root+'/sql/'+f)),'MIGRATION_CHECKSUM_DRIFT');
 return rows.size;
}
const a=inspect(app),p=inspect(pg),env=envOf(a);
ok(a.State.Health?.Status==='healthy'&&p.State.Health?.Status==='healthy'&&
 a.Config.Labels?.['com.docker.compose.project']==='ozzyl-billing'&&p.Config.Labels?.['com.docker.compose.project']==='ozzyl-billing','PRODUCTION_IDENTITY_OR_HEALTH_FAILED');
const sha=a.Config.Labels?.[sourceKey];
ok(typeof sha==='string'&&/^[a-f0-9]{40}$/.test(sha),'LIVE_SOURCE_SHA_MISSING');
const image='ozzyl-billing:ops01-g07g08-pilot-'+sha.slice(0,12);
const liveOn=a.Config.Image===image;
const flagsOff=env.ENABLE_G07_CYCLE_COUNT!=='true'&&env.ENABLE_G08_PRODUCT_VARIANTS!=='true'&&
 !env.OZZYL_G07_PILOT_SHOPS&&!env.OZZYL_G08_PILOT_SHOPS;
const sameSelection=selected&&Object.entries(pilotEnvironment(selected.shopId)).every(([k,v])=>env[k]===v);
ok((!liveOn&&flagsOff)||(liveOn&&sameSelection),'LIVE_INVENTORY_CONFIG_CONFLICT');
ok(!Object.hasOwn(env,'DATABASE_OWNER_URL')&&!!env[writerKey],'RESTRICTED_WRITER_NOT_CONFIGURED');
const inputs=['src','shared','web','sql','Dockerfile.pilot','package.json','package-lock.json','tsconfig.json','vite.config.ts','scripts/g16-authorized-expiry-worker.ts'];
// The running image can originate on a cherry-picked task SHA. Exact build
// input tree equality, not ancestry or a branch name, proves source parity.
for(const path of inputs)ok(git(['rev-parse','HEAD:'+path])===git(['rev-parse',sha+':'+path]),'LIVE_BUILD_INPUT_SOURCE_CHANGED');
const receipts=ledger();
ok(bool("EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_commerce_capability_login' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb) AND pg_has_role('ozzyl_commerce_capability_login','ozzyl_commerce_capability_writer','USAGE') AND NOT pg_has_role('ozzyl_app','ozzyl_commerce_capability_writer','MEMBER') AND NOT has_function_privilege('ozzyl_app','public.inventory_set_shop_module(uuid,uuid,text,boolean,bigint,text,text)','EXECUTE') AND (SELECT count(*)=3 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('inventory_shop_module_preferences','inventory_shop_module_events','inventory_shop_module_commands') AND c.relrowsecurity AND c.relforcerowsecurity)"),'LIVE_OWNER_AUTHORITY_UNSAFE');
function writerCheck(){
 const js="const {Client}=require('pg');const db=new Client({connectionString:process.env.COMMERCE_CAPABILITY_DATABASE_URL,connectionTimeoutMillis:4000});(async()=>{await db.connect();const q=await db.query(\"SELECT session_user=current_user AND session_user='ozzyl_commerce_capability_login' AND pg_has_role(session_user,'ozzyl_commerce_capability_writer','USAGE') AND NOT has_table_privilege(session_user,'public.inventory_shop_module_preferences','SELECT,INSERT,UPDATE,DELETE') AS safe\");if(q.rows[0]?.safe!==true)throw Error('ROLE');await db.end();console.log('WRITER_OK')})().catch(async()=>{await db.end().catch(()=>{});process.exitCode=1});";
 ok(docker(['exec','-i',app,'node'],{input:js})==='WRITER_OK','ACTUAL_WRITER_LOGIN_FAILED');
}
writerCheck();
async function ready(){
 try{const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(3500)});return r.status===200&&(await r.json()).ok===true;}catch{return false;}
}
ok(await ready(),'APP_NOT_READY');
async function anonymousProbe(mounted){
 const base='http://127.0.0.1:18788/api/shops/'+randomUUID();
 for(const [path,code] of [['/inventory/pilot-modules/settings',401],['/inventory/pilot-modules',401],['/stock-counts',mounted?401:404],['/variant-groups',mounted?401:404]]){
  const r=await fetch(base+path,{signal:AbortSignal.timeout(4500)});await r.body?.cancel();
  ok(r.status===code,'ANONYMOUS_MODULE_BOUNDARY_CHANGED');
 }
}
await anonymousProbe(liveOn);
let selectionFacts=null;
if(selected){
 // selectedPilot restricts both interpolated values to safe exact alphabets.
 const id=selected.shopId,slug=selected.slug;
 const output=read("SELECT json_build_object('activeOwner',EXISTS(SELECT 1 FROM memberships m WHERE m.shop_id=s.id AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL),'activeCashier',EXISTS(SELECT 1 FROM memberships m WHERE m.shop_id=s.id AND m.role='CASHIER' AND m.active AND m.invite_revoked_at IS NULL),'activeSubscription',s.subscription_disabled_at IS NULL AND (s.subscription_mode='ONGOING' OR s.active_until>now()),'invoiceCount',(SELECT count(*)::int FROM invoices i WHERE i.shop_id=s.id),'productCount',(SELECT count(*)::int FROM catalog_products c WHERE c.shop_id=s.id),'stockMovementCount',(SELECT count(*)::int FROM stock_movements m WHERE m.shop_id=s.id),'preferenceCount',(SELECT count(*)::int FROM inventory_shop_module_preferences v WHERE v.shop_id=s.id),'enabledPreferenceCount',(SELECT count(*)::int FROM inventory_shop_module_preferences v WHERE v.shop_id=s.id AND v.enabled)) FROM shops s WHERE s.id='"+id+"'::uuid AND s.slug='"+slug+"'");
 ok(output,'APPROVED_SHOP_IDENTITY_NOT_FOUND');
 selectionFacts=JSON.parse(output);
 ok(selectionFacts.activeOwner&&selectionFacts.activeSubscription,'SHOP_OWNER_OR_SUBSCRIPTION_NOT_ACTIVE');
}
function imageInfo(){
 if(spawnSync('docker',['image','inspect',image],{cwd:root,encoding:'utf8',timeout:10000}).status!==0)return null;
 const candidate=JSON.parse(docker(['image','inspect',image]))[0];
 ok(candidate.Config.Labels?.[sourceKey]===sha&&candidate.Config.Labels?.[g07Label]==='true'&&candidate.Config.Labels?.[g08Label]==='true','PILOT_IMAGE_PROVENANCE_MISMATCH');
 return candidate;
}
if(mode==='--check'){
 console.log(JSON.stringify({status:selected?'APPROVED_PILOT_PREFLIGHT_PASS':'WAITING_FOR_APPROVED_SHOP',liveSourceSha:sha,receipts,appAndPgHealthy:true,writerLoginVerified:true,sourceInputsIdentical:true,shopSelected:!!selected,emptyQaCandidate:qaEligible(selectionFacts),pilotImagePrepared:!!imageInfo(),flagsOff,productionChanged:false}));
}else if(mode==='--build'||mode==='--build-web-only'){
 ok(!liveOn&&flagsOff,'INITIAL_PILOT_BUILD_REQUIRES_OFF');
 ok(git(['status','--porcelain','--untracked-files=all'])==='','BUILD_CHECKOUT_NOT_CLEAN');
 if(!imageInfo()){
  const labels=['--label',sourceKey+'='+sha,'--label',g07Label+'=true','--label',g08Label+'=true'];
  if(mode==='--build-web-only'){
   // Exact live runtime/source input equality above ensures the backend, SQL
   // and dependencies do not need rebuilding. Compile only the paired UI.
   const liveImage=JSON.parse(docker(['image','inspect',a.Config.Image]))[0];
   ok(liveImage.Id===a.Image&&/^ozzyl-billing:[a-z0-9.-]+$/.test(a.Config.Image),'UNVERIFIED_LIVE_BASE_IMAGE');
   const buildEnv={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'production',
    VITE_ENABLE_G07_CYCLE_COUNT:'true',VITE_ENABLE_G08_PRODUCT_VARIANTS:'true'};
   ok(existsSync(root+'/node_modules/vite/bin/vite.js'),'OFFLINE_LOCKED_DEPENDENCIES_REQUIRED');
   run(process.execPath,['node_modules/vite/bin/vite.js','build'],{env:buildEnv,timeout:60000});
   docker(['build','-f','ops/releases/ops01-g07g08-paired-web-only.Dockerfile','-t',image,
    '--build-arg','BASE_IMAGE='+a.Config.Image,...labels,'.'],{timeout:60000});
   const built=imageInfo();
   ok(built&&isDeepStrictEqual(built.RootFS.Layers.slice(0,liveImage.RootFS.Layers.length),liveImage.RootFS.Layers)
      &&built.RootFS.Layers.length===liveImage.RootFS.Layers.length+2
      &&['User','Cmd','Entrypoint','WorkingDir','Env','ExposedPorts'].every(k=>isDeepStrictEqual(built.Config[k],liveImage.Config[k])),
      'PAIRED_WEB_ONLY_BASE_LAYER_OR_RUNTIME_DRIFT');
  }else{
   docker(['build','-f','Dockerfile.pilot','-t',image,...labels,...buildArgs,'.'],{timeout:110000});
  }
  ok(imageInfo(),'PILOT_IMAGE_NOT_BUILT');
 }
 console.log(JSON.stringify({status:'OPS01_PAIRED_PILOT_IMAGE_READY',sourceSha:sha,image,buildFlagsPaired:true,shopSelected:!!selected,productionChanged:false}));
}else if(mode==='--verify'){
 ok(liveOn&&sameSelection&&imageInfo()?.Id===a.Image,'EXPECTED_PILOT_IMAGE_NOT_LIVE');
 console.log(JSON.stringify({status:'OPS01_PILOT_READONLY_VERIFY_PASS',sourceSha:sha,receipts,oneShopAllowlisted:true,ownerOptedInModules:selectionFacts.enabledPreferenceCount,anonymousDenied:true,writerLoginVerified:true,merchantE2ePerformed:false}));
}else{
 ok(!liveOn&&flagsOff,'FIRST_PILOT_ROLLOUT_REQUIRES_OFF');
 ok(selectionFacts.enabledPreferenceCount===0,'SELECTED_SHOP_ALREADY_OPTED_IN_REVIEW_REQUIRED');
 const candidateImage=imageInfo();ok(candidateImage,'BUILD_PAIRED_PILOT_IMAGE_FIRST');
 const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],{cwd:root,encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
 ok(backup.status===0,'FRESH_EXISTING_BACKUP_REQUIRED');
 const oldImage=JSON.parse(docker(['image','inspect',a.Config.Image]))[0];
 ok(oldImage.Id===a.Image,'ROLLBACK_IMAGE_NOT_AVAILABLE');
 const files=(a.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
 ok(files.length>=30&&files.every(f=>(f.startsWith('/data/pos/')||f.startsWith('/opt/ozzyl-pos/releases/'))&&existsSync(f))&&existsSync(envFile),'COMPOSE_SOURCE_PROVENANCE_FAILED');
 const overlay='/data/pos/ozzyl-ops01-g07g08-'+sha.slice(0,12)+'-'+hash(selected.shopId).slice(0,12)+'.release.yml';
 const desired=pilotOverlay(image,selected.shopId);
 ok(!files.includes(overlay),'PILOT_OVERLAY_ALREADY_MOUNTED');
 if(existsSync(overlay))ok(lstatSync(overlay).isFile()&&!lstatSync(overlay).isSymbolicLink()&&(lstatSync(overlay).mode&0o777)===0o600&&readFileSync(overlay,'utf8')===desired,'EXISTING_PILOT_OVERLAY_CONFLICT');
 else writeFileSync(overlay,desired,{flag:'wx',mode:0o600});
 const dockerEnv={...process.env};
 for(const [k,v] of Object.entries(env)){dockerEnv[k]=v;dockerEnv['BILLING_'+k]=v;}
 dockerEnv.BILLING_PUBLIC_ORIGIN=env.APP_ORIGIN;
 const oldArgs=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])],nextArgs=[...oldArgs,'-f',overlay];
 const config=args=>JSON.parse(docker([...args,'--profile','setup','config','--format','json'],{env:dockerEnv}));
 const previous=config(oldArgs),candidate=config(nextArgs);
 ok(previous.services.app.image===a.Config.Image&&Object.entries(previous.services.app.environment??{}).every(([k,v])=>String(env[k]??'')===String(v??'')),'LIVE_COMPOSE_MISMATCH');
 ok(isDeepStrictEqual(candidate,expectedCompose(previous,image,selected.shopId)),'UNEXPECTED_COMPOSE_DELTA');
 const current=inspect(app);
 ok(current.Id===a.Id&&current.Image===a.Image&&isDeepStrictEqual(envOf(current),env)&&inspect(pg).Id===p.Id,'CONCURRENT_RUNTIME_CHANGE');
 // Dry-run is the default for --deploy unless the separate apply flag is set.
 if(process.env.OZZYL_OPS01_PILOT_APPLY!=='YES'){
  console.log(JSON.stringify({status:'OPS01_BOUNDED_PILOT_DEPLOY_DRY_RUN_PASS',receipts,overlays:files.length,onlyAppImageAndFourFlagsChanged:true,oneShopSelected:true,ownerPreferenceStillOff:true,productionChanged:false}));
 }else{
  const up=args=>docker([...args,'up','-d','--no-deps','--no-build','app'],{env:dockerEnv,timeout:90000});
  async function wait(expectedImage){
   for(let i=0;i<45;i++){
    const live=inspect(app);
    if(live.Config.Image===expectedImage&&live.State.Health?.Status==='healthy'&&await ready())return true;
    await new Promise(r=>setTimeout(r,1000));
   }return false;
  }
  try{
   up(nextArgs);ok(await wait(image),'PILOT_APP_READINESS_FAILED');
   const running=inspect(app),expected={...env,...pilotEnvironment(selected.shopId)};
   ok(running.Image===candidateImage.Id&&isDeepStrictEqual(envOf(running),expected)&&inspect(pg).Id===p.Id,'PILOT_RUNTIME_OR_POSTGRES_DRIFT');
   ledger();writerCheck();await anonymousProbe(true);
   const smoke=spawnSync(process.execPath,['scripts/v11-02-live-storefront-public-readonly.mjs'],{cwd:root,env:dockerEnv,encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
   ok(smoke.status===0,'STOREFRONT_PARITY_FAILED');
   console.log(JSON.stringify({status:'OPS01_BOUNDED_PILOT_LIVE_PASS',sourceSha:sha,receipts,postgresUnchanged:true,oneShopAllowlisted:true,ownerPreferenceWritten:false,storefrontParity:true,anonymousDenied:true,merchantE2ePerformed:false}));
  }catch(e){
   let rolledBack=false;
   try{up(oldArgs);rolledBack=await wait(a.Config.Image)&&isDeepStrictEqual(envOf(inspect(app)),env);}catch{}
   console.error(JSON.stringify({status:'OPS01_BOUNDED_PILOT_RELEASE_HOLD',reason:String(e.message).slice(0,100),rolledBackHealthy:rolledBack}));process.exitCode=1;
  }
 }
}
