/**
 * Independent Auth ACL privilege matrix on an isolated, disposable PostgreSQL 18.
 * Explicit opt-in; NEVER touches a production database or changes the migration manifest.
 * Invocation: AUTH062_LOCAL_ONLY=YES node scripts/auth-acl-release-matrix-pg18.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg from 'pg';

assert.equal(process.env.AUTH062_LOCAL_ONLY,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.GITHUB_ACTIONS,'Do not run on hosted CI');
const tag=randomBytes(5).toString('hex');
const container='ozzyl-auth-acl-matrix-'+tag;
const ownerSecret=randomBytes(24).toString('hex');
const appSecret=randomBytes(24).toString('hex');
const sessionSecret=randomBytes(24).toString('hex');
const controlSecret=randomBytes(24).toString('hex');
const sessionLogin='ozzyl_acl_session_'+tag;
const controlLogin='ozzyl_acl_control_'+tag;
let owner,app,session,control,started=false,stage='START';
const report={status:'NOT_RUN',productionMutated:false,canonicalCount:71,
  candidateAppliedOnlyInDisposableDb:true,positive:[],negative:[],roles:{},ownership:{}};
const command=(bin,args,env=process.env)=>{
  const r=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',timeout:110000,maxBuffer:2*1024*1024});
  if(r.error||r.status!==0)throw Error('FAILED_'+bin+'_'+args[0]);
  return r.stdout.trim();
};
const check=(condition,label,kind='negative')=>{
  assert.equal(condition,true,label);
  report[kind].push(label);
};
async function denied(client,label,sql,args=[]){
  let code='';
  try{await client.query(sql,args);}catch(e){code=e.code??'';}
  check(code==='42501',label);
}
async function row(client,sql,args=[]){return (await client.query(sql,args)).rows[0];}
try{
  stage='DOCKER';
  command('docker',['run','-d','--rm','--pull=never','--name',container,
    '--label','ozzyl.qa=auth-acl','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_PASSWORD='+ownerSecret,
    'postgres:18-alpine']);
  started=true;
  assert.equal(command('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',container]),'auth-acl');
  const port=/127\.0\.0\.1:(\d+)/.exec(command('docker',['port',container,'5432/tcp']))?.[1];
  assert.ok(port);
  const endpoint='@127.0.0.1:'+port+'/ozzyl_billing';
  const ownerUrl='postgres://ozzyl_owner:'+ownerSecret+endpoint;
  const appUrl='postgres://ozzyl_app:'+appSecret+endpoint;
  const sessionUrl='postgres://'+sessionLogin+':'+sessionSecret+endpoint;
  const controlUrl='postgres://'+controlLogin+':'+controlSecret+endpoint;
  stage='CONNECT';
  for(let i=0;i<120;i++){
    try{owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:700});
      await owner.connect();break;
    }catch{await owner?.end().catch(()=>{});owner=null;
      await new Promise(resolve=>setTimeout(resolve,180));}
  }
  assert.ok(owner);
  const version=Number((await row(owner,'SHOW server_version_num')).server_version_num);
  check(version>=180000&&version<190000,'postgresql_18','positive');
  stage='MIGRATE';
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
    DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:appSecret,
    AUTH_SESSION_DATABASE_URL:sessionUrl,AUTH_CONTROL_DATABASE_URL:controlUrl};
  const parsed=s=>s.split('\n').map(line=>{try{return JSON.parse(line);}catch{return null;}})
    .find(r=>r?.status==='MIGRATION_PASS');
  const migrate=parsed(command(process.execPath,['--import','tsx','src/migrate.ts'],env));
  check(migrate?.applied===71&&migrate?.ledgerEntries===71,'71_checksum_migrations_apply','positive');
  const replay=parsed(command(process.execPath,['--import','tsx','src/migrate.ts'],env));
  check(replay?.applied===0&&replay?.skipped===71,'71_checksum_migrations_idempotent','positive');
  check((await row(owner,"SELECT has_table_privilege('ozzyl_app','public.sessions','DELETE') AS allowed")).allowed===true,
    'canonical_prelockdown_session_delete_still_allowed','positive');
  stage='CANDIDATE';
  await owner.query(readFileSync('sql/candidates/UNNUMBERED_auth_p0_session_delete_lockdown.sql','utf8'));
  for(const [role,secret,group] of [
    [sessionLogin,sessionSecret,'ozzyl_auth_session_writer'],
    [controlLogin,controlSecret,'ozzyl_auth_control_writer']]){
    await owner.query("CREATE ROLE "+role+" LOGIN INHERIT PASSWORD '"+secret+
      "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
    await owner.query('GRANT '+group+' TO '+role+' WITH INHERIT TRUE, SET FALSE');
  }
  app=new pg.Client({connectionString:appUrl});
  session=new pg.Client({connectionString:sessionUrl});
  control=new pg.Client({connectionString:controlUrl});
  await Promise.all([app.connect(),session.connect(),control.connect()]);
  stage='ROLES';
  const roleNames=['ozzyl_app','ozzyl_auth_control_writer','ozzyl_auth_session_writer',
    'ozzyl_coupon_writer','ozzyl_dealer_platform','ozzyl_consent_writer',
    'ozzyl_cash_refund_executor',sessionLogin,controlLogin];
  const roles=(await owner.query(
    'SELECT rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=ANY($1::text[])',
    [roleNames])).rows;
  for(const role of roles){
    report.roles[role.rolname]={login:role.rolcanlogin,superuser:role.rolsuper,
      bypassRls:role.rolbypassrls,createRole:role.rolcreaterole};
    check(!role.rolsuper&&!role.rolcreatedb&&!role.rolcreaterole&&
      !role.rolreplication&&!role.rolbypassrls,role.rolname+'_no_escalated_attributes');
  }
  check(roles.some(r=>r.rolname==='ozzyl_app'&&r.rolcanlogin),'app_login_exists','positive');
  for(const group of ['ozzyl_auth_control_writer','ozzyl_auth_session_writer',
    'ozzyl_coupon_writer','ozzyl_dealer_platform','ozzyl_consent_writer']){
    check(roles.some(r=>r.rolname===group&&!r.rolcanlogin),group+'_nologin');
    check((await row(owner,'SELECT pg_has_role($1,$2,$3) AS allowed',
      ['ozzyl_app',group,'MEMBER'])).allowed===false,'app_not_member_'+group);
    await denied(app,'app_cannot_set_role_'+group,'SET ROLE '+group);
  }
  for(const [login,expected,other] of [
    [sessionLogin,'ozzyl_auth_session_writer','ozzyl_auth_control_writer'],
    [controlLogin,'ozzyl_auth_control_writer','ozzyl_auth_session_writer']]){
    check((await row(owner,'SELECT pg_has_role($1,$2,$3) AS allowed',
      [login,expected,'USAGE'])).allowed===true,login+'_inherits_only_expected','positive');
    check((await row(owner,'SELECT pg_has_role($1,$2,$3) AS allowed',
      [login,other,'MEMBER'])).allowed===false,login+'_not_cross_writer');
  }
  stage='OWNER_AND_GRANTS';
  const protectedTables=['users','shops','memberships','identity_tokens','google_identities',
    'sessions','platform_settings','platform_subscription_audit',
    'manual_saas_payment_claims','saas_manual_collection_receipts',
    'saas_manual_receipt_refunds','dealer_events','g11_coupon_redemptions',
    'g11_coupon_reversals'];
  for(const table of protectedTables){
    const obj=await row(owner,
      "SELECT pg_get_userbyid(c.relowner) AS owner FROM pg_class c WHERE c.oid=to_regclass($1)",
      ['public.'+table]);
    check(Boolean(obj?.owner)&&obj.owner!=='ozzyl_app'&&
      obj.owner!=='ozzyl_auth_control_writer'&&obj.owner!=='ozzyl_auth_session_writer',
      table+'_not_owned_by_generic_or_auth_roles');
    report.ownership[table]=obj.owner;
  }
  const has=(role,table,privilege)=>
    row(owner,'SELECT has_table_privilege($1,$2,$3) AS allowed',
      [role,'public.'+table,privilege]);
  const any=(role,table,privilege)=>
    row(owner,'SELECT has_any_column_privilege($1,$2,$3) AS allowed',
      [role,'public.'+table,privilege]);
  for(const table of ['users','shops','memberships','identity_tokens','google_identities',
    'platform_subscription_audit','manual_saas_payment_claims',
    'saas_manual_collection_receipts','saas_manual_receipt_refunds',
    'dealer_events','g11_coupon_redemptions','g11_coupon_reversals']){
    check(!(await any('ozzyl_app',table,'INSERT')).allowed,'app_insert_denied_'+table);
  }
  for(const table of ['manual_saas_payment_claims','saas_manual_collection_receipts',
    'dealer_events','g11_coupon_redemptions','g11_coupon_reversals']){
    for(const op of ['UPDATE','DELETE','TRUNCATE'])
      check(!(await has('ozzyl_app',table,op)).allowed,'app_'+op.toLowerCase()+'_denied_'+table);
    await denied(app,'app_actual_insert_denied_'+table,
      'INSERT INTO public.'+table+' DEFAULT VALUES');
    await denied(app,'app_actual_delete_denied_'+table,
      'DELETE FROM public.'+table+' WHERE false');
  }
  for(const op of ['INSERT','UPDATE','DELETE','TRUNCATE']){
    const tableDenied=!(await has('ozzyl_app','sessions',op)).allowed;
    const columnDenied=op==='INSERT'||op==='UPDATE'
      ?!(await any('ozzyl_app','sessions',op)).allowed:true;
    check(tableDenied&&columnDenied,'app_sessions_'+op.toLowerCase()+'_denied');
  }
  check((await has('ozzyl_app','sessions','SELECT')).allowed,'app_session_read_allowed','positive');
  check((await any('ozzyl_auth_session_writer','sessions','INSERT')).allowed,
    'session_writer_insert_allowed','positive');
  check(!(await has('ozzyl_auth_session_writer','sessions','DELETE')).allowed,
    'session_writer_cannot_revoke');
  check((await has('ozzyl_auth_control_writer','sessions','DELETE')).allowed,
    'control_writer_delete_allowed','positive');
  check(!(await has('ozzyl_auth_control_writer','sessions','INSERT')).allowed,
    'control_writer_cannot_mint');
  for(const [table,column] of [
    ['users','password_hash'],['users','email_verified_at'],
    ['memberships','role'],['memberships','active'],
    ['shops','active_until'],['shops','subscription_mode'],
    ['platform_settings','google_client_id'],['platform_settings','trial_days']]){
    check((await row(owner,'SELECT has_column_privilege($1,$2,$3,$4) AS allowed',
      ['ozzyl_app','public.'+table,column,'UPDATE'])).allowed===false,
      'app_no_sensitive_column_update_'+table+'_'+column);
  }
  for(const signature of ['public.dealer_lock_verified_user(uuid)',
    'public.marketing_consent_lock_authority(uuid,uuid,uuid)']){
    check((await row(owner,'SELECT has_function_privilege($1,$2,$3) AS allowed',
      ['ozzyl_app',signature,'EXECUTE'])).allowed===false,
      'app_no_private_function_'+signature);
  }
  check(!(await has('ozzyl_auth_control_writer','g11_coupon_redemptions','INSERT')).allowed,
    'control_writer_no_coupon_write');
  check(!(await has('ozzyl_auth_session_writer','g11_coupon_redemptions','INSERT')).allowed,
    'session_writer_no_coupon_write');
  for(const [name,sql,args] of [
    ['session_delete','DELETE FROM public.sessions WHERE token_hash=$1',['not-real']],
    ['session_insert','INSERT INTO public.sessions(token_hash,user_id,expires_at) VALUES($1,$2,now())',
      ['nope',randomUUID()]],
    ['membership_insert','INSERT INTO public.memberships(shop_id,user_id,role) VALUES($1,$2,$3)',
      [randomUUID(),randomUUID(),'OWNER']],
    ['identity_token_insert','INSERT INTO public.identity_tokens DEFAULT VALUES',[]],
    ['password_hash_change',"UPDATE public.users SET password_hash='forged' WHERE false",[]],
    ['membership_revocation',"UPDATE public.memberships SET active=false WHERE false",[]],
    ['shop_subscription_change',"UPDATE public.shops SET active_until=now() WHERE false",[]],
    ['platform_trial_change',"UPDATE public.platform_settings SET trial_days=100 WHERE false",[]]]){
    await denied(app,'app_actual_'+name+'_denied',sql,args);
  }
  await denied(session,'session_writer_cannot_revoke_actual',
    'DELETE FROM public.sessions WHERE token_hash=$1',['none']);
  await denied(control,'control_writer_cannot_mint_actual',
    'INSERT INTO public.sessions(token_hash,user_id,expires_at) VALUES($1,$2,now())',
    ['nope',randomUUID()]);
  check((await row(app,'SELECT count(*)::int AS n FROM public.sessions')).n>=0,
    'app_can_read_sessions','positive');
  report.status='AUTH_ACL_MATRIX_PG18_PASS';
}catch(e){
  report.status='AUTH_ACL_MATRIX_PG18_FAIL';report.failedStage=stage;
  report.error=String(e?.message??e).slice(0,220);process.exitCode=1;
}finally{
  await Promise.allSettled([app?.end(),session?.end(),control?.end(),owner?.end()]);
  if(started){
    try{command('docker',['rm','-f',container]);report.disposableRemoved=true;}
    catch{report.disposableRemoved=false;process.exitCode=1;}
  }
  report.positiveCount=report.positive.length;report.negativeCount=report.negative.length;
  console.log(JSON.stringify(report));
}
