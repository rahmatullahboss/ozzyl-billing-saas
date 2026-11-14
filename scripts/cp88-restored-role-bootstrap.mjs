/**
 * CP88 disposable database recovery-only cluster role bootstrap.
 * pg_dump excludes PostgreSQL cluster-global CREATE ROLE definitions, but
 * restored table ACLs and RLS policies refer to these NOLOGIN groups.
 * These fixed roles are derived from immutable 038, 057, 061, 062, 063, 065.
 * NO LOGIN credentials, role membership, SET ROLE privileges or production
 * changes may be created by this bootstrap.
 */
export const RESTORED_RESTRICTED_GROUPS=Object.freeze([
  Object.freeze({name:'ozzyl_cash_refund_executor',inherit:true}),
  Object.freeze({name:'ozzyl_dealer_platform',inherit:false}),
  Object.freeze({name:'ozzyl_auth_session_writer',inherit:false}),
  Object.freeze({name:'ozzyl_auth_control_writer',inherit:false}),
  Object.freeze({name:'ozzyl_consent_writer',inherit:false}),
  Object.freeze({name:'ozzyl_coupon_writer',inherit:false})
]);

export function restrictedRestoreRoleBootstrapSql(){
  // Names originate in this static sealed allowlist, never input/archive data.
  return RESTORED_RESTRICTED_GROUPS.map(({name,inherit})=>
    `CREATE ROLE ${name} NOLOGIN ${inherit?'INHERIT':'NOINHERIT'} `+
    'NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;'
  ).join('\n');
}

/** Actual PG18 metadata readback. Execute against DISPOSABLE restored DB. */
export async function verifyRestrictedRestoreRoleEvidence(client){
  const names=RESTORED_RESTRICTED_GROUPS.map(x=>x.name);
  const result=await client.query(`SELECT rolname,rolcanlogin,rolinherit,
     rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication
     FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname`,[names]);
  if(result.rows.length!==names.length)throw Error('RESTORE_GROUP_MISSING');
  for(const spec of RESTORED_RESTRICTED_GROUPS){
    const r=result.rows.find(x=>x.rolname===spec.name);
    if(!r||r.rolcanlogin||r.rolinherit!==spec.inherit||r.rolsuper||
      r.rolbypassrls||r.rolcreatedb||r.rolcreaterole||r.rolreplication)
      throw Error('RESTORE_GROUP_UNSAFE_ATTRIBUTES');
  }
  const membership=await client.query(`SELECT count(*)::int AS n FROM pg_auth_members
    WHERE roleid=ANY(SELECT oid FROM pg_roles WHERE rolname=ANY($1::text[]))
      OR member=ANY(SELECT oid FROM pg_roles WHERE rolname=ANY($1::text[]))`,[names]);
  if(membership.rows[0]?.n!==0)throw Error('RESTORE_GROUP_UNAPPROVED_MEMBERSHIP');
  return {verifiedRestrictedNoLoginGroups:names.length,
    restrictedLoginCredentialsRestored:false,restrictedGroupMemberships:0};
}
