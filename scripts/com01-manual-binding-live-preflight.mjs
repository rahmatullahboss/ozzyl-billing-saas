import{execFileSync}from'node:child_process';
import{existsSync}from'node:fs';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-source-binding-release-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
assert.ok(existsSync(envFile),'PRODUCTION_ENV_NOT_FOUND');
process.loadEnvFile(envFile);const env={...process.env};
const run=(args,t=30000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout:t,maxBuffer:10e6}).trim();
const app=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0];
const old='ozzyl-billing:gl05bb-journal-receipt-digest-20261208',
 next='ozzyl-billing:com01-manual-receipt-binding-20261208';
assert.equal(app.Config.Image,old);
assert.equal(app.State.Health?.Status,'healthy');assert.equal(db.State.Health?.Status,'healthy');
const values=Object.fromEntries(app.Config.Env.map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
for(const[k,v]of Object.entries(values)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=values.APP_ORIGIN;
assert.equal(values.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(values.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(values.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(values.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(values.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
assert.notEqual(values.COM01_MANUAL_SOURCE_BINDING_ENABLED,'true');
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=80&&files.every(x=>existsSync(x)),'COMPOSE_LINEAGE_INVALID');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const cfg=extra=>JSON.parse(run([...base,...extra,'--profile','setup','config','--format','json']));
const prior=cfg([]);
for(const[service,file]of[['app','com01-manual-binding-app.yml'],['migrate','com01-manual-binding-migrate.yml']]){
 const after=cfg(['-f',root+'/ops/releases/'+file]),expected=structuredClone(prior);
 expected.services[service].image=next;
 assert.ok(isDeepStrictEqual(after,expected),'UNRELATED_COMPOSE_CHANGE_'+service);
}
const image=JSON.parse(run(['image','inspect',next]))[0];
assert.equal(image.Config.Labels['org.opencontainers.image.revision'],
 '4ae872455556f06adb9245b9e3d9974004b9e595');
for(const label of['org.ozzyl.com01.manual-receipt-binding-default-off',
 'org.ozzyl.gl05bb.readonly','org.ozzyl.inventory.g07-build',
 'org.ozzyl.inventory.g08-build','org.ozzyl.off01.g15-draft'])
 assert.equal(image.Config.Labels[label],'true','IMAGE_LINEAGE_LABEL_MISSING_'+label);
const sql=q=>run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'278');
assert.equal(sql("SELECT count(*) FROM schema_migrations WHERE filename='292_gl_recompute_grn_ap_journal_receipt_readonly.sql'"),'1');
assert.equal(sql("SELECT to_regclass('public.platform_subscription_manual_receipt_links') IS NULL"),'t');
console.log(JSON.stringify({status:'COM01_MANUAL_LINK_IMAGE_ONLY_PREFLIGHT_PASS',
 previousOverlays:files.length,existingImage:old,
 onlyAppAndMigratorImagesChanged:true,sql292Present:true,
 ledgerBefore:278,sourceBindingPostDefaultOff:true,
 gl05bbAndG15Preserved:true,productionChanged:false}));
