/** Compare old and candidate exact Docker images using a disposable internal
 * network and PG18. No production network, database, env, or volumes. */
import assert from 'node:assert/strict';
import {hostname} from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
assert.equal(hostname(),'pcare');
assert.equal(process.env.OPS01_IMAGE_STARTUP_QA,'YES');
assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES);
const tag=randomBytes(8).toString('hex'),label='ops01-startup-'+tag;
const net='ozzyl-'+label,db='ozzyl-'+label+'-pg';
const old='ozzyl-billing:gl05ac-tracked-origin-2ddc8481-20261206';
const next='ozzyl-billing:ops01-settings-retry-e6695827-20261206';
const pw=()=>randomBytes(24).toString('hex'),op=pw(),ap=pw();
const report={status:'HOLD',productionChanged:false,images:[]};
const own=new Set();let networkCreated=false,stage='START';
function docker(args,timeout=15000){
 const r=spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:4*1024*1024});
 if(r.status!==0||r.error)throw Error('DOCKER_'+args[0]+'_FAILED_'+String(r.status??r.error?.code));
 return r.stdout.trim();
}
function inspect(name){return JSON.parse(docker(['inspect',name]))[0];}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function clean(name){if(own.has(name)&&inspect(name).Config.Labels?.['ozzyl.qa']===label){docker(['rm','-f',name]);own.delete(name);}}
try{
 stage='NETWORK';
 docker(['network','create','--internal','--label','ozzyl.qa='+label,net]);
 networkCreated=true;
 assert.equal(inspect(net).Internal,true);
 stage='DB';
 docker(['run','-d','--pull=never','--name',db,'--label','ozzyl.qa='+label,'--network',net,
  '--tmpfs','/var/lib/postgresql:rw,size=1536m','-e','POSTGRES_USER=ozzyl_owner',
  '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_PASSWORD='+op,'postgres:18-alpine']);own.add(db);
 assert.equal(Object.keys(inspect(db).NetworkSettings.Networks).join(','),net);
 let ready=false;for(let i=0;i<50;i++){try{docker(['exec',db,'pg_isready','-U','ozzyl_owner','-d','ozzyl_billing']);ready=true;break;}catch{await delay(300);}}
 assert.ok(ready);
 stage='MIGRATE';
 const ownerUrl='postgres://ozzyl_owner:'+op+'@'+db+'/ozzyl_billing';
 const appUrl='postgres://ozzyl_app:'+ap+'@'+db+'/ozzyl_billing';
 const env={NODE_ENV:'production',DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:ap,
  APP_ORIGIN:'https://qa.example.invalid',EMAIL_PROVIDER:'smtp',SMTP_URL:'smtp://mail.example.invalid:587',
  SMTP_FROM:'QA <qa@example.com>',API_HOST:'0.0.0.0',API_PORT:'8788',
  ENABLE_PUBLIC_SIGNUP:'false',ENABLE_G07_CYCLE_COUNT:'false',ENABLE_G08_PRODUCT_VARIANTS:'false',
  OZZYL_G07_PILOT_SHOPS:'',OZZYL_G08_PILOT_SHOPS:'',DEALER_PLATFORM_ENABLED:'false'};
 const args=e=>Object.entries(e).flatMap(([k,v])=>['-e',k+'='+v]);
 const migration=docker(['run','--rm','--pull=never','--network',net,...args({...env,DATABASE_OWNER_URL:ownerUrl}),next,
  'node','dist/server/migrate.js'],60000);
 const receipt=migration.split('\n').map(l=>{try{return JSON.parse(l);}catch{return null;}}).find(x=>x?.status==='MIGRATION_PASS');
 assert.equal(receipt?.ledgerEntries,262);report.migrations=262;
 for(const [kind,image] of [['old',old],['candidate',next]]){
  stage='START_'+kind;
  const name='ozzyl-'+label+'-'+kind;
  const start=Date.now();
  docker(['run','-d','--pull=never','--name',name,'--label','ozzyl.qa='+label,'--network',net,
    '--health-cmd',"node -e \"fetch('http://127.0.0.1:8788/api/ready').then(x=>process.exit(x.ok?0:1)).catch(()=>process.exit(1))\"",
    '--health-interval','15s','--health-timeout','5s','--health-retries','5',...args(env),image]);own.add(name);
  assert.equal(Object.keys(inspect(name).NetworkSettings.Networks).join(','),net);
  let result=null;
  const probe="(async()=>{const b='http://127.0.0.1:8788';const a=await fetch(b+'/api/ready',{signal:AbortSignal.timeout(2500)});const j=await a.json();const h=await fetch(b+'/app/settings',{signal:AbortSignal.timeout(2500)});const html=await h.text();const src=/src=\"([^\"]+\\.js)\"/.exec(html)?.[1];const asset=src?await fetch(new URL(src,b),{signal:AbortSignal.timeout(2500)}):null;const id='"+randomUUID()+"';const st=await fetch(b+'/api/shops/'+id+'/inventory/pilot-modules/settings');const c=await fetch(b+'/api/shops/'+id+'/stock-counts');const v=await fetch(b+'/api/shops/'+id+'/variant-groups');console.log(JSON.stringify({ready:a.status,ok:j.ok,html:h.status,asset:asset?.status,settings:st.status,count:c.status,variants:v.status}));})().catch(()=>process.exit(1));";
  let firstReadyMs=null,healthyMs=null;
  for(let i=0;i<80;i++){
   const state=inspect(name).State;
   if(!state.Running)break;
   try{const p=JSON.parse(docker(['exec',name,'node','-e',probe],10000));if(p.ready===200&&p.ok===true&&p.html===200&&p.asset===200&&p.settings===401&&p.count===404&&p.variants===404){result=p;firstReadyMs??=Date.now()-start;}}catch{}
   if(result&&state.Health?.Status==='healthy'){healthyMs=Date.now()-start;break;}
   await delay(1000);
  }
  const status=inspect(name).State;
  report.images.push({kind,firstReadyMs,healthyMs,health:status.Health?.Status,probe:result});
  assert.ok(result&&healthyMs!==null,'IMAGE_READINESS_NOT_PROVEN_'+kind);
  clean(name);
 }
 report.status='OPS01_EXACT_IMAGES_ISOLATED_STARTUP_PASS';
}catch(e){report.stage=stage;report.error=String(e?.message??e).slice(0,180);process.exitCode=1;}
finally{
 for(const name of [...own].reverse())try{clean(name);}catch{process.exitCode=1;report.cleanupHold=true;}
 if(networkCreated)try{assert.equal(inspect(net).Labels?.['ozzyl.qa'],label);docker(['network','rm',net]);}catch{process.exitCode=1;report.cleanupHold=true;}
 console.log(JSON.stringify(report));
}
