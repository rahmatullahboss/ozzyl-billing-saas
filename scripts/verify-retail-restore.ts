/**
 * Retail + Expense + Print Profile restore gate for one strictly disposable LOCAL
 * PostgreSQL QA database. Export a single REPEATABLE READ snapshot shared by
 * source fingerprints and pg_dump, so concurrent inserts cannot create false
 * comparison failures. This is NOT an encrypted R2 production restore test.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
import {config} from '../src/config.js';

const database=new URL(config.databaseUrl);
const ownerUrl=new URL(config.ownerUrl);
const dbName=decodeURIComponent(database.pathname.slice(1));
if(config.production||process.env.NODE_ENV==='production'||process.env.OZZYL_INTEGRATION_QA!=='1' ||
  !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(dbName)||
  database.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
  database.port!=='55492'||ownerUrl.port!=='55492'||
  ownerUrl.pathname!==database.pathname||ownerUrl.username!=='ozzyl_owner'){
  throw new Error('REFUSE: only an Agent00-created disposable localhost PostgreSQL QA database is permitted');
}

// The canonical six-shard runner may run inside a fresh A00-labeled,
 // random-name, tmpfs PostgreSQL 18 container. Never accept an unlabelled
 // container name or point a restore test at production.
const isolatedQaSource=process.env.OZZYL_QA_PG_SOURCE_CONTAINER??null;
if(isolatedQaSource&&!/^ozzyl-elec-pg18-[0-9a-f]{10}$/.test(isolatedQaSource))
  throw Error('RESTORE_QA_UNRECOGNIZED_SOURCE_CONTAINER');
const sourceContainer=isolatedQaSource??'ozzyl-billing-local-postgres-1';
const targetContainer='ozzyl-retail-restore-'+randomBytes(6).toString('hex');
const tables=[
  'users','shops','memberships','sessions','identity_tokens','invoices',
  'invoice_lines','invoice_payments','idempotency_keys','catalog_products',
  'stock_movements','expense_categories','expenses','expense_payments',
  'catalog_categories','product_media','product_media_events','refund_records',
  'shop_tax_policies','invoice_tax_snapshots','audit_events','invoice_sequences',
  'customers','invoice_handovers','invoice_handover_lines',
  'invoice_order_returns','invoice_order_return_lines',
  'product_barcode_aliases','retail_scan_groups','retail_scan_group_items',
  'schema_migrations'
] as const;
const tenantTables=[
  'invoices','invoice_lines','invoice_payments','idempotency_keys','catalog_products',
  'stock_movements','expense_categories','expenses','expense_payments',
  'catalog_categories','product_media','product_media_events','refund_records',
  'shop_tax_policies','invoice_tax_snapshots','audit_events','invoice_sequences',
  'customers','invoice_handovers','invoice_handover_lines',
  'invoice_order_returns','invoice_order_return_lines',
  'product_barcode_aliases','retail_scan_groups','retail_scan_group_items'
] as const;
/** pg_dump only contains database objects, not PostgreSQL cluster-wide roles.
 * The restored RLS policies refer to these non-login groups. Their *safe*
 * attributes are independently confirmed against the isolated source cluster,
 * then recreated only inside the randomly named disposable restore container.
 * This is schema/policy restore QA, NOT a substitute for full production ACL QA.
 */
const noLoginRestoreRoles=[
  ['ozzyl_cash_refund_executor',true],
  ['ozzyl_dealer_platform',false],
  ['ozzyl_auth_session_writer',false],
  ['ozzyl_auth_control_writer',false],
  ['ozzyl_consent_writer',false],
  ['ozzyl_pos_sms_admin',false],
  ['ozzyl_pos_sms_dispatcher',false],
  ['ozzyl_commerce_capability_writer',false]
] as const;
const roleNames=noLoginRestoreRoles.map(([name])=>name);
const rolesSql=`SELECT coalesce(jsonb_agg(jsonb_build_object(
 'name',rolname,'inherit',rolinherit,'login',rolcanlogin,
 'super',rolsuper,'createdb',rolcreatedb,'createrole',rolcreaterole,
 'replication',rolreplication,'bypassrls',rolbypassrls
 ) ORDER BY rolname),'[]'::jsonb) AS roles FROM pg_roles WHERE rolname IN
 (${roleNames.map(name=>"'"+name+"'").join(',')})`;
const policiesSql=`SELECT coalesce(jsonb_object_agg(
 schemaname||'.'||tablename||'.'||policyname,
 jsonb_build_object('permissive',permissive,'roles',roles,
  'cmd',cmd,'qual',qual,'check',with_check)
 ),'{}'::jsonb) AS policies FROM pg_policies WHERE schemaname='public'`;
const fingerprintSql=`SELECT jsonb_object_agg(table_name,record) AS metrics FROM (
${tables.map(name=>`SELECT '${name}' AS table_name,jsonb_build_object(
'count',count(*)::int,'fingerprint',md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text COLLATE "C"),'')))
AS record FROM ${name} t`).join(' UNION ALL ')}
) source`;
const idemCols=['shop_id','action','idem_key','request_hash','response_json','created_at'] as const;
// Diagnostic only: field-level *hashes*, never plaintext key/response or PII.
const idemHashSql=`SELECT jsonb_build_object(${idemCols.map(c=>
  "'"+c+"',md5(coalesce(string_agg(coalesce(to_jsonb(t."+c+")::text,'null'),'|' ORDER BY t.shop_id,t.action COLLATE \"C\",t.idem_key COLLATE \"C\"),''))"
).join(',')}) AS hashes FROM idempotency_keys t`;
const rlsSql=`SELECT jsonb_object_agg(relname,jsonb_build_object(
'rls',relrowsecurity,'forced',relforcerowsecurity)) AS metrics
FROM pg_class WHERE relkind='r' AND relname IN
(${tenantTables.map(name=>"'"+name+"'").join(',')})`;

function cmd(program:string,args:string[],input?:Buffer,timeout=60000):Buffer{
  const r=spawnSync(program,args,{encoding:'buffer',input,timeout,maxBuffer:48*1024*1024});
  if(r.status!==0||r.error)throw new Error(program+' verification failed: '+String(r.error??r.stderr?.toString('utf8').slice(0,650)));
  return r.stdout as Buffer;
}
function psql(container:string,sql:string):unknown{
  const out=cmd('docker',['exec',container,'psql','-U','ozzyl_owner','-d',dbName,'-tA','-c',sql]);
  return JSON.parse(out.toString('utf8').trim());
}
const source=new pg.Client({connectionString:config.ownerUrl});
let restored=false,transaction=false;
await source.connect();
try{
  const labelKey=isolatedQaSource?'ozzyl.qa':'com.docker.compose.project';
  const expectedLabel=isolatedQaSource?'electronics-disposable':'ozzyl-billing-local';
  const label=cmd('docker',['inspect','-f','{{ index .Config.Labels "'+labelKey+'" }}',sourceContainer]).toString().trim();
  if(label!==expectedLabel)throw new Error('Refusing to inspect unapproved PostgreSQL source');
  await source.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  transaction=true;
  const snapshot=String((await source.query('SELECT pg_export_snapshot() AS name')).rows[0].name);
  const sourceMetrics=(await source.query(fingerprintSql)).rows[0].metrics;
  const sourceIdemHashes=(await source.query(idemHashSql)).rows[0].hashes as Record<string,string>;
  const sourceTimeZone=(await source.query("SHOW TimeZone")).rows[0].TimeZone as string;
  const sourceRls=(await source.query(rlsSql)).rows[0].metrics;
  const sourceRoles=(await source.query(rolesSql)).rows[0].roles as Array<{
    name:string;inherit:boolean;login:boolean;super:boolean;
    createdb:boolean;createrole:boolean;replication:boolean;bypassrls:boolean
  }>;
  const sourcePolicies=(await source.query(policiesSql)).rows[0].policies;
  if(sourceRoles.length!==noLoginRestoreRoles.length||
     noLoginRestoreRoles.some(([name,inherit])=>{
       const role=sourceRoles.find(row=>row.name===name);
       return !role||role.inherit!==inherit||role.login||role.super||
         role.createdb||role.createrole||role.replication||role.bypassrls;
     }))throw Error('Source NOLOGIN permission-group roles unsafe or missing');
  const member=(await source.query(
    'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[]) AND pg_has_role($2,rolname,$3)',
    [roleNames,'ozzyl_app','MEMBER'])).rows;
  if(member.length)throw Error('Ordinary POS app is member of protected restore group');
  if(Object.keys(sourceMetrics??{}).length!==tables.length ||
    Object.keys(sourceRls??{}).length!==tenantTables.length||
    Object.values(sourceRls).some((v:any)=>!v.rls||!v.forced))throw Error('Source schema or forced RLS incomplete');
  const dump=cmd('docker',['exec',sourceContainer,'pg_dump','-U','ozzyl_owner','-d',dbName,
    '--format=custom','--no-owner','--snapshot',snapshot],undefined,90000);
  if(dump.length<1000)throw Error('Unexpectedly small dump');
  await source.query('COMMIT');transaction=false;
  const password=randomBytes(24).toString('hex');
  cmd('docker',['run','--rm','-d','--name',targetContainer,'--network','none',
    '-e','POSTGRES_DB='+dbName,'-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_PASSWORD='+password,'postgres:18']);
  restored=true;
  let ready=false;
  for(let n=0;n<50;n++){
    const status=spawnSync('docker',['exec',targetContainer,'pg_isready','-U','ozzyl_owner','-d',dbName],
      {encoding:'utf8',timeout:3000});
    if(status.status===0){
      // initdb starts a temporary postmaster and restarts it. Avoid restoring
      // during that short shutdown window by requiring a real SQL query.
      const check=spawnSync('docker',['exec',targetContainer,'psql','-U','ozzyl_owner',
        '-d',dbName,'-tA','-c','SELECT 1'],{encoding:'utf8',timeout:3000});
      if(check.status===0&&check.stdout.trim()==='1'){ready=true;break;}
    }
    await sleep(250);
  }
  if(!ready)throw Error('Local temporary PostgreSQL restore container not ready');
  await sleep(1200); // let initdb hand off to its final PostgreSQL process
  // pg_dump cannot recreate cluster-global roles. Strictly restore only the
  // known NOLOGIN groups required by recorded RLS policies; no passwords,
  // no extra membership, and never on the running source PostgreSQL.
  for(const [name,inherit] of noLoginRestoreRoles){
    cmd('docker',['exec',targetContainer,'psql','-U','ozzyl_owner','-d',dbName,
      '-v','ON_ERROR_STOP=1','-c',
      'CREATE ROLE "'+name+'" NOLOGIN '+(inherit?'INHERIT':'NOINHERIT')+
        ' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS']);
  }
  const targetRoles=psql(targetContainer,rolesSql);
  if(JSON.stringify(targetRoles)!==JSON.stringify(sourceRoles))
    throw Error('Disposable restore NOLOGIN role attributes mismatch');
  cmd('docker',['exec','-i',targetContainer,'pg_restore','-U','ozzyl_owner','-d',dbName,
    '--no-owner','--no-acl','--exit-on-error'],dump,90000);
  const targetMetrics=psql(targetContainer,fingerprintSql) as Record<string,unknown>;
  const targetIdemHashes=psql(targetContainer,idemHashSql) as Record<string,string>;
  const targetTimeZone=psql(targetContainer,"SELECT to_jsonb(current_setting('TimeZone'))") as string;
  const targetRls=psql(targetContainer,rlsSql) as Record<string,unknown>;
  const targetPolicies=psql(targetContainer,policiesSql);
  if(JSON.stringify(targetMetrics)!==JSON.stringify(sourceMetrics)){
    // Expose ONLY table names and counts for QA diagnosis, never row contents.
    const mismatched=tables.filter(name=>
      JSON.stringify((targetMetrics as Record<string,unknown>)[name])!==
      JSON.stringify((sourceMetrics as Record<string,unknown>)[name]));
    const counts=mismatched.map(name=>({
      table:name,
      sourceCount:(sourceMetrics as Record<string,{count:number}>)[name]?.count??null,
      targetCount:(targetMetrics as Record<string,{count:number}>)[name]?.count??null
    }));
    const driftColumns=idemCols.filter(c=>sourceIdemHashes[c]!==targetIdemHashes[c]);
    throw Error('Restored Retail/Expense data fingerprint mismatch '+JSON.stringify({counts,driftColumns,sourceTimeZone,targetTimeZone}));
  }
  if(JSON.stringify(targetRls)!==JSON.stringify(sourceRls))throw Error('Restored tenant RLS differs from original snapshot');
  if(JSON.stringify(targetPolicies)!==JSON.stringify(sourcePolicies))
    throw Error('Restored RLS policy definitions differ from source snapshot');
  const expenseIntegrity=psql(targetContainer,`SELECT to_jsonb(NOT EXISTS(
    SELECT 1 FROM expenses e WHERE e.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0)
    FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id)))`);
  if(expenseIntegrity!==true)throw Error('Restored expense balance integrity failed');
  console.log(JSON.stringify({
    status:'PASS',scope:'disposable LOCAL QA snapshot',
    source:'single exported REPEATABLE READ snapshot',
    tablesVerified:tables.length,forcedRlsVerified:tenantTables.length,
    noLoginPermissionRolesRecreated:noLoginRestoreRoles.length,
    sourceAndRestoredRlsPolicyDefinitionsMatch:true,aclRestorationVerified:false,
    dumpBytes:dump.length,expenseBalanceIntegrity:true,
    retailMediaMetadataIncluded:true,mediaObjectBytesIncluded:false,
    offsiteBackup:false,productionCopy:false
  }));
}finally{
  if(transaction)await source.query('ROLLBACK').catch(()=>undefined);
  await source.end().catch(()=>undefined);
  if(restored)try{cmd('docker',['rm','-f',targetContainer]);}
    catch(e){console.error('WARNING: cannot remove temporary restore container:',String(e));}
}
