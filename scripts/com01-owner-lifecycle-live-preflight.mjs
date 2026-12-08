import{execFileSync}from'node:child_process';
import{existsSync}from'node:fs';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-lifecycle-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
assert.ok(existsSync(envFile));
process.loadEnvFile(envFile);const env={...process.env};
const docker=args=>execFileSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:30000,maxBuffer:8e6}).trim();
const original=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
const db=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(original.Config.Image,'ozzyl-billing:gl05az-owner-ap-journal-readback-20261208');
assert.equal(original.State.Health?.Status,'healthy');assert.equal(db.State.Health?.Status,'healthy');
const vars=Object.fromEntries(original.Config.Env.map(v=>[v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
assert.equal(vars.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(vars.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(vars.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(vars.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const files=(original.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=77&&files.every(f=>existsSync(f)),'COMPOSE_PROVENANCE_INVALID');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(docker([...base,...extra,'--profile','setup','config','--format','json']));
const old=config([]);
for(const [service,file] of [['app','com01-lifecycle-app.yml'],['migrate','com01-lifecycle-migrate.yml']]){
 const actual=config(['-f',root+'/ops/releases/'+file]),expected=structuredClone(old);
 expected.services[service].image='ozzyl-billing:com01-owner-lifecycle-20261208';
 assert.ok(isDeepStrictEqual(actual,expected),'UNRELATED_COMPOSE_DIFF_'+service);
}
const image=JSON.parse(docker(['image','inspect','ozzyl-billing:com01-owner-lifecycle-20261208']))[0];
assert.equal(image.Config.Labels['org.opencontainers.image.revision'],'4fa2ad4636dbb18ff6454e2056d314985767574d');
assert.equal(image.Config.Labels['org.ozzyl.com01.lifecycle-readonly'],'true');
for(const k of['org.ozzyl.gl05az.readonly','org.ozzyl.inventory.g07-build',
 'org.ozzyl.inventory.g08-build','org.ozzyl.off01.g15-draft'])
 assert.equal(image.Config.Labels[k],'true',k);
const count=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(count,'274','GL05AZ_SQL288_MUST_BE_ADMITTED_FIRST');
const exact=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-c',
 "SELECT count(*) FROM schema_migrations WHERE filename='288_gl_grn_ap_journal_readback_readonly.sql'"]);
assert.equal(exact,'1','GL05AZ_SQL288_RECEIPT_MISSING');
console.log(JSON.stringify({status:'COM01_OWNER_LIFECYCLE_IMAGE_ONLY_PREFLIGHT_PASS',
 priorOverlays:files.length,imageOnly:true,readOnly:true,gl05azPreserved:true,
 g12g15:true,inventoryAllShops:true,privateDealerGatesPreserved:true,expectedLedger:274,noProductionChange:true}));
