/** GL05BB SQL292 journal receipt readback: exact current GL05BA Production admission. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync,existsSync}from'node:fs';
import{createHash}from'node:crypto';
import{isDeepStrictEqual}from'node:util';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05bb-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const oldImage='ozzyl-billing:gl05ba-original-grn-source-digest-20261208';
const newImage='ozzyl-billing:gl05bb-journal-receipt-digest-20261208';
const oldFile='291_gl_recompute_original_grn_ap_source_digest_readonly.sql';
const newFile='292_gl_recompute_grn_ap_journal_receipt_readonly.sql';
process.loadEnvFile(envFile);
const env={...process.env};
const docker=(args,timeout=48000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:16e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const app=inspect('ozzyl-billing-app-1'),db=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,oldImage,'GL05BB_GL05BA_IMAGE_CHANGED');
assert.equal(app.State.Health?.Status,'healthy','GL05BB_APP_UNHEALTHY');
assert.equal(db.State.Health?.Status,'healthy','GL05BB_POSTGRES_UNHEALTHY');
const vars=Object.fromEntries(app.Config.Env.map(x=>{
 const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];
}));
for(const[k,v]of Object.entries({
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(vars[k],v,'GL05BB_COM01_FLAG_CHANGED_'+k);
assert.notEqual(vars.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=81&&files.every(f=>existsSync(f)),'GL05BB_COM01_OVERLAY_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const compose=ext=>JSON.parse(docker([...base,...ext,'--profile','setup','config','--format','json'],72000));
const current=compose([]);
for(const [kind,over]of [['migrate','gl05bb-migrate.yml'],['app','gl05bb-app.yml']]){
 const expected=structuredClone(current);
 expected.services[kind].image=newImage;
 assert.ok(isDeepStrictEqual(compose(['-f',root+'/ops/releases/'+over]),expected),
 'GL05BB_COM01_UNRELATED_COMPOSE_DIFF_'+kind);
}
const candidate=inspect(newImage),labels=candidate.Config.Labels??{};
assert.equal(labels['org.opencontainers.image.revision'],
 '159948ebb2f5eb4458f62eaf2d34df83f50f3df7');
assert.equal(labels['org.ozzyl.gl05bb.journal-receipt-readonly'],'true');
for(const key of ['org.ozzyl.com01.renewal-evidence-readonly',
 'org.ozzyl.com01.lifecycle-readonly','org.ozzyl.gl05ba.source-digest-readonly','org.ozzyl.gl05az.readonly',
 'org.ozzyl.gl05ay.restricted_engine',
 'org.ozzyl.com02.cp79.readonly','org.ozzyl.off01.g15-shop-optin',
 'org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build'])
 assert.equal(labels[key],'true','GL05BB_PARENT_FEATURE_LOST_'+key);
const sha=file=>createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
const imageSha=docker(['run','--rm','--network','none','--entrypoint','sha256sum',
 newImage,'dist/sql/'+newFile]).split(/\s+/)[0];
assert.equal(imageSha,sha(newFile),'GL05BB_SQL292_IMAGE_HASH_MISMATCH');
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'277');
assert.equal(sql('SELECT filename FROM public.schema_migrations ORDER BY filename DESC LIMIT 1'),oldFile);
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+oldFile+"'"),sha(oldFile));
assert.equal(sql("SELECT count(*) FROM public.schema_migrations WHERE filename='"+newFile+"'"),'0');
assert.equal(sql("SELECT to_regprocedure('public.g17_recompute_grn_ap_journal_receipt(uuid,uuid)') IS NULL"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,encoding:'utf8',timeout:23000});
assert.equal(backup.status,0,'GL05BB_NO_PAIRED_RESTORED_BACKUP');
const marker=JSON.parse(backup.stdout);
assert.equal(marker.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.ok(marker.privateMediaJoinedRestoreEvidence&&marker.encryptedDbRestoreEvidence);
const hours=(Date.now()-Date.parse(marker.latestUtc))/3600000;
assert.ok(hours>=0&&hours<12,'GL05BB_PAIRED_BACKUP_EXPIRED');
const ready=await fetch('http://127.0.0.1:18788/api/ready');
assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);
console.log(JSON.stringify({
 status:'GL05BB_JOURNAL_RECEIPT_READONLY_PREFLIGHT_PASS',
 baseImage:oldImage,candidate:newImage,
 currentComposeOverlays:files.length,appOnlyImageDiff:true,migratorOnlyImageDiff:true,
 canonicalBefore:277,gl05baSql291ChecksumVerified:true,
 sql292Sha256:sha(newFile),pairedBackupVerified:true,
 backupAgeHours:Number(hours.toFixed(2)),restrictedWriterDenied:true,
 prodModified:false
}));
