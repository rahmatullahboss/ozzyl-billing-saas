/**
 * READ-ONLY live PostgreSQL role privilege facts only — NO row values.
 * This MUST NOT be used to modify, start, restart, migrate or back up live DB.
 * G11_LIVE_AUTH_ACL_READONLY=YES node scripts/g11-auth-role-live-readonly.mjs
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.G11_LIVE_AUTH_ACL_READONLY,'YES');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
const name='ozzyl-billing-postgres-1';
function run(args){
  const r=spawnSync('docker',args,{cwd:process.cwd(),
    encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
  assert.equal(r.status,0,'read-only Docker ACL audit unavailable');
  return r.stdout.trim();
}
const project=run(['inspect','-f',
  '{{ index .Config.Labels "com.docker.compose.project" }}',name]);
assert.equal(project,'ozzyl-billing','refuse non-canonical Docker database');
// One SELECT over privilege metadata. No SELECT * from users or sessions.
const query=`BEGIN READ ONLY;
SELECT json_build_object(
  'sessionsInsert',has_table_privilege('ozzyl_app','public.sessions','INSERT'),
  'sessionsRead',has_table_privilege('ozzyl_app','public.sessions','SELECT'),
  'sessionsDelete',has_table_privilege('ozzyl_app','public.sessions','DELETE'),
  'usersInsert',has_table_privilege('ozzyl_app','public.users','INSERT'),
  'membershipsInsert',has_table_privilege('ozzyl_app','public.memberships','INSERT'),
  'identityTokensInsert',has_table_privilege('ozzyl_app','public.identity_tokens','INSERT'),
  'appSuperuser',(SELECT rolsuper FROM pg_roles WHERE rolname='ozzyl_app'),
  'recordedMigrations',(SELECT count(*)::int FROM public.schema_migrations)
)::text;
ROLLBACK;`;
const out=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
  '-X','-A','-t','-q','-v','ON_ERROR_STOP=1','-c',query]);
const line=out.split(/\r?\n/).find(x=>x.startsWith('{'));
assert.ok(line,'no canonical metadata JSON receipt');
const data=JSON.parse(line);
for(const name of [
  'sessionsInsert','sessionsRead','sessionsDelete','usersInsert',
  'membershipsInsert','identityTokensInsert','appSuperuser'
])assert.equal(typeof data[name],'boolean');
assert.ok(Number.isInteger(data.recordedMigrations));
console.log(JSON.stringify({status:'G11_LIVE_AUTH_ROLE_PRIVILEGES_READ_ONLY',
  source:'validated ozzyl-billing Docker project; metadata-only read',
  ...data,sessionRowsRead:0,customerRowsRead:0,secretValuesRead:0,
  productionDatabaseMutated:false,productionGo:false}));
