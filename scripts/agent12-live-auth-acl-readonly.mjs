/** Issue #23 read-only canonical production ACL audit. Never selects any identity rows.
 * Requires explicit opt-in and verifies the exact Compose project/container.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.AGENT12_LIVE_ACL_READONLY,'YES');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
const name='ozzyl-billing-postgres-1';
function docker(args){
  const r=spawnSync('docker',args,{cwd:process.cwd(),encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
  assert.equal(r.status,0,'canonical PostgreSQL metadata unavailable');
  return r.stdout.trim();
}
assert.equal(docker(['inspect','-f','{{ index .Config.Labels "com.docker.compose.project" }}',name]),'ozzyl-billing');
const sql=`BEGIN READ ONLY;
SELECT json_build_object(
  'ledger',(SELECT count(*)::int FROM public.schema_migrations),
  'sessionSelect',has_table_privilege('ozzyl_app','public.sessions','SELECT'),
  'sessionInsert',has_table_privilege('ozzyl_app','public.sessions','INSERT'),
  'sessionColumnInsert',has_any_column_privilege('ozzyl_app','public.sessions','INSERT'),
  'sessionUpdate',has_table_privilege('ozzyl_app','public.sessions','UPDATE'),
  'sessionColumnUpdate',has_any_column_privilege('ozzyl_app','public.sessions','UPDATE'),
  'sessionDelete',has_table_privilege('ozzyl_app','public.sessions','DELETE'),
  'sessionTruncate',has_table_privilege('ozzyl_app','public.sessions','TRUNCATE'),
  'userInsert',has_any_column_privilege('ozzyl_app','public.users','INSERT'),
  'userPasswordUpdate',has_column_privilege('ozzyl_app','public.users','password_hash','UPDATE'),
  'emailVerifyUpdate',has_column_privilege('ozzyl_app','public.users','email_verified_at','UPDATE'),
  'membershipInsert',has_any_column_privilege('ozzyl_app','public.memberships','INSERT'),
  'membershipRoleUpdate',has_column_privilege('ozzyl_app','public.memberships','role','UPDATE'),
  'membershipActiveUpdate',has_column_privilege('ozzyl_app','public.memberships','active','UPDATE'),
  'identityTokenInsert',has_any_column_privilege('ozzyl_app','public.identity_tokens','INSERT'),
  'googleIdentityInsert',has_any_column_privilege('ozzyl_app','public.google_identities','INSERT'),
  'controlCanDeleteSession',has_table_privilege('ozzyl_auth_control_writer','public.sessions','DELETE'),
  'sessionWriterCanInsert',has_any_column_privilege('ozzyl_auth_session_writer','public.sessions','INSERT'),
  'sessionWriterCanRead',has_table_privilege('ozzyl_auth_session_writer','public.sessions','SELECT'),
  'genericInAuthControl',pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER'),
  'genericInSessionWriter',pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER'),
  'genericInConsentWriter',pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER'),
  'genericInDealerPlatform',pg_has_role('ozzyl_app','ozzyl_dealer_platform','MEMBER'),
  'genericSuperuser',(SELECT rolsuper FROM pg_roles WHERE rolname='ozzyl_app'),
  'genericBypassRls',(SELECT rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'),
  'dealerPrivateExecute',has_function_privilege('ozzyl_app','public.dealer_lock_verified_user(uuid)','EXECUTE'),
  'consentPrivateExecute',has_function_privilege('ozzyl_app','public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE'),
  'publicDealerExecute',has_function_privilege('public','public.dealer_lock_verified_user(uuid)','EXECUTE'),
  'publicConsentExecute',has_function_privilege('public','public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE')
)::text;
ROLLBACK;`;
const result=docker(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
  '-X','-A','-t','-q','-v','ON_ERROR_STOP=1','-c',sql]);
const raw=result.split(/\r?\n/).find(line=>line.startsWith('{'));
assert.ok(raw);
const facts=JSON.parse(raw);
console.log(JSON.stringify({status:'AGENT12_LIVE_AUTH_METADATA_READONLY',
  ...facts,productionDatabaseMutated:false,identityRowsRead:0,
  sessionRowsRead:0,customerRowsRead:0,secretValuesRead:0,releaseApproved:false}));
