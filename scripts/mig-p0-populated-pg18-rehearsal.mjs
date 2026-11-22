/**
 * MIG-P0 disposable PG18 populated 72->87, replay, backup/restore and failure QA.
 * Explicit opt-in ONLY; never contacts any existing installed database.
 */
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {readFile,mkdtemp,mkdir,copyFile,writeFile,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {prepareAtomic103,inspectAdmission} from './mig-p0-candidate-admission.mjs';
import {inspectPending,pendingBytes} from './mig-p0-pending-agent-batches.mjs';
import {canonicalExpanded} from './mig-p0-canonical-expanded-inventory.mjs';
import {finalExtensions} from './mig-p0-final-extension-inventory.mjs';
import {unified54} from './mig-p0-unified54-inventory.mjs';
import {unified59} from './mig-p0-unified59-inventory.mjs';
import {unified61} from './mig-p0-unified61-inventory.mjs';
import {unified64} from './mig-p0-unified64-inventory.mjs';
import {legacyBridgeProposal} from './mig-p0-legacy-bridge-proposal.mjs';

if(process.env.MIG_P0_DISPOSABLE_QA!=='YES' || process.env.NODE_ENV==='production' || process.env.GITHUB_ACTIONS)
  throw Error('DISPOSABLE_PG18_EXPLICIT_OPT_IN_REQUIRED');
assert.equal(MIGRATION_FILES.length,87);
assert.equal(MIGRATION_FILES[71],'086_auth_session_delete_lockdown.sql');
assert.equal(MIGRATION_FILES[86],'101_commerce_shop_capability_authority.sql');
const admission=inspectAdmission();
const batch=process.env.MIG_P0_QA_BATCH??'baseline';
assert.ok(['baseline','sealed','loose','combined','canonical','pack','repair','latestPack','latestRepair','opened54','quarantine54','unified56','unified59','unified60','unified61','unified64'].includes(batch),'unknown or conflicting candidate batch');
const latest=['latestPack','latestRepair'].includes(batch);
const packVariant=['pack','latestPack'].includes(batch);
const repairVariant=['repair','latestRepair'].includes(batch);
const expanded=['canonical','pack','repair','latestPack','latestRepair'].includes(batch);
const pinned54=['opened54','quarantine54','unified56','unified59','unified60','unified61','unified64'].includes(batch);
const combined=batch==='combined'||expanded||pinned54;
const hasG10=batch!=='combined';
const pending=batch==='baseline'||combined?[]:inspectPending().batches[batch];
const combinedManifest=combined?JSON.parse(await readFile(new URL('../docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json',import.meta.url),'utf8')):null;
if(combined){assert.equal(combinedManifest.status,'QA_ONLY_NOT_ADMITTED');assert.equal(combinedManifest.baselineLedgerEntries,87);assert.ok(combinedManifest.candidates.every((x,i)=>x.order===i+1&&x.admission==='NOT_ADMITTED'&&/^sql\/candidates\/[a-z0-9_]+_UNNUMBERED\.sql$/.test(x.path)));}
const executionCandidates=batch==='unified64'?unified64().sequence:batch==='unified61'?unified61().sequence:batch==='unified60'?unified59().extended:batch==='unified59'?unified59().sequence:batch==='unified56'?unified54().unified:pinned54?unified54().variants[batch==='opened54'?'opened':'quarantine']:latest?finalExtensions().variants[batch]:expanded?canonicalExpanded().variants[batch]:combined?combinedManifest.candidates.map(x=>({filename:x.path.split('/').at(-1),sha256:x.sha256})):[...admission.candidates,...pending];
const finalCount=87+executionCandidates.length;
const unifiedLifecycle=(batch==='combined'||pinned54)&&executionCandidates.some(c=>c.filename==='a00_exact_partial_nonstock_compat_UNNUMBERED.sql');
const unifiedStockDisposal=unifiedLifecycle&&executionCandidates.some(c=>c.filename==='serial_p0_joint_stock_disposal_UNNUMBERED.sql');
const unifiedAuthorityReader=unifiedLifecycle&&executionCandidates.some(c=>c.filename==='g16_authorization_helper_least_privilege_UNNUMBERED.sql');
const unifiedSerialEventColumns=['order_partial_return_id','warranty_service_event_id','nonstock_origin_event_id','nonstock_location_id','nonstock_reference',...(unifiedStockDisposal?['stock_disposal_id']:[]),...(combinedManifest?.candidates.some(c=>c.path.endsWith('/agent_a_tracked_nonstock_salvage_UNNUMBERED.sql'))?['nonstock_destination_id']:[])];
const candidateBytes=async item=>{
  const bytes=item.source?pendingBytes(item):await readFile(new URL('../sql/candidates/'+item.filename,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256,item.filename+' exact-byte drift');
  return bytes;
};
for(const item of executionCandidates)await candidateBytes(item);
console.log('MIG_P0_QA_BATCH '+batch+' candidate_count='+executionCandidates.length);
for(const item of admission.registered){
  const bytes=await readFile(new URL('../sql/'+item.filename,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256,item.filename+' working-tree drift');
}
for(const item of admission.candidates){
  const bytes=await readFile(new URL('../sql/candidates/'+item.filename,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256,item.filename+' working-tree drift');
}
const explicitPort=process.env.MIG_P0_QA_PORT;
if(explicitPort!==undefined)assert.match(explicitPort,/^55\d{3}$/,'isolated QA port 55000–55999 required');
const port=explicitPort===undefined?{baseline:55673,sealed:55674,loose:55675,combined:55676,canonical:55677,pack:55678,repair:55679,latestPack:55680,latestRepair:55681,opened54:55682,quarantine54:55683,unified56:55684,unified59:55685,unified60:55686,unified61:55687,unified64:55689}[batch]:Number(explicitPort);
const ownerPass=randomBytes(24).toString('hex'),appPass=randomBytes(24).toString('hex');
const container='mig-p0-rehearsal-'+randomBytes(5).toString('hex');
const ownerUrl=(db,targetPort=port)=>'postgres://ozzyl_owner:'+ownerPass+'@127.0.0.1:'+targetPort+'/'+db;
const appUrl=(db,targetPort=port)=>'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+targetPort+'/'+db;
const sha=(bytes)=>createHash('sha256').update(bytes).digest('hex');
let started=false,qaRunnerRoot=null,legacyFull=null,legacyFullRoot=null;
function docker(args,input){
  const r=spawnSync('docker',args,{encoding:null,timeout:120000,maxBuffer:64*1024*1024,input});
  if(r.status!==0||r.error)throw Error('DISPOSABLE_DOCKER_COMMAND_FAILED '+String(r.status));
  return r.stdout;
}
async function freePort(targetPort=port){
  const s=createServer();
  await new Promise((resolve,reject)=>{
    s.once('error',reject);s.listen(targetPort,'127.0.0.1',resolve);
  }).catch(()=>{throw Error('DISPOSABLE_QA_PORT_OCCUPIED');});
  await new Promise((resolve,reject)=>s.close(e=>e?reject(e):resolve()));
}
async function using(db,fn,targetPort=port){
  const c=new pg.Client({connectionString:ownerUrl(db,targetPort),connectionTimeoutMillis:1500});
  await c.connect();try{return await fn(c);}finally{await c.end();}
}
async function ready(){
  let last='UNKNOWN';
  for(let i=0;i<80;i++){
    try{await using('migp0_source',async c=>{
      const v=(await c.query("SHOW server_version_num")).rows[0].server_version_num;
      assert.equal(Math.floor(Number(v)/10000),18);
    });return;}catch(err){last=String(err?.code||err?.name||'CONNECT_FAILED');await new Promise(r=>setTimeout(r,200));}
  }
  const status=docker(['inspect','-f','{{.State.Status}}|{{.State.ExitCode}}',container]).toString().trim();
  throw Error('DISPOSABLE_PG18_NOT_READY '+last+' status='+status);
}
function migrate(db,success=true,root=process.cwd(),expectedFailure,targetPort=port){
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl(db,targetPort),
    DATABASE_URL:appUrl(db,targetPort),DATABASE_APP_PASSWORD:appPass,
    OZZYL_SHOWROOM_EMI_ENABLED:'false',OZZYL_CUSTOMER_INVOICE_ENABLED:'false',
    OZZYL_ELECTRONICS_SERIAL_ENABLED:'false',POS_SMS_LIVE_ENABLED:'false'};
  const r=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],
    {cwd:root,env,encoding:'utf8',timeout:120000,maxBuffer:1024*1024});
  assert.equal(r.status===0,success,'real migrator unexpected result');
  if(!success){
    if(expectedFailure)assert.match(r.stderr,expectedFailure);
    return;
  }
  const row=r.stdout.trim().split(/\r?\n/).find(x=>x.includes('"MIGRATION_PASS"'));
  assert.ok(row,'migrator receipt missing');
  return JSON.parse(row);
}
// Private temporary runner tree: exact canonical runner/config and registered SQL,
 // Provisional QA-only filenames (700–999) are never checked in or admitted.
 function qaCandidateFilename(i,item){
   assert.ok(Number.isInteger(i)&&i>=0&&i<300,'temporary QA migration namespace exhausted');
   const number=700+i;
   assert.ok(admission.registered.every(r=>Number(r.filename.slice(0,3))<700),'registered migration collides with temporary QA namespace');
   return String(number)+'_qa_only_'+item.filename.toLowerCase().replace(/^\d+_/,'');
 }
 async function stageQaRunner(){
   qaRunnerRoot=await mkdtemp(join(tmpdir(),'ozzyl-mig-p0-runner-'));
   const src=join(qaRunnerRoot,'src'),sql=join(qaRunnerRoot,'sql');
   await mkdir(src);await mkdir(sql);
   await symlink(resolve('node_modules'),join(qaRunnerRoot,'node_modules'),'dir');
   await writeFile(join(qaRunnerRoot,'package.json'),'{"type":"module"}');
   for(const f of ['migrate.ts','config.ts'])await copyFile(resolve('src',f),join(src,f));
   for(const item of admission.registered)await copyFile(resolve('sql',item.filename),join(sql,item.filename));
   const proposed=[];
   for(const [i,item] of executionCandidates.entries()){
     const original=await candidateBytes(item);
     const bytes=item.filename.startsWith('103_')?prepareAtomic103(original):original;
     const filename=qaCandidateFilename(i,item);
     await writeFile(join(sql,filename),bytes);
     proposed.push({filename,checksum:sha(bytes)});
   }
   const manifest=await readFile(resolve('src','migration-manifest.ts'),'utf8');
   const marker="'101_commerce_shop_capability_authority.sql'\n] as const;";
   assert.equal(manifest.split(marker).length,2);
   await writeFile(join(src,'migration-manifest.ts'),manifest.replace(marker,
     "'101_commerce_shop_capability_authority.sql',\n"+proposed.map(x=>"  '"+x.filename+"'").join(',\n')+'\n] as const;'));
   return proposed;
 }
 async function ledger(db,targetPort=port){return using(db,async c=>(await c.query(
  'SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,targetPort);}
async function fingerprint(db,targetPort=port){
  return using(db,async c=>{
    const out={};
    for(const table of ['users','shops','memberships','customers']){
      // Only the proven inert additive shop lock column is omitted. All
      // original fields remain in the historical fingerprint on both sides.
      const removed=unifiedAuthorityReader&&table==='shops'?['g16_auth_lock_anchor']:[];
      const sql="SELECT count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(t)-$1::text[])::text,'|' ORDER BY (to_jsonb(t)-$1::text[])::text),'')) AS hash FROM "+table+" t";
      out[table]=(await c.query(sql,[removed])).rows[0];
    }
    for(const [table,columns] of Object.entries({
      invoices:'id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status,customer_id,customer_name,customer_phone,customer_address',
      invoice_lines:'id,shop_id,invoice_id,line_no,product_id,quantity,unit_price_minor,total_minor',
      invoice_payments:'id,shop_id,invoice_id,method,amount_minor',
      catalog_products:'id,shop_id,track_stock,stock_on_hand,reserved_pieces,unit_price_minor',
      stock_movements:'id,shop_id,product_id,kind,delta_pieces,before_pieces,after_pieces,invoice_line_id'
    })){
      const sql="SELECT count(*)::int AS n, md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text),'')) AS hash FROM (SELECT "+columns+" FROM "+table+") t";
      out[table]=(await c.query(sql)).rows[0];
    }
    return out;
  },targetPort);
}
async function createDb(name){docker(['exec',container,'createdb','-U','ozzyl_owner',name]);}
function backup(db){
  const bytes=docker(['exec',container,'pg_dump','-U','ozzyl_owner','-d',db,'-Fc']);
  assert.ok(bytes.length>2000);return bytes;
}
async function restore(name,bytes){
  await createDb(name);
  docker(['exec','-i',container,'pg_restore','-U','ozzyl_owner','-d',name],bytes);
}
async function seed72(){
  await using('migp0_source',async c=>{
    await c.query('BEGIN');
    try{
      await c.query("CREATE ROLE ozzyl_app LOGIN PASSWORD '"+appPass+"' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE");
      await c.query("CREATE TABLE schema_migrations(filename TEXT PRIMARY KEY, checksum TEXT NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'), applied_at TIMESTAMPTZ NOT NULL DEFAULT now(), baselined BOOLEAN NOT NULL DEFAULT false)");
      for(const name of MIGRATION_FILES.slice(0,72)){
        const sql=await readFile(new URL('../sql/'+name,import.meta.url));
        await c.query(sql.toString('utf8'));
        await c.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[name,sha(sql)]);
      }
      const user=(await c.query("INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES('migp0-a@example.invalid','Synthetic A','qa-no-login',now()) RETURNING id")).rows[0].id;
      const other=(await c.query("INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES('migp0-b@example.invalid','Synthetic B','qa-no-login',now()) RETURNING id")).rows[0].id;
      const a=(await c.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES('migp0-a','Synthetic Shop A',$1,now()+interval '10 days') RETURNING id",[user])).rows[0].id;
      const b=(await c.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES('migp0-b','Synthetic Shop B',$1,now()+interval '10 days') RETURNING id",[other])).rows[0].id;
      await c.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER'),($3,$4,'OWNER')",[a,user,b,other]);
      for(const [shop,actor] of [[a,user],[b,other]]){
        const product=(await c.query("INSERT INTO catalog_products(shop_id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,'Historical SKU',125,true,true,8,0) RETURNING id",[shop])).rows[0].id;
        await c.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',10,0,10,'Legacy fixture')",[shop,product,actor]);
        const customer=(await c.query("INSERT INTO customers(shop_id,name,phone) VALUES($1,'Synthetic customer','+8801300000000') RETURNING id",[shop])).rows[0].id;
        const inv=(await c.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,customer_id,customer_name,customer_phone) VALUES($1,1,$2,250,250,$3,'Synthetic customer','+8801300000000') RETURNING id",[shop,actor,customer])).rows[0].id;
        const line=(await c.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,1,'Historical SKU',2,125,250,$3) RETURNING id",[shop,inv,product])).rows[0].id;
        await c.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',250)",[shop,inv]);
        await c.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) VALUES($1,$2,$3,'SALE',-2,10,8,'Legacy fixture',$4)",[shop,product,actor,line]);
      }
      await c.query('COMMIT');
    }catch(err){await c.query('ROLLBACK').catch(()=>{});throw err;}
  });
}
// Reconstruct global roles as well as a database in a distinct PG18 cluster.
// Never reads real installations, never dumps role passwords.
async function crossClusterRestore(db,expectedLedger,expectedFingerprint){
  const targetPort=55688, target='mig-p0-restore-'+randomBytes(5).toString('hex');
  assert.notEqual(targetPort,port);await freePort(targetPort);
  const admin='migp0_restore_admin',adminPass=randomBytes(24).toString('hex');
  const roleSql=docker(['exec',container,'pg_dumpall','-U','ozzyl_owner','--roles-only','--no-role-passwords']);
  assert.doesNotMatch(roleSql.toString(),/PASSWORD\s+'|SCRAM-SHA-256\$|md5[0-9a-f]{32}/i);
  const archive=backup(db);
  const catalog=async (name,p=port)=>using(name,async c=>{
    const out={};
    const queries={
      roles:"SELECT rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls FROM pg_roles WHERE rolname LIKE 'ozzyl_%' ORDER BY rolname",
      members:"SELECT pg_get_userbyid(roleid) role,pg_get_userbyid(member) member,admin_option,inherit_option,set_option FROM pg_auth_members WHERE pg_get_userbyid(roleid) LIKE 'ozzyl_%' OR pg_get_userbyid(member) LIKE 'ozzyl_%' ORDER BY 1,2",
      routines:"SELECT p.oid::regprocedure::text signature,pg_get_userbyid(p.proowner) owner,p.prosecdef,p.proconfig,md5(pg_get_functiondef(p.oid)) body,coalesce((SELECT string_agg(x::text,',' ORDER BY x::text) FROM unnest(coalesce(p.proacl,acldefault('f',p.proowner))) x),'') acl FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind IN ('f','p') ORDER BY 1",
      relations:"SELECT relname,relkind,pg_get_userbyid(relowner) owner,relrowsecurity,relforcerowsecurity,coalesce((SELECT string_agg(x::text,',' ORDER BY x::text) FROM unnest(coalesce(relacl,acldefault((CASE WHEN relkind='S' THEN 's' ELSE 'r' END)::\"char\",relowner))) x),'') acl FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','S','m') ORDER BY relname",
      columns:"SELECT c.relname,a.attname,coalesce((SELECT string_agg(x::text,',' ORDER BY x::text) FROM unnest(a.attacl) x),'') acl FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relnamespace='public'::regnamespace AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL ORDER BY 1,2",
      policies:"SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
      triggers:"SELECT tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) def FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace) ORDER BY 1,2"
    };
    for(const [key,sql] of Object.entries(queries))out[key]=(await c.query(sql)).rows;
    return out;
  },p);
  const original=await catalog(db);
  let running=false;
  try{
    docker(['run','--detach','--rm','--pull=never','--name',target,'--label','ozzyl.qa=mig-p0-disposable-restore',
      '--publish','127.0.0.1:'+targetPort+':5432','--tmpfs','/var/lib/postgresql:rw,size=1536m',
      '--env','POSTGRES_USER='+admin,'--env','POSTGRES_DB=postgres','--env','POSTGRES_PASSWORD='+adminPass,'postgres:18-alpine']);
    running=true;
    assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',target]).toString().trim(),'mig-p0-disposable-restore');
    for(let i=0;i<80;i++){
      const c=new pg.Client({connectionString:'postgres://'+admin+':'+adminPass+'@127.0.0.1:'+targetPort+'/postgres',connectionTimeoutMillis:1500});
      try{await c.connect();assert.equal(Math.floor(Number((await c.query('SHOW server_version_num')).rows[0].server_version_num)/10000),18);await c.end();break;}
      catch(err){await c.end().catch(()=>{});if(i===79)throw err;await new Promise(r=>setTimeout(r,250));}
    }
    docker(['exec','-i',target,'psql','-X','-v','ON_ERROR_STOP=1','-U',admin,'-d','postgres'],roleSql);
    // Credentials are freshly generated synthetic values, never copied from backup.
    docker(['exec','-i',target,'psql','-X','-v','ON_ERROR_STOP=1','-U',admin,'-d','postgres'],Buffer.from("ALTER ROLE ozzyl_owner PASSWORD '"+ownerPass+"'; ALTER ROLE ozzyl_app PASSWORD '"+appPass+"';"));
    docker(['exec',target,'createdb','-U',admin,'-O','ozzyl_owner','migp0_cross_restore']);
    docker(['exec','-i',target,'pg_restore','--exit-on-error','-U','ozzyl_owner','-d','migp0_cross_restore'],archive);
    assert.deepEqual(await ledger('migp0_cross_restore',targetPort),expectedLedger);
    assert.deepEqual(await fingerprint('migp0_cross_restore',targetPort),expectedFingerprint);
    const recovered=await catalog('migp0_cross_restore',targetPort);
    for(const key of Object.keys(original)){
      // ACL storage order and explicit default ACL are not authority. The queries sort complete ACL
      // entries (grantee, grantor, privilege and grant option) before comparison.
      assert.equal(recovered[key].length,original[key].length,'cross-cluster '+key+' count drift');
      for(let i=0;i<original[key].length;i++){
        const before=original[key][i],after=recovered[key][i];
        assert.deepEqual(after,before,'cross-cluster '+key+' '+(before.relname??before.signature??before.rolname??before.table??i)+' drift');
      }
    }
    assert.equal(migrate('migp0_cross_restore',true,qaRunnerRoot,undefined,targetPort).applied,0);
    assert.deepEqual(await ledger('migp0_cross_restore',targetPort),expectedLedger);
    console.log('PASS MIG_P0_CROSS_CLUSTER_ROLE_SCHEMA_RESTORE_AND_REPLAY');
  }finally{
    if(running){
      assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',target]).toString().trim(),'mig-p0-disposable-restore');
      docker(['stop',target]);console.log('MIG_P0_CROSS_CLUSTER_RESTORE_CLEANED');
    }
  }
}
try{
  await freePort();
  docker(['run','--detach','--rm','--pull=never','--name',container,'--label','ozzyl.qa=mig-p0-disposable',
    '--publish','127.0.0.1:'+port+':5432','--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '--env','POSTGRES_USER=ozzyl_owner','--env','POSTGRES_DB=migp0_source',
    '--env','POSTGRES_PASSWORD='+ownerPass,'postgres:18-alpine']);
  started=true;
  assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]).toString().trim(),'mig-p0-disposable');
  await ready();
  await seed72();
  const old=await ledger('migp0_source'),before=await fingerprint('migp0_source');
  assert.equal(old.length,72);assert.equal(before.users.n,2);
  assert.equal(before.shops.n,2);assert.equal(before.memberships.n,2);assert.equal(before.customers.n,2);
  for(const table of ['invoices','invoice_lines','invoice_payments','catalog_products'])assert.equal(before[table].n,2);
  assert.equal(before.stock_movements.n,4);
  const backup72=backup('migp0_source');
  console.log('PASS MIG_P0_POPULATED_PREFIX_72 backup_sha256='+sha(backup72));
  const first=migrate('migp0_source');
  assert.deepEqual({applied:first.applied,skipped:first.skipped,ledgerEntries:first.ledgerEntries},
    {applied:15,skipped:72,ledgerEntries:87});
  const up=await ledger('migp0_source');
  assert.deepEqual(up.slice(0,72),old);
  assert.deepEqual(await fingerprint('migp0_source'),before);
  const replay=migrate('migp0_source');
  assert.deepEqual({applied:replay.applied,skipped:replay.skipped,ledgerEntries:replay.ledgerEntries},
    {applied:0,skipped:87,ledgerEntries:87});
  console.log('PASS MIG_P0_POPULATED_72_TO_87_UPGRADE_AND_REPLAY');
  const backup87=backup('migp0_source');
  await restore('migp0_restored87',backup87);
  assert.deepEqual(await fingerprint('migp0_restored87'),before);
  assert.deepEqual(await ledger('migp0_restored87'),up);
  assert.equal(migrate('migp0_restored87').applied,0);
  console.log('PASS MIG_P0_BACKUP_RESTORE_87 backup_sha256='+sha(backup87));
  await restore('migp0_fail72',backup72);
  assert.deepEqual(await ledger('migp0_fail72'),old);
  await using('migp0_fail72',async c=>{
    await c.query('CREATE SEQUENCE migp0_ddl_failure_counter');
    await c.query("CREATE FUNCTION migp0_fail_after_three() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF nextval('migp0_ddl_failure_counter') >= 3 THEN RAISE EXCEPTION 'MIGP0_SYNTHETIC_MID_MIGRATION_ABORT'; END IF; END $$");
    await c.query('CREATE EVENT TRIGGER migp0_synthetic_fail ON ddl_command_end EXECUTE FUNCTION migp0_fail_after_three()');
  });
  migrate('migp0_fail72',false);
  await using('migp0_fail72',async c=>{
    const n=(await c.query('SELECT last_value FROM migp0_ddl_failure_counter')).rows[0].last_value;
    assert.ok(Number(n)>=3,'failure must happen after multiple DDL attempts');
    const cnt=(await c.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n;
    assert.equal(cnt,72);
    const rolledBack=(await c.query("SELECT to_regclass('public.product_selling_units') AS relation")).rows[0].relation;
    assert.equal(rolledBack,null,'failed migration left an uncommitted table');
    await c.query('DROP EVENT TRIGGER migp0_synthetic_fail');
    await c.query('DROP FUNCTION migp0_fail_after_three()');
    await c.query('DROP SEQUENCE migp0_ddl_failure_counter');
  });
  assert.deepEqual(await ledger('migp0_fail72'),old);
  assert.deepEqual(await fingerprint('migp0_fail72'),before);
  console.log('PASS MIG_P0_MID_MIGRATION_FAILURE_FULL_ROLLBACK');
  assert.equal(migrate('migp0_fail72').applied,15);
  assert.deepEqual(await fingerprint('migp0_fail72'),before);
  console.log('PASS MIG_P0_FAILURE_RECOVERY_FORWARD_RETRY');

  // Recreate genuine historical alternate Electronics SQL from immutable Git
  // objects, not fictitious ledger rows. The fixture is not an actual site.
  await restore('migp0_divergent72',backup72);
  const legacyRef='4239a025faa9e9e6818e90a3f25969558723cbcf';
  const legacyNames=['087_showroom_emi.sql','088_customer_invoice_shares.sql',
    '089_electronics_serial.sql','090_customer_invoice_nonrevoking_links.sql',
    '091_pos_transactional_sms.sql','092_pos_sms_restricted_roles.sql'];
  await using('migp0_divergent72',async c=>{
    await c.query('BEGIN');
    for(const name of legacyNames){
      const sql=execFileSync('git',['show',legacyRef+':sql/'+name]);
      await c.query(sql.toString('utf8'));
      await c.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[name,sha(sql)]);
    }
    await c.query('COMMIT');
  });
  const divergent=await ledger('migp0_divergent72');
  assert.equal(divergent.length,78);
  migrate('migp0_divergent72',false);
  assert.deepEqual(await ledger('migp0_divergent72'),divergent);
  assert.deepEqual(await fingerprint('migp0_divergent72'),before);
  await using('migp0_divergent72',async c=>{
    const r=(await c.query("SELECT to_regclass('public.electronics_serial_units') AS original, to_regclass('public.product_selling_units') AS conflicting")).rows[0];
    assert.ok(r.original);assert.equal(r.conflicting,null);
  });
  console.log('PASS MIG_P0_REAL_LEGACY_ELECTRONICS_087_092_FAIL_CLOSED ledger=78 unchanged=true bridge_approved=false');
  if(process.env.MIG_P0_QA_LEGACY_BRIDGE==='YES'){
    const plan=legacyBridgeProposal();
    const bridgeRoot=await mkdtemp(join(tmpdir(),'ozzyl-mig-p0-legacy-bridge-'));
    try{
      const src=join(bridgeRoot,'src'),sql=join(bridgeRoot,'sql');
      await mkdir(src);await mkdir(sql);
      await symlink(resolve('node_modules'),join(bridgeRoot,'node_modules'),'dir');
      await writeFile(join(bridgeRoot,'package.json'),'{"type":"module"}');
      for(const f of ['migrate.ts','config.ts'])await copyFile(resolve('src',f),join(src,f));
      for(const item of plan.sequence){
        const bytes=execFileSync('git',['show',item.source+':sql/'+item.sourceFilename]);
        assert.equal(sha(bytes),item.sha256);
        await writeFile(join(sql,item.filename),bytes);
      }
      const manifest=await readFile(resolve('src','migration-manifest.ts'),'utf8');
      assert.match(manifest,/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/);
      await writeFile(join(src,'migration-manifest.ts'),manifest.replace(/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/,'export const MIGRATION_FILES=['+plan.sequence.map(x=>JSON.stringify(x.filename)).join(',')+'] as const;'));
      const db='migp0_divergent72';
      // Original timestamps/baseline bits and original historical receipt/link evidence.
      const history=()=>using(db,async c=>(await c.query('SELECT * FROM schema_migrations ORDER BY filename')).rows);
      const historicalRows=await history();
      await using(db,async c=>{
        const inv=(await c.query('SELECT shop_id,id,cashier_user_id FROM invoices ORDER BY shop_id LIMIT 1')).rows[0];
        await c.query("INSERT INTO customer_invoice_shares(shop_id,invoice_id,token_hash,created_by,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 day')",[inv.shop_id,inv.id,'a'.repeat(64),inv.cashier_user_id]);
        await c.query("INSERT INTO showroom_emi_plans(shop_id,invoice_id,original_total_minor,original_paid_minor,original_principal_minor,original_frequency,original_first_due_on,original_installment_count,created_by) VALUES($1,$2,250,0,250,'MONTHLY',current_date+30,2,$3)",[inv.shop_id,inv.id,inv.cashier_user_id]);
      });
      const legacyData=()=>using(db,async c=>{
        const out={};
        for(const t of ['customer_invoice_shares','showroom_emi_plans']){
          out[t]=(await c.query("SELECT count(*)::int n,md5(string_agg(to_jsonb(t)::text,'|' ORDER BY id)) hash FROM "+t+" t")).rows[0];
          assert.equal(out[t].n,1);
        }
        return out;
      });
      const oldLegacyData=await legacyData();
      const oldBusiness=await fingerprint(db);
      const last=join(sql,plan.forward.at(-1).filename),bytes=await readFile(last);
      await writeFile(last,Buffer.concat([bytes,Buffer.from('\nSELECT 1/0;\n')]));
      migrate(db,false,bridgeRoot,/22012|division by zero/);
      assert.deepEqual(await history(),historicalRows);
      assert.deepEqual(await legacyData(),oldLegacyData);
      assert.deepEqual(await fingerprint(db),oldBusiness);
      await writeFile(last,bytes);
      const receipt=migrate(db,true,bridgeRoot);
      assert.deepEqual([receipt.applied,receipt.skipped,receipt.ledgerEntries],[9,78,87]);
      const after=await history();
      assert.deepEqual(after.filter(x=>historicalRows.some(y=>y.filename===x.filename)),historicalRows);
      assert.deepEqual(await legacyData(),oldLegacyData);
      assert.deepEqual(await fingerprint(db),oldBusiness);
      const replay=migrate(db,true,bridgeRoot);
      assert.deepEqual([replay.applied,replay.skipped,replay.ledgerEntries],[0,87,87]);
      // The standard canonical runner remains deliberately incompatible.
      migrate(db,false,process.cwd(),/MIGRATION_NAMESPACE_CONFLICT|Incompatible migration/);
      assert.deepEqual(await history(),after);
      console.log('PASS MIG_P0_LEGACY_FORWARD_BRIDGE_78_TO_87_ROLLBACK_REPLAY_ORIGINAL_ROWS');
      const schema=async name=>using(name,async c=>{
        const out={};
        const queries={
          columns:"SELECT table_name,column_name,data_type,udt_name,is_nullable,column_default,is_generated,generation_expression FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,column_name",
          constraints:"SELECT conrelid::regclass::text relation,conname,pg_get_constraintdef(oid) definition,convalidated FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2",
          policies:"SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
          functions:"SELECT p.oid::regprocedure::text signature,md5(pg_get_functiondef(p.oid)) body,pg_get_userbyid(p.proowner) owner,prosecdef,proconfig,coalesce((SELECT string_agg(x::text,',' ORDER BY x::text) FROM unnest(coalesce(p.proacl,acldefault('f',p.proowner))) x),'') acl FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prokind IN ('f','p') ORDER BY 1",
          relations:"SELECT relname,relkind,relrowsecurity,relforcerowsecurity,pg_get_userbyid(relowner) owner,coalesce((SELECT string_agg(x::text,',' ORDER BY x::text) FROM unnest(coalesce(relacl,acldefault((CASE WHEN relkind='S' THEN 's' ELSE 'r' END)::\"char\",relowner))) x),'') acl FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','S','m') ORDER BY relname",
          columnGrants:"SELECT c.relname,a.attname,coalesce((SELECT string_agg(x::text,',' ORDER BY x::text) FROM unnest(a.attacl) x),'') acl FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relnamespace='public'::regnamespace AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL ORDER BY 1,2",
          triggers:"SELECT tgrelid::regclass::text relation,tgname,tgenabled,pg_get_triggerdef(oid) definition FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace) ORDER BY 1,2",
          indexes:"SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname"
        };
        for(const [key,q] of Object.entries(queries))out[key]=(await c.query(q)).rows;
        return out;
      });
      // Compare equally dump/restored schemas; pg_dump can reassociate Boolean checks.
      await restore('migp0_bridge_restored87',backup(db));
      assert.deepEqual(await ledger('migp0_bridge_restored87'),await ledger(db));
      assert.deepEqual(await fingerprint('migp0_bridge_restored87'),oldBusiness);
      const canonical=await schema('migp0_restored87'),actual=await schema('migp0_bridge_restored87');
      for(const key of Object.keys(canonical)){
        assert.equal(actual[key].length,canonical[key].length,'legacy bridge '+key+' count');
        for(let i=0;i<canonical[key].length;i++){
          if(JSON.stringify(actual[key][i])!==JSON.stringify(canonical[key][i]))console.log('LEGACY_BRIDGE_SCHEMA_DIFFERENCE '+key+' '+JSON.stringify({reference:canonical[key][i],bridge:actual[key][i]}));
          assert.deepEqual(actual[key][i],canonical[key][i],'legacy bridge '+key+' '+JSON.stringify(canonical[key][i]).slice(0,100));
        }
      }
      console.log('PASS MIG_P0_LEGACY_FORWARD_BRIDGE_SCHEMA_ACL_PARITY');
      if(process.env.MIG_P0_QA_LEGACY_FULL==='YES'){
        legacyFullRoot=bridgeRoot;
        legacyFull=async()=>{
        const extra=[];
        for(const [i,item] of executionCandidates.entries()){
          const original=await candidateBytes(item);
          const bytes=item.filename.startsWith('103_')?prepareAtomic103(original):original;
          const filename=qaCandidateFilename(i,item);
          await writeFile(join(sql,filename),bytes);
          extra.push({filename,checksum:sha(bytes)});
        }
        await writeFile(join(src,'migration-manifest.ts'),manifest.replace(/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/,'export const MIGRATION_FILES=['+[...plan.sequence,...extra].map(x=>JSON.stringify(x.filename)).join(',')+'] as const;'));
        const last=join(sql,extra.at(-1).filename),lastBytes=await readFile(last);
        await writeFile(last,Buffer.concat([lastBytes,Buffer.from('\nSELECT 1/0;\n')]));
        migrate(db,false,bridgeRoot,/22012|division by zero/);
        assert.deepEqual(await history(),after);
        assert.deepEqual(await legacyData(),oldLegacyData);
        assert.deepEqual(await fingerprint(db),oldBusiness);
        await writeFile(last,lastBytes);
        const receipt=migrate(db,true,bridgeRoot);
        assert.deepEqual([receipt.applied,receipt.skipped,receipt.ledgerEntries],[extra.length,87,87+extra.length]);
        const complete=await history();
        assert.deepEqual(complete.filter(x=>after.some(y=>y.filename===x.filename)),after);
        assert.deepEqual(await legacyData(),oldLegacyData);
        assert.deepEqual(await fingerprint(db),oldBusiness);
        assert.equal(migrate(db,true,bridgeRoot).applied,0);
        await restore('migp0_bridge_full_restore',backup(db));
        assert.deepEqual(await ledger('migp0_bridge_full_restore'),await ledger(db));
        assert.deepEqual(await fingerprint('migp0_bridge_full_restore'),oldBusiness);
        assert.equal(migrate('migp0_bridge_full_restore',true,bridgeRoot).applied,0);
        const canonicalFull=await schema('migp0_final_restore'),bridgeFull=await schema('migp0_bridge_full_restore');
        for(const key of Object.keys(canonicalFull)){
          assert.equal(bridgeFull[key].length,canonicalFull[key].length,'full bridge '+key+' count');
          for(let i=0;i<canonicalFull[key].length;i++)assert.deepEqual(bridgeFull[key][i],canonicalFull[key][i],'full bridge '+key+' '+JSON.stringify(canonicalFull[key][i]).slice(0,120));
        }
        console.log('PASS MIG_P0_LEGACY_FORWARD_BRIDGE_FULL_SCHEMA_ACL_PARITY');
        migrate(db,false,process.cwd(),/MIGRATION_NAMESPACE_CONFLICT|Incompatible migration/);
        assert.deepEqual(await history(),complete);
        console.log('PASS MIG_P0_LEGACY_FORWARD_BRIDGE_FULL_UPGRADE_ROLLBACK_REPLAY_RESTORE ledger='+complete.length);
        };
      }

    }finally{if(legacyFullRoot!==bridgeRoot)await rm(bridgeRoot,{recursive:true,force:true});}
  }


  // Demonstrate why the unpublished G10 103 cannot be enrolled byte-for-byte:
  // an embedded COMMIT ends the outer migration transaction and releases its
  // transaction-scoped advisory lock before the migrator records the filename.
  await using('migp0_restored87',async c=>{
    await c.query('BEGIN');
    await c.query('CREATE TABLE migp0_outer_tx_probe(id integer)');
    await c.query('BEGIN; COMMIT;');
    await c.query('ROLLBACK');
    assert.ok((await c.query("SELECT to_regclass('public.migp0_outer_tx_probe') AS relation")).rows[0].relation);
    await c.query('DROP TABLE migp0_outer_tx_probe');
    const sql=await readFile(new URL('../sql/candidates/103_g10_physical_cash_split_evidence.sql',import.meta.url),'utf8');
    assert.match(sql,/^BEGIN;$/m);assert.match(sql,/^COMMIT;$/m);
  });
  console.log('PASS MIG_P0_G10_103_OUTER_TRANSACTION_ESCAPE_REPRODUCED admission=HOLD');

  // Rehearse the A00 dependency order without creating numbered ledger entries.
  // Only the explicitly pinned 103 derivative is substituted, for QA only.
  const applyCandidates=async c=>{
    for(const item of executionCandidates){
      const {filename}=item;
      const original=await candidateBytes(item);
      const bytes=filename.startsWith('103_')?prepareAtomic103(original):original;
      try{await c.query(bytes.toString('utf8'));}
      catch(err){throw Error(filename+' '+err.code+' '+err.message);}
      console.log('MIG_P0_CANDIDATE_DDL '+filename+' sha256='+sha(bytes));
    }
  };
  // Seed original serial custody with an actual receipt FK and event before
  // additive physical-pack DDL. This is synthetic historical fixture data.
  await using('migp0_restored87',async c=>{
    await c.query('BEGIN');
    const {id:shop,owner_user_id:actor}=(await c.query("SELECT id,owner_user_id FROM shops WHERE slug='migp0-a'")).rows[0];
    const product=(await c.query("INSERT INTO catalog_products(shop_id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces,unit_code) VALUES($1,'Historical serial SKU',100,true,true,0,0,'PCS') RETURNING id",[shop])).rows[0].id;
    const supplier=(await c.query("INSERT INTO retail_suppliers(shop_id,name,created_by) VALUES($1,'Historical supplier',$2) RETURNING id",[shop,actor])).rows[0].id;
    const order=(await c.query("INSERT INTO purchase_orders(shop_id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,'ORDERED',100,$3,$3,now()) RETURNING id",[shop,supplier,actor])).rows[0].id;
    const poLine=(await c.query("INSERT INTO purchase_order_lines(shop_id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,1,'Historical serial SKU','PCS','Piece',1,1,1,100,100) RETURNING id",[shop,order,product])).rows[0].id;
    const receipt=(await c.query("INSERT INTO purchase_receipts(shop_id,order_id,received_by,total_minor) VALUES($1,$2,$3,100) RETURNING id",[shop,order,actor])).rows[0].id;
    const line=(await c.query("INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,1,1,100,0,1) RETURNING id",[shop,receipt,order,poLine,product])).rows[0].id;
    await c.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,updated_by) VALUES($1,$2,true,$3)",[shop,product,actor]);
    await c.query("UPDATE catalog_products SET stock_on_hand=1 WHERE shop_id=$1 AND id=$2",[shop,product]);
    await c.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,purchase_receipt_line_id) VALUES($1,$2,$3,'PURCHASE',1,0,1,'Synthetic historical receipt',$4)",[shop,product,actor,line]);
    const unit=(await c.query("INSERT INTO electronics_serial_units(shop_id,product_id,receipt_line_id,serial_number) VALUES($1,$2,$3,'MIGP0-HISTORIC-SERIAL-001') RETURNING id",[shop,product,line])).rows[0].id;
    await c.query("INSERT INTO electronics_serial_events(shop_id,unit_id,event_type,actor_user_id) VALUES($1,$2,'RECEIVED',$3)",[shop,unit,actor]);
    await c.query('COMMIT');
  });
  const priorCandidates=await fingerprint('migp0_restored87');
  const serialFingerprint=()=>using('migp0_restored87',async c=>{
    const out={};
    // Compare every original field, not the changing JSON object shape.
    // New additive fields are verified separately after the upgrade.
    const additions={
      electronics_serial_units:['custody_phase','custody_location_id','custody_transfer_line_id','custody_event_id',...((batch==='loose'||combined)?['custody_inspection_id']:[])],
      electronics_serial_events:['transfer_event_id',...((batch==='loose'||combined)?['order_return_id','supplier_return_id','inspection_source_id','inspection_destination_id','inspection_transfer_id']:[]),...(unifiedLifecycle?unifiedSerialEventColumns:packVariant?['order_partial_return_id']:repairVariant?['partial_return_id','warranty_service_event_id']:[]),...(batch==='latestRepair'?['nonstock_origin_event_id','nonstock_location_id','nonstock_reference']:[])],
      purchase_receipt_lines:[]
    };
    for(const [table,added] of Object.entries(additions)){
      out[table]=(await c.query("SELECT count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(t)-$1::text[])::text,'|' ORDER BY (to_jsonb(t)-$1::text[])::text),'')) AS hash FROM "+table+" t",[added])).rows[0];
      assert.equal(out[table].n,1);
    }
    return out;
  });
  const priorSerial=await serialFingerprint();

  await using('migp0_restored87',async c=>{
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(2026,1106)');
    await applyCandidates(c);
    const r=(await c.query("SELECT count(*)::int AS n FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND granted")).rows[0];
    assert.equal(r.n,1,'candidate SQL released migration transaction lock');
    await assert.rejects(c.query('SELECT 1/0'),err=>err.code==='22012');
    await c.query('ROLLBACK');
    assert.equal((await c.query("SELECT to_regclass('public.g10_exchange_allocations') AS relation")).rows[0].relation,null);
    assert.equal((await c.query("SELECT to_regclass('public.electronics_serial_pack_events') AS relation")).rows[0].relation,null);
  });
  assert.deepEqual(await ledger('migp0_restored87'),up);
  assert.deepEqual(await fingerprint('migp0_restored87'),priorCandidates);
  assert.deepEqual(await serialFingerprint(),priorSerial);
  console.log('PASS MIG_P0_ALL_CANDIDATE_DDL_ROLLBACK_AND_ADVISORY_LOCK');

  const proposed=await stageQaRunner();
  // A populated installation with a conflicting cluster-wide writer role
  // must fail closed, even if all its historical file checksums match.
  await using('migp0_restored87',c=>c.query('CREATE ROLE ozzyl_g16_shift_handover_writer LOGIN'));
  migrate('migp0_restored87',false,qaRunnerRoot,/G16_SHIFT_HANDOVER_WRITER_ROLE_UNSAFE/);
  assert.deepEqual(await ledger('migp0_restored87'),up);
  assert.deepEqual(await fingerprint('migp0_restored87'),priorCandidates);
  assert.deepEqual(await serialFingerprint(),priorSerial);
  await using('migp0_restored87',async c=>{
    assert.equal((await c.query("SELECT rolcanlogin FROM pg_roles WHERE rolname='ozzyl_g16_shift_handover_writer'")).rows[0].rolcanlogin,true);
    assert.equal((await c.query("SELECT to_regclass('public.g16_cash_shift_handover_offers') AS r")).rows[0].r,null);
    await c.query('DROP ROLE ozzyl_g16_shift_handover_writer');
  });
  console.log('PASS MIG_P0_UNSAFE_PREEXISTING_ROLE_FAIL_CLOSED');
  if(unifiedAuthorityReader){
    // Even an otherwise NOLOGIN role with one preexisting business-data grant
    // must not silently become the owner of authentication helpers.
    await using('migp0_restored87',async c=>{
      await c.query('CREATE ROLE ozzyl_g16_authority_reader NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION');
      await c.query('GRANT UPDATE(active) ON public.memberships TO ozzyl_g16_authority_reader');
    });
    migrate('migp0_restored87',false,qaRunnerRoot,/G16_AUTHORITY_READER_UPDATE_ACL_UNSAFE/);
    assert.deepEqual(await ledger('migp0_restored87'),up);
    assert.deepEqual(await fingerprint('migp0_restored87'),priorCandidates);
    assert.deepEqual(await serialFingerprint(),priorSerial);
    await using('migp0_restored87',async c=>{
      assert.equal((await c.query("SELECT count(*)::int n FROM pg_attribute WHERE attrelid='public.sessions'::regclass AND attname='g16_auth_lock_anchor' AND NOT attisdropped")).rows[0].n,0);
      assert.equal((await c.query("SELECT has_column_privilege('ozzyl_g16_authority_reader','public.memberships','active','UPDATE') unsafe")).rows[0].unsafe,true);
      await c.query('REVOKE UPDATE(active) ON public.memberships FROM ozzyl_g16_authority_reader');
      await c.query('DROP ROLE ozzyl_g16_authority_reader');
    });
    console.log('PASS MIG_P0_AUTHORITY_READER_EXCESS_GRANT_DENIED_ATOMICALLY');
  }
  const last=join(qaRunnerRoot,'sql',proposed.at(-1).filename);
  const lastBytes=await readFile(last);
  await writeFile(last,Buffer.concat([lastBytes,Buffer.from('\nSELECT 1/0;\n')]));
  migrate('migp0_restored87',false,qaRunnerRoot,/22012|division by zero/);
  assert.deepEqual(await ledger('migp0_restored87'),up);
  assert.deepEqual(await fingerprint('migp0_restored87'),priorCandidates);
  assert.deepEqual(await serialFingerprint(),priorSerial);
  await using('migp0_restored87',async c=>{
    assert.equal((await c.query("SELECT to_regclass('public.g16_cash_shift_handover_offers') AS r")).rows[0].r,null);
    assert.equal((await c.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname='ozzyl_g16_shift_handover_writer'")).rows[0].n,0);
  });
  await writeFile(last,lastBytes);
  const upgrade=migrate('migp0_restored87',true,qaRunnerRoot);
  assert.deepEqual([upgrade.applied,upgrade.skipped,upgrade.ledgerEntries],[executionCandidates.length,87,finalCount]);
  const proposedLedger=[...up,...proposed];
  assert.deepEqual(await ledger('migp0_restored87'),proposedLedger);
  const retry=migrate('migp0_restored87',true,qaRunnerRoot);
  assert.deepEqual([retry.applied,retry.skipped,retry.ledgerEntries],[0,finalCount,finalCount]);
  console.log('PASS MIG_P0_CANONICAL_RUNNER_QA_ONLY_NUMBERED_ROLLBACK_RETRY_REPLAY');
  await using('migp0_restored87',async c=>{
    await c.query('BEGIN READ ONLY');
    const tables=[...(hasG10?['g10_exchange_allocations']:[]),'g16_opening_counts','g16_opening_witnesses',
      'electronics_serial_pack_events','electronics_serial_pack_containers','electronics_serial_pack_memberships','location_stock','g16_cash_shift_handover_offers','g16_cash_shift_handover_receipts',...(unifiedLifecycle?['electronics_serial_partial_return_units','g16_refund_payment_allocations']:[])];
    const protection=(await c.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY($1::text[])",[tables])).rows;
    assert.equal(protection.length,tables.length);
    assert.ok(protection.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
    const restrictedRoles=[...(hasG10?['ozzyl_exchange_writer']:[]),'ozzyl_g16_executor','ozzyl_g16_bill_poster','ozzyl_g16_shift_handover_writer',...(unifiedLifecycle?['ozzyl_g16_refund_allocation_writer']:[])];
    const roles=(await c.query("SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolinherit,rolreplication FROM pg_roles WHERE rolname=ANY($1::text[])",[restrictedRoles])).rows;
    assert.equal(roles.length,restrictedRoles.length);
    assert.ok(roles.every(x=>!x.rolcanlogin&&!x.rolsuper&&!x.rolbypassrls&&!x.rolcreaterole&&!x.rolcreatedb&&!x.rolreplication));
    assert.ok(roles.every(x=>!x.rolinherit));
    const acl=(await c.query(`SELECT has_table_privilege('ozzyl_app','public.electronics_serial_pack_memberships','INSERT') AS pack_insert,
      has_table_privilege('ozzyl_app','public.electronics_serial_pack_events','UPDATE') AS event_update,
      has_table_privilege('ozzyl_app','public.location_stock','UPDATE') AS stock_update,
      ${!hasG10?'false':"has_table_privilege('ozzyl_app','public.g10_exchange_allocations','INSERT')"} AS exchange_insert`)).rows[0];
    assert.deepEqual(acl,{pack_insert:false,event_update:false,stock_update:false,exchange_insert:false});
    const commands=['electronics_pack_post_original_sealed_grn','electronics_pack_apply_operation',
      'g16_post_canonical_supplier_return','g16_approve_original_location_count','g16_release_original_paid_unhanded_return',
      'g16_offer_cash_shift_handover','g16_accept_cash_shift_handover',
      'g16_open_original_cash_shift','g16_close_original_cash_shift','g16_restore_original_full_tracked_return'];
    const defs=(await c.query(`SELECT p.proname, p.prosecdef, p.proconfig, r.rolname,
      has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_execute,
      EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
      FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
      WHERE p.pronamespace='public'::regnamespace AND p.proname=ANY($1::text[])`,[commands])).rows;
    assert.equal(defs.length,commands.length);
    const privateHelpers=['g16_offer_cash_shift_handover','g16_accept_cash_shift_handover'];
    const shiftCommands=[...privateHelpers,'g16_open_original_cash_shift','g16_close_original_cash_shift'];
    assert.ok(defs.every(x=>x.prosecdef&&x.rolname===(shiftCommands.includes(x.proname)?'ozzyl_g16_shift_handover_writer':'ozzyl_g16_bill_poster')&&
      x.app_execute===!privateHelpers.includes(x.proname)&&!x.public_execute&&x.proconfig?.some(v=>v.replaceAll(' ','')==='search_path=pg_catalog,public')));
    const memberships=(await c.query(`SELECT rolname,pg_has_role('ozzyl_app',oid,'MEMBER') AS member
      FROM pg_roles WHERE rolname=ANY($1::text[])`,[restrictedRoles])).rows;
    assert.equal(memberships.length,restrictedRoles.length);
    assert.ok(memberships.every(x=>!x.member));
    for(const name of ['g16_cash_shift_handover_offers','g16_cash_shift_handover_receipts']){
      const result=(await c.query(`SELECT
        has_table_privilege('ozzyl_app',$1,'SELECT') AS read,
        has_any_column_privilege('ozzyl_app',$1,'INSERT') AS ins,
        has_any_column_privilege('ozzyl_app',$1,'UPDATE') AS upd,
        has_table_privilege('ozzyl_app',$1,'DELETE,TRUNCATE') AS del,
        has_table_privilege('ozzyl_g16_shift_handover_writer',$1,'INSERT') AS writer,
        has_any_column_privilege('ozzyl_g16_shift_handover_writer',$1,'UPDATE') AS writer_upd,
        has_table_privilege('ozzyl_g16_shift_handover_writer',$1,'DELETE,TRUNCATE') AS writer_del`,['public.'+name])).rows[0];
      assert.deepEqual(result,{read:true,ins:false,upd:false,del:false,writer:true,writer_upd:false,writer_del:false});
    }
    const triggerAcl=(await c.query(`SELECT p.proname, p.prosecdef,
      has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_execute,
      EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
      FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN
      ('g16_guard_location_count_resolution','g16_cash_shift_handover_immutable','g16_guard_original_shift_authority')`)).rows;
    assert.equal(triggerAcl.length,3);
    assert.ok(triggerAcl.every(x=>!x.prosecdef&&!x.app_execute&&!x.public_execute));
    if(batch!=='baseline'){
      const extraTables=['g16_pcs_quarantine_events',...((batch==='sealed'||combined)?['electronics_serial_pack_invoice_groups','electronics_serial_pack_return_inspections']:[])];
      for(const table of extraTables){
        const result=(await c.query("SELECT relrowsecurity,relforcerowsecurity,has_any_column_privilege('ozzyl_app',oid,'INSERT') AS ins,has_any_column_privilege('ozzyl_app',oid,'UPDATE') AS upd,has_table_privilege('ozzyl_app',oid,'DELETE,TRUNCATE') AS del FROM pg_class WHERE oid=to_regclass($1)",['public.'+table])).rows[0];
        assert.deepEqual(result,{relrowsecurity:true,relforcerowsecurity:true,ins:false,upd:false,del:false});
      }
      const supplierRole=(await c.query("SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolinherit,pg_has_role('ozzyl_app',oid,'MEMBER') AS member FROM pg_roles WHERE rolname='ozzyl_g16_supplier_cash_writer'")).rows[0];
      assert.deepEqual(supplierRole,{rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false,rolinherit:false,member:false});
      const supplierFn=(await c.query("SELECT p.prosecdef,r.rolname,has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_execute,EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid=to_regprocedure('public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)')")).rows[0];
      assert.deepEqual(supplierFn,{prosecdef:true,rolname:'ozzyl_g16_supplier_cash_writer',app_execute:true,public_execute:false});
      console.log('PASS MIG_P0_PENDING_BATCH_RLS_AND_SUPPLIER_ROLE');
    }
    if(latest||unifiedLifecycle){
      const refund=(await c.query("SELECT relrowsecurity,relforcerowsecurity,has_any_column_privilege('ozzyl_app',oid,'INSERT') AS ins,has_any_column_privilege('ozzyl_app',oid,'UPDATE') AS upd,has_table_privilege('ozzyl_app',oid,'DELETE,TRUNCATE') AS del FROM pg_class WHERE oid='public.g16_refund_payment_allocations'::regclass")).rows[0];
      assert.deepEqual(refund,{relrowsecurity:true,relforcerowsecurity:true,ins:false,upd:false,del:false});
      const role=(await c.query("SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolinherit,rolreplication,pg_has_role('ozzyl_app',oid,'MEMBER') AS member FROM pg_roles WHERE rolname='ozzyl_g16_refund_allocation_writer'")).rows[0];
      assert.deepEqual(role,{rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false,rolinherit:false,rolreplication:false,member:false});
      const signatures=[
        ['g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb)','ozzyl_g16_refund_allocation_writer',true],
        ['g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text)','ozzyl_g16_bill_poster',false],
        ...(batch==='latestRepair'||unifiedLifecycle?[['g16_serial_nonstock_disposition(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,text,boolean)','ozzyl_g16_bill_poster',true]]:[])
      ];
      for(const [signature,owner,allowed] of signatures){
        const row=(await c.query("SELECT p.prosecdef,p.proconfig,r.rolname,has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_execute,EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid=to_regprocedure($1)",['public.'+signature])).rows[0];
        assert.ok(row&&row.prosecdef&&row.rolname===owner&&row.app_execute===allowed&&!row.public_execute&&row.proconfig?.some(v=>v.replaceAll(' ','')==='search_path=pg_catalog,public'),signature);
      }
      assert.equal((await c.query("SELECT count(*)::int AS n FROM g16_refund_payment_allocations")).rows[0].n,0);
      console.log('PASS MIG_P0_NEW_REFUND_DISPOSAL_NONSTOCK_CATALOG');
    }
    if(['unified59','unified60','unified61','unified64'].includes(batch)){
      for(const [signature,allowed] of [
        ['g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid)',true],
        ['g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean,text)',true],
        ['g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean)',false]
      ]){
        const row=(await c.query("SELECT prosecdef,pg_get_userbyid(proowner) own,proconfig,has_function_privilege('ozzyl_app',oid,'EXECUTE') app,EXISTS(SELECT 1 FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') pub FROM pg_proc WHERE oid=to_regprocedure($1)",['public.'+signature])).rows[0];
        assert.ok(row&&row.prosecdef&&row.own==='ozzyl_g16_bill_poster'&&row.app===allowed&&!row.pub&&row.proconfig?.some(v=>v.replaceAll(' ','')==='search_path=pg_catalog,public'),signature);
      }
      for(const table of ['purchase_receipts','purchase_receipt_lines','purchase_order_lines','purchase_orders','purchase_supplier_returns']){
        const row=(await c.query("SELECT relrowsecurity,relforcerowsecurity,has_any_column_privilege('ozzyl_g16_executor',oid,'SELECT') rd,has_table_privilege('ozzyl_g16_executor',oid,'INSERT,UPDATE,DELETE,TRUNCATE') mut FROM pg_class WHERE oid=to_regclass($1)",['public.'+table])).rows[0];
        assert.deepEqual(row,{relrowsecurity:true,relforcerowsecurity:true,rd:true,mut:false});
      }
      assert.equal((await c.query('SELECT count(*)::int n FROM warranty_claim_events WHERE command_key IS NOT NULL')).rows[0].n,0);
      console.log('PASS MIG_P0_WARRANTY_RECEIPT_AUTHORITY_PROCUREMENT_READ');
    }
    if(['unified61','unified64'].includes(batch)){
      const q=(await c.query("SELECT relrowsecurity,relforcerowsecurity,has_any_column_privilege('ozzyl_g16_executor',oid,'INSERT') ins,has_any_column_privilege('ozzyl_g16_executor',oid,'UPDATE') upd,has_table_privilege('ozzyl_g16_executor',oid,'DELETE,TRUNCATE') del,has_column_privilege('ozzyl_g16_executor',oid,'cost_minor','SELECT') cost FROM pg_class WHERE oid='public.cogs_stock_events'::regclass")).rows[0];
      assert.deepEqual(q,{relrowsecurity:true,relforcerowsecurity:true,ins:false,upd:false,del:false,cost:false});
      const cols=(await c.query("SELECT attname FROM pg_attribute WHERE attrelid='public.cogs_stock_events'::regclass AND attnum>0 AND NOT attisdropped AND has_column_privilege('ozzyl_g16_executor',attrelid,attnum,'SELECT') ORDER BY attname")).rows.map(x=>x.attname);
      assert.deepEqual(cols,['on_hand_after','on_hand_before','physical_base','product_id','shop_id','stock_movement_id']);
      console.log('PASS MIG_P0_HISTORICAL_QUARANTINE_PHYSICAL_ONLY_GRANT');
    }
    const roleLinks=(await c.query(`SELECT count(*)::int AS n FROM pg_auth_members
      WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='ozzyl_g16_shift_handover_writer')
        OR member=(SELECT oid FROM pg_roles WHERE rolname='ozzyl_g16_shift_handover_writer')`)).rows[0];
    assert.equal(roleLinks.n,0);
    console.log('PASS MIG_P0_NEW_COMMAND_OWNER_ACL_SEARCH_PATH_AND_ROLE_DENIAL');
    if(unifiedAuthorityReader){
      const helpers=(await c.query("SELECT proname,pg_get_userbyid(proowner) own,prosecdef,proconfig FROM pg_proc WHERE proname=ANY($1::text[])",[['g16_assert_actor','g16_assert_opening_participant','g16_assert_target_cashier','g16_lock_active_branch']])).rows;
      assert.equal(helpers.length,4);
      for(const row of helpers)assert.deepEqual([row.own,row.prosecdef,row.proconfig],['ozzyl_g16_authority_reader',true,['search_path=pg_catalog, public']],row.proname);
      for(const table of ['sessions','shops','branches','branch_memberships','inventory_locations']){
        assert.equal((await c.query('SELECT count(*)::int n FROM public.'+table+' WHERE g16_auth_lock_anchor IS DISTINCT FROM 0')).rows[0].n,0);
      }
      assert.equal((await c.query("SELECT has_column_privilege('ozzyl_g16_authority_reader','public.memberships','active','UPDATE') unsafe")).rows[0].unsafe,false);
      console.log('PASS MIG_P0_AUTHORITY_READER_ORIGINAL_ROWS_AND_OWNERS');
    }
    await c.query('COMMIT');
  });
  assert.deepEqual(await ledger('migp0_restored87'),proposedLedger);
  assert.deepEqual(await fingerprint('migp0_restored87'),priorCandidates);
  assert.deepEqual(await serialFingerprint(),priorSerial);
  console.log('PASS MIG_P0_ALL_CANDIDATE_DDL_COMMIT_RLS_NOLOGIN_ACL qa_ledger_entries='+finalCount+' source_manifest_unchanged=87');
  await using('migp0_restored87',async c=>{
    const units=(await c.query("SELECT custody_phase,custody_location_id,custody_transfer_line_id,custody_event_id FROM electronics_serial_units")).rows;
    assert.deepEqual(units,[{custody_phase:'ORIGIN',custody_location_id:null,custody_transfer_line_id:null,custody_event_id:null}]);
    const events=(await c.query("SELECT transfer_event_id FROM electronics_serial_events")).rows;
    assert.deepEqual(events,[{transfer_event_id:null}]);
    if(batch==='loose'||combined){
      assert.deepEqual((await c.query("SELECT custody_inspection_id FROM electronics_serial_units")).rows,[{custody_inspection_id:null}]);
      assert.deepEqual((await c.query("SELECT order_return_id,supplier_return_id,inspection_source_id,inspection_destination_id,inspection_transfer_id FROM electronics_serial_events")).rows,[{order_return_id:null,supplier_return_id:null,inspection_source_id:null,inspection_destination_id:null,inspection_transfer_id:null}]);
    }
    const extraEventColumns=unifiedLifecycle?[...unifiedSerialEventColumns]:packVariant?['order_partial_return_id']:repairVariant?['partial_return_id','warranty_service_event_id']:[];
    if(batch==='latestRepair')extraEventColumns.push('nonstock_origin_event_id','nonstock_location_id','nonstock_reference');
    for(const column of extraEventColumns){
      assert.equal((await c.query('SELECT '+column+' AS ref FROM electronics_serial_events')).rows[0].ref,null);
    }
    assert.equal((await c.query("SELECT count(*)::int AS n FROM branch_transfer_events")).rows[0].n,0);
  });
  console.log('PASS MIG_P0_POPULATED_INVOICE_MONEY_STOCK_AND_ORIGINAL_SERIAL_PARITY');
  await createDb('migp0_fresh87');
  assert.equal(migrate('migp0_fresh87',true,qaRunnerRoot).applied,finalCount);
  assert.equal(migrate('migp0_fresh87',true,qaRunnerRoot).applied,0);
  assert.deepEqual(await ledger('migp0_fresh87'),proposedLedger);
  console.log('PASS MIG_P0_FRESH_'+finalCount+'_QA_ONLY_AND_REPLAY');
  if(latest||unifiedLifecycle){
    const finalBackup=backup('migp0_restored87');
    await restore('migp0_final_restore',finalBackup);
    assert.deepEqual(await ledger('migp0_final_restore'),proposedLedger);
    assert.deepEqual(await fingerprint('migp0_final_restore'),priorCandidates);
    assert.equal(migrate('migp0_final_restore',true,qaRunnerRoot).applied,0);
    console.log('PASS MIG_P0_FINAL_CANDIDATE_BACKUP_RESTORE_REPLAY');
    await writeFile(last,Buffer.concat([lastBytes,Buffer.from('\n-- synthetic checksum mismatch probe\n')]));
    migrate('migp0_final_restore',false,qaRunnerRoot,/checksum|CHECKSUM/i);
    assert.deepEqual(await ledger('migp0_final_restore'),proposedLedger);
    assert.deepEqual(await fingerprint('migp0_final_restore'),priorCandidates);
    await writeFile(last,lastBytes);
    assert.equal(migrate('migp0_final_restore',true,qaRunnerRoot).applied,0);
    console.log('PASS MIG_P0_FINAL_CHECKSUM_DRIFT_DENIED_UNCHANGED');
  }
  if(legacyFull)await legacyFull();
  if(['unified61','unified64'].includes(batch)){
    if(process.env.MIG_P0_QA_SKIP_CROSS_CLUSTER==='YES')console.log('MIG_P0_CROSS_CLUSTER_SKIPPED_EXPLICIT_SCOPE');
    else await crossClusterRestore('migp0_restored87',proposedLedger,priorCandidates);
  }
  console.log('MIG_P0_DISPOSABLE_PG18_REHEARSAL_PASS unapproved_sql_enrolled=false live_write=false');
}catch(err){
  console.error('MIG_P0_DISPOSABLE_QA_FAILED '+String(err.message||'UNKNOWN').slice(0,220));
  process.exitCode=1;
}finally{
  if(legacyFullRoot)await rm(legacyFullRoot,{recursive:true,force:true});
  if(qaRunnerRoot){
    try{await rm(qaRunnerRoot,{recursive:true,force:true});}
    catch{console.error("MIG_P0_QA_RUNNER_CLEANUP_UNVERIFIED");process.exitCode=1;}
  }
  if(started){
    try{
      assert.equal(docker(['inspect','-f','{{index .Config.Labels "ozzyl.qa"}}',container]).toString().trim(),'mig-p0-disposable');
      docker(['stop',container]);
      console.log('MIG_P0_DISPOSABLE_PG18_CLEANED');
    }catch{console.error('MIG_P0_CLEANUP_UNVERIFIED '+container);process.exitCode=1;}
  }
}
