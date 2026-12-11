/** PRC01 production READ-ONLY gate. No production writes, env printing or backup activation. */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {MIGRATION_FILES} from '../src/migration-manifest.ts';
const root=process.cwd();
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const previous='ozzyl-billing:gl05bn-receipt-picker-20261211';
const target='ozzyl-billing:prc01-global-price-20261211';
const pending=['301_restaurant_feature_setting.sql','302_restaurant_floor_table.sql','303_restaurant_ticket_scaffold.sql',
 '304_hr_employee_master.sql','305_hr_attendance.sql','306_hr_leave_requests.sql','307_asset_register.sql',
 '308_crm_leads.sql','309_crm_lead_activities.sql','310_budget_plans.sql'];
if(!existsSync(envFile))throw Error('PRODUCTION_ENV_NOT_AVAILABLE');
process.loadEnvFile(envFile);
const env={...process.env};
const docker=(args,timeout=50000)=>execFileSync('docker',args,
 {cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:15e6}).trim();
const inspect=id=>JSON.parse(docker(['inspect',id]))[0];
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,previous,'PRODUCTION_IMAGE_DRIFT');
assert.equal(app.State.Health?.Status,'healthy','PRODUCTION_APP_UNHEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','PRODUCTION_PG_UNHEALTHY');
assert.equal(app.HostConfig.ReadonlyRootfs,true,'APP_ROOT_NO_LONGER_READONLY');
const runtime=Object.fromEntries(app.Config.Env.map(s=>{
 const idx=s.indexOf('=');return[s.slice(0,idx),s.slice(idx+1)];
}));
for(const [key,value] of Object.entries({OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true'}))
 assert.equal(runtime[key],value,'LIVE_FLAG_DRIFT_'+key);
for(const [key,value]of Object.entries(runtime)){env[key]=value;env['BILLING_'+key]=value;}
env.BILLING_PUBLIC_ORIGIN=runtime.APP_ORIGIN;
const lineage=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(lineage.length>85&&lineage.every(f=>existsSync(f)),'COMPOSE_LINEAGE_NOT_AVAILABLE');
const base=['compose','--env-file',envFile,...lineage.flatMap(f=>['-f',f]),'--profile','setup'];
const compose=args=>JSON.parse(docker([...base,...args,'config','--format','json'],70000));
const before=compose([]);
const appOverride=join(root,'ops/releases/prc01-global-price-app.yml');
const migrationOverride=join(root,'ops/releases/prc01-global-price-migrate.yml');
assert.ok(existsSync(appOverride)&&existsSync(migrationOverride));
const after=compose(['-f',appOverride,'-f',migrationOverride]);
const expected=structuredClone(before);
expected.services.app.image=target;expected.services.migrate.image=target;
assert.ok(isDeepStrictEqual(expected,after),'UNRELATED_COMPOSE_CONFIG_CHANGE');
const receiptRows=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-F','|','-v','ON_ERROR_STOP=1',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c','SELECT filename,checksum FROM schema_migrations ORDER BY filename']);
const ledger=receiptRows.split('\n').filter(Boolean).map(line=>line.split('|'));
assert.equal(ledger.length,286,'PRODUCTION_SCHEMA_RECEIPTS_CHANGED');
assert.deepEqual(ledger.map(x=>x[0]),[...MIGRATION_FILES].slice(0,ledger.length),'PRODUCTION_SCHEMA_NONPREFIX');
for(const [file,digest]of ledger){
 assert.equal(digest,createHash('sha256').update(readFileSync(join(root,'sql',file))).digest('hex'),'PRODUCTION_SCHEMA_CHECKSUM_DRIFT_'+file);
}
assert.deepEqual([...MIGRATION_FILES].slice(ledger.length),pending,'UNREVIEWED_NEW_MIGRATIONS');
const existing=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',"SELECT current_setting('server_version_num')"]);
assert.match(existing,/^18\d+/,'POSTGRES_MAJOR_VERSION_DRIFT');
const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'PAIRED_DB_MEDIA_BACKUP_UNAVAILABLE');
const marker=JSON.parse(backup.stdout);
assert.equal(marker.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
if(process.argv.includes('--image-built')){
 const image=inspect(target);
 assert.equal(image.Config.Labels?.['org.ozzyl.inventory.g07-build'],'true');
 assert.equal(image.Config.Labels?.['org.ozzyl.inventory.g08-build'],'true');
 assert.equal(image.Config.Labels?.['org.ozzyl.prc01.global-price'],'true');
}
console.log(JSON.stringify({status:'PRC01_RELEASE_PREFLIGHT_PASS',currentImage:previous,
 candidate:target,existingMigrationReceipts:ledger.length,pendingSchemaMigrations:pending,
 migrationChecksumsMatch:true,postgresMajor:18,composeOverlays:lineage.length,
 imageOnlyChanges:['app.image','migrate.image'],pairedBackupVerified:true,
 backupUtc:marker.latestUtc,appAndDatabaseHealthy:true,productionWrites:0}));
