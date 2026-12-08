/** GL05AX — preflight only. Exact current CP79 image; no Production mutation. */
import{execFileSync,spawnSync}from'node:child_process';
import{createHash}from'node:crypto';
import{readFileSync,existsSync}from'node:fs';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05ax-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const prior='ozzyl-billing:com02-cp79-commission-audit-20261208';
const next='ozzyl-billing:gl05ax-owner-ap-config-only-20261208';
const sql286='286_gl_supplier_ap_liability_mapping_config_only.sql';
process.loadEnvFile(envFile);
const env={...process.env};
const docker=(args,timeout=40000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:14e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,prior,'GL05AX_RUNNING_IMAGE_DRIFT');
assert.equal(app.State.Health?.Status,'healthy','GL05AX_APP_UNHEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','GL05AX_POSTGRES_UNHEALTHY');
const vars=Object.fromEntries((app.Config.Env??[]).map(v=>[
 v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
const required={
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',ENABLE_G07_CYCLE_COUNT:'true',
 ENABLE_G08_PRODUCT_VARIANTS:'true',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
};
for(const[k,v]of Object.entries(required))assert.equal(vars[k],v,'GL05AX_FLAG_'+k);
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const oldFiles=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(oldFiles.length>=77&&oldFiles.every(f=>existsSync(f)),'GL05AX_BASE_COMPOSE_INCOMPLETE');
const base=['compose','--env-file',envFile,...oldFiles.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(docker([...base,...extra,'--profile','setup','config','--format','json'],65000));
const before=config([]);
const appConfig=config(['-f',root+'/ops/releases/gl05ax-app.yml']);
const expectApp=structuredClone(before);expectApp.services.app.image=next;
assert.ok(isDeepStrictEqual(appConfig,expectApp),'GL05AX_UNRELATED_APP_COMPOSE_CHANGE');
const migConfig=config(['-f',root+'/ops/releases/gl05ax-migrate.yml']);
const expectMig=structuredClone(before);expectMig.services.migrate.image=next;
assert.ok(isDeepStrictEqual(migConfig,expectMig),'GL05AX_UNRELATED_MIGRATE_COMPOSE_CHANGE');
const image=inspect(next),labels=image.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],
 '1503e7693c62c6520d5ef11046ef5ee19ff68578');
for(const key of ['org.ozzyl.gl05ax.config_only','org.ozzyl.gl05au.readonly',
 'org.ozzyl.com02.cp79.readonly','org.ozzyl.off01.g15-shop-optin',
 'org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build'])
 assert.equal(labels[key],'true','GL05AX_MISSING_IMAGE_LABEL_'+key);
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'271');
assert.equal(sql("SELECT count(*) FROM schema_migrations WHERE filename='"+sql286+"'"),'0');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
assert.equal(sql("SELECT count(*) FROM gl_payment_mapping_revisions"),'0');
const h=createHash('sha256').update(readFileSync(root+'/sql/'+sql286)).digest('hex');
assert.match(h,/^[0-9a-f]{64}$/);
const evidence=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,encoding:'utf8',timeout:25000});
assert.equal(evidence.status,0,'GL05AX_PAIRED_BACKUP_NOT_VERIFIED');
const mark=JSON.parse(evidence.stdout);
assert.equal(mark.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.ok(mark.privateMediaJoinedRestoreEvidence&&mark.encryptedDbRestoreEvidence);
const age=Date.now()-Date.parse(mark.latestUtc);
assert.ok(age>=0&&age<12*3600000,'GL05AX_BACKUP_TOO_OLD_FOR_SCHEMA_CHANGE');
const ready=await fetch('http://127.0.0.1:18788/api/ready');
assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);
console.log(JSON.stringify({
 status:'GL05AX_CONFIG_ONLY_PREFLIGHT_PASS',priorImage:prior,candidateImage:next,
 baseComposeOverlays:oldFiles.length,appDiffOnlyImage:true,migratorDiffOnlyImage:true,
 sql286Sha256:h,expectedMigrationLedger:271,pairedBackupRestored:true,
 backupAgeHours:Number((age/3600000).toFixed(2)),gl05auAndCp79Preserved:true,
 g07g08AndG12g15Preserved:true,productionChanged:false
}));
