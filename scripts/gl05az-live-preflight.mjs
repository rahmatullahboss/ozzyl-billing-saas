/** GL05AZ: read-only preflight for SQL288 and image-only Owner UI release. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync,existsSync}from'node:fs';
import{createHash}from'node:crypto';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05az-release-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production',
 oldImage='ozzyl-billing:gl05ax-owner-ap-config-only-20261208',
 newImage='ozzyl-billing:gl05az-owner-ap-journal-readback-20261208',
 sql288='288_gl_grn_ap_journal_readback_readonly.sql',
 sql287='287_gl_verified_original_purchase_ap_post_restricted.sql';
process.loadEnvFile(envFile);
const env={...process.env};
const docker=(args,timeout=45000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:15e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,oldImage,'GL05AZ_PREVIOUS_IMAGE_DRIFT');
assert.equal(app.State.Health?.Status,'healthy','GL05AZ_APP_UNHEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','GL05AZ_POSTGRES_UNHEALTHY');
const vars=Object.fromEntries(app.Config.Env.map(v=>{
 const i=v.indexOf('=');return[v.slice(0,i),v.slice(i+1)]
}));
for(const[k,v]of Object.entries({
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',ENABLE_G07_CYCLE_COUNT:'true',
 ENABLE_G08_PRODUCT_VARIANTS:'true',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(vars[k],v,'GL05AZ_FLAG_CHANGED_'+k);
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=78&&files.every(f=>existsSync(f)),'GL05AZ_COMPOSE_CHAIN_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const config=extra=>JSON.parse(docker([...base,...extra,'--profile','setup','config','--format','json'],70000));
const before=config([]);
for(const [kind,over]of [['app','gl05az-readback-app.yml'],['migrate','gl05az-readback-migrate.yml']]){
 const after=config(['-f',root+'/ops/releases/'+over]);
 const expected=structuredClone(before);expected.services[kind].image=newImage;
 assert.ok(isDeepStrictEqual(expected,after),'GL05AZ_UNRELATED_COMPOSE_DIFF_'+kind);
}
const img=inspect(newImage),labels=img.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],
 'aa9de9c9440a2ab4d54339f9122a4c04c9c6c2de');
for(const key of ['org.ozzyl.gl05az.readonly','org.ozzyl.gl05ay.restricted_engine',
 'org.ozzyl.gl05ax.config_only','org.ozzyl.gl05au.readonly',
 'org.ozzyl.com02.cp79.readonly','org.ozzyl.off01.g15-shop-optin',
 'org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build'])
 assert.equal(labels[key],'true','GL05AZ_PARENT_IMAGE_LABEL_'+key);
const sha=file=>createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
for(const file of [sql287,sql288]){
 const imageSha=docker(['run','--rm','--network','none','--entrypoint','sha256sum',
  newImage,'dist/sql/'+file]).split(/\s+/)[0];
 assert.equal(imageSha,sha(file),'GL05AZ_SQL_IMAGE_HASH_DRIFT_'+file);
}
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'273');
assert.equal(sql("SELECT filename FROM schema_migrations ORDER BY filename DESC LIMIT 1"),sql287);
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='"+sql287+"'"),sha(sql287));
assert.equal(sql("SELECT count(*) FROM schema_migrations WHERE filename='"+sql288+"'"),'0');
assert.equal(sql("SELECT to_regprocedure('public.g17_grn_ap_journal_readback(uuid,uuid)') IS NULL"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],{
 cwd:root,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'GL05AZ_PAIRED_BACKUP_REQUIRED');
const marker=JSON.parse(backup.stdout);
assert.equal(marker.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.ok(marker.privateMediaJoinedRestoreEvidence&&marker.encryptedDbRestoreEvidence);
const hours=(Date.now()-Date.parse(marker.latestUtc))/3600000;
assert.ok(hours>=0&&hours<12,'GL05AZ_BACKUP_TOO_OLD');
const ready=await fetch('http://127.0.0.1:18788/api/ready');
assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);
console.log(JSON.stringify({status:'GL05AZ_OWNER_READBACK_RELEASE_PREFLIGHT_PASS',
 previousImage:oldImage,candidate:newImage,originalComposeOverlays:files.length,
 appChangeOnlyImage:true,migratorChangeOnlyImage:true,
 migrationReceipts:273,newSqlNotApplied:true,sql288Sha256:sha(sql288),
 pairedBackupRestore:true,backupAgeHours:Number(hours.toFixed(2)),
 restrictedPostingStillDenied:true,g07g08AndG12g15AndCp79Preserved:true,
 productionChanged:false}));
