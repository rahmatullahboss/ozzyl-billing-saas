/** GL05AU read-only preflight: exact OFF01 image, 271 ledger, image-only Compose diff. */
import{execFileSync}from'node:child_process';
import{existsSync}from'node:fs';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05au-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const previous='ozzyl-billing:off01-g15-shop-optin-20261208';
const candidate='ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208';
if(!existsSync(envFile))throw Error('GL05AU_PRODUCTION_ENV_MISSING');
process.loadEnvFile(envFile);
const env={...process.env};
const run=(args,timeout=30000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:14e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(run(['inspect',name]))[0];
const current=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(current.Config.Image,previous,'GL05AU_PRODUCTION_APP_IMAGE_CHANGED');
assert.equal(current.State.Health?.Status,'healthy','GL05AU_APP_NOT_HEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','GL05AU_PG_NOT_HEALTHY');
const variables=Object.fromEntries(current.Config.Env.map(v=>{
 const n=v.indexOf('=');return[v.slice(0,n),v.slice(n+1)];
}));
const flags={
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_G12_HOLD_ENABLED:'true',OZZYL_G15_OFFLINE_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
};
for(const[k,v]of Object.entries(flags))assert.equal(variables[k],v,'GL05AU_CHANGED_EXISTING_FLAG_'+k);
assert.notEqual(variables.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
assert.ok(!variables.DEALER_PUBLIC_INTAKE_DATABASE_URL);
for(const[k,v]of Object.entries(variables)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=variables.APP_ORIGIN;
const files=current.Config.Labels?.['com.docker.compose.project.config_files']?.split(',')??[];
assert.ok(files.length>=74&&files.every(existsSync),'GL05AU_COMPOSE_LINEAGE_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(run([...base,...extra,'--profile','setup','config','--format','json'],60000));
const before=config([]),after=config(['-f',root+'/ops/releases/gl05au-readonly-app.yml']);
const expected=structuredClone(before);
expected.services.app.image=candidate;
assert.ok(isDeepStrictEqual(after,expected),'GL05AU_UNRELATED_COMPOSE_CONFIG_CHANGE');
const image=inspect(candidate);
const labels=image.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],
 'b2a40865c8b50ce938987a33aa6ec12bb8be2aee');
for(const key of ['org.ozzyl.gl05au.readonly','org.ozzyl.gl05av.readonly',
 'org.ozzyl.off01.g15-shop-optin','org.ozzyl.inventory.g07-build',
 'org.ozzyl.inventory.g08-build'])assert.equal(labels[key],'true',key);
const count=run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U',
 'ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(count,'271','GL05AU_LIVE_MIGRATION_COUNT_CHANGED');
const ready=await fetch('http://127.0.0.1:18788/api/ready');
assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);
const publicInfo=await fetch('http://127.0.0.1:18788/api/public/dealer-program');
assert.equal(publicInfo.status,200);
assert.equal((await publicInfo.json()).applicationEnabled,false);
console.log(JSON.stringify({
 status:'GL05AU_SCOPED_APP_ONLY_PREFLIGHT_PASS',
 priorImage:previous,candidateImage:candidate,
 composeOverlays:files.length,onlyAppImageChanges:true,
 sourceSha:labels['org.opencontainers.image.revision'],schemaMigrations:271,
 pgContainerUnchanged:true,g07g08:true,g12g15NonfinancialOptIn:true,
 gl05avPreserved:true,com02PublicApplicationDisabled:true,productionChanged:false
}));
