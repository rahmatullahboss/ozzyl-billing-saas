/** GL05BD SQL295 Owner read-only supplier return carrying cost: exact current GL05BC Production admission. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync,existsSync}from'node:fs';
import{createHash}from'node:crypto';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05bd-release-20261209';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const oldImage='ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209';
const newImage='ozzyl-billing:gl05bd-supplier-return-carrying-cost-20261209';
const oldFile='294_gl_grn_ap_adjustment_recorded_source_readonly.sql';
const newFile='295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql';
process.loadEnvFile(envFile);
const env={...process.env};
const docker=(args,timeout=48000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:16e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const app=inspect('ozzyl-billing-app-1'),db=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,oldImage,'GL05BD_COM01_IMAGE_CHANGED');
assert.equal(app.State.Health?.Status,'healthy','GL05BD_APP_UNHEALTHY');
assert.equal(db.State.Health?.Status,'healthy','GL05BD_POSTGRES_UNHEALTHY');
const vars=Object.fromEntries(app.Config.Env.map(x=>{
 const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];
}));
for(const[k,v]of Object.entries({
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(vars[k],v,'GL05BD_COM01_FLAG_CHANGED_'+k);
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=84&&files.every(f=>existsSync(f)),'GL05BD_COM01_OVERLAY_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const compose=ext=>JSON.parse(docker([...base,...ext,'--profile','setup','config','--format','json'],72000));
const current=compose([]);
for(const [kind,over]of [['migrate','gl05bd-migrate.yml'],['app','gl05bd-app.yml']]){
 const expected=structuredClone(current);
 expected.services[kind].image=newImage;
 assert.ok(isDeepStrictEqual(compose(['-f',root+'/ops/releases/'+over]),expected),
 'GL05BD_COM01_UNRELATED_COMPOSE_DIFF_'+kind);
}
const candidate=inspect(newImage),labels=candidate.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],
 'c4e51332510e527f590e69e97a66d2f35bd4f188');
assert.equal(labels['org.ozzyl.gl05bd.return-cost-readonly'],'true');
for(const key of ['org.ozzyl.com01.renewal-evidence-readonly',
 'org.ozzyl.com01.manual-receipt-binding-default-off','org.ozzyl.gl05bc.adjustment-readonly','org.ozzyl.com01.lifecycle-readonly','org.ozzyl.gl05ba.source-digest-readonly','org.ozzyl.gl05az.readonly',
 'org.ozzyl.gl05ay.restricted_engine',
 'org.ozzyl.com02.cp79.readonly','org.ozzyl.off01.g15-shop-optin',
 'org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build'])
 assert.equal(labels[key],'true','GL05BD_PARENT_FEATURE_LOST_'+key);
const sha=file=>createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
const imageSha=docker(['run','--rm','--network','none','--entrypoint','sha256sum',
 newImage,'dist/sql/'+newFile]).split(/\s+/)[0];
assert.equal(imageSha,sha(newFile),'GL05BD_SQL295_IMAGE_HASH_MISMATCH');
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'280');
assert.equal(sql('SELECT filename FROM public.schema_migrations ORDER BY filename DESC LIMIT 1'),oldFile);
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+oldFile+"'"),sha(oldFile));
assert.equal(sql("SELECT count(*) FROM public.schema_migrations WHERE filename='"+newFile+"'"),'0');
assert.equal(sql("SELECT to_regprocedure('public.g17_grn_ap_supplier_return_cost_readback(uuid,uuid)') IS NULL"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,encoding:'utf8',timeout:23000});
assert.equal(backup.status,0,'GL05BD_NO_PAIRED_RESTORED_BACKUP');
const marker=JSON.parse(backup.stdout);
assert.equal(marker.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.ok(marker.privateMediaJoinedRestoreEvidence&&marker.encryptedDbRestoreEvidence);
const hours=(Date.now()-Date.parse(marker.latestUtc))/3600000;
assert.ok(hours>=0&&hours<12,'GL05BD_PAIRED_BACKUP_EXPIRED');
const ready=await fetch('http://127.0.0.1:18788/api/ready');
assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);
console.log(JSON.stringify({
 status:'GL05BD_RETURN_COST_READONLY_PREFLIGHT_PASS',
 baseImage:oldImage,candidate:newImage,
 currentComposeOverlays:files.length,appOnlyImageDiff:true,migratorOnlyImageDiff:true,
 canonicalBefore:280,gl05bcSql294ChecksumVerified:true,
 sql295Sha256:sha(newFile),pairedBackupVerified:true,
 backupAgeHours:Number(hours.toFixed(2)),restrictedWriterDenied:true,
 prodModified:false
}));
