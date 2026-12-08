/** GL05AY: read-only release preflight, no merchant/system mutation. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync,existsSync}from'node:fs';
import{createHash}from'node:crypto';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05ay-schema-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const prior='ozzyl-billing:gl05ax-owner-ap-config-only-20261208';
const image='ozzyl-billing:gl05ay-restricted-grn-ap-engine-20261208';
const source='287_gl_verified_original_purchase_ap_post_restricted.sql';
process.loadEnvFile(envFile);const env={...process.env};
const docker=(args,timeout=45000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:14e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,prior,'GL05AY_LIVE_IMAGE_CHANGED');
assert.equal(app.State.Health?.Status,'healthy','GL05AY_LIVE_APP_UNHEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','GL05AY_LIVE_PG_UNHEALTHY');
const vars=Object.fromEntries(app.Config.Env.map(s=>{
 const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];
}));
for(const[k,v]of Object.entries({
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(vars[k],v,'GL05AY_FLAG_CHANGED_'+k);
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=78&&files.every(f=>existsSync(f)),'GL05AY_COMPOSE_INCOMPLETE');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const compose=extra=>JSON.parse(docker([...base,...extra,'--profile','setup','config','--format','json'],60000));
const priorConfig=compose([]);
const afterConfig=compose(['-f',root+'/ops/releases/gl05ay-restricted-migrate.yml']);
const expected=structuredClone(priorConfig);
expected.services.migrate.image=image;
assert.ok(isDeepStrictEqual(expected,afterConfig),'GL05AY_UNRELATED_COMPOSE_DIFF');
const img=inspect(image),labels=img.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],
 '3b24ea45f632804ac6b68f8ab115da409e698ba2');
for(const key of ['org.ozzyl.gl05ay.restricted_engine','org.ozzyl.gl05ax.config_only',
 'org.ozzyl.gl05au.readonly','org.ozzyl.com02.cp79.readonly',
 'org.ozzyl.off01.g15-shop-optin','org.ozzyl.inventory.g07-build',
 'org.ozzyl.inventory.g08-build'])
 assert.equal(labels[key],'true','GL05AY_IMAGE_PARENT_LABEL_'+key);
const localSha=createHash('sha256').update(readFileSync(root+'/sql/'+source)).digest('hex');
const imageSha=docker(['run','--rm','--network','none','--entrypoint','sha256sum',
 image,'dist/sql/'+source]).split(/\s+/)[0];
assert.equal(imageSha,localSha,'GL05AY_SQL287_IMAGE_CHECKSUM_DRIFT');
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql',
 '-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner',
 '-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'272');
const previous='286_gl_supplier_ap_liability_mapping_config_only.sql';
const priorSha=createHash('sha256').update(readFileSync(root+'/sql/'+previous)).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='"+previous+"'"),priorSha);
assert.equal(sql("SELECT count(*) FROM schema_migrations WHERE filename='"+source+"'"),'0');
assert.equal(sql("SELECT to_regprocedure('public.g17_post_verified_purchase_ap_engine(uuid,uuid)') IS NULL"),'t');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'GL05AY_BACKUP_NOT_RESTORED_AND_FRESH');
const marker=JSON.parse(backup.stdout);
assert.equal(marker.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.ok(marker.privateMediaJoinedRestoreEvidence&&marker.encryptedDbRestoreEvidence);
const hours=(Date.now()-Date.parse(marker.latestUtc))/3600000;
assert.ok(hours>=0&&hours<12,'GL05AY_BACKUP_TOO_OLD');
const ready=await fetch('http://127.0.0.1:18788/api/ready');
assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);
console.log(JSON.stringify({
 status:'GL05AY_RESTRICTED_SCHEMA_PREFLIGHT_PASS',
 runningApp:prior,migrationImage:image,
 originalComposeOverlays:files.length,migratorImageOnly:true,
 journalEngineNotYetInstalled:true,schemaReceipts:272,
 sql287Sha256:localSha,pairedRestoreVerified:true,
 backupAgeHours:Number(hours.toFixed(2)),
 featureFlagsPreserved:true,productionChanged:false
}));
