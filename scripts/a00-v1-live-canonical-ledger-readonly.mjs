/**
 * Verify the ACTUAL canonical Billing container's raw migration identities
 * against the pinned historical catalog and previous read-only evidence.
 * Strictly local, read-only PostgreSQL transaction. Never runs migrations,
 * writes evidence, attests off-host installations or authorizes deployment.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectSnapshot} from './agent6-reconcile-installations-offline.mjs';
import {validate231Proposal} from './a00-v1-231-reconcile-installations-offline.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const evidenceRoot=join(root,'docs/coordination/tasks');
const manifestFile=join(evidenceRoot,'A00-G11-G16-231-REVIEW-MANIFEST-20261127.json');
const historicalFile=join(evidenceRoot,'AGENT6-RAW-CANONICAL-LEDGER-OWNER-REQUIRED.json');
const sql=String.raw`BEGIN TRANSACTION READ ONLY; SELECT current_database() || chr(9) || filename || chr(9) || checksum FROM schema_migrations ORDER BY filename; COMMIT;`;
const query='psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "'+sql+'"';
const sha256=text=>createHash('sha256').update(text).digest('hex');
const n=/^([0-9]{3})_[a-z0-9_]+\.sql$/;
const hex=/^[0-9a-f]{64}$/;

export function parseRawLiveRows(stdout){
 assert.equal(typeof stdout,'string','LIVE_LEDGER_OUTPUT_INVALID');
 const lines=stdout.trim().split(/\r?\n/).filter(Boolean);
 assert.ok(lines.length>0&&lines.length<1000,'LIVE_LEDGER_ROW_COUNT_INVALID');
 const names=new Set(),rows=[];
 for(const line of lines){
  const [db,filename,checksum,...unexpected]=line.split('\t');
  assert.equal(unexpected.length,0,'LIVE_LEDGER_ROW_FIELDS_INVALID');
  assert.equal(db,'ozzyl_billing','LIVE_LEDGER_DATABASE_IDENTITY_INVALID');
  assert.ok(n.test(filename??''),'LIVE_LEDGER_FILENAME_INVALID');
  assert.ok(hex.test(checksum??''),'LIVE_LEDGER_SHA256_INVALID');
  assert.ok(!names.has(filename),'LIVE_LEDGER_DUPLICATE_FILENAME');
  names.add(filename);
  rows.push({filename,checksum});
 }
 return rows.sort((a,b)=>a.filename.localeCompare(b.filename));
}

export function reconcileLiveRaw(rows,original,manifest,now=Date.now(),readSource){
 const sourceIssues=validate231Proposal(manifest,readSource);
 const snapshot={schemaVersion:1,installationId:'canonical_billing_compose',
  readOnlyTransaction:true,observedAtUtc:new Date(now).toISOString(),
  rows:rows.map(r=>({...r}))};
 const lineageIssues=inspectSnapshot(manifest,snapshot,now);
 const historical=(original?.rows??[]).slice().sort((a,b)=>a.filename.localeCompare(b.filename));
 const originalHash=sha256(historical.map(r=>r.filename+':'+r.checksum).join('\n'));
 const liveHash=sha256(rows.map(r=>r.filename+':'+r.checksum).join('\n'));
 const snapshotMatched=historical.length===rows.length&&historical.every((r,i)=>
  r.filename===rows[i].filename&&r.checksum===rows[i].checksum);
 const blockers=[...sourceIssues.map(x=>x.code),...lineageIssues.map(x=>x.code)];
 if(!snapshotMatched)blockers.push('CANONICAL_LIVE_VS_PINNED_RAW_HISTORY_DRIFT');
 // This command proves one local installation's lineage, never an estate-wide release GO.
 const releaseGateBlockers=[
  'INSTALLATION_CENSUS_NOT_ATTESTED',
  'NOT_ALL_INSTALLATIONS_INSPECTED',
  'PROPOSED_144_MIGRATIONS_NOT_ADMITTED',
  'INDEPENDENT_V1_FINAL_CERTIFICATION_MISSING',
  'ANDROID_MERCHANT_HARDWARE_ACCEPTANCE_MISSING',
  'PRODUCTION_DEPLOYMENT_AUTHORIZATION_MISSING'
 ];
 return {
  status:blockers.length?'HOLD':'LOCAL_CANONICAL_LINEAGE_MATCH',
  observedAtUtc:new Date(now).toISOString(),
  installationId:'canonical_billing_compose',
  canonicalDatabase:'ozzyl_billing',
  observedRawRows:rows.length,
  previousPinnedRows:historical.length,
  liveRawSha256:liveHash,
  previousPinnedRawSha256:originalHash,
  exactHistoricalSnapshotMatch:snapshotMatched,
  sourceProposalsIntact:sourceIssues.length===0,
  registeredHistoricalCount:manifest?.registered?.length??null,
  reviewOnlyProposals:manifest?.forward?.length??null,
  localCanonicalVerified:blockers.length===0,
  allInstallationsAttested:false,
  allInstallationsInspected:false,
  productionSqlAuthorized:false,
  ownerAndDeviceReleaseAccepted:false,
  productionDeploymentAuthorized:false,
  releaseReady:false,
  releaseGateBlockers,
  blockers
 };
}

function readSource(path){
 if(!/^sql\/[A-Za-z0-9_./-]+\.sql$/.test(path)||path.includes('..'))
  throw Error('SOURCE_PATH_OUTSIDE_PINNED_SQL');
 return readFileSync(join(root,path));
}

function main(){
 assert.equal(process.argv.length,2,'This command has no flags, targets or production mutations');
 const manifest=JSON.parse(readFileSync(manifestFile,'utf8'));
 const historical=JSON.parse(readFileSync(historicalFile,'utf8'));
 const r=spawnSync('docker',['exec','ozzyl-billing-postgres-1','sh','-lc',query],{
  encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024
 });
 if(r.error||r.status!==0)throw Error('CANONICAL_READ_ONLY_DOCKER_QUERY_UNAVAILABLE');
 const rows=parseRawLiveRows(r.stdout??'');
 const result=reconcileLiveRaw(rows,historical,manifest,Date.now(),readSource);
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
 if(!result.localCanonicalVerified)process.exitCode=2;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{main()}catch(e){console.error('A00_CANONICAL_LINEAGE_HOLD '+String(e.message??e));process.exitCode=2}
}
