/** GL05AI: disposable PG18 canonical migration, readback auth/tenancy and no posting. */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('GL05AI_LOCAL_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE',
 'HR_PAYROLL_DATABASE_URL','DEALER_DATABASE_URL'])
 if(process.env[key])throw Error('EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+key);
const name='gl05ai-'+randomBytes(5).toString('hex'),db='ozzyl_billing';
const pass=randomBytes(24).toString('hex'),appPass=randomBytes(24).toString('hex');
let started=false,owner,app;
const docker=(args,timeout=30000)=>execFileSync('docker',args,{encoding:'utf8',
 timeout,stdio:['ignore','pipe','pipe'],maxBuffer:4e6}).trim();
try{
 docker(['run','--rm','-d','--pull=never','--name',name,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+pass,'postgres:18']);
 started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',name,'5432/tcp']))?.[1];
 assert.ok(port,'ISOLATED_PORT_REQUIRED');
 const ownerUrl='postgres://postgres:'+pass+'@127.0.0.1:'+port+'/'+db;
 const appUrl='postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<180;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});
  try{await c.connect();owner=c;break;}
  catch{await c.end().catch(()=>{});await sleep(200);}
 }
 assert.ok(owner,'ISOLATED_POSTGRES_UNAVAILABLE');
 assert.match((await owner.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 assert.equal((await owner.query("SELECT to_regclass('public.schema_migrations') AS source")).rows[0].source,null);
 await owner.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:appUrl,
  DATABASE_APP_PASSWORD:appPass,DATABASE_APP_POOL_MAX:'2'});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 const migration='340_gl_tracked_original_journal_readback.sql';
 assert.ok(MIGRATION_FILES.includes(migration),'SQL340_READBACK_REMAINS_REGISTERED');
 await migrate();await migrate();
 if(process.env.GL05AT_ZX_LOCAL_QA==='YES'){
  const originalFn='public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)';
  const oldDef=(await owner.query('SELECT md5(pg_get_functiondef($1::regprocedure)) AS digest',
    [originalFn])).rows[0].digest;
  assert.match(oldDef,/^[a-f0-9]{32}$/,'CANONICAL_G16_SQL236_REQUIRED');
  await owner.query(readFileSync(new URL(
   '../sql/candidates/gl05at_zx_g16_vat_partial_source_writer_UNNUMBERED.sql',
   import.meta.url),'utf8'));
  const newDef=(await owner.query('SELECT md5(pg_get_functiondef($1::regprocedure)) AS digest',
    [originalFn])).rows[0].digest;
  assert.equal(newDef,oldDef,'HISTORIC_SQL236_NOT_REPLACED');
  const fn='public.g16_apply_original_vat_partial_return_candidate(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)';
  const acl=(await owner.query(`SELECT
   has_function_privilege('ozzyl_app',$1,'EXECUTE') app_exec,
   NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))
     x WHERE x.grantee=0) no_public
   FROM pg_proc p WHERE p.oid=$1::regprocedure`,[fn])).rows[0];
  assert.deepEqual(acl,{app_exec:false,no_public:true},
   'NEW_VAT_G16_WRITER_MUST_STAY_PRIVATE');
  const writer=(await owner.query(`SELECT p.proowner::regrole::text AS owner,
    p.prosecdef AS definer,p.proconfig AS config
    FROM pg_proc p WHERE p.oid=$1::regprocedure`,[fn])).rows[0];
  assert.deepEqual(writer,{owner:'ozzyl_g16_bill_poster',
    definer:true,config:['search_path=pg_catalog, public']},
    'CANDIDATE_MUST_USE_RESTRICTED_HISTORICAL_G16_POSTER');
  const membership=(await owner.query(`SELECT
    pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','MEMBER') AS member`)).rows[0];
  assert.deepEqual(membership,{member:false},'NO_APP_G16_POSTER_MEMBERSHIP');
  for(const table of ['g16_vat_partial_return_policy_candidate',
   'g16_vat_partial_return_allocations_candidate']){
    const security=(await owner.query(`SELECT relrowsecurity AS rls,
      relforcerowsecurity AS forced FROM pg_class WHERE oid=$1::regclass`,
      ['public.'+table])).rows[0];
    assert.deepEqual(security,{rls:true,forced:true},
     'NEW_VAT_EVIDENCE_MUST_FORCE_TENANT_RLS_'+table);
  }
  const approvalRole=(await owner.query(`SELECT
    has_table_privilege('ozzyl_g16_bill_poster',
      'public.g16_vat_partial_return_policy_candidate','SELECT') AS can_read_policy,
    has_table_privilege('ozzyl_g16_bill_poster',
      'public.g16_vat_partial_return_allocations_candidate','SELECT') AS can_read_receipt,
    has_table_privilege('ozzyl_g16_bill_poster',
      'public.g16_vat_partial_return_allocations_candidate','INSERT') AS can_insert_receipt,
    has_table_privilege('ozzyl_g16_bill_poster',
      'public.g16_vat_partial_return_allocations_candidate','UPDATE') AS can_update_receipt`)).rows[0];
  assert.deepEqual(approvalRole,{can_read_policy:true,can_read_receipt:true,
   can_insert_receipt:true,can_update_receipt:false},
   'STRICT_POSTER_CANDIDATE_TABLE_COLUMN_PRIVILEGES');
  for(const table of ['g16_vat_partial_return_policy_candidate',
    'g16_vat_partial_return_allocations_candidate']){
   const perms=(await owner.query(`SELECT
     has_table_privilege('ozzyl_app',$1,'SELECT') AS select,
     has_table_privilege('ozzyl_app',$1,'INSERT') AS insert,
     has_table_privilege('ozzyl_app',$1,'UPDATE') AS update,
     has_table_privilege('ozzyl_app',$1,'DELETE') AS delete`,
     ['public.'+table])).rows[0];
   assert.deepEqual(perms,{select:false,insert:false,update:false,delete:false},
    'NO_DIRECT_APP_VAT_POLICY_OR_EVIDENCE_ACCESS_'+table);
  }
  const id=randomUUID(),rid=randomUUID(),line=randomUUID(),actor=randomUUID();
  const disabled=await owner.query(`INSERT INTO
    public.g16_vat_partial_return_policy_candidate(shop_id,original_tax_policy_version)
    VALUES($1,3) RETURNING enabled,algorithm,authorized_at,authorized_by`,[id]);
  assert.deepEqual(disabled.rows[0],{
   enabled:false,algorithm:'R09_EXCLUSIVE_G16_CUMULATIVE_V1',
   authorized_at:null,authorized_by:null},'VAT_POLICY_DEFAULT_OFF');
  await owner.query(`INSERT INTO public.g16_vat_partial_return_allocations_candidate
   (shop_id,invoice_id,partial_return_id,invoice_line_id,net_credit_minor,
    vat_credit_minor,total_credit_minor,original_tax_policy_version,
    tax_snapshot_digest,actor_user_id)
   VALUES($1,$2,$3,$4,500,50,550,3,$5,$6)`,
    [id,randomUUID(),rid,line,'a'.repeat(64),actor]);
  await assert.rejects(owner.query(`UPDATE
    public.g16_vat_partial_return_allocations_candidate
    SET net_credit_minor=501 WHERE shop_id=$1`,[id]),
    e=>e.code==='23514','SIGNED_VAT_ALLOCATION_MUTATION_DENIED');
  await assert.rejects(owner.query(`DELETE FROM
    public.g16_vat_partial_return_allocations_candidate WHERE shop_id=$1`,[id]),
    e=>e.code==='23514','SIGNED_VAT_ALLOCATION_DELETE_DENIED');
  await assert.rejects(owner.query(`SELECT
    public.g16_apply_original_vat_partial_return_candidate(
      NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::text,
      NULL::bigint,NULL::uuid,'[]'::jsonb)`),
    e=>e.code==='42501','WRITER_CALL_WITHOUT_APP_PRINCIPAL_DENIED');
  console.log('GL05AT_ZX_CANONICAL_PG18_COMPILE_DEFAULT_OFF_PASS');
 }
 if(process.env.GL05AL_LOCAL_QA==='YES'){
  const candidate=readFileSync(new URL('../sql/candidates/gl05al_partial_original_source_lock_UNNUMBERED.sql',import.meta.url),'utf8');
  await owner.query(candidate);
  await owner.query(readFileSync(new URL('../sql/candidates/gl05am_partial_cogs_post_private_UNNUMBERED.sql',import.meta.url),'utf8'));
  for(const name of ['g17_tracked_original_source_snapshot_mode(uuid,uuid,boolean)',
    'g17_lock_partial_original_pair(uuid,uuid)','g17_lock_partial_return_physical_source(uuid,uuid,uuid)',
    'g17_post_tracked_partial_cogs_engine(uuid,uuid,uuid)']){
   const acl=(await owner.query(`SELECT
    has_function_privilege('ozzyl_app',$1,'EXECUTE') AS app_exec,
    NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE x.grantee=0) AS no_public
    FROM pg_proc p WHERE p.oid=$1::regprocedure`,['public.'+name])).rows[0];
   assert.deepEqual(acl,{app_exec:false,no_public:true});
  }
  console.log('GL05AL_CANONICAL_PG18_SCHEMA_AND_ACL_PASS');
 }
 if(process.env.GL05AT_ZA_LOCAL_QA==='YES'){
  assert.equal(process.env.GL05AL_LOCAL_QA,'YES','ZA_NEEDS_ORIGINAL_AND_COGS_LOCKS');
  assert.equal(process.env.GL05AT_ZX_LOCAL_QA,'YES','ZA_NEEDS_SIGNED_R09_VAT_SOURCE');
  await owner.query(readFileSync(new URL(
   '../sql/candidates/gl05at_za_vat_finance_source_UNNUMBERED.sql',
   import.meta.url),'utf8'));
  const fn='public.g17_lock_vat_partial_finance_source_candidate(uuid,uuid,uuid)';
  const acl=(await owner.query('SELECT '+
    "has_function_privilege('ozzyl_app',$1,'EXECUTE') AS app_exec,"+
    "NOT EXISTS(SELECT 1 FROM "+
      "aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x "+
      "WHERE x.grantee=0) AS no_public,"+
    "p.prosecdef AS security_definer,p.proconfig AS config "+
    "FROM pg_proc p WHERE p.oid=$1::regprocedure",[fn])).rows[0];
  assert.deepEqual(acl,{app_exec:false,no_public:true,security_definer:true,
    config:['search_path=pg_catalog, public']},
    'ZA_VAT_FINANCE_PROOF_PRIVATE_DEFINER_LOCK');
  await assert.rejects(owner.query(
    'SELECT * FROM public.g17_lock_vat_partial_finance_source_candidate('+
    'NULL::uuid,NULL::uuid,NULL::uuid)'),
    (e)=>e.code==='42501','ZA_ANONYMOUS_SOURCE_PROOF_REJECTED');
  const count=(await owner.query("SELECT count(*)::int n FROM gl_journal_entries "+
    "WHERE source_kind LIKE 'TRACKED_PARTIAL_VAT_%'")).rows[0].n;
  assert.equal(count,0,'ZA_PROOF_HAS_NO_FINANCIAL_WRITES');
  console.log('GL05AT_ZA_CANONICAL_PG18_PRIVATE_SOURCE_COMPILE_DENIAL_PASS');
 }
 if(process.env.GL05AT_ZB_LOCAL_QA==='YES'){
  assert.equal(process.env.GL05AT_ZA_LOCAL_QA,'YES','ZB_NEEDS_ZA_SOURCE_PROOF');
  await owner.query(readFileSync(new URL(
   '../sql/candidates/gl05at_zb_vat_finance_pair_UNNUMBERED.sql',
   import.meta.url),'utf8'));
  const fn='public.g17_post_tracked_partial_vat_pair_candidate(uuid,uuid,uuid)';
  const acl=(await owner.query(
    "SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') AS app_exec,"+
    "NOT EXISTS(SELECT 1 FROM "+
      "aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x "+
      "WHERE x.grantee=0) AS no_public,"+
    "p.prosecdef AS security_definer,p.proconfig AS config "+
    "FROM pg_proc p WHERE p.oid=$1::regprocedure",[fn])).rows[0];
  assert.deepEqual(acl,{app_exec:false,no_public:true,security_definer:true,
   config:['search_path=pg_catalog, public']},'ZB_PRIVATE_POSTING_ACL');
  const table=(await owner.query(
   "SELECT relrowsecurity AS rls,relforcerowsecurity AS forced "+
   "FROM pg_class WHERE oid='public.g17_vat_partial_finance_policy_candidate'::regclass")).rows[0];
  assert.deepEqual(table,{rls:true,forced:true},'ZB_VAT_POLICY_FORCE_RLS');
  const defaultPolicy=(await owner.query(
    "SELECT column_default FROM information_schema.columns "+
    "WHERE table_schema='public' AND "+
    "table_name='g17_vat_partial_finance_policy_candidate' "+
    "AND column_name='enabled'")).rows[0];
  assert.match(defaultPolicy.column_default,/false/i,
    'ZB_VAT_FINANCE_POLICY_DEFAULT_OFF');
  assert.equal((await owner.query(
    "SELECT count(*)::int AS n FROM "+
    "public.g17_vat_partial_finance_policy_candidate")).rows[0].n,0,
    'ZB_VAT_POLICY_NOT_AUTO_CONFIGURED');
  await assert.rejects(owner.query(
   'SELECT * FROM public.g17_post_tracked_partial_vat_pair_candidate('+
   'NULL::uuid,NULL::uuid,NULL::uuid)'),
   (e)=>e.code==='42501','ZB_ANONYMOUS_FINANCE_POST_DENIED');
  const financial=(await owner.query("SELECT count(*)::int n FROM gl_journal_entries "+
    "WHERE source_kind LIKE 'TRACKED_PARTIAL_VAT_%'")).rows[0].n;
  assert.equal(financial,0,'ZB_NO_POSTING_ON_INSTALL');
  console.log('GL05AT_ZB_CANONICAL_PG18_DEFAULT_OFF_ACL_PASS');
 }
 const ledger=await owner.query('SELECT filename,checksum FROM public.schema_migrations ORDER BY filename');
 assert.equal(ledger.rows.length,MIGRATION_FILES.length,'CANONICAL_MIGRATIONS_REQUIRED');
 assert.deepEqual(ledger.rows.map(r=>r.filename),[...MIGRATION_FILES].sort(),'MIGRATION_LEDGER_NAMES');
 const checksum=createHash('sha256').update(readFileSync(new URL('../sql/'+migration,import.meta.url))).digest('hex');
 assert.equal(ledger.rows.find(r=>r.filename===migration)?.checksum,checksum);
 const acl=(await owner.query(`SELECT
 has_function_privilege('ozzyl_app','public.g17_tracked_original_journal_readback(uuid,uuid)','EXECUTE') AS app_exec,
 NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE x.grantee=0) AS public_restricted,
 has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT') AS app_select,
 has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT') AS app_insert,
 p.prosecdef, p.provolatile,p.proconfig
 FROM pg_proc p
 WHERE p.oid='public.g17_tracked_original_journal_readback(uuid,uuid)'::regprocedure`)).rows[0];
 const privateSql=await owner.query("SELECT " +
  ["g17_tracked_original_source_snapshot","g17_post_tracked_invoice_engine","g17_post_tracked_cogs_engine","g17_post_tracked_original_pair_engine"]
   .map(name=>"has_function_privilege('ozzyl_app','public."+name+"(uuid,uuid)','EXECUTE') AS "+name)
   .join(","));
 for(const value of Object.values(privateSql.rows[0]))assert.equal(value,false,'APP_FINANCE_PRIVATE_EXECUTE_LEAK');
 assert.deepEqual({appExec:acl.app_exec,publicRestricted:acl.public_restricted,
  appSelect:acl.app_select,appInsert:acl.app_insert,securityDefiner:acl.prosecdef,
  stability:acl.provolatile,config:acl.proconfig}, {
  appExec:true,publicRestricted:true,appSelect:false,appInsert:false,
  securityDefiner:true,stability:'s',config:['search_path=pg_catalog, public']});
 const shop=randomUUID(),other=randomUUID(),user=randomUUID(),cashier=randomUUID(),inv=randomUUID();
 const tag=randomBytes(4).toString('hex');
 const ownerToken=randomBytes(32).toString('hex'),cashierToken=randomBytes(32).toString('hex');
 for(const [id,label,token] of [[user,'owner',ownerToken],[cashier,'cashier',cashierToken]]){
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'qa',now())",
   [id,'gl05ai-'+label+'-'+tag+'@example.invalid',label]);
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
   [createHash('sha256').update(token).digest('hex'),id]);
 }
 for(const [id,label] of [[shop,'a'],[other,'b']]){
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'QA Shop',$3,now()+interval '20 days')",
   [id,'gl05ai-'+label+'-'+tag,user]);
 }
 await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
 await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
 app=new pg.Client({connectionString:appUrl,connectionTimeoutMillis:2500});await app.connect();
 if(process.env.GL05AT_ZX_LOCAL_QA==='YES'){
  const branch=randomUUID(),iv=randomUUID(),rdoc=randomUUID();
  const originalHash=createHash('sha256').update(ownerToken).digest('hex');
  await owner.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'VATQA','VAT QA',$3)",[shop,branch,user]);
  await owner.query(`INSERT INTO invoices(shop_id,id,invoice_no,cashier_user_id,
   status,total_minor,paid_minor,discount_minor,tracked_order,issue_branch_id)
   VALUES($1,$2,100005,$3,'POSTED',1100,0,0,true,$4)`,[shop,iv,user,branch]);
  await owner.query(`INSERT INTO g16_shop_authority(shop_id,mode,epoch,
   source_watermark,count_digest,approved_by,approved_at)
   VALUES($1,'ACTIVE',1,'ZX-QA-SYNTHETIC','ZX-QA-SYNTHETIC',$2,now())`,
   [shop,user]);
  await owner.query(`INSERT INTO public.g16_vat_partial_return_policy_candidate
    (shop_id,original_tax_policy_version) VALUES($1,3)`,[shop]);
  const fn='public.g16_apply_original_vat_partial_return_candidate(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)';
  // Exceptionally grant on DISPOSABLE QA DB only; revoke immediately.
  // The source candidate never includes this grant.
  await owner.query('GRANT EXECUTE ON FUNCTION '+fn+' TO ozzyl_app');
  try{
   await app.query('BEGIN');
   await app.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   await assert.rejects(app.query(`SELECT public.g16_apply_original_vat_partial_return_candidate(
      $1,$2,$3,$4,$5,1,NULL,'[]'::jsonb)`,
      [shop,iv,rdoc,user,originalHash]),
     e=>e.code==='42501'&&
      String(e.message).includes('G16_VAT_RETURN_POLICY_NOT_ADOPTED'),
      'REAL_AUTHENTICATED_G16_VAT_POLICY_MUST_DEFAULT_OFF');
  }finally{
   await app.query('ROLLBACK');
   await owner.query('REVOKE ALL ON FUNCTION '+fn+' FROM ozzyl_app');
  }
  const after=(await owner.query("SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') allowed",[fn])).rows[0];
  assert.deepEqual(after,{allowed:false},'TEMPORARY_QA_GRANT_REVOKED');
  // The original GL05AI fixture below tests an immediate LEGACY invoice.
  // Remove only this synthetic G16 authority so that other tests remain unchanged.
  await owner.query('DELETE FROM g16_shop_authority WHERE shop_id=$1',[shop]);
  console.log('GL05AT_ZX_REAL_OWNER_G16_DEFAULT_OFF_DENIAL_PASS');
 }
 if(process.env.GL05AT_ZY_LOCAL_QA==='YES'){
  assert.equal(process.env.GL05AT_ZX_LOCAL_QA,'YES','ZX_SOURCE_REQUIRED');
  const {runPositiveVatG16Pg18}=await import('../tests/gl05at-zy-vat-g16-positive-pg18-fixture.ts');
  await runPositiveVatG16Pg18(owner,app,user,ownerToken);
 }
 const {loadTrackedJournalReadbackTx}=await import('../src/retail/gl-tracked-original-journal-readback.ts');
 async function check(sid,token){
  await app.query('BEGIN');
  try{
   await app.query("SELECT set_config('app.shop_id',$1,true)",[sid]);
   await app.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);
   const r=await loadTrackedJournalReadbackTx(app,sid,inv);
   await app.query('ROLLBACK');return r;
  }catch(e){await app.query('ROLLBACK');throw e;}
 }
 for(const [sid,tok] of [[shop,''],[shop,cashierToken],[other,ownerToken],[shop,'invalid']]){
  await assert.rejects(check(sid,tok),e=>e.code==='42501','DENY_'+sid);
 }
 const none=await check(shop,ownerToken);
 assert.equal(none.status,'NO_TRACKED_JOURNALS');
 assert.equal(none.canPostJournal,false);
 assert.equal(none.postedOriginalCogsMinor,null);
 assert.equal(none.invoiceReceiptDigest,null);
 assert.equal(none.cogsReceiptDigest,null);
 const financeJournalCount=(await owner.query(
   'SELECT count(*)::integer AS n FROM public.gl_journal_entries')).rows[0].n;
 assert.equal(financeJournalCount,
   process.env.GL05AT_ZB_POSITIVE_QA==='YES'?6:0,
   'ONLY_SYNTHETIC_ZB_PAIR_MAY_EXIST_IN_DISPOSABLE_TEST');


 // Synthetic, privileged QA-only tracked pair; no merchant transaction is created.
 // Readback must reject half-pairs and unaudited pairs, then accept exact receipts.
 const accts=[
  [randomUUID(),'AR-01','Accounts Receivable','ASSET'],
  [randomUUID(),'REV-01','Sales Revenue','REVENUE'],
  [randomUUID(),'COGS-01','COGS Expense','EXPENSE'],
  [randomUUID(),'STOCK-01','Inventory Asset','ASSET']
 ];
 for(const [id,code,name,kind] of accts)await owner.query(
  "INSERT INTO public.gl_chart_accounts(shop_id,id,code,name,kind,revision,created_by) VALUES($1,$2,$3,$4,$5,1,$6)",
  [shop,id,code,name,kind,user]);
 await owner.query("INSERT INTO public.gl_fiscal_policies(shop_id,fiscal_year_start_month,configured_by) VALUES($1,7,$2)",[shop,user]);
 await owner.query("INSERT INTO public.gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by) VALUES($1,'2026-12-01','OPEN',1,$2,$3)",[shop,randomUUID(),user]);
 const line=(lineId,account,side,value)=>({lineId,accountId:accts[account][0],accountRevision:'1',side,amountMinor:String(value)});
 const kinds=['TRACKED_INVOICE_ISSUED','TRACKED_SALE_COGS_VERIFIED'];
 const amounts=[1000,125],digests=['a'.repeat(64),'b'.repeat(64)];
 const lines=[
  [line('receivable',0,'DEBIT',1000),line('revenue',1,'CREDIT',1000)],
  [line('original-cogs-expense',2,'DEBIT',125),line('inventory-cost-outflow',3,'CREDIT',125)]
 ];
 const journals=[];
 for(let i=0;i<2;i++){
  const id=randomUUID();
  const saved=await owner.query(
   "INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,lines,debit_minor,credit_minor,receipt_digest) VALUES($1,$2,'2026-12-01',$3,$4,$5,1,NULL,NULL,$6,$7,$7,$8) RETURNING receipt_digest",
   [shop,id,kinds[i],inv,digests[i],JSON.stringify(lines[i]),amounts[i],'0'.repeat(64)]);
  assert.match(saved.rows[0].receipt_digest,/^[0-9a-f]{64}$/);
  journals.push(id);
  const partial=await check(shop,ownerToken);
  assert.equal(partial.status,'INCOMPLETE_OR_SOURCE_CONFLICT','HALF_OR_UNAUDITED_PAIR_REJECTED');
  assert.equal(partial.postedOriginalCogsMinor,null,'NO_UNAUDITED_POSTED_AMOUNT');
 }
 for(let i=0;i<2;i++)await owner.query(
  "INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id) VALUES($1,$2,$3,$4,$5,$6)",
  [shop,journals[i],kinds[i],inv,digests[i],user]);
 const exact=await check(shop,ownerToken);
 assert.equal(exact.status,'PAIRED_POSTED_RECEIPTS_MATCHED','REAL_SQL_RECEIPT_PARITY');
 assert.equal(exact.postedOriginalCogsMinor,'125');
 assert.match(exact.invoiceReceiptDigest,/^[a-f0-9]{64}$/);
 assert.match(exact.cogsReceiptDigest,/^[a-f0-9]{64}$/);
 assert.equal(exact.canPostJournal,false,'READBACK_NEVER_POSTS');
 assert.equal(exact.historicalPhysicalSourceRecomputed,false);
 await assert.rejects(owner.query("UPDATE public.gl_journal_entries SET source_digest=$1 WHERE shop_id=$2 AND id=$3",
  ['f'.repeat(64),shop,journals[0]]),e=>e.code==='23514','JOURNAL_IMMUTABILITY_REQUIRED');
 await assert.rejects(owner.query("UPDATE public.gl_journal_source_audit SET source_digest=$1 WHERE shop_id=$2 AND journal_id=$3",
  ['f'.repeat(64),shop,journals[0]]),e=>e.code==='23514','AUDIT_IMMUTABILITY_REQUIRED');
 await app.query('BEGIN');
 try{
  await app.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await app.query("SELECT set_config('app.g17_bearer_token',$1,true)",[ownerToken]);
  await assert.rejects(app.query("SELECT count(*) FROM public.gl_journal_entries"),e=>e.code==='42501','APP_JOURNAL_SELECT_DENIED');
 }finally{await app.query('ROLLBACK')}

 // GL05AI — only source-document money, no financial GL or physical posting in this QA.
 const {partialDocumentMoneyReadbackSql}=await import('../src/retail/gl-partial-return-document-money-sql.ts');
 const customerInvoice=randomUUID(),invoiceLine=randomUUID(),partialDoc=randomUUID(),refundId=randomUUID();
 await owner.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await owner.query("SELECT set_config('app.g17_bearer_token',$1,false)",[ownerToken]);
 await owner.query("INSERT INTO public.invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,discount_minor) VALUES($1,$2,1,$3,'POSTED',800,800,true,0)",
  [customerInvoice,shop,user]);
 await owner.query("INSERT INTO public.invoice_lines(id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor) VALUES($1,$2,$3,1,'PG18 QA credit',1,800,800)",
  [invoiceLine,shop,customerInvoice]);
 await owner.query("INSERT INTO public.invoice_order_partial_returns(id,shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason,recorded_at) VALUES($1,$2,$3,$4,800,200,'GL05AI readback test','2026-12-11T08:00:00Z')",
  [partialDoc,shop,customerInvoice,user]);
 await owner.query("INSERT INTO public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable) VALUES($1,$2,$3,$4,1,1,0,0,0,800,false,false)",
  [shop,partialDoc,customerInvoice,invoiceLine]);
 await owner.query("INSERT INTO public.refund_records(id,shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,partial_return_id,recorded_at) VALUES($1,$2,$3,$4,$4,200,'CASH','GL05AI recorded refund readback',$5,'2026-12-11T08:00:01Z')",
  [refundId,shop,customerInvoice,user,partialDoc]);
 await app.query('BEGIN');
 let moneyRows;
 try{
  await app.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await app.query("SELECT set_config('app.g17_bearer_token',$1,true)",[ownerToken]);
  moneyRows=await app.query(partialDocumentMoneyReadbackSql,[shop,customerInvoice]);
  const wrong=await app.query(partialDocumentMoneyReadbackSql,[other,customerInvoice]);
  assert.equal(wrong.rowCount,0,'CROSS_TENANT_SCOPE_DENIED');
 }finally{await app.query('ROLLBACK')}
 assert.equal(moneyRows.rowCount,1,'ONE_PARTIAL_DOCUMENT_READBACK');
 const doc=moneyRows.rows[0];
 assert.deepEqual({
  documentId:doc.documentId,creditMinor:doc.creditMinor,refundMinor:doc.refundMinor,
  lineCreditMinor:doc.lineCreditMinor,lineCount:doc.lineCount,
  restockedLineCount:doc.restockedLineCount,restockedPieces:doc.restockedPieces,
  refundRecordId:doc.refundRecordId,refundRecordInvoiceId:doc.refundRecordInvoiceId,
  recordedRefundMinor:doc.recordedRefundMinor,refundMethod:doc.refundMethod,
  documentRecordedOnly:doc.documentRecordedOnly,refundRecordedOnly:doc.refundRecordedOnly
 },{
  documentId:partialDoc,creditMinor:'800',refundMinor:'200',
  lineCreditMinor:'800',lineCount:'1',restockedLineCount:'0',restockedPieces:'0',
  refundRecordId:refundId,refundRecordInvoiceId:customerInvoice,
  recordedRefundMinor:'200',refundMethod:'CASH',
  documentRecordedOnly:true,refundRecordedOnly:true
 });
 assert.match(doc.documentRecordedAt,/^2026-12-11T08:00:00\.000000Z$/);
 assert.match(doc.refundRecordedAt,/^2026-12-11T08:00:01\.000000Z$/);
 const empty=await owner.query("SELECT count(*)::integer AS n FROM public.gl_journal_entries WHERE source_id=$1",[customerInvoice]);
 assert.equal(empty.rows[0].n,0,'SOURCE_READER_MUST_NOT_POST');

 await owner.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,user]);
 await assert.rejects(check(shop,ownerToken),e=>e.code==='42501','REVOKED_OWNER_DENIED');
 const checkSql=(await owner.query("SELECT count(*)::text AS n FROM public.schema_migrations")).rows[0].n;
 assert.equal(checkSql,String(MIGRATION_FILES.length));
 console.log(JSON.stringify({status:'GL05AI_CURRENT_PG18_REPLAY_ROLE_RLS_TENANT_READBACK_PASS',documentMoneySqlVerified:true,
  schema:MIGRATION_FILES.length,ownerNoTracked:'NO_TRACKED_JOURNALS',anonymousDenied:true,
  cashierDenied:true,crossShopDenied:true,revokedOwnerDenied:true,
  syntheticPairedReceiptsVerified:true,halfPairRejected:true,immutableJournalAndAudit:true,
   appDirectJournalSelect:false,appJournalInsert:false,postingEnabled:false,productionChanged:false}));
}finally{
 await app?.end().catch(()=>{});
 await owner?.end().catch(()=>{});
 if(started)try{docker(['rm','-f',name],15000)}catch{}
}
