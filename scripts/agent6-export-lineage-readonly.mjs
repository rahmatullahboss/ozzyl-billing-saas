/**
 * Authorized, read-only per-installation migration evidence capture.
 * Emits checksum/filename only; does not query customer, ledger or invoice data.
 * Does not edit a production DB, run migrations, or write on the host.
 *
 * AGENT6_READONLY_CAPTURE=YES node scripts/agent6-export-lineage-readonly.mjs \
 *   INSTALLATION_ID DOCKER_CONTAINER EXPECTED_COMPOSE_PROJECT
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.AGENT6_READONLY_CAPTURE,'YES','Owner opt-in required');
assert.equal(process.argv.length,5,
 'Usage: AGENT6_READONLY_CAPTURE=YES node scripts/agent6-export-lineage-readonly.mjs INSTALLATION_ID CONTAINER PROJECT');
const [id,container,project]=process.argv.slice(2);
for(const [name,value] of [['installationId',id],['container',container],['project',project]])
 assert.match(value,/^[A-Za-z0-9_-]{3,80}$/,'Invalid '+name);
const run=(args)=>{
 const result=spawnSync('docker',args,{encoding:'utf8',timeout:25000,maxBuffer:6*1024*1024});
 if(result.error||result.status!==0)throw Error('Read-only capture unavailable: '+args[0]);
 return result.stdout.trim();
};
assert.equal(run(['inspect','-f','{{index .Config.Labels "com.docker.compose.project"}}',container]),project,
 'Unexpected Docker installation project; refuse cross-installation capture');
assert.equal(run(['inspect','-f','{{.State.Status}}',container]),'running');
const sql="BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY; "+
 "SELECT coalesce(json_agg(json_build_object('filename',filename,'checksum',checksum,"+
 "'baselined',baselined) ORDER BY applied_at,filename),'[]'::json)::text "+
 "FROM public.schema_migrations; ROLLBACK;";
const output=run(['exec',container,'psql','-X','-v','ON_ERROR_STOP=1','-U','ozzyl_owner',
 '-d','ozzyl_billing','-tA','-c',sql]);
const raw=output.split(/\r?\n/).find(s=>s.startsWith('['));
assert.ok(raw,'Failed to capture raw migration rows');
const rows=JSON.parse(raw);
assert.ok(Array.isArray(rows));
console.log(JSON.stringify({schemaVersion:1,installationId:id,
 readOnlyTransaction:true,observedAtUtc:new Date().toISOString(),
 source:{transport:'LOCAL_DOCKER_READ_ONLY',container,composeProject:project},
 rows},null,2));
