/**
 * G11 official main 055 Dealer DB privilege audit.
 * Creates one isolated PostgreSQL 18 Docker cluster with random credentials.
 * Reports exactly which Dealer tables ordinary POS app credentials can access
 * and whether shop-scoped Dealer tables have enforced RLS. NEVER writes prod.
 */
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const pass=process.env.G11_DEALER_AUDIT_LOCAL_ONLY==='YES';
assert.ok(pass&&process.env.NODE_ENV!=='production'&&!process.env.CI&&
  !process.env.GITHUB_ACTIONS,'REFUSE_NONLOCAL_OR_NONEXPLICIT_AUDIT');
const expected=process.env.G11_AUDIT_EXPECTED_SHA??'';
assert.match(expected,/^[a-f0-9]{40}$/);
function command(exe,args,options={}){
  const r=spawnSync(exe,args,{cwd:process.cwd(),encoding:'utf8',
    timeout:options.timeout??50000,maxBuffer:2*1024*1024,
    env:options.env??process.env});
  if(r.error||r.status!==0){
    // Only expose a whitelisted failure phase/code, never child stderr,
    // database credentials or any synthetic record values.
    const safe=(r.stderr??'').match(
      /G11_SERVICE_TEST_FAILURE:[a-z-]+:[A-Z0-9_]+/)?.[0]??'';
    throw Error('G11_AUDIT_COMMAND_FAILED:'+exe+
      ':'+(args[0]??'')+':'+String(r.error?.code??r.status)+
      (safe?':'+safe:''));
  }
  return r.stdout.trim();
}
assert.equal(command('git',['rev-parse','HEAD']),expected,'exact SHA required');
assert.equal(MIGRATION_FILES.length,55,'expected CP84 055 + G11 056–058 and CP86 059');
assert.deepEqual(MIGRATION_FILES.slice(-5),['055_cogs_evidence_sidecar.sql','056_dealer_platform_acl_lockdown.sql','057_dealer_platform_dedicated_role.sql','058_dealer_verified_identity_lock.sql','059_marketing_consent_authority_row_locks.sql']);

const files=MIGRATION_FILES.filter(x=>/^(?:04[0-9]|05[0-3])_/.test(x));
assert.equal(files.length,14,'14 immutable Dealer schema files required');
const tableNames=[...new Set(files.flatMap(file=>{
  const sql=readFileSync('sql/'+file,'utf8');
  return [...sql.matchAll(/\bCREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi)]
    .map(x=>x[1]);
}))];
assert.ok(tableNames.length>=26,'unexpected Dealer table enumeration');
const tag=randomBytes(7).toString('hex');
const container='ozzyl-g11-main055-audit-'+tag;
const label='ozzyl.qa=g11-main055-audit';
const pw=randomBytes(24).toString('hex');
const appPw=randomBytes(24).toString('hex');
let created=false,owner=null,port=null,cleanup=false,activeStage='startup';
const reports={status:'G11_MAIN055_AUDIT_NOT_RUN',sourceSha:expected,
  productionDatabaseMutated:false};
try{
  command('docker',['run','--rm','-d','--pull=never','--name',container,
    '--label',label,'--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '--env','POSTGRES_DB=postgres','--env','POSTGRES_PASSWORD='+pw,
    'postgres:18-alpine'],{timeout:40000});
  created=true;
  assert.equal(command('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',container]),'g11-main055-audit');
  const p=command('docker',['port',container,'5432/tcp']);
  const match=/127\.0\.0\.1:(\d+)/.exec(p);
  assert.ok(match,'Docker must bind loopback only');port=Number(match[1]);
  for(let n=0;n<55;n++){
    try{
      owner=new pg.Client({host:'127.0.0.1',port,database:'postgres',
        user:'postgres',password:pw,connectionTimeoutMillis:1500});
      await owner.connect();break;
    }catch{await owner?.end().catch(()=>undefined);owner=null;
      await new Promise(resolve=>setTimeout(resolve,160));}
  }
  assert.ok(owner,'disposable PostgreSQL 18 never became ready');
  const version=await owner.query("SELECT current_setting('server_version_num')::int AS v");
  assert.ok(version.rows[0].v>=180000&&version.rows[0].v<190000);
  await owner.query(`CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${appPw}'`);
  await owner.query('CREATE ROLE ozzyl_owner NOLOGIN NOSUPERUSER NOBYPASSRLS');
  await owner.query('CREATE DATABASE ozzyl_billing');
  const localBase='postgres://';
  const env={
    PATH:process.env.PATH??'',HOME:process.env.HOME??'/tmp',
    TMPDIR:process.env.TMPDIR??'/tmp',NODE_ENV:'test',
    APP_ORIGIN:'http://127.0.0.1:5175',EMAIL_PROVIDER:'smtp',
    DATABASE_OWNER_URL:localBase+'postgres:'+pw+'@127.0.0.1:'+port+'/ozzyl_billing',
    DATABASE_URL:localBase+'ozzyl_app:'+appPw+'@127.0.0.1:'+port+'/ozzyl_billing',
    DATABASE_APP_PASSWORD:appPw
  };
  const first=command(process.execPath,['--import','tsx','src/migrate.ts'],{env});
  assert.match(first,/"applied":55/);
  const second=command(process.execPath,['--import','tsx','src/migrate.ts'],{env});
  assert.match(second,/"skipped":55/);
  const db=new pg.Client({host:'127.0.0.1',port,database:'ozzyl_billing',
    user:'postgres',password:pw});
  try{
    await db.connect();
    if(process.env.G11_QA_INJECT_DANGEROUS_GRANT==='YES')
      await db.query('GRANT SELECT ON public.dealers TO ozzyl_app');
    const ledger=await db.query('SELECT count(*)::int AS n FROM public.schema_migrations');
    assert.equal(ledger.rows[0].n,55);
    const rows=await db.query(`
      SELECT c.relname AS table_name,c.relrowsecurity AS rls,
        c.relforcerowsecurity AS force_rls,
        a.attname IS NOT NULL AS has_shop_id,
        has_table_privilege('ozzyl_app',c.oid,'SELECT') AS app_select,
        has_table_privilege('ozzyl_app',c.oid,'INSERT') AS app_insert,
        has_table_privilege('ozzyl_app',c.oid,'UPDATE') AS app_update,
        has_table_privilege('ozzyl_app',c.oid,'DELETE') AS app_delete,
        has_any_column_privilege('ozzyl_app',c.oid,
          'SELECT,INSERT,UPDATE,REFERENCES') AS app_column
      FROM pg_class c
      LEFT JOIN pg_attribute a ON a.attrelid=c.oid
        AND a.attname='shop_id' AND a.attnum>0 AND NOT a.attisdropped
      WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
        AND c.relname=ANY($1::text[])
      ORDER BY c.relname`,[tableNames]);
    assert.equal(rows.rowCount,tableNames.length,'Dealer table enumeration incomplete');
    const exposed=rows.rows.filter(x=>x.app_select||x.app_insert||x.app_update||
      x.app_delete||x.app_column);
    const shopMissing=rows.rows.filter(x=>x.has_shop_id&&!(x.rls&&x.force_rls));
    // Separate view/function ACL coverage: no global Dealer SECURITY DEFINER
    // helper or owner-defined view may remain executable/readable by POS or PUBLIC.
    const lockedFns=[
      'dealer_enforce_territory_conflicts','dealer_lock_admin_authority',
      'dealer_lock_member_authority','dealer_lock_signed_contract',
      'dealer_lock_active_territory','manual_saas_distinct_reviewer',
      'manual_saas_finance_attestation_guard','manual_saas_lock_finance_actor',
      'manual_saas_allocation_candidate_guard','dealer_eligibility_preview_guard',
      'manual_saas_clearing_candidate_guard','saas_manual_collection_receipt_guard',
      'saas_manual_refund_guard','saas_subscription_entitlement_guard',
      'saas_refund_review_case_guard','saas_settlement_proof_request_guard',
      'saas_settlement_evidence_submission_guard','saas_settlement_evidence_review_guard',
      'dealer_lock_verified_user'
    ];
    const fnAcl=await db.query(`
      SELECT p.oid::regprocedure::text AS name,
        has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_exec,
        EXISTS(SELECT 1 FROM aclexplode(
          COALESCE(p.proacl,acldefault('f',p.proowner))) AS acl
          WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') AS public_exec
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname=ANY($1::text[])`,
      [lockedFns]);
    const functionsUnsafe=fnAcl.rows.filter(r=>r.app_exec||r.public_exec);
    const funcsCovered=fnAcl.rowCount===lockedFns.length;
    const viewNames=[
      'saas_entitlement_refund_review',
      'saas_settlement_evidence_metadata_review',
      'saas_settlement_evidence_independent_review',
      'saas_settlement_provider_auth_readiness'
    ];
    const v=await db.query(`SELECT c.relname,
      has_table_privilege('ozzyl_app',c.oid,'SELECT') AS app_select,
      has_any_column_privilege('ozzyl_app',c.oid,'SELECT') AS app_column,
      EXISTS(SELECT 1 FROM aclexplode(
        COALESCE(c.relacl,acldefault('r',c.relowner))) a
        WHERE a.grantee=0 AND a.privilege_type='SELECT') AS public_select
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace
        AND c.relkind='v' AND c.relname=ANY($1::text[])`,
      [viewNames]);
    const viewsUnsafe=v.rows.filter(x=>x.app_select||x.app_column||x.public_select);
    const viewsCovered=v.rowCount===viewNames.length;
    const functionViewSafe=funcsCovered&&viewsCovered&&
      functionsUnsafe.length===0&&viewsUnsafe.length===0;
    const appBilling=await db.query("SELECT has_table_privilege('ozzyl_app',"+
      "'public.invoices','SELECT') AS allowed");
    assert.equal(appBilling.rows[0].allowed,true);
    const group=await db.query(`SELECT rolcanlogin,rolinherit,rolsuper,
        rolbypassrls,rolcreaterole,rolcreatedb
      FROM pg_roles WHERE rolname='ozzyl_dealer_platform'`);
    const g=group.rows[0];
    const policies=await db.query(`SELECT count(*)::int AS n FROM pg_policies
      WHERE schemaname='public' AND policyname='cp84_platform_control_only'`);
    const grants=await db.query(`SELECT
      pg_has_role('ozzyl_app','ozzyl_dealer_platform','MEMBER') AS app_member,
      has_table_privilege('ozzyl_dealer_platform','public.dealers','SELECT') AS dealer_read,
      has_table_privilege('ozzyl_dealer_platform','public.invoices','SELECT') AS invoice_read,
      has_column_privilege('ozzyl_dealer_platform','public.users','id','SELECT') AS identity_id_read,
      has_column_privilege('ozzyl_dealer_platform','public.users','password_hash','SELECT') AS password_read,
      has_table_privilege('ozzyl_dealer_platform','public.sessions','SELECT') AS session_read,
      has_function_privilege('ozzyl_dealer_platform',
        'public.dealer_lock_verified_user(uuid)','EXECUTE') AS platform_verified_lock,
      has_function_privilege('ozzyl_app',
        'public.dealer_lock_verified_user(uuid)','EXECUTE') AS app_verified_lock`);
    const gp=grants.rows[0];
    const platformSafe=!!g&&!g.rolcanlogin&&!g.rolsuper&&!g.rolbypassrls&&
      !g.rolcreaterole&&!g.rolcreatedb&&!g.rolinherit&&
      policies.rows[0].n===13&&!gp.app_member&&gp.dealer_read&&
      !gp.invoice_read&&gp.identity_id_read&&!gp.password_read&&!gp.session_read&&
      gp.platform_verified_lock&&!gp.app_verified_lock;
    // Actual authenticated Dealer pool path: one synthetic login, user and
    // session inside disposable Docker only. Never provision a real login.
    let dealerServiceE2E=false,syntheticPrivilegeDenials=false,adminRevokeRace=false;
    if(platformSafe&&exposed.length===0&&shopMissing.length===0){
      activeStage='synthetic-role';
      const login='ozzyl_g11_platform_'+tag;
      const loginPw=randomBytes(24).toString('hex');
      assert.match(login,/^ozzyl_g11_platform_[a-f0-9]{14}$/);
      await db.query('CREATE ROLE "'+login+
        '" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD \''
        +loginPw+'\'');
      await db.query('GRANT ozzyl_dealer_platform TO "'+login+
        '" WITH INHERIT TRUE, SET FALSE');
      const platformUrl=new URL(env.DATABASE_URL);
      platformUrl.username=login;platformUrl.password=loginPw;
      const limited=new pg.Client({connectionString:platformUrl.toString(),
        connectionTimeoutMillis:2000});
      try{
        await limited.connect();
        for(const sql of [
          'SELECT id FROM public.dealers LIMIT 0',
          'SELECT id FROM public.dealer_shop_attributions LIMIT 0',
          'SELECT id,email FROM public.users LIMIT 0'
        ])await limited.query(sql);
        for(const forbidden of [
          'SELECT id FROM public.invoices LIMIT 0',
          'SELECT token_hash FROM public.sessions LIMIT 0',
          'SELECT password_hash FROM public.users LIMIT 0',
          'UPDATE public.shops SET active_until=now() WHERE false',
          'SET ROLE ozzyl_owner','SET ROLE ozzyl_app',
          'SET ROLE ozzyl_dealer_platform'
        ]){
          let denied=false;
          try{await limited.query(forbidden);}catch(error){
            denied=(error?.code==='42501');
          }
          if(!denied)throw Error('PLATFORM_ROLE_PRIVILEGE_ESCALATION');
        }
        syntheticPrivilegeDenials=true;
      }finally{await limited.end().catch(()=>undefined);}
      activeStage='synthetic-identity';
      const synthToken=randomBytes(32).toString('base64url');
      const synthHash=createHash('sha256').update(synthToken).digest('hex');
      const synthUser=await db.query(`INSERT INTO public.users(
        email,display_name,password_hash,email_verified_at)
        VALUES($1,'G11 Synthetic Dealer QA','QA_ONLY_NONLOGIN_HASH',now())
        RETURNING id`,['g11-'+tag+'@example.invalid']);
      const actor=synthUser.rows[0].id;
      await db.query(`INSERT INTO public.sessions(token_hash,user_id,expires_at)
        VALUES($1,$2,now()+interval '1 hour')`,[synthHash,actor]);
      await db.query(`INSERT INTO public.platform_admins(user_id,enabled,note)
        VALUES($1,true,'G11 disposable Dealer security drill')`,[actor]);
      const syntheticDealer=(await db.query('SELECT gen_random_uuid() AS id')).rows[0].id;
      const childEnv={...env,DEALER_PLATFORM_ENABLED:'true',
        DEALER_DATABASE_URL:platformUrl.toString(),
        OZZYL_G11_SYNTH_ACTOR:actor,OZZYL_G11_SYNTH_TOKEN:synthToken,
        OZZYL_G11_SYNTH_HASH:synthHash,OZZYL_G11_SYNTH_DEALER:syntheticDealer};
      const authPath='scripts/g11-main055-platform-authority-test.mjs';
      for(const mode of ['authorized','no-member','disabled-admin','expired-session']){
        if(mode==='disabled-admin')
          await db.query('UPDATE public.platform_admins SET enabled=false WHERE user_id=$1',[actor]);
        if(mode==='expired-session'){
          await db.query('UPDATE public.platform_admins SET enabled=true WHERE user_id=$1',[actor]);
          await db.query(`UPDATE public.sessions SET expires_at=now()-interval '1 minute'
            WHERE user_id=$1 AND token_hash=$2`,[actor,synthHash]);
        }
        activeStage='platform-'+mode;
        const out=command(process.execPath,['--import','tsx',authPath,mode],
          {env:childEnv,timeout:30000});
        if(!out.includes('"status":"G11_PLATFORM_052_AUTHORITY_TEST_PASS"')||
          !out.includes('"mode":"'+mode+'"'))throw Error('PLATFORM_AUTH_CASE_HOLD:'+mode);
      }
      await db.query('UPDATE public.platform_admins SET enabled=true WHERE user_id=$1',[actor]);
      await db.query(`UPDATE public.sessions SET expires_at=now()+interval '1 hour'
        WHERE user_id=$1 AND token_hash=$2`,[actor,synthHash]);
      activeStage='dealer-service-e2e';
      const e2e=command(process.execPath,['--import','tsx',
        'scripts/g11-main055-dealer-service-e2e.mjs'],{env:childEnv,timeout:30000});
      if(!e2e.includes('"status":"G11_CP71_DEALER_SERVICE_E2E_PASS"'))
        throw Error('DEALER_SERVICE_E2E_HOLD');
      dealerServiceE2E=true;
      // A real owner revocation must block behind the current FOR SHARE
      // authority lock, then prevent a fresh Platform Admin transaction.
      activeStage='platform-admin-revoke-race';
      const race=command(process.execPath,['--import','tsx',
        'scripts/g11-admin-revoke-race-qa.mjs'],{env:childEnv,timeout:30000});
      if(!race.includes('"status":"G11_PLATFORM_ADMIN_REVOKE_RACE_PASS"'))
        throw Error('PLATFORM_ADMIN_REVOKE_RACE_HOLD');
      adminRevokeRace=true;
    }
    Object.assign(reports,{
      platformGroupSafe:platformSafe,platformPolicyCount:policies.rows[0].n,
      appIsPlatformMember:gp.app_member,platformCanReadPOSInvoices:gp.invoice_read,
      platformCanReadPasswordHash:gp.password_read,
      platformCanReadSessions:gp.session_read,
      syntheticPrivilegeDenials,dealerServiceE2E,adminRevokeRace,
      dealerFunctionCount:fnAcl.rowCount,dealerViewCount:v.rowCount,
      forbiddenAppOrPublicFunctionExec:functionsUnsafe.map(x=>x.name),
      forbiddenAppOrPublicViewRead:viewsUnsafe.map(x=>x.relname),
      functionViewSafe
    });
    Object.assign(reports,{
      status:exposed.length||shopMissing.length||!platformSafe||
        !dealerServiceE2E||!adminRevokeRace||!functionViewSafe?
        'G11_MAIN055_DB_ISOLATION_HOLD':'G11_MAIN055_DB_ISOLATION_PASS',
      postgres18:true,immutableMigrationCount:54,replaySkipped:54,
      dealerFiles:14,dealerTables:tableNames.length,
      dealerWithDirectPosGrant:exposed.map(x=>x.table_name),
      shopScopedTables:rows.rows.filter(x=>x.has_shop_id).length,
      shopTablesWithoutForcedRls:shopMissing.map(x=>x.table_name),
      ordinaryBillingPrivilegesPreserved:true,
      productionDatabaseMutated:false
    });
  }finally{await db.end().catch(()=>undefined);}
}catch(error){
  reports.status='G11_MAIN055_AUDIT_ERROR';
  reports.errorCode=activeStage+':'+String(error?.message??error).slice(0,110);
  process.exitCode=1;
}finally{
  if(owner)await owner.end().catch(()=>undefined);
  if(created){
    try{
      const actual=command('docker',['inspect','--format',
        '{{index .Config.Labels "ozzyl.qa"}}',container]);
      if(actual!=='g11-main055-audit')throw Error('MISMATCH_CONTAINER_LABEL');
      command('docker',['rm','-f',container]);cleanup=true;
    }catch{reports.cleanupHold=true;process.exitCode=1;}
  }
}
reports.disposableDockerRemoved=cleanup;
if(reports.status!=='G11_MAIN055_DB_ISOLATION_PASS')process.exitCode=2;
console.log(JSON.stringify(reports));
