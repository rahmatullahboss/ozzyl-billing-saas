import{execFileSync}from'node:child_process';
import{existsSync}from'node:fs';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-offline-safe-draft-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);const env={...process.env};
const docker=args=>execFileSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:30000,maxBuffer:8e6}).trim();
const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
const db=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(app.Config.Image,'ozzyl-billing:gl05av-owner-ap-review-20261208');
assert.equal(app.State.Health?.Status,'healthy');assert.equal(db.State.Health?.Status,'healthy');
const vars=Object.fromEntries((app.Config.Env??[]).map(v=>[v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
assert.equal(vars.OZZYL_INVENTORY_ROLLOUT,'ALL_SHOPS');
assert.equal(vars.DEALER_PLATFORM_ENABLED,'true');
assert.notEqual(vars.OZZYL_G12_HOLD_ENABLED,'true');
assert.notEqual(vars.OZZYL_G15_OFFLINE_ENABLED,'true');
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const files=(app.Config.Labels['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=73&&files.every(f=>existsSync(f)));
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(docker([...base,...extra,'--profile','setup','config','--format','json']));
const before=config([]);
const rootOverride=root+'/ops/releases/';
const appAfter=config(['-f',rootOverride+'off01-g15-optin-app.yml']);
const expected=structuredClone(before);
expected.services.app.image='ozzyl-billing:off01-g15-shop-optin-20261208';
expected.services.app.environment.OZZYL_G12_HOLD_ENABLED='true';
expected.services.app.environment.OZZYL_G15_OFFLINE_ENABLED='true';
assert.ok(isDeepStrictEqual(appAfter,expected),'UNRELATED_COMPOSE_APP_CHANGE');
const migrationAfter=config(['-f',rootOverride+'off01-g15-optin-migrate.yml']);
const expectedMigration=structuredClone(before);
expectedMigration.services.migrate.image='ozzyl-billing:off01-g15-shop-optin-20261208';
assert.ok(isDeepStrictEqual(migrationAfter,expectedMigration),'UNRELATED_COMPOSE_MIGRATION_CHANGE');
const image=JSON.parse(docker(['image','inspect','ozzyl-billing:off01-g15-shop-optin-20261208']))[0];
assert.equal(image.Config.Labels['org.opencontainers.image.revision'],'3f631b59a8306d7c8d23ae3fbb28c9a14ed33ca1');
assert.equal(image.Config.Labels['org.ozzyl.gl05av.readonly'],'true');
assert.equal(image.Config.Labels['org.ozzyl.inventory.g07-build'],'true');
assert.equal(image.Config.Labels['org.ozzyl.inventory.g08-build'],'true');
console.log(JSON.stringify({status:'OFF01_SHOP_DRAFT_SCOPED_PREFLIGHT_PASS',
 existingComposeOverlays:files.length,appImageChanged:true,
 appOnlyTwoNonfinancialDraftFlagsAdded:true,migratorImageOnly:true,
 priorGl05ReadOnlyPreserved:true,g07g08Preserved:true,productionChanged:false}));
