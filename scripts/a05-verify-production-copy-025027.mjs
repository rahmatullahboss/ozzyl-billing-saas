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
if(dump.length<700)throw Error('Too-small decrypted PostgreSQL dump');
rawKey.fill(0);
const candidateRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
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
  handoverLines:"SELECT count(*)::text AS value FROM invoice_handover_lines"
};
let started=false,client;
try{
  execute('docker',['run','--rm','-d','--name',container,
    '--security-opt=no-new-privileges',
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
    '-c',"CREATE ROLE ozzyl_app LOGIN PASSWORD '"+pwApp+"' NOSUPERUSER NOBYPASSRLS"]);
  execute('docker',['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d','ozzyl_billing',
    '--no-owner','--exit-on-error'],dump,undefined,90000);
  client=new pg.Client({connectionString:qaEnv.DATABASE_OWNER_URL});
  await client.connect();
  async function fingerprint(){
    const result={};
    for(const [name,sql] of Object.entries(financial))result[name]=String((await client.query(sql)).rows[0].value);
    for(const [name,sql] of Object.entries(optional)){
      const table=name==='expenses'?'expenses':name==='refunds'?'refund_records':
        name==='taxSnapshots'?'invoice_tax_snapshots':name==='categories'?'catalog_categories':
        name==='mediaMetadata'?'product_media':name==='mediaEvents'?'product_media_events':
        name==='customers'?'customers':name==='handovers'?'invoice_handovers':'invoice_handover_lines';
      if((await client.query('SELECT to_regclass($1) AS value',[table])).rows[0].value)
        result[name]=String((await client.query(sql)).rows[0].value);
    }
    return result;
  }
  const before=await fingerprint();
  const baselineTables=(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r=>r.tablename);
  const baselineLedger=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
  if(baselineLedger.length!==20||baselineTables.length!==34)throw Error('Unexpected production baseline inventory');
  const quote=s=>'"'+s.replaceAll('"','""')+'"';
  const snapshotQueries=new Map();
  const baselineFingerprints=new Map();
  for(const table of baselineTables.filter(t=>t!=='schema_migrations')){
    const columns=(await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",[table])).rows.map(r=>r.column_name);
    const projection=columns.map(quote).join(',');
    const sql=`SELECT count(*)::text AS n,md5(coalesce(string_agg(to_jsonb(x)::text,'|' ORDER BY to_jsonb(x)::text),'')) AS fingerprint FROM (SELECT ${projection} FROM public.${quote(table)}) x`;
    snapshotQueries.set(table,sql);
    baselineFingerprints.set(table,(await client.query(sql)).rows[0]);
  }
  const migrationRuns=[];
  for(let n=0;n<2;n++){
    const output=execute('npx',['tsx','src/migrate.ts'],undefined,qaEnv,90000);
    const parsed=JSON.parse(output.trim().split('\\n').at(-1));
    migrationRuns.push({applied:parsed.applied,skipped:parsed.skipped,ledgerEntries:parsed.ledgerEntries});
  }
  if(migrationRuns[0].applied!==3||migrationRuns[0].skipped!==20||migrationRuns[0].ledgerEntries!==23
    ||migrationRuns[1].applied!==0||migrationRuns[1].skipped!==23||migrationRuns[1].ledgerEntries!==23)
    throw Error('025,026,027 migrator replay/history count invalid');
  const after=await fingerprint();
  for(const [key,value] of Object.entries(before))if(after[key]!==value)throw Error('Production-copy invariant changed: '+key);
  for(const [table,expected] of baselineFingerprints){
    const observed=(await client.query(snapshotQueries.get(table))).rows[0];
    if(observed.n!==expected.n||observed.fingerprint!==expected.fingerprint)throw Error('Restored original row fingerprint changed: '+table);
  }
  const unchangedLedger=(await client.query('SELECT filename,checksum FROM schema_migrations WHERE filename=ANY($1) ORDER BY filename',[baselineLedger.map(x=>x.filename)])).rows;
  if(JSON.stringify(unchangedLedger)!==JSON.stringify(baselineLedger))throw Error('Existing migration hashes changed');
  const trackedInventory=['users','shops','memberships','sessions','identity_tokens',
    'invoices','invoice_lines','invoice_payments','idempotency_keys','catalog_products',
    'stock_movements','expense_categories','expenses','expense_payments','catalog_categories',
    'product_media','product_media_events','refund_records','shop_tax_policies',
    'invoice_tax_snapshots','audit_events','invoice_sequences','customers',
    'invoice_handovers','invoice_handover_lines','invoice_order_returns',
    'invoice_order_return_lines','invoice_order_partial_returns',
    'invoice_order_partial_return_lines','schema_migrations'];
  const scopedTables=['invoices','invoice_lines','invoice_payments','idempotency_keys',
    'catalog_products','stock_movements','expense_categories','expenses','expense_payments',
    'catalog_categories','product_media','product_media_events','refund_records',
    'shop_tax_policies','invoice_tax_snapshots','audit_events','invoice_sequences',
    'customers','invoice_handovers','invoice_handover_lines',
    'invoice_order_returns','invoice_order_return_lines',
    'invoice_order_partial_returns','invoice_order_partial_return_lines'];
  const inventory=await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename=ANY($1)",
    [trackedInventory]);
  if(inventory.rowCount!==30)throw Error('Expanded 30-table backup inventory incomplete');
  const allTables=await client.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'");
  if(allTables.rows[0].n!==baselineTables.length+4||allTables.rows[0].n!==38)
    throw Error('Total public-table inventory delta unexpected');
  const checked=await client.query(`SELECT count(*)::int AS count,
    count(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity)::int AS forced
    FROM pg_class WHERE relkind='r' AND relname=ANY($1)`,[scopedTables]);
  if(checked.rows[0].count!==24||checked.rows[0].forced!==24)
    throw Error('Production-copy 24-table FORCE RLS incomplete');
  const newReturnTables=['invoice_order_returns','invoice_order_return_lines',
    'invoice_order_partial_returns','invoice_order_partial_return_lines'];
  for(const table of newReturnTables){
    const g=(await client.query(`SELECT
      has_table_privilege('ozzyl_app',$1,'SELECT') AS select_allowed,
      has_table_privilege('ozzyl_app',$1,'INSERT') AS insert_allowed,
      has_table_privilege('ozzyl_app',$1,'UPDATE') AS update_allowed,
      has_table_privilege('ozzyl_app',$1,'DELETE') AS delete_allowed`,
      ['public.'+table])).rows[0];
    if(!g.select_allowed||!g.insert_allowed||g.update_allowed||g.delete_allowed)
      throw Error('Append-only app role grants incorrect: '+table);
    const fk=(await client.query("SELECT count(*)::int AS n FROM pg_constraint WHERE contype='f' AND conrelid=$1::regclass",['public.'+table])).rows[0].n;
    if(fk<2)throw Error('Composite/tenant table FK missing: '+table);
  }
  const appRole=await client.query("SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'");
  if(appRole.rowCount!==1||!appRole.rows[0].rolcanlogin||appRole.rows[0].rolsuper||appRole.rows[0].rolbypassrls)
    throw Error('Unsafe app role on restored production copy');
  const grants=await client.query(`SELECT
    has_table_privilege('ozzyl_app','public.invoices','SELECT') AS invoice_read,
    has_table_privilege('ozzyl_app','public.invoices','DELETE') AS invoice_delete,
    has_table_privilege('ozzyl_app','public.invoice_payments','UPDATE') AS payment_mutation,
    has_table_privilege('ozzyl_app','public.invoice_sequences','DELETE') AS counter_delete,
    has_table_privilege('ozzyl_app','public.schema_migrations','SELECT') AS migration_read`);
  const g=grants.rows[0];
  if(!g.invoice_read||g.invoice_delete||g.payment_mutation||g.counter_delete||g.migration_read)
    throw Error('Restored application role does not match least-privilege grants');
  // Validate full money/stock handover invariants on a single read-only
  // snapshot of the actual restored dataset, before synthetic RLS probes.
  const financeIntegrity=await verifyRestoredFinanceIntegrity(client);
  // Synthetic second tenant exists only inside this disposable restored DB.
  // Original fingerprints were already compared, and the container is destroyed.
  const evidence=await client.query(`SELECT i.shop_id,i.cashier_user_id,i.id,
    l.id AS invoice_line_id,l.quantity AS line_quantity
    FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id LIMIT 1`);
  if(!evidence.rowCount)throw Error('No invoice line available for restored tenant RLS probe');
  const original=evidence.rows[0];
  const syntheticShop=await client.query(`INSERT INTO shops(slug,name,owner_user_id,active_until)
    VALUES($1,'RESTORE QA ONLY',$2,now()+interval '1 day') RETURNING id`,
    ['preflight-'+randomBytes(10).toString('hex'),original.cashier_user_id]);
  const otherShop=syntheticShop.rows[0].id;
  await client.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1)',[otherShop]);
  const syntheticInvoice=await client.query(`INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
    VALUES($1,1,$2,100,100) RETURNING id`,[otherShop,original.cashier_user_id]);
  // All four rows below are synthetic and exist only inside this isolated container.
  const fullA=await client.query(`INSERT INTO invoice_order_returns(
    shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,scope)
    VALUES($1,$2,$3,1,0,'FULL_RETURN') RETURNING id`,
    [original.shop_id,original.id,original.cashier_user_id]);
  await client.query(`INSERT INTO invoice_order_return_lines(
    shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces,physical_restocked_pieces)
    VALUES($1,$2,$3,$4,$5,0,0)`,
    [original.shop_id,fullA.rows[0].id,original.id,original.invoice_line_id,original.line_quantity]);
  const partialA=await client.query(`INSERT INTO invoice_order_partial_returns(
    shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
    VALUES($1,$2,$3,1,0,'A05 isolated RLS test A') RETURNING id`,
    [original.shop_id,original.id,original.cashier_user_id]);
  await client.query(`INSERT INTO invoice_order_partial_return_lines(
    shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,
    unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor)
    VALUES($1,$2,$3,$4,$5,$5,0,0,0,1)`,
    [original.shop_id,partialA.rows[0].id,original.id,original.invoice_line_id,original.line_quantity]);
  const partialB=await client.query(`INSERT INTO invoice_order_partial_returns(
    shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
    VALUES($1,$2,$3,1,0,'A05 isolated RLS test B') RETURNING id`,
    [otherShop,syntheticInvoice.rows[0].id,original.cashier_user_id]);
  const app=new pg.Client({connectionString:qaEnv.DATABASE_URL});
  await app.connect();
  let appTransaction=false;
  try{
    const global=await app.query('SELECT count(*)::int AS count FROM invoices');
    if(global.rows[0].count!==0)
      throw Error('Unscoped app role can read tenant invoices');
    for(const table of newReturnTables){
      const unscoped=(await app.query('SELECT count(*)::int AS count FROM '+table)).rows[0].count;
      if(unscoped!==0)throw Error('Unscoped return event leaked: '+table);
    }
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
    for(const table of newReturnTables){
      const seen=(await app.query('SELECT count(*)::int AS count FROM '+table)).rows[0].count;
      if(seen!==1)throw Error('Own-tenant return evidence not visible: '+table);
    }
    const notForeign=(await app.query('SELECT id FROM invoice_order_partial_returns WHERE id=$1',[partialB.rows[0].id])).rowCount;
    if(notForeign!==0)throw Error('Foreign shop partial return visible');
    await app.query('ROLLBACK');appTransaction=false;
    await app.query('BEGIN READ ONLY');appTransaction=true;
    await app.query("SELECT set_config('app.shop_id',$1,true)",[otherShop]);
    for(const table of newReturnTables){
      const expected=table==='invoice_order_partial_returns'?1:0;
      const seen=(await app.query('SELECT count(*)::int AS count FROM '+table)).rows[0].count;
      if(seen!==expected)throw Error('Cross-shop return evidence leak: '+table);
    }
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
    status:'PASS',source:'fresh scheduled encrypted R2 production backup, restored copy only',
    candidateSha:execute('git',['rev-parse','HEAD']),
    migrationRuns,baselineMigrationLedger:baselineLedger.length,finalMigrationLedger:23,
    originalPublicTables:baselineTables.length,publicTablesAfter027:allTables.rows[0].n,
    expandedBackupInventory:inventory.rowCount,
    originalRowFingerprintsUnchanged:baselineFingerprints.size,
    retainedBaselineMetrics:Object.keys(before).length,
    forcedRlsTables:checked.rows[0].forced,newReturnTablesChecked:newReturnTables.length,
    newReturnTablesAppendOnlyGrants:true,newReturnTablesForeignKeys:true,
    appRoleLeastPrivilege:true,twoTenantRlsProbe:true,returnTableTwoTenantRlsProbe:true,
    expenseBalanceIntegrity:true,financeIntegrity,
    originalInvoices:before.invoices?.split(':')[0]??'unknown',
    encryptedArchiveSha256:createHash('sha256').update(ciphertext).digest('hex'),
    destination:'disposable loopback-only PostgreSQL',
    productionDatabaseMutated:false,mediaObjectBytesCertified:false
  }));
}finally{
  if(client)await client.end().catch(()=>undefined);
  dump.fill(0);
  if(started)try{execute('docker',['rm','-f',container]);}catch(error){console.error('Temporary container cleanup required:',String(error));}
}
