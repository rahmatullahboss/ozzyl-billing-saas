import{execFileSync}from'node:child_process';
import{existsSync}from'node:fs';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-plan-receipt-reconcile-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
assert.ok(existsSync(envFile));process.loadEnvFile(envFile);const env={...process.env};
const docker=(args)=>execFileSync('docker',args,{cwd:root,env,encoding:'utf8',
 timeout:30000,maxBuffer:10e6}).trim();
const a=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0],
 d=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
const old='ozzyl-billing:com01-owner-lifecycle-20261208',
 now='ozzyl-billing:com01-renewal-evidence-20261208';
assert.equal(a.Config.Image,old);
assert.equal(a.State.Health?.Status,'healthy');
assert.equal(d.State.Health?.Status,'healthy');
const values=Object.fromEntries(a.Config.Env.map(v=>[v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
for(const[k,v]of Object.entries(values)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=values.APP_ORIGIN;
assert.equal(values.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(values.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(values.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(values.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(values.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
const files=a.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=80&&files.every(f=>existsSync(f)));
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const cfg=args=>JSON.parse(docker([...base,...args,'--profile','setup','config','--format','json']));
const previous=cfg([]);
for(const[service,file]of[['app','com01-renewal-evidence-app.yml'],['migrate','com01-renewal-evidence-migrate.yml']]){
 const actual=cfg(['-f',root+'/ops/releases/'+file]),expected=structuredClone(previous);
 expected.services[service].image=now;
 assert.ok(isDeepStrictEqual(actual,expected),'UNRELATED_COMPOSE_DIFF_'+service);
}
const image=JSON.parse(docker(['image','inspect',now]))[0];
assert.equal(image.Config.Labels['org.opencontainers.image.revision'],
 'ee7c9928602ad34f64b4bf489c31d8c9bf65efe4');
for(const k of[
 'org.ozzyl.com01.renewal-evidence-readonly',
 'org.ozzyl.com01.lifecycle-readonly','org.ozzyl.gl05az.readonly',
 'org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build',
 'org.ozzyl.off01.g15-draft'])assert.equal(image.Config.Labels[k],'true');
const count=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(count,'275');
console.log(JSON.stringify({status:'COM01_RENEWAL_READONLY_SCOPED_PREFLIGHT_PASS',
 existingOverlays:files.length,onlyAppAndMigrationImageChanged:true,
 exactBase:old,dbLedger:275,existingEnvironmentPreserved:true,productionChanged:false}));
