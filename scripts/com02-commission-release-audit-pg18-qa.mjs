import assert from'node:assert/strict';
import{randomBytes}from'node:crypto';
import{execFileSync}from'node:child_process';
import{setTimeout as sleep}from'node:timers/promises';
import pg from'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('ISOLATED_QA_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','DEALER_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[key])throw Error('EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+key);
const token=randomBytes(5).toString('hex'),container='com02-audit-'+token;
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex');
const db='com02auditqa';
const docker=a=>execFileSync('docker',a,{encoding:'utf8',timeout:30000,
 stdio:['ignore','pipe','pipe'],maxBuffer:2e6}).trim();
let started=false,admin=null;
try{
 docker(['run','--rm','-d','--pull=never','--name',container,
  '--publish','127.0.0.1::5432','-e','POSTGRES_DB='+db,
  '-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',container,'5432/tcp']))?.[1];
 assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+db;
 for(let n=0;n<80;n++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:900});
  try{await c.connect();admin=c;break;}catch{await c.end().catch(()=>{});await sleep(220);}
 }
 assert.ok(admin);
 assert.equal((await admin.query("SELECT to_regclass('public.schema_migrations') AS present")).rows[0].present,null);
 await admin.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{
  NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+db,
  DATABASE_APP_PASSWORD:appPassword
 });
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.length,271);
 await migrate();
 const ledger=(await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(ledger.length,271);
 await migrate();
 assert.deepEqual((await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,ledger);
 console.log('COM02_COMMISSION_AUDIT_271_PG18_CANONICAL_APPLY_REPLAY_PASS');

 const {listCommissionReleaseAudit}=await import('../src/dealer/commission-release-audit.ts');
 assert.equal((await admin.query("SELECT has_table_privilege('ozzyl_dealer_platform','public.saas_manual_collection_receipts','SELECT') allowed")).rows[0].allowed,true);
 assert.equal((await admin.query("SELECT has_table_privilege('ozzyl_dealer_platform','public.saas_manual_receipt_refunds','SELECT') allowed")).rows[0].allowed,true);
 await admin.query('SET ROLE ozzyl_dealer_platform');
 try{
  const output=await listCommissionReleaseAudit(admin,undefined,20);
  assert.deepEqual(output.items,[]);
  assert.equal(output.eligibleForPosting,0);
  assert.equal(output.earningPosted,false);
  assert.equal(output.payoutAuthorized,false);
  assert.equal(output.certifiedProviderSettlement,false);
 }finally{await admin.query('RESET ROLE');}
 const totals=(await admin.query(`
  SELECT
   (SELECT count(*)::int FROM saas_manual_collection_receipts) receipts,
   (SELECT count(*)::int FROM dealer_commission_eligibility_previews) previews,
   (SELECT count(*)::int FROM saas_manual_receipt_refunds) refunds,
   (SELECT count(*)::int FROM dealers) dealers
 `)).rows[0];
 assert.deepEqual(totals,{receipts:0,previews:0,refunds:0,dealers:0});
 console.log('COM02_COMMISSION_AUDIT_REAL_RESTRICTED_ROLE_READONLY_NO_FINANCIAL_WRITE_PASS');
}finally{
 await admin?.end().catch(()=>{});
 if(started)docker(['rm','-f',container]);
}
