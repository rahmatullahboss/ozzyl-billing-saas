/** GL05BO independent, repeatable LIVE verification, no DB/app writes.
 * Financial posting is deliberately OFF. Never print credentials or PII.
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const sql=q=>execFileSync('docker',['exec','ozzyl-billing-postgres-1',
 'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner',
 '-d','ozzyl_billing','-c',q],{cwd:root,encoding:'utf8',timeout:15000}).trim();
const inspect=id=>JSON.parse(execFileSync('docker',['inspect',id],
 {cwd:root,encoding:'utf8',timeout:15000}))[0];
const app=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
const image='ozzyl-billing:gl05bn-receipt-picker-20261211';
const sha='629c79cf3cb6257f1d12cc21badd057e8468161b';
assert.equal(app.Config.Image,image,'GL05BO_NOT_LIVE');
assert.equal(app.Config.Labels['org.opencontainers.image.revision'],sha,'SOURCE_DRIFT');
assert.equal(app.State.Health?.Status,'healthy');
assert.equal(pg.State.Health?.Status,'healthy');
assert.equal(app.HostConfig.ReadonlyRootfs,true);
assert.equal(app.HostConfig.Init,true);
assert.deepEqual(app.HostConfig.CapDrop,['ALL']);
assert.ok(app.HostConfig.SecurityOpt.includes('no-new-privileges:true'));
assert.equal(app.HostConfig.Privileged,false);
const env=Object.fromEntries(app.Config.Env.map(x=>{
 const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];
}));
for(const [k,v] of Object.entries({
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G15_OFFLINE_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(env[k],v);
assert.notEqual(env.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
const overlays=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(overlays.length>=95&&overlays.every(existsSync));
assert.ok(overlays.includes('/data/pos/ozzyl-billing-production/compose.gl05bo-runtime-parity-20261211.yml'));
const sql300='300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql';
const digest=createHash('sha256').update(readFileSync(root+'/sql/'+sql300)).digest('hex');
assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'286');
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+sql300+"'"),digest);
const deny=[
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')",
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_payment_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_return_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_refund_candidate(uuid,uuid)','EXECUTE')"
];
for(const q of deny)assert.equal(sql(q),'f','FINANCE_JOURNAL_GRANT_EXPOSED');
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.gl_journal_entries'::regclass"),'t');
const get=async path=>{
 const r=await fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(6000)});
 return r;
};
const r=await get('/api/ready');
assert.equal(r.status,200);
assert.equal((await r.json()).ok,true);
const shop='44444444-4444-4444-8444-444444444444';
for(const endpoint of [
 '/api/shops/'+shop+'/accounting/supplier-ap-receipts',
 '/api/shops/'+shop+'/accounting/supplier-ap-reconciliation/55555555-5555-4555-8555-555555555555',
 '/api/shops/'+shop+'/accounting/all-account-mapping'
])assert.equal((await get(endpoint)).status,401);
const dealer=await get('/api/public/dealer-program');
assert.equal(dealer.status,200);
assert.equal((await dealer.json()).applicationEnabled,false);
const backup=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,encoding:'utf8',timeout:16000});
const backupStatus=backup.status===0?'VERIFIED_FRESH':'STALE_OR_NOT_PROVEN';
const report={
 status:'GL05BO_LIVE_READONLY_VERIFIED',
 image,sourceSha:sha,applicationHealthy:true,postgresHealthy:true,
 schemaMigrations:286,glRlsForced:true,financeAppPostingGrants:false,
 ownerEndpointsAnonymousDenied:true,dealerPublicApplicationEnabled:false,
 backupStatus,overlayCount:overlays.length,productionWrites:0
};
console.log(JSON.stringify(report));
