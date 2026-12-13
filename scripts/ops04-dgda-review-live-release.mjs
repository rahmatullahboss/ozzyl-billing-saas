/** Exact-parent image-only DGDA review release. No migrations or DB writes. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),phase=process.argv[2];
const oldImage='ozzyl-billing:hr-payroll-320-20261213',newImage='ozzyl-billing:ops04-dgda-review-20261213',parent='0dbec644bd9a078a633ceab1691d20a96ea0c45c';
const prod='/data/pos/ozzyl-billing-production',envFile=prod+'/.env.production',overlay=prod+'/compose.ops04-dgda-review-20261213.yml',tmp='/tmp/ozzyl-dgda-review-'+process.pid+'.yml';
let env=process.env,base,attempted=false,step='source';
const run=(cmd,args,timeout=60000)=>execFileSync(cmd,args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:24e6}).trim();
const docker=(...args)=>run('docker',args,120000);
const inspect=n=>JSON.parse(docker('inspect',n))[0];
const sql=q=>docker('exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q);
const hash=p=>createHash('sha256').update(readFileSync(root+'/'+p)).digest('hex');
const envMap=a=>Object.fromEntries(a.map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const same=(a,b,msg)=>assert.ok(isDeepStrictEqual(a,b),msg);
const ready=async(image,max=40)=>{for(let i=0;i<max;i++){try{const a=inspect('ozzyl-billing-app-1');if(a.Config.Image===image&&a.State.Health.Status==='healthy'){const r=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(4000)});if(r.ok&&(await r.json()).ok)return true}}catch{}if(i+1<max)await new Promise(r=>setTimeout(r,1000))}return false};
try{
 assert.ok(['preflight','apply'].includes(phase)&&process.argv.length===3);
 if(phase==='apply')assert.equal(process.env.OPS04_DGDA_REVIEW_RELEASE,'YES');
 const source=run('git',['rev-parse','HEAD']);assert.equal(source,run('git',['rev-parse','origin/main']));assert.equal(run('git',['status','--porcelain']),'');
 same(run('git',['diff','--name-only',parent,source]).split('\n').filter(x=>/^(src\/|web\/|sql\/|shared\/|package|vite\.config|tsconfig|public\/|android\/)/.test(x)).sort(),['src/pharmacy/dgda-reference-review.d.mts','src/pharmacy/medicine-lookup-routes.ts','web/pharmacy/DgdaReferenceReview.tsx','web/pharmacy/MedicineMasterLookup.tsx','web/pharmacy/medicine-lookup.css'].sort(),'UNRELATED_RUNTIME_CHANGE');
 step='parent';const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');assert.equal(app.Config.Image,oldImage);assert.equal(app.Config.Labels['org.opencontainers.image.revision'],parent);assert.equal(pg.State.Health.Status,'healthy');assert.ok(await ready(oldImage,1));
 const old=JSON.parse(docker('image','inspect',oldImage))[0],next=JSON.parse(docker('image','inspect',newImage))[0];
 for(const k of ['Cmd','Entrypoint','Env','User','WorkingDir','Volumes','ExposedPorts','Healthcheck'])same(next.Config[k],old.Config[k],'IMAGE_CONFIG_'+k);
 for(const [k,v]of Object.entries(old.Config.Labels??{}))if(k.startsWith('org.ozzyl.'))assert.equal(next.Config.Labels[k],v,'IMAGE_LABEL_DRIFT');
 assert.equal(next.Config.Labels['org.opencontainers.image.revision'],source);
 for(const f of ['dist/server/server.js','dist/server/migrate.js','dist/server/g16-authorized-expiry-worker.js','dist/web/index.html'])assert.equal(docker('run','--rm','--network','none','--entrypoint','sha256sum',newImage,'/app/'+f).split(/\s+/)[0],hash(f),'ARTIFACT_HASH');
 step='ledger';const ledger=()=>sql('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename').split('\n').map(x=>x.split('|'));
 const beforeLedger=ledger();assert.equal(beforeLedger.length,MIGRATION_FILES.length);same(beforeLedger.map(x=>x[0]),MIGRATION_FILES,'LEDGER_NAMES');for(const [f,h]of beforeLedger)assert.equal(hash('sql/'+f),h,'LEDGER_HASH');
 const check=()=>sql("SELECT count(*)||'|'||count(*) FILTER(WHERE source='BDMEDDATA')||'|'||count(*) FILTER(WHERE source='BDMEDDATA' AND (source_verified OR mrp_minor IS NOT NULL OR pack_size IS NOT NULL OR registration_no IS NOT NULL)) FROM public.medicine_reference_catalog");
 const before=check();assert.equal(before,'32777|32777|0');
 assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.medicine_reference_catalog','INSERT,UPDATE,DELETE')"),'f');
 step='backup';const backup=JSON.parse(run(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media']));assert.equal(backup.status,'FRESH_DB_MEDIA_RESTORE_MARKER');assert.equal(backup.privateMediaJoinedRestoreEvidence,true);assert.ok(Date.now()-Date.parse(backup.latestUtc)<12*3600000);run(process.execPath,['scripts/storage-preflight.mjs']);
 step='compose';const live=envMap(app.Config.Env);assert.ok(!live.DATABASE_OWNER_URL);process.loadEnvFile(envFile);env={...process.env};for(const [k,v]of Object.entries(live)){env[k]=v;env['BILLING_'+k]=v}env.BILLING_PUBLIC_ORIGIN=live.APP_ORIGIN;
 const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');assert.ok(files.length>=90&&files.every(existsSync));
 base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
 assert.equal(docker(...base,'--profile','setup','config','--hash','postgres').match(/[a-f0-9]{64}/)?.[0],pg.Config.Labels['com.docker.compose.config-hash']);
 const yaml='services:\n  app:\n    image: '+newImage+'\n  migrate:\n    image: '+newImage+'\n';
 const target=phase==='apply'?overlay:tmp;assert.ok(!existsSync(target));writeFileSync(target,yaml,{flag:'wx',mode:0o600});
 const current=JSON.parse(docker(...base,'--profile','setup','config','--format','json'));
 const expected=structuredClone(current);expected.services.app.image=newImage;expected.services.migrate.image=newImage;
 const cfg=JSON.parse(docker(...base,'-f',target,'--profile','setup','config','--format','json'));same(cfg,expected,'UNRELATED_COMPOSE_DIFF');same({...envMap(next.Config.Env??[]),...cfg.services.app.environment},live,'COMPOSE_ENV_DRIFT');
 if(phase==='preflight'){console.log(JSON.stringify({status:'DGDA_REVIEW_PREFLIGHT_PASS',source,schema:beforeLedger.length,productionChanged:false}));}
 else{
  step='activate';assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id);assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id);attempted=true;
  docker(...base,'-f',target,'up','-d','--no-deps','--no-build','--pull','never','app');assert.ok(await ready(newImage),'APP_NOT_READY');
  const deployed=inspect('ozzyl-billing-app-1');same(envMap(deployed.Config.Env),live,'ENV_DRIFT');
  for(const k of ['Privileged','ReadonlyRootfs','Init','CapDrop','SecurityOpt','RestartPolicy','PortBindings','NetworkMode','Tmpfs'])same(deployed.HostConfig[k],app.HostConfig[k],'HOST_DRIFT');
  same(deployed.Mounts.map(x=>[x.Source,x.Destination,x.RW]),app.Mounts.map(x=>[x.Source,x.Destination,x.RW]),'MOUNT_DRIFT');
  assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id);same(ledger(),beforeLedger,'LEDGER_DRIFT');assert.equal(check(),before);
  const r=await fetch('http://127.0.0.1:18788/api/shops/44444444-4444-4444-8444-444444444444/pharmacy/medicines/dgda-review',{method:'POST',headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:'{}',signal:AbortSignal.timeout(6000)});assert.ok([401,403].includes(r.status),'ANONYMOUS_REVIEW_DENIAL');
  console.log(JSON.stringify({status:'DGDA_REVIEW_LIVE_VERIFIED',source,image:newImage,schema:beforeLedger.length,catalog:32777,postgresUnchanged:true,envExact:true,anonymousReviewHttp:r.status,rollbackRequired:false}));
 }
}catch(e){let rollbackHealthy=false;if(attempted&&base)try{docker(...base,'up','-d','--no-deps','--no-build','--pull','never','app');rollbackHealthy=await ready(oldImage)}catch{}console.error(JSON.stringify({status:'DGDA_REVIEW_RELEASE_HOLD',step,attempted,rollbackHealthy,reason:/^[A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED'}));process.exitCode=2}
finally{if(existsSync(tmp))unlinkSync(tmp)}
