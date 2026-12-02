// Read-only production-backup preflight: decrypt one already-verified R2 archive,
// restore to a random localhost-only disposable PostgreSQL container, run the
// current candidate migrations twice and compare historical financial records.
// Absolutely no query or migration is sent to the live PostgreSQL service.
import {randomBytes,createDecipheriv,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile,lstat,rm} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {resolve,dirname,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
import {verifyRestoredFinanceIntegrity} from './verify-finance-integrity.mjs';
import {restrictedRestoreRoleBootstrapSql,verifyRestrictedRestoreRoleEvidence} from './cp88-restored-role-bootstrap.mjs';
import {assertDealerRecoveryLineage} from './cp88-candidate-recovery-lineage.mjs';
import {verifyRestoredArchiveMigrationPrefix} from './cp88-archive-migration-prefix.mjs';
import {cp88ReviewCount,loadCP88ReviewPlan,stageCP88Review232} from './cp88-review232-plan.mjs';
import {restoreMediaArchive} from './cp88-media-restore-evidence.mjs';
import {
  archiveSnapshotInfo,expectedManifestFiles,expectedMigrationChecksum,
  verifyMigrationLedger,assertMigrationCommandResults
} from './cp87-backup-evidence.mjs';

if(process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production')throw Error('Local non-CI restore exercise only');
if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')throw Error('Production backup project guard failed');
const reviewCount=cp88ReviewCount();
const reviewMode=reviewCount!==0;
const recoveryStarted=Date.now();
const base=resolve(process.env.BILLING_BACKUP_DIR||'backups/production');
const fileArg=process.argv[2];
if(!fileArg)throw Error('Pass one local encrypted .pgc.gcm production backup');
const filename=resolve(fileArg);
const meta=await lstat(filename);
if(!filename.startsWith(base+sep)||!meta.isFile()||meta.isSymbolicLink()||
   !/ozzyl-billing-[0-9TZ:.-]+-[a-f0-9]{8}\.pgc\.gcm$/.test(filename.split(sep).at(-1)??'')||
   meta.size>256*1024*1024)throw Error('Not a verified local production backup file');
const rawKey=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
if(rawKey.length!==32)throw Error('Invalid encrypted-backup key configuration');
const ciphertext=await readFile(filename);
if(ciphertext.subarray(0,8).toString('ascii')!=='OZZYLB1!'||ciphertext.length<42)throw Error('Invalid backup envelope');
const decipher=createDecipheriv('aes-256-gcm',rawKey,ciphertext.subarray(8,20));
decipher.setAuthTag(ciphertext.subarray(ciphertext.length-16));
const dump=Buffer.concat([decipher.update(ciphertext.subarray(20,-16)),decipher.final()]);
if(dump.length<700)throw Error('Too-small decrypted PostgreSQL dump');
rawKey.fill(0);
const candidateRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const archiveInfo=archiveSnapshotInfo(filename);
const plan=reviewMode?loadCP88ReviewPlan(reviewCount):null;
const candidateFiles=plan?plan.files:expectedManifestFiles(
  await readFile(resolve(candidateRoot,'src/migration-manifest.ts'),'utf8'));
const candidateChecksums=plan?plan.checksums:await Promise.all(candidateFiles.map(async name=>
  expectedMigrationChecksum(await readFile(resolve(candidateRoot,'sql',name),'utf8'))));
const historicalFiles=reviewMode?candidateFiles.slice(0,72):candidateFiles;
const historicalChecksums=reviewMode?candidateChecksums.slice(0,72):candidateChecksums;
assertDealerRecoveryLineage(historicalFiles);
if(reviewMode){
 assert.equal(process.env.CP88_R2_QA_READONLY,'YES');
 assert.equal(process.env.NODE_ENV,'test');
 assert.match(process.env.CP88_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
 assert.equal(spawnSync('git',['rev-parse','HEAD'],{cwd:candidateRoot,encoding:'utf8'}).stdout.trim(),process.env.CP88_EXPECTED_SHA);
 const state=spawnSync('git',['status','--porcelain'],{cwd:candidateRoot,encoding:'utf8'});
 assert.equal(state.status,0);assert.equal(state.stdout.trim(),'');
 assert.match(base,/^\/tmp\/ozzyl-cp88-join-[^/]+$/);
 assert.equal(process.env.CP88_RESTORED_MEDIA_CIPHER,resolve(base,'private-media.mb1.gcm'));
}
const container='ozzyl-prodcopy-preflight-'+randomBytes(6).toString('hex');
const pwOwner=randomBytes(30).toString('base64url');
const pwApp=randomBytes(30).toString('base64url');
async function freePort(){
  const server=createServer();
  return new Promise((ok,fail)=>{
    server.once('error',fail);
    server.listen(0,'127.0.0.1',()=>{
      const value=server.address();
      if(!value||typeof value==='string'){server.close();fail(Error('No local port'));return;}
      server.close(()=>ok(value.port));
    });
  });
}
function execute(program,args,input,env,timeout=90000){
  const r=spawnSync(program,args,{cwd:candidateRoot,input,env,encoding:'buffer',
    timeout,maxBuffer:48*1024*1024});
  if(r.status!==0||r.error)throw Error(program+' isolated preflight failed: '+String(r.error??r.stderr?.toString('utf8').slice(-650)));
  return r.stdout?.toString('utf8').trim()??'';
}
const port=await freePort();
const qaEnv={
  PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,
  NODE_ENV:'test',EMAIL_PROVIDER:'smtp',APP_ORIGIN:'http://127.0.0.1',
  DATABASE_URL:'postgres://ozzyl_app:'+encodeURIComponent(pwApp)+'@127.0.0.1:'+port+'/ozzyl_billing',
  DATABASE_OWNER_URL:'postgres://ozzyl_owner:'+encodeURIComponent(pwOwner)+'@127.0.0.1:'+port+'/ozzyl_billing',
  DATABASE_APP_PASSWORD:pwApp
};
const financial={
  invoices:"SELECT count(*)::text||':'||coalesce(sum(total_minor),0)::text||':'||md5(coalesce(string_agg(id::text||':'||status||':'||total_minor::text,'|' ORDER BY id),'')) AS value FROM invoices",
  payments:"SELECT count(*)::text||':'||coalesce(sum(amount_minor),0)::text AS value FROM invoice_payments",
  products:"SELECT count(*)::text||':'||coalesce(sum(stock_on_hand),0)::text||':'||md5(coalesce(string_agg(id::text||':'||unit_price_minor::text||':'||stock_on_hand::text,'|' ORDER BY id),'')) AS value FROM catalog_products",
  movements:"SELECT count(*)::text||':'||md5(coalesce(string_agg(id::text||':'||kind||':'||delta_pieces::text,'|' ORDER BY id),'')) AS value FROM stock_movements",
  shopDefaults:"SELECT count(*)::text||':'||md5(coalesce(string_agg(id::text||':'||default_paper||':'||default_template,'|' ORDER BY id),'')) AS value FROM shops",
  audit:"SELECT count(*)::text AS value FROM audit_events",
  invoiceCounters:"SELECT count(*)::text||':'||md5(coalesce(string_agg(shop_id::text||':'||last_number::text,'|' ORDER BY shop_id),'')) AS value FROM invoice_sequences",
  discount:"SELECT count(*)::text||':'||coalesce(sum(discount_minor),0)::text||':'||md5(coalesce(string_agg(id::text||':'||discount_mode||':'||discount_rate_bps::text,'|' ORDER BY id),'')) AS value FROM invoices"
};
const optional={
  expenses:"SELECT count(*)::text||':'||coalesce(sum(amount_minor),0)::text||':'||coalesce(sum(paid_minor),0)::text AS value FROM expenses",
  refunds:"SELECT count(*)::text||':'||coalesce(sum(amount_minor),0)::text AS value FROM refund_records",
  taxSnapshots:"SELECT count(*)::text||':'||coalesce(sum(tax_minor),0)::text AS value FROM invoice_tax_snapshots",
  categories:"SELECT count(*)::text AS value FROM catalog_categories",
  mediaMetadata:"SELECT count(*)::text AS value FROM product_media",
  mediaEvents:"SELECT count(*)::text AS value FROM product_media_events",
  customers:"SELECT count(*)::text||':'||md5(coalesce(string_agg(id::text||':'||phone,'|' ORDER BY id),'')) AS value FROM customers",
  handovers:"SELECT count(*)::text AS value FROM invoice_handovers",
  handoverLines:"SELECT count(*)::text AS value FROM invoice_handover_lines",
  suppliers:"SELECT count(*)::text||':'||md5(coalesce(string_agg(id::text||':'||name||':'||active::text,'|' ORDER BY id),'')) AS value FROM retail_suppliers",
  purchaseOrders:"SELECT count(*)::text||':'||coalesce(sum(total_minor),0)::text||':'||md5(coalesce(string_agg(id::text||':'||status||':'||total_minor::text,'|' ORDER BY id),'')) AS value FROM purchase_orders",
  purchaseOrderLines:"SELECT count(*)::text||':'||coalesce(sum(ordered_base_units),0)::text||':'||coalesce(sum(line_total_minor),0)::text AS value FROM purchase_order_lines"
};
let started=false,client,staged;
let reviewReceipt={};
try{
  execute('docker',['run','--rm','-d','--name',container,
    '--security-opt=no-new-privileges','--label','ozzyl.qa=cp88-owned-restore',
    '-p','127.0.0.1:'+port+':5432','-e','POSTGRES_DB=ozzyl_billing',
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_PASSWORD='+pwOwner,
    'postgres:18'],undefined,undefined,35000);
  started=true;
  let ready=false;
  for(let i=0;i<60;i++){
    const a=spawnSync('docker',['exec',container,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
      '-tA','-c','SELECT 1'],{encoding:'utf8',timeout:3500});
    if(a.status===0&&a.stdout.trim()==='1'){ready=true;break;}
    await sleep(300);
  }
  if(!ready)throw Error('Disposable restore PostgreSQL unavailable');
  await sleep(1200);
  // The archive contains role grants; recreate a nonprivileged app role first,
  // then restore ACLs rather than pretending a superuser restore tests app access.
  execute('docker',['exec',container,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
    '-c',"CREATE ROLE ozzyl_app LOGIN PASSWORD '"+pwApp+"' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE"]);
  // pg_dump intentionally omits PostgreSQL cluster-global role definitions.
  // Pre-create only the six immutable, NOLOGIN/non-escalating roles in this
  // random DISPOSABLE restore container, so pg_restore can faithfully replay
  // historical GRANT/REVOKE and RLS role references. Never create a LOGIN.
  execute('docker',['exec',container,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
    '-v','ON_ERROR_STOP=1','-c',restrictedRestoreRoleBootstrapSql()]);
  execute('docker',['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d','ozzyl_billing',
    '--no-owner','--exit-on-error'],dump,undefined,90000);
  client=new pg.Client({connectionString:qaEnv.DATABASE_OWNER_URL});
  await client.connect();
  // Checked against actual restored DB: role attributes and membership must
  // exactly match the restricted, immutable source; no privilege escalation.
  const restoredGroups=await verifyRestrictedRestoreRoleEvidence(client);
  async function fingerprint(dbClient=client){
    const result={};
    for(const [name,sql] of Object.entries(financial))result[name]=String((await dbClient.query(sql)).rows[0].value);
    for(const [name,sql] of Object.entries(optional)){
      const table=name==='expenses'?'expenses':name==='refunds'?'refund_records':
        name==='taxSnapshots'?'invoice_tax_snapshots':name==='categories'?'catalog_categories':
        name==='mediaMetadata'?'product_media':name==='mediaEvents'?'product_media_events':
        name==='customers'?'customers':name==='handovers'?'invoice_handovers':
        name==='suppliers'?'retail_suppliers':name==='purchaseOrders'?'purchase_orders':
        name==='purchaseOrderLines'?'purchase_order_lines':'invoice_handover_lines';
      if((await dbClient.query('SELECT to_regclass($1) AS value',[table])).rows[0].value)
        result[name]=String((await dbClient.query(sql)).rows[0].value);
    }
    return result;
  }
  // CP88: independently restored DB metadata, not the running production DB.
  // Only a canonical aggregate digest is emitted, never private object names.
  async function mediaReferenceDigest(dbClient=client){
    const rows=(await dbClient.query(
      'SELECT object_key,content_sha256,byte_size FROM product_media ORDER BY object_key'
    )).rows;
    const records=rows.map(r=>[r.object_key,r.content_sha256,Number(r.byte_size)]);
    if(records.some(r=>!/^[a-f0-9]{64}\.webp$/.test(r[0])||
       !/^[a-f0-9]{64}$/.test(r[1])||
       !Number.isSafeInteger(r[2])||r[2]<1||r[2]>524288))
      throw Error('Restored product-media metadata is unsafe');
    return {count:records.length,hash:createHash('sha256')
      .update(JSON.stringify(records),'utf8').digest('hex')};
  }
  // Inspect ACTUAL restored archive rows before changing any schema. The
  // historical 001–065 ledger must match the immutable source SHA256 prefix.
  const archiveLedger=(await client.query(
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
  const preUpgradeArchive=verifyRestoredArchiveMigrationPrefix(
    archiveLedger,historicalFiles,historicalChecksums);
  if(reviewMode)assert.equal(preUpgradeArchive.preUpgradeArchiveLedgerEntries,72,'Exact original production archive required');
  const mediaBefore=await mediaReferenceDigest();
  const before=await fingerprint();
  const migrationRuns=[];
  if(reviewMode)staged=stageCP88Review232(plan);
  for(let n=0;n<2;n++){
    const raw=reviewMode?execute(process.execPath,['--import','tsx',resolve(staged.runtime,'src/migrate.ts')],undefined,qaEnv,420000):
      execute('npx',['tsx','src/migrate.ts'],undefined,qaEnv,90000);
    const last=raw.split(/\r?\n/).filter(Boolean).at(-1);
    try{migrationRuns.push(JSON.parse(last));}
    catch{throw Error('CP88 restored migration emitted no canonical JSON receipt');}
  }
  const migrationReplay=assertMigrationCommandResults(
    migrationRuns,candidateFiles.length);
  const ledger=(await client.query(
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
  const migrationIntegrity=verifyMigrationLedger(
    ledger,candidateFiles,candidateChecksums);
  const after=await fingerprint();
  const mediaAfter=await mediaReferenceDigest();
  if(mediaAfter.count!==mediaBefore.count||mediaAfter.hash!==mediaBefore.hash)
    throw Error('Product-media object reference digest changed during migration');
  for(const [key,value] of Object.entries(before))if(after[key]!==value)throw Error('Production-copy invariant changed: '+key);
  for(const name of ['suppliers','purchaseOrders','purchaseOrderLines']){
    if(!(name in before)&&!after[name]?.startsWith('0:'))throw Error('New Purchase table has unexpected synthetic rows: '+name);
  }
  const checked=await client.query(`SELECT count(*)::int AS count,
    count(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity)::int AS forced
    FROM pg_class WHERE relkind='r' AND relname IN (
      'customers','invoice_handovers','invoice_handover_lines',
      'invoices','invoice_lines','invoice_payments','catalog_products','stock_movements',
      'expense_categories','expenses','expense_payments','catalog_categories','product_media',
      'product_media_events','refund_records','shop_tax_policies','invoice_tax_snapshots',
      'audit_events','idempotency_keys','invoice_sequences',
      'retail_suppliers','purchase_orders','purchase_order_lines')`);
  if(checked.rows[0].count!==23||checked.rows[0].forced!==23)
    throw Error('Production-copy Retail forced RLS incomplete');
  // New 040–041 tables must retain independent tenant fencing in the
  // historical restore, not merely pass greenfield empty-database migrations.
  const addedRls=await client.query(`SELECT relname,relrowsecurity,relforcerowsecurity
    FROM pg_class WHERE relkind='r' AND relname IN (
    'marketing_consent_events','cogs_product_valuations',
    'cogs_opening_evidence','cogs_stock_events') ORDER BY relname`);
  if(addedRls.rowCount!==4||addedRls.rows.some(r=>!r.relrowsecurity||!r.relforcerowsecurity))
    throw Error('New Consent/COGS FORCE RLS missing in restored upgrade');
  const addedGrants=await client.query(`SELECT
    has_table_privilege('ozzyl_app','marketing_consent_events','DELETE') AS consent_del,
    has_table_privilege('ozzyl_app','marketing_consent_events','UPDATE') AS consent_upd,
    has_table_privilege('ozzyl_app','cogs_stock_events','DELETE') AS cogs_del,
    has_table_privilege('ozzyl_app','cogs_stock_events','UPDATE') AS cogs_upd,
    has_table_privilege('ozzyl_app','cogs_opening_evidence','UPDATE') AS opening_upd,
    has_table_privilege('ozzyl_app','marketing_consent_events','INSERT') AS consent_ins,
    has_table_privilege('ozzyl_app','cogs_opening_evidence','INSERT') AS opening_ins`);
  const ag=addedGrants.rows[0];
  if(ag.consent_del||ag.consent_upd||ag.cogs_del||ag.cogs_upd||ag.opening_upd||
    ag.consent_ins||!ag.opening_ins)
    throw Error('Unsafe runtime ACL on restored consent/cost evidence');
  // G11 canonical 055 + forward-only 056/057/058 Dealer safety contract:
  // run on REAL restored historical data, never on the running DB.
  // Preserve the entire 040–069 source lineage, not a retired 054 count.
  // Actual archive SHA256 prefix and candidate replay remain independently
  // checked by verifyMigrationLedger() above; this is only the source scope.
  const dealerSqlFiles=assertDealerRecoveryLineage(historicalFiles);
  const dealerSql=await Promise.all(dealerSqlFiles.map(name=>
    readFile(resolve(candidateRoot,'sql',name),'utf8')));
  const dealerNames=[...new Set(dealerSql.flatMap(sql=>
    [...sql.matchAll(/\bCREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi)]
      .map(match=>match[1])))];
  if(dealerNames.length!==30)throw Error('Dealer table enumeration mismatch');
  const dealer=await client.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
    a.attname IS NOT NULL AS has_shop_id,
    has_table_privilege('ozzyl_app',c.oid,'SELECT') AS app_select,
    has_table_privilege('ozzyl_app',c.oid,'INSERT') AS app_insert,
    has_table_privilege('ozzyl_app',c.oid,'UPDATE') AS app_update,
    has_table_privilege('ozzyl_app',c.oid,'DELETE') AS app_delete,
    has_any_column_privilege('ozzyl_app',c.oid,
      'SELECT,INSERT,UPDATE,REFERENCES') AS app_column
    FROM pg_class c LEFT JOIN pg_attribute a ON a.attrelid=c.oid
      AND a.attname='shop_id' AND a.attnum>0 AND NOT a.attisdropped
    WHERE c.relnamespace='public'::regnamespace
      AND c.relkind IN ('r','p') AND c.relname=ANY($1::text[])`,
      [dealerNames]);
  if(dealer.rowCount!==30||
    dealer.rows.some(r=>r.app_select||r.app_insert||r.app_update||r.app_delete||r.app_column))
    throw Error('Restored Dealer table exposed to POS DB role');
  const scoped=dealer.rows.filter(r=>r.has_shop_id);
  if(scoped.length!==13||scoped.some(r=>!r.relrowsecurity||!r.relforcerowsecurity))
    throw Error('Restored Dealer FORCE RLS missing on shop tables');
  const rp=await client.query(`SELECT count(*)::int AS total FROM pg_policies
    WHERE schemaname='public' AND policyname='cp84_platform_control_only'`);
  const group=await client.query(`SELECT rolcanlogin,rolsuper,rolbypassrls,
    rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname='ozzyl_dealer_platform'`);
  const auth=await client.query(`SELECT
    pg_has_role('ozzyl_app','ozzyl_dealer_platform','MEMBER') AS app_member,
    has_table_privilege('ozzyl_dealer_platform','public.dealers','SELECT') AS dealer_read,
    has_table_privilege('ozzyl_dealer_platform','public.invoices','SELECT') AS pos_money_read,
    has_column_privilege('ozzyl_dealer_platform','public.users','password_hash','SELECT') AS password_read,
    has_table_privilege('ozzyl_dealer_platform','public.sessions','SELECT') AS session_read,
    has_function_privilege('ozzyl_app',
      'public.dealer_lock_verified_user(uuid)','EXECUTE') AS app_identity_lock,
    has_function_privilege('ozzyl_dealer_platform',
      'public.dealer_lock_verified_user(uuid)','EXECUTE') AS platform_identity_lock`);
  const gr=group.rows[0],a=auth.rows[0];
  if(rp.rows[0].total!==13||!gr||gr.rolcanlogin||gr.rolsuper||
    gr.rolbypassrls||gr.rolcreaterole||gr.rolcreatedb||a.app_member||
    !a.dealer_read||a.pos_money_read||a.password_read||a.session_read||
    a.app_identity_lock||!a.platform_identity_lock)
    throw Error('Restored dedicated Dealer platform identity is unsafe');
  const dealerSecurity={
    tables:30,shopScopedForcedRls:13,appRoleRawAccess:false,
    noLoginPlatformGroup:true,appNotPlatformMember:true,
    noPOSMoneyOrPasswordRead:true,verifiedIdentityOnlyPlatform:true
  };
  const appRole=await client.query("SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'");
  if(appRole.rowCount!==1||!appRole.rows[0].rolcanlogin||appRole.rows[0].rolsuper||appRole.rows[0].rolbypassrls)
    throw Error('Unsafe app role on restored production copy');
  const grants=await client.query(`SELECT
    has_table_privilege('ozzyl_app','public.invoices','SELECT') AS invoice_read,
    has_table_privilege('ozzyl_app','public.invoices','DELETE') AS invoice_delete,
    has_table_privilege('ozzyl_app','public.invoice_payments','UPDATE') AS payment_mutation,
    has_table_privilege('ozzyl_app','public.invoice_sequences','DELETE') AS counter_delete,
    has_table_privilege('ozzyl_app','public.schema_migrations','SELECT') AS migration_read,
    has_table_privilege('ozzyl_app','public.purchase_order_lines','UPDATE') AS purchase_line_update,
    has_table_privilege('ozzyl_app','public.purchase_order_lines','DELETE') AS purchase_line_delete,
    has_table_privilege('ozzyl_app','public.purchase_orders','SELECT') AS purchase_read`);
  const g=grants.rows[0];
  if(!g.invoice_read||g.invoice_delete||g.payment_mutation||g.counter_delete||g.migration_read||
    g.purchase_line_update||g.purchase_line_delete||!g.purchase_read)
    throw Error('Restored application role does not match least-privilege grants');
  // Existing refund role in 038 must survive R2/pg_restore as NOLOGIN,
  // and the generic app must not inherit or execute privileged refund funcs.
  const executorRole=await client.query(`SELECT rolcanlogin,rolsuper,
    rolbypassrls,rolcreatedb,rolcreaterole
    FROM pg_roles WHERE rolname='ozzyl_cash_refund_executor'`);
  if(executorRole.rowCount!==1||
     Object.values(executorRole.rows[0]).some(Boolean))
    throw Error('Restricted refund executor role ACL lost in restore');
  const executorAccess=await client.query(`SELECT
    pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER') AS app_member,
    (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n
      ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN
       ('confirm_physical_cash_refund','assert_cash_refund_owner')) AS function_count,
    (SELECT coalesce(bool_or(has_function_privilege(
       'ozzyl_app',p.oid,'EXECUTE')),false) FROM pg_proc p JOIN pg_namespace n
       ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN
       ('confirm_physical_cash_refund','assert_cash_refund_owner')) AS app_can_execute`);
  if(executorAccess.rows[0].app_member||
     executorAccess.rows[0].function_count!==2||
     executorAccess.rows[0].app_can_execute)
    throw Error('Restored refund executor is accessible by normal app role');
  // Validate full money/stock handover invariants on a single read-only
  // snapshot of the actual restored dataset, before synthetic RLS probes.
  const financeIntegrity=await verifyRestoredFinanceIntegrity(client);
  if(reviewMode){
    // Media bytes are restored once into the same private exercise root, then
    // resolved via the genuine authenticated Fastify image and receipt routes.
    const mediaKey=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
    let restoredMedia;
    try{
      restoredMedia=await restoreMediaArchive({ciphertext:await readFile(process.env.CP88_RESTORED_MEDIA_CIPHER),
        backupKey:mediaKey,destination:resolve(base,'verified-restored-media'),
        expectedCount:mediaBefore.count,expectedDigest:mediaBefore.hash});
    }finally{mediaKey.fill(0);}
    const smokeRaw=execute(process.execPath,['--import','tsx','scripts/cp88-restored-fastify-smoke.ts'],undefined,{
      ...qaEnv,CP88_REVIEW_232_QA:reviewCount===232?'YES':'NO',CP88_REVIEW_234_QA:reviewCount===234?'YES':'NO',CP88_R2_QA_READONLY:'YES',CP88_DISPOSABLE_CONTAINER:container,
      OZZYL_MEDIA_STORAGE:'local',OZZYL_MEDIA_DIR:resolve(base,'verified-restored-media')
    },180000);
    const smoke=JSON.parse(smokeRaw.split(/\r?\n/).filter(Boolean).at(-1));
    assert.equal(smoke.status,'CP88_AUTHENTICATED_RESTORED_FASTIFY_PASS');
    assert.equal(smoke.originalReceiptReadback,true);
    assert.equal(smoke.privateMediaReferencesResolved,mediaBefore.count);
    const candidateRecoverySeconds=Math.ceil((Date.now()-recoveryStarted)/1000);
    // Isolated data failback: restore the original encrypted dump again into
    // a fresh DB on this owned disposable instance, never downgrade production.
    const failbackStarted=Date.now(),failbackDb='ozzyl_cp88_failback_'+randomBytes(8).toString('hex');
    await client.query('CREATE DATABASE "'+failbackDb+'"');
    execute('docker',['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d',failbackDb,
      '--no-owner','--exit-on-error'],dump,undefined,180000);
    const failbackUrl=new URL(qaEnv.DATABASE_OWNER_URL);failbackUrl.pathname='/'+failbackDb;
    const failback=new pg.Client({connectionString:failbackUrl.toString()});
    await failback.connect();
    try{
      const restoredLedger=(await failback.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
      assert.deepEqual(restoredLedger,archiveLedger,'Original failback ledger changed');
      assert.deepEqual(await fingerprint(failback),before,'Original failback financial/stock fingerprint changed');
      assert.deepEqual(await mediaReferenceDigest(failback),mediaBefore,'Original failback media metadata changed');
      assert.equal((await failback.query("SELECT current_setting('server_version_num')::int AS n")).rows[0].n>=180000,true);
    }finally{await failback.end();}
    reviewReceipt={reviewOnly232:reviewCount===232,reviewOnly234:reviewCount===234,reviewMigrationCount:reviewCount,authenticatedRestoredFastify:true,restoredMedia,
      isolatedArchiveFailback:true,candidateRecoverySeconds,isolatedFailbackSeconds:Math.ceil((Date.now()-failbackStarted)/1000),
      productionFailbackCertified:false};
  }
  // Synthetic second tenant exists only inside this disposable restored DB.
  // Original fingerprints were already compared, and the container is destroyed.
  const evidence=await client.query('SELECT shop_id,cashier_user_id,id FROM invoices LIMIT 1');
  if(!evidence.rowCount)throw Error('No invoice available for restored tenant RLS probe');
  const original=evidence.rows[0];
  const syntheticShop=await client.query(`INSERT INTO shops(slug,name,owner_user_id,active_until)
    VALUES($1,'RESTORE QA ONLY',$2,now()+interval '1 day') RETURNING id`,
    ['preflight-'+randomBytes(10).toString('hex'),original.cashier_user_id]);
  const otherShop=syntheticShop.rows[0].id;
  await client.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1)',[otherShop]);
  const syntheticInvoice=await client.query(`INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
    VALUES($1,1,$2,100,100) RETURNING id`,[otherShop,original.cashier_user_id]);
  const app=new pg.Client({connectionString:qaEnv.DATABASE_URL});
  await app.connect();
  let appTransaction=false;
  try{
    const global=await app.query('SELECT count(*)::int AS count FROM invoices');
    if(global.rows[0].count!==0)
      throw Error('Unscoped app role can read tenant invoices');
    await app.query('BEGIN READ ONLY');appTransaction=true;
    await app.query("SELECT set_config('app.shop_id',$1,true)",[original.shop_id]);
    const own=await app.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2',
      [original.shop_id,original.id]);
    const foreign=await app.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2',
      [otherShop,syntheticInvoice.rows[0].id]);
    if(own.rowCount!==1||foreign.rowCount!==0)
      throw Error('Restored application role failed two-tenant RLS separation');
    const counter=await app.query('SELECT shop_id FROM invoice_sequences WHERE shop_id=$1',[otherShop]);
    if(counter.rowCount!==0)throw Error('Restored invoice sequence leaked across tenants');
  }finally{
    if(appTransaction)await app.query('ROLLBACK').catch(()=>undefined);
    await app.end().catch(()=>undefined);
  }
  const balanced=await client.query(`SELECT NOT EXISTS(
    SELECT 1 FROM expenses e WHERE e.paid_minor<>(
      SELECT coalesce(sum(p.amount_minor),0)
      FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id)) AS value`);
  if(!balanced.rows[0].value)throw Error('Production-copy expense balance mismatch');
  console.log(JSON.stringify({
    status:'PASS',source:'local encrypted production backup, restored copy only',
    ...archiveInfo,...preUpgradeArchive,...migrationReplay,...migrationIntegrity,...reviewReceipt,
    originalSourceBackupFreshnessProven:false,
    productionGo:false,
    migrationAttempts:2,retainedBaselineMetrics:Object.keys(before).length,
    forcedRlsTables:checked.rows[0].forced,addedConsentCogsForcedRls:addedRls.rowCount,
    addedConsentCogsLeastPrivilege:true,appRoleLeastPrivilege:true,
    cashRefundExecutorAclRestored:true,
    restoredRestrictedNoLoginGroups:restoredGroups.verifiedRestrictedNoLoginGroups,
    restrictedRoleMembershipsRestored:restoredGroups.restrictedGroupMemberships,
    restoredPrivilegedLoginsCertified:false,
    twoTenantRlsProbe:true,
    expenseBalanceIntegrity:true,financeIntegrity,
    originalInvoices:before.invoices?.split(':')[0]??'unknown',
    dealerSecurity,
    encryptedArchiveSha256:createHash('sha256').update(ciphertext).digest('hex'),
    destination:'disposable loopback-only PostgreSQL',
    productMediaReferenceCount:mediaBefore.count,
    productMediaReferenceSha256:mediaBefore.hash,
    productMediaReferenceParityAfterMigration:true,
    productionDatabaseMutated:false,mediaObjectBytesCertified:false
  }));
}finally{
  if(client)await client.end().catch(()=>undefined);
  dump.fill(0);
  if(staged)await rm(staged.stage,{recursive:true,force:true});
  if(started){
    const owned=execute('docker',['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]);
    if(owned!=='cp88-owned-restore')throw Error('Disposable CP88 container ownership mismatch');
    execute('docker',['rm','-f',container]);
    const remaining=execute('docker',['ps','-a','--filter','name='+container,'--format','{{.Names}}']);
    if(remaining.split('\n').includes(container))throw Error('Disposable CP88 container cleanup not verified');
  }
}
