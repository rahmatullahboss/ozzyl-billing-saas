import {MIGRATION_FILES} from '../src/migration-manifest.js';
// Read-only production-backup preflight: decrypt one already-verified R2 archive,
// restore to a random localhost-only disposable PostgreSQL container, run the
// current candidate migrations twice and compare historical financial records.
// Absolutely no query or migration is sent to the live PostgreSQL service.
import {randomBytes,createDecipheriv,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile,lstat} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve,dirname,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
import {verifyRestoredFinanceIntegrity} from './verify-finance-integrity.mjs';
import {
  archiveSnapshotInfo,expectedManifestFiles,expectedMigrationChecksum,
  verifyMigrationLedger,assertMigrationCommandResults
} from './cp87-backup-evidence.mjs';

if(process.env.G11_COUPON065_PRODCOPY_QA==='YES')
  console.log('G11_065_STAGE:CHILD_START');
if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')throw Error('Production backup project guard failed');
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
if(process.env.G11_COUPON065_PRODCOPY_QA==='YES')
  console.log('G11_065_STAGE:ENCRYPTED_ARCHIVE_DECRYPTED');
if(dump.length<700)throw Error('Too-small decrypted PostgreSQL dump');
rawKey.fill(0);
const candidateRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const archiveInfo=archiveSnapshotInfo(filename);
const candidateFiles=expectedManifestFiles(
  await readFile(resolve(candidateRoot,'src/migration-manifest.ts'),'utf8'));
const candidateChecksums=await Promise.all(candidateFiles.map(async name=>
  expectedMigrationChecksum(
    await readFile(resolve(candidateRoot,'sql',name),'utf8'))
));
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
let started=false,client;
try{
  execute('docker',['run','--rm','-d','--name',container,
    '--security-opt=no-new-privileges',
    '-p','127.0.0.1:'+port+':5432','-e','POSTGRES_DB=ozzyl_billing',
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_PASSWORD='+pwOwner,
    'postgres:18'],undefined,undefined,35000);
  started=true;
  if(process.env.G11_COUPON065_PRODCOPY_QA==='YES')
    console.log('G11_065_STAGE:ISOLATED_DOCKER_STARTED');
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
  // Current production archive preserves ACLs for migration 038's NOLOGIN
  // group executor. PostgreSQL pg_dump omits cluster-global role creation;
  // recreate that restricted identity only inside the disposable restore.
  execute('docker',['exec',container,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
    '-c','CREATE ROLE ozzyl_cash_refund_executor NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE']);
  // 056–064 runtime roles are cluster-global, absent from pg_dump but
  // referenced by its ACL. Mirror the existing isolated pilot-restore-check
  // placeholders: inert NOLOGIN identities, NEVER production credentials.
  for(const role of [
    'ozzyl_dealer_platform','ozzyl_auth_session_writer',
    'ozzyl_auth_control_writer','ozzyl_consent_writer','ozzyl_coupon_writer',
    'ozzyl_cash_refund_login','ozzyl_dealer_platform_login',
    'ozzyl_auth_session_login','ozzyl_auth_control_login','ozzyl_consent_login'
  ]){
    execute('docker',['exec',container,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
      '-v','ON_ERROR_STOP=1','-c',
      'CREATE ROLE '+role+' NOLOGIN NOINHERIT NOSUPERUSER '+
        'NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS']);
  }
  execute('docker',['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d','ozzyl_billing',
    '--no-owner','--exit-on-error'],dump,undefined,90000);
  if(process.env.G11_COUPON065_PRODCOPY_QA==='YES')
    console.log('G11_065_STAGE:POSTGRES_ARCHIVE_RESTORED');
  client=new pg.Client({connectionString:qaEnv.DATABASE_OWNER_URL});
  await client.connect();
  async function fingerprint(){
    const result={};
    for(const [name,sql] of Object.entries(financial))result[name]=String((await client.query(sql)).rows[0].value);
    for(const [name,sql] of Object.entries(optional)){
      const table=name==='expenses'?'expenses':name==='refunds'?'refund_records':
        name==='taxSnapshots'?'invoice_tax_snapshots':name==='categories'?'catalog_categories':
        name==='mediaMetadata'?'product_media':name==='mediaEvents'?'product_media_events':
        name==='customers'?'customers':name==='handovers'?'invoice_handovers':
        name==='suppliers'?'retail_suppliers':name==='purchaseOrders'?'purchase_orders':
        name==='purchaseOrderLines'?'purchase_order_lines':'invoice_handover_lines';
      if((await client.query('SELECT to_regclass($1) AS value',[table])).rows[0].value)
        result[name]=String((await client.query(sql)).rows[0].value);
    }
    return result;
  }
  // CP88: independently restored DB metadata, not the running production DB.
  // Only a canonical aggregate digest is emitted, never private object names.
  async function mediaReferenceDigest(){
    const rows=(await client.query(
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
  const mediaBefore=await mediaReferenceDigest();
  const before=await fingerprint();
  if(process.env.G11_COUPON065_PRODCOPY_QA==='YES')
    console.log('G11_065_STAGE:RESTORED_BASELINE_READY');
  const migrationRuns=[];
  for(let n=0;n<2;n++){
    const raw=execute('npx',['tsx','src/migrate.ts'],undefined,qaEnv,90000);
    const last=raw.split(/\r?\n/).filter(Boolean).at(-1);
    try{migrationRuns.push(JSON.parse(last));}
    catch{throw Error('CP88 restored migration emitted no canonical JSON receipt');}
  }
  if(process.env.G11_COUPON065_PRODCOPY_QA==='YES')
    console.log('G11_065_STAGE:CANONICAL_MIGRATIONS_REPLAYED');
  const migrationReplay=assertMigrationCommandResults(
    migrationRuns,candidateFiles.length);
  const ledger=(await client.query(
    'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
  const migrationIntegrity=verifyMigrationLedger(
    ledger,candidateFiles,candidateChecksums);
  // Barcode 080 is the sole additive schema in this scoped production hotfix.
  // Validate its FORCED tenant RLS and least-privileged runtime ACL on the
  // *restored real production copy*, never on the running merchant database.
  let barcode080RestoredCopy=null;
  if(MIGRATION_FILES.length===62){
    if(migrationRuns[0]?.applied!==1||migrationRuns[1]?.applied!==0)
      throw Error('Barcode 080 restored production copy expected 61->62 once, then zero-apply replay');
    const barcodeAcl=await client.query(`SELECT
      c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,
      has_table_privilege('ozzyl_app',c.oid,'SELECT') AS can_read,
      has_table_privilege('ozzyl_app',c.oid,'INSERT') AS can_insert,
      has_table_privilege('ozzyl_app',c.oid,'DELETE') AS can_delete,
      has_table_privilege('ozzyl_app',c.oid,'UPDATE') AS can_update,
      has_table_privilege('ozzyl_app','public.schema_migrations','SELECT') AS migration_read
      FROM pg_class c WHERE c.oid=to_regclass('public.product_barcode_aliases')`);
    const a=barcodeAcl.rows[0];
    if(barcodeAcl.rowCount!==1||!a.rls||!a.forced||!a.can_read||
       !a.can_insert||!a.can_delete||a.can_update||a.migration_read)
      throw Error('Barcode 080 restored copy app privileges or FORCE RLS invalid');
    const existingAliases=await client.query('SELECT count(*)::int AS total FROM product_barcode_aliases');
    if(existingAliases.rows[0].total!==0)
      throw Error('Barcode 080 migration synthesized manufacturer identity');
    barcode080RestoredCopy={migrationAppliedOnRestoredProductionCopy:true,
      expectedOriginalLedger:61,afterLedger:62,zeroApplyReplay:true,
      forcedRls:true,leastPrivilege:true,syntheticBarcodeRows:0};
  }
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
  // Candidate 060: ordinary app Consent INSERT is forbidden, even via
  // per-column privileges or SECURITY DEFINER 059 helper.
  const consentGrant=await client.query(`SELECT
    has_table_privilege('ozzyl_app','public.marketing_consent_events','SELECT') AS read_ok,
    has_table_privilege('ozzyl_app','public.marketing_consent_events','INSERT') AS app_insert,
    has_any_column_privilege('ozzyl_app','public.marketing_consent_events','INSERT') AS col_insert,
    has_function_privilege('ozzyl_app',
      'public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE') AS helper_exec,
    has_table_privilege('ozzyl_app','public.invoices','SELECT') AS billing_read_ok`);
  const g11Consent=consentGrant.rows[0];
  if(!g11Consent?.read_ok||g11Consent.app_insert||g11Consent.col_insert||
     g11Consent.helper_exec||!g11Consent.billing_read_ok)
    throw Error('Restored copy Consent 060 generic writer still exposed');
  const consentWriterLocked=true;
  // G11 canonical 055 + forward-only 056/057/058 Dealer safety contract:
  // run on REAL restored historical data, never on the running DB.
  if(![60,61,62].includes(MIGRATION_FILES.length) ||
    !MIGRATION_FILES.includes('058_dealer_verified_identity_lock.sql')||
    MIGRATION_FILES[59]!=='064_membership_row_lock_anchor.sql'||
    (MIGRATION_FILES.length>=61&&
      MIGRATION_FILES[60]!=='065_g11_coupon_financial_ledger.sql')||
    (MIGRATION_FILES.length===62&&
      MIGRATION_FILES[61]!=='080_product_manufacturer_barcode_aliases.sql'))
    throw Error('Unexpected 060-065 canonical migration source');
  const dealerSqlFiles=MIGRATION_FILES.filter(name=>/^(?:04[0-9]|05[0-3])_/.test(name));
  if(dealerSqlFiles.length!==14)throw Error('Dealer source scope mismatch');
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
  if(process.env.G11_COUPON065_PRODCOPY_QA==='YES')
    console.log('G11_065_STAGE:FINANCIAL_BASELINE_VERIFIED');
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
  // 061–064: the generic POS credential cannot mint sessions, change
  // identity/membership authority or forge opt-in; a harmless constrained
  // anchor permits legacy SELECT ... FOR SHARE without sensitive writes.
  const authAcl=await client.query(`SELECT
    has_any_column_privilege('ozzyl_app','public.sessions','INSERT') AS session_insert,
    has_any_column_privilege('ozzyl_app','public.users','INSERT') AS user_insert,
    has_column_privilege('ozzyl_app','public.users','password_hash','UPDATE') AS pw_update,
    has_any_column_privilege('ozzyl_app','public.memberships','INSERT') AS member_insert,
    has_column_privilege('ozzyl_app','public.memberships','active','UPDATE') AS member_activate,
    has_column_privilege('ozzyl_app','public.memberships','role','UPDATE') AS role_update,
    has_column_privilege('ozzyl_app','public.memberships','auth_lock_anchor','UPDATE') AS read_lock,
    has_any_column_privilege('ozzyl_app','public.google_identities','INSERT') AS google_insert,
    has_any_column_privilege('ozzyl_app','public.identity_tokens','INSERT') AS token_insert,
    has_table_privilege('ozzyl_app','public.invoices','SELECT') AS billing_read,
    pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER') AS session_member,
    pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER') AS control_member,
    pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER') AS consent_member`);
  const acl=authAcl.rows[0];
  const unsafe=['session_insert','user_insert','pw_update','member_insert',
    'member_activate','role_update','google_insert','token_insert',
    'session_member','control_member','consent_member'];
  if(unsafe.some(name=>acl[name]!==false)||!acl.read_lock||!acl.billing_read)
    throw Error('Restored 061–064 privilege boundary unsafe');
  const groups=await client.query(`SELECT rolname,rolcanlogin,rolsuper,
    rolbypassrls,rolcreaterole FROM pg_roles
    WHERE rolname=ANY($1::text[])`,
    [['ozzyl_auth_session_writer','ozzyl_auth_control_writer','ozzyl_consent_writer']]);
  if(groups.rowCount!==3||groups.rows.some(role=>
      role.rolcanlogin||role.rolsuper||role.rolbypassrls||role.rolcreaterole))
    throw Error('Restored auth/consent writer groups unsafe');
  const authSecurityRestored=true;
  const balanced=await client.query(`SELECT NOT EXISTS(
    SELECT 1 FROM expenses e WHERE e.paid_minor<>(
      SELECT coalesce(sum(p.amount_minor),0)
      FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id)) AS value`);
  if(!balanced.rows[0].value)throw Error('Production-copy expense balance mismatch');

  // Explicit opt-in ONLY for candidate 065 on this already restored, isolated
  // production copy. This cannot execute against the running PostgreSQL server:
  // 'client' is wired to the random loopback-only container created above.
  // Current 61-file candidate must install 065 via the real migrator above.
  // Historical 60-file source may still rehearse it manually only in disposable DB.
  let coupon065RestoredCopy=null;
  if(process.env.G11_COUPON065_PRODCOPY_QA==='YES'){
    console.log('G11_065_STAGE:COUPON_CANDIDATE_START');
    if(process.env.G11_COUPON065_EXPECTED_SHA!==execute('git',['rev-parse','HEAD']))
      throw Error('Coupon065 restored-copy source SHA mismatch');
    const sourceHas065=candidateFiles.length===61;
    if(![60,61].includes(candidateFiles.length)||
       candidateFiles[59]!=='064_membership_row_lock_anchor.sql'||
       (sourceHas065&&candidateFiles[60]!=='065_g11_coupon_financial_ledger.sql'))
      throw Error('Coupon065 restored-copy requires exact 60 prefix or registered 61 candidate');
    const prior065=await client.query("SELECT to_regclass('public.g11_coupon_offers') AS value");
    if((prior065.rows[0].value!==null)!==sourceHas065)
      throw Error('Coupon065 restored-copy installation state differs from source manifest');
    const candidate=await readFile(resolve(candidateRoot,'sql/065_g11_coupon_financial_ledger.sql'),'utf8');
    if(!candidate.includes('CREATE CONSTRAINT TRIGGER g11_coupon_closed_invoice_requires_compensation')||
      !candidate.includes('CREATE CONSTRAINT TRIGGER g11_coupon_partial_event_requires_compensation'))
      throw Error('Coupon065 candidate must have both deferrable financial consistency constraints');
    const candidateHash=createHash('sha256').update(candidate).digest('hex');
    const before065=await fingerprint();
    const media065=await mediaReferenceDigest();
    if(!sourceHas065){
      await client.query('BEGIN');
      try{
        await client.query(candidate);
        await client.query('COMMIT');
      }catch(error){
        await client.query('ROLLBACK').catch(()=>undefined);
        throw Error('Coupon065 restored-copy migration rejected: '+String(error.code??'UNKNOWN'));
      }
    }
    const after065=await fingerprint();
    const after065Media=await mediaReferenceDigest();
    if(JSON.stringify(before065)!==JSON.stringify(after065)||
      JSON.stringify(media065)!==JSON.stringify(after065Media))
      throw Error('Coupon065 migration changed restored production financial/media fingerprints');
    const attrs=await client.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace
       AND c.relkind='r' AND c.relname=ANY($1::text[])
      ORDER BY c.relname`,
      [['g11_coupon_offers','g11_coupon_redemptions','g11_coupon_reversals']]);
    if(attrs.rowCount!==3||attrs.rows.some(r=>!r.relrowsecurity||!r.relforcerowsecurity))
      throw Error('Coupon065 FORCE RLS incomplete on restored production copy');
    const role=await client.query(`SELECT rolcanlogin,rolsuper,rolbypassrls,
      rolcreaterole,rolcreatedb FROM pg_roles
      WHERE rolname='ozzyl_coupon_writer'`);
    if(role.rowCount!==1||Object.values(role.rows[0]).some(Boolean))
      throw Error('Coupon065 writer must remain NOLOGIN with no elevated privileges');
    const acl065=await client.query(`SELECT
      pg_has_role('ozzyl_app','ozzyl_coupon_writer','MEMBER') AS app_member,
      has_any_column_privilege('ozzyl_app','g11_coupon_offers','INSERT') AS app_offer_insert,
      has_any_column_privilege('ozzyl_app','g11_coupon_redemptions','INSERT') AS app_claim_insert,
      has_any_column_privilege('ozzyl_app','g11_coupon_reversals','INSERT') AS app_reversal_insert,
      has_table_privilege('ozzyl_app','g11_coupon_offers','SELECT') AS app_offer_read,
      has_table_privilege('ozzyl_app','g11_coupon_redemptions','SELECT') AS app_receipt_read,
      has_table_privilege('ozzyl_coupon_writer','g11_coupon_redemptions','INSERT') AS writer_claim_insert`);
    const acl=acl065.rows[0];
    if(acl.app_member||acl.app_offer_insert||acl.app_claim_insert||
      acl.app_reversal_insert||acl.app_offer_read||!acl.app_receipt_read||!acl.writer_claim_insert)
      throw Error('Coupon065 writer/app SELECT and INSERT ACL mismatch');
    const constraints=await client.query(`SELECT count(*)::int AS n FROM pg_trigger
      WHERE tgname IN ('g11_coupon_closed_invoice_requires_compensation',
       'g11_coupon_partial_event_requires_compensation')
       AND tgdeferrable AND tginitdeferred`);
    if(constraints.rows[0].n!==2)
      throw Error('Coupon065 deferred financial close/partial checks absent');
    const afterLedger=await client.query('SELECT count(*)::int AS n FROM schema_migrations');
    if(afterLedger.rows[0].n!==candidateFiles.length)
      throw Error('Coupon065 restored-copy migration ledger disagrees with manifest');
    console.log('G11_065_STAGE:COUPON_CANDIDATE_VERIFIED');
    coupon065RestoredCopy={
      appliedOnlyInDisposableRestore:true,sourceSha:process.env.G11_COUPON065_EXPECTED_SHA,
      candidateSha256:candidateHash,originalFinancialFingerprintsPreserved:true,
      privateMediaReferenceDigestPreserved:true,forceRlsTables:3,
      genericPosCouponForgeryDenied:true,appRedeemedCodeReadOnly:true,
      noLoginCouponWriter:true,deferredFinancialTriggers:2,
      canonicalMigrationLedgerUnchanged:candidateFiles.length,
      registered065MigratedUsingCanonicalRunner:sourceHas065,
      productionDatabaseMutated:false
    };
  }
  console.log(JSON.stringify({
    status:'PASS',source:'local encrypted production backup, restored copy only',
    ...archiveInfo,...migrationReplay,...migrationIntegrity,
    originalSourceBackupFreshnessProven:false,
    productionGo:false,
    migrationAttempts:2,retainedBaselineMetrics:Object.keys(before).length,
    forcedRlsTables:checked.rows[0].forced,addedConsentCogsForcedRls:addedRls.rowCount,
    addedConsentCogsLeastPrivilege:true,appRoleLeastPrivilege:true,
    cashRefundExecutorAclRestored:true,twoTenantRlsProbe:true,
    expenseBalanceIntegrity:true,financeIntegrity,
    originalInvoices:before.invoices?.split(':')[0]??'unknown',
    dealerSecurity,consentWriterLocked,authSecurityRestored,
    coupon065RestoredCopy,barcode080RestoredCopy,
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
  if(started)try{execute('docker',['rm','-f',container]);}catch(error){console.error('Temporary container cleanup required:',String(error));}
}
