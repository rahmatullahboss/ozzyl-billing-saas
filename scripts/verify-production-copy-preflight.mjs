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
  audit:"SELECT count(*)::text AS value FROM audit_events"
};
const optional={
  expenses:"SELECT count(*)::text||':'||coalesce(sum(amount_minor),0)::text||':'||coalesce(sum(paid_minor),0)::text AS value FROM expenses",
  refunds:"SELECT count(*)::text||':'||coalesce(sum(amount_minor),0)::text AS value FROM refund_records",
  taxSnapshots:"SELECT count(*)::text||':'||coalesce(sum(tax_minor),0)::text AS value FROM invoice_tax_snapshots",
  categories:"SELECT count(*)::text AS value FROM catalog_categories",
  mediaMetadata:"SELECT count(*)::text AS value FROM product_media",
  mediaEvents:"SELECT count(*)::text AS value FROM product_media_events"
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
  execute('docker',['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d','ozzyl_billing',
    '--no-owner','--no-acl','--exit-on-error'],dump,undefined,90000);
  client=new pg.Client({connectionString:qaEnv.DATABASE_OWNER_URL});
  await client.connect();
  async function fingerprint(){
    const result={};
    for(const [name,sql] of Object.entries(financial))result[name]=String((await client.query(sql)).rows[0].value);
    for(const [name,sql] of Object.entries(optional)){
      const table=name==='expenses'?'expenses':name==='refunds'?'refund_records':
        name==='taxSnapshots'?'invoice_tax_snapshots':name==='categories'?'catalog_categories':
        name==='mediaMetadata'?'product_media':'product_media_events';
      if((await client.query('SELECT to_regclass($1) AS value',[table])).rows[0].value)
        result[name]=String((await client.query(sql)).rows[0].value);
    }
    return result;
  }
  const before=await fingerprint();
  for(let n=0;n<2;n++)execute('npx',['tsx','src/migrate.ts'],undefined,qaEnv,90000);
  const after=await fingerprint();
  for(const [key,value] of Object.entries(before))if(after[key]!==value)throw Error('Production-copy invariant changed: '+key);
  const checked=await client.query(`SELECT count(*)::int AS count,
    count(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity)::int AS forced
    FROM pg_class WHERE relkind='r' AND relname IN (
      'invoices','invoice_lines','invoice_payments','catalog_products','stock_movements',
      'expense_categories','expenses','expense_payments','catalog_categories','product_media',
      'product_media_events','refund_records','shop_tax_policies','invoice_tax_snapshots',
      'audit_events','idempotency_keys')`);
  if(checked.rows[0].count!==16||checked.rows[0].forced!==16)
    throw Error('Production-copy Retail forced RLS incomplete');
  const appRole=await client.query("SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'");
  if(appRole.rowCount!==1||appRole.rows[0].rolsuper||appRole.rows[0].rolbypassrls)
    throw Error('Unsafe app role on restored production copy');
  const balanced=await client.query(`SELECT NOT EXISTS(
    SELECT 1 FROM expenses e WHERE e.paid_minor<>(
      SELECT coalesce(sum(p.amount_minor),0)
      FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id)) AS value`);
  if(!balanced.rows[0].value)throw Error('Production-copy expense balance mismatch');
  console.log(JSON.stringify({
    status:'PASS',source:'fresh encrypted production backup, restored copy only',
    migrationAttempts:2,retainedBaselineMetrics:Object.keys(before).length,
    forcedRlsTables:checked.rows[0].forced,expenseBalanceIntegrity:true,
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
