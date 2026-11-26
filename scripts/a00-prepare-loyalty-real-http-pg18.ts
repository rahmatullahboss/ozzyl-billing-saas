/**
 * A00 QA-only setup for Agent09-L full real Fastify+PG18 workflow.
 * DANGER: Only accepts a fresh, empty Docker localhost 55583 disposable DB.
 * Never call on production, never create a second financial writer.
 */
import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
if(process.env.A00_G11L_REAL_HTTP_QA_PREP!=='YES'||process.env.NODE_ENV!=='test')
  throw Error('A00_REAL_HTTP_EXPLICIT_OPT_IN_REQUIRED');
const qaPort=process.env.AGENT5_G11_QA_PG_PORT??'55583';
if(!/^[1-9][0-9]{1,4}$/.test(qaPort)||Number(qaPort)>65535)
  throw Error('G11_PG18_LOOPBACK_PORT_INVALID');
const connectionString='postgresql://ozzyl_owner@127.0.0.1:'+qaPort+'/ozzyl_09l_realhttp_qa';
const db=new pg.Client({connectionString,connectionTimeoutMillis:3500});
try{
  await db.connect();
  const version=Number((await db.query('SHOW server_version_num')).rows[0].server_version_num);
  if(version<180000||version>=190000)throw Error('A00_REAL_HTTP_PG18_REQUIRED');
  const isEmpty=await db.query("SELECT count(*)::int AS n FROM pg_class WHERE relkind='r' AND relnamespace='public'::regnamespace");
  if(isEmpty.rows[0].n!==0)throw Error('A00_REAL_HTTP_DB_NOT_EMPTY_ABORT');
  await db.query('CREATE ROLE ozzyl_app LOGIN INHERIT NOSUPERUSER NOBYPASSRLS');
  for(const file of MIGRATION_FILES){
    try{await db.query(await readFile(new URL('../sql/'+file,import.meta.url),'utf8'));}
    catch(error){throw Error('A00_REAL_HTTP_CANONICAL_'+file+': '+String(error));}
  }
  for(const file of [
    'agent09l_rewards_unreserved.sql',
    'agent09l_pricing_unreserved.sql',
    'g11_coupon_eligibility_unreserved.sql'
  ]){
    try{await db.query(await readFile(new URL('../sql/candidates/'+file,import.meta.url),'utf8'));}
    catch(error){throw Error('A00_REAL_HTTP_UNREGISTERED_CANDIDATE_'+file+': '+String(error));}
  }
  // A12 candidate is applied only to this disposable PG18 database.
  await db.query(await readFile(new URL(
    '../docs/security/UNNUMBERED-auth-session-delete-lockdown.sql',
    import.meta.url),'utf8'));
  const genericAcl=await db.query(`SELECT
    has_table_privilege('ozzyl_app','public.sessions','INSERT') AS app_insert,
    has_table_privilege('ozzyl_app','public.sessions','DELETE') AS app_delete,
    has_table_privilege('ozzyl_auth_control_writer','public.sessions','DELETE') AS trusted_delete`);
  const acl=genericAcl.rows[0];
  if(acl.app_insert||acl.app_delete||!acl.trusted_delete)
    throw Error('A00_REAL_HTTP_SESSION_REVOKE_BOUNDARY_INVALID');
  // Distinct ephemeral login principals, one NOLOGIN group each, no app grants.
  for(const [login,group] of [
    ['ozzyl_09l_control','ozzyl_auth_control_writer'],
    ['ozzyl_09l_session','ozzyl_auth_session_writer']
  ]){
    await db.query('CREATE ROLE '+login+' LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION');
    await db.query('GRANT '+group+' TO '+login+' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  }
  // Coupon checkout uses a separate least-privilege QA login, not ozzyl_app.
  // It can inherit exactly app + coupon writer, with no SET ROLE or ADMIN.
  await db.query(`CREATE ROLE ozzyl_coupon_09l_qa LOGIN INHERIT
    NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`);
  await db.query(`GRANT ozzyl_app TO ozzyl_coupon_09l_qa
    WITH INHERIT TRUE, SET FALSE, ADMIN FALSE`);
  await db.query(`GRANT ozzyl_coupon_writer TO ozzyl_coupon_09l_qa
    WITH INHERIT TRUE, SET FALSE, ADMIN FALSE`);
  const couponAcl=await db.query(`SELECT
    pg_has_role('ozzyl_coupon_09l_qa','ozzyl_app','USAGE') AS app,
    pg_has_role('ozzyl_coupon_09l_qa','ozzyl_coupon_writer','USAGE') AS writer,
    (SELECT COUNT(*)::int FROM pg_auth_members m
      JOIN pg_roles r ON r.oid=m.member
      WHERE r.rolname='ozzyl_coupon_09l_qa') AS roles,
    has_table_privilege('ozzyl_app','g11_coupon_offer_scopes','SELECT') AS generic_scope,
    has_table_privilege('ozzyl_coupon_writer','g11_coupon_offer_scopes','SELECT') AS scoped_read,
    has_table_privilege('ozzyl_coupon_writer','g11_coupon_offer_scopes','UPDATE') AS unsafe_update`);
  const c=couponAcl.rows[0];
  if(!c.app||!c.writer||c.roles!==2||c.generic_scope||!c.scoped_read||c.unsafe_update)
    throw Error('A00_REAL_HTTP_COUPON_ROLE_SCOPE_INVALID');
  const audit=await db.query(`SELECT
    pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER') AS app_control,
    pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER') AS app_session,
    pg_has_role('ozzyl_09l_control','ozzyl_auth_control_writer','USAGE') AS control,
    pg_has_role('ozzyl_09l_session','ozzyl_auth_session_writer','USAGE') AS session`);
  const a=audit.rows[0];
  if(a.app_control||a.app_session||!a.control||!a.session)
    throw Error('A00_REAL_HTTP_AUTH_ROLE_BOUNDARY_INVALID');
  console.log(JSON.stringify({
    status:'A00_REAL_HTTP_DISPOSABLE_SCHEMA_PASS',
    canonicalMigrations:MIGRATION_FILES.length,
    g11UnnumberedCandidates:3,unregisteredAuthDeleteCandidate:true,
    genericSessionInsertDenied:true,genericSessionDeleteDenied:true,
    trustedSessionDeletePreserved:true,
    controlRole:true,sessionRole:true,restrictedCouponWriter:true,
    genericCouponScopeReadDenied:true,couponScopeUpdateDenied:true,
    appPrivilegeEscalation:false,productionMutated:false
  }));
}finally{
  await db.end().catch(()=>undefined);
}
