import{execFileSync}from'node:child_process';
import{existsSync}from'node:fs';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-com02-net-commission-audit-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
assert.ok(existsSync(envFile),'PRODUCTION_ENV_MISSING');
process.loadEnvFile(envFile);
const env={...process.env},run=(args,timeout=30000)=>execFileSync('docker',args,
 {cwd:root,env,encoding:'utf8',timeout,maxBuffer:12e6}).trim();
const app=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0];
const oldImage='ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208',
 newImage='ozzyl-billing:com02-cp79-commission-audit-20261208';
assert.equal(app.Config.Image,oldImage);
assert.equal(app.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const runtime=Object.fromEntries(app.Config.Env.map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
assert.equal(runtime.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(runtime.OZZYL_G12_HOLD_ENABLED,'true');
assert.equal(runtime.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.equal(runtime.DEALER_PLATFORM_ENABLED,'true');
assert.ok(runtime.DEALER_DATABASE_URL,'DEDICATED_DEALER_CREDENTIAL_MISSING');
assert.notEqual(runtime.DEALER_COMMISSION_AUDIT_ENABLED,'true');
assert.notEqual(runtime.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(runtime)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=runtime.APP_ORIGIN;
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=75&&files.every(f=>existsSync(f)),'PRODUCTION_COMPOSE_LINEAGE_NOT_AVAILABLE');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(run([...base,...extra,'--profile','setup','config','--format','json']));
const before=config([]),after=config(['-f',root+'/ops/releases/com02-cp79-readonly-app.yml']);
const expected=structuredClone(before);
expected.services.app.image=newImage;
expected.services.app.environment.DEALER_COMMISSION_AUDIT_ENABLED='true';
assert.ok(isDeepStrictEqual(after,expected),'UNRELATED_COMPOSE_CONFIG_CHANGE');
const image=JSON.parse(run(['image','inspect',newImage]))[0];
assert.equal(image.Config.Labels['org.opencontainers.image.revision'],'73e2e3d53d237a50436e3570e40dccdf08161c98');
for(const x of ['org.ozzyl.com02.cp79.readonly','org.ozzyl.gl05au.readonly',
 'org.ozzyl.off01.g15-shop-optin','org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build'])
 assert.equal(image.Config.Labels[x],'true','MISSING_RELEASE_LABEL_'+x);
const ledger=run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT count(*) FROM schema_migrations']);
assert.equal(ledger,'271','MIGRATION_STATE_CHANGED');
console.log(JSON.stringify({status:'CP79_IMAGE_ONLY_PREFLIGHT_PASS',
 currentImage:oldImage,nextImage:newImage,priorOverlays:files.length,
 onlyAppImageAndReadOnlyFlag:true,g15:true,g12:true,gl05au:true,g07g08:true,
 dealerPublicApplication:false,pgLedger:271,liveChanges:false}));
