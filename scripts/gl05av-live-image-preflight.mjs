/** GL05AV guarded, READ-ONLY release preflight for current COM02 live image. */
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
const root='/data/pos/pos-gl05av-main-release-qa-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const priorTag='ozzyl-billing:com02-public-intake-guard-20261208';
const nextTag='ozzyl-billing:gl05av-owner-ap-review-20261208';
assert.ok(existsSync(envFile),'PRODUCTION_ENV_MISSING');
process.loadEnvFile(envFile);
const env={...process.env};
const run=(args,timeout=25000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:15e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=(target)=>JSON.parse(run(['inspect',target]))[0];
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,priorTag,'PRODUCTION_APP_IMAGE_CHANGED');
assert.equal(app.State.Health?.Status,'healthy','PRODUCTION_APP_UNHEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','PRODUCTION_DATABASE_UNHEALTHY');
const flags=Object.fromEntries(app.Config.Env.map(e=>{
 const index=e.indexOf('=');return [e.slice(0,index),e.slice(index+1)];
}));
assert.equal(flags.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(flags.ENABLE_G07_CYCLE_COUNT,'true');
assert.equal(flags.ENABLE_G08_PRODUCT_VARIANTS,'true');
assert.equal(flags.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(flags.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
assert.ok(!flags.DEALER_PUBLIC_INTAKE_DATABASE_URL);
for(const[k,v]of Object.entries(flags)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=flags.APP_ORIGIN;
const files=app.Config.Labels?.['com.docker.compose.project.config_files']?.split(',')??[];
assert.ok(files.length>=72&&files.every(f=>existsSync(f)),'COMPOSE_LINEAGE_NOT_AVAILABLE');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(run([...base,...extra,'--profile','setup','config','--format','json'],55000));
const before=config([]);
const after=config(['-f',root+'/ops/releases/gl05av-readonly-app.yml']);
const expected=structuredClone(before);
expected.services.app.image=nextTag;
assert.ok(isDeepStrictEqual(after,expected),'UNRELATED_COMPOSE_CONFIG_CHANGE');
const nextImage=inspect(nextTag);
assert.equal(nextImage.Config.Labels['org.opencontainers.image.revision'],
 '487b2cb50a51168ab012fc48b91322aaf60f5913');
assert.equal(nextImage.Config.Labels['org.ozzyl.gl05av.readonly'],'true');
assert.equal(nextImage.Config.Labels['org.ozzyl.inventory.g07-build'],'true');
assert.equal(nextImage.Config.Labels['org.ozzyl.inventory.g08-build'],'true');
const history=run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(history,'270','PRODUCTION_MIGRATION_LEDGER_CHANGED');
const ready=await fetch('http://127.0.0.1:18788/api/ready');
assert.equal(ready.status,200);
assert.equal((await ready.json()).ok,true);
const program=await fetch('http://127.0.0.1:18788/api/public/dealer-program');
assert.equal(program.status,200);
assert.equal((await program.json()).applicationEnabled,false);
console.log(JSON.stringify({status:'GL05AV_SCOPED_PREDEPLOY_PREFLIGHT_PASS',
 currentImage:priorTag,candidateImage:nextTag,
 composeOverlays:files.length,onlyAppImageChanges:true,
 sourceSha:'487b2cb50a51168ab012fc48b91322aaf60f5913',
 pg18Migrations:270,pgContainerUnchanged:true,
 g07:true,g08:true,retailAllShops:true,com02PublicApplication:false,
 liveDataWrites:0}));
