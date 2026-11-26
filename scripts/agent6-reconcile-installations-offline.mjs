/**
 * Agent 6: fail-closed, OFFLINE installed-lineage reconciliation for A00 review.
 * No network, Docker, PostgreSQL, migrations, or production writes.
 * Prior 87 SQL identities are never mutated. Forward 102–236 are QA-only.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=resolve(fileURLToPath(new URL('..',import.meta.url)));
const MANIFEST=join(ROOT,'docs/coordination/tasks/AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json');
const HEX=/^[a-f0-9]{64}$/;
const NAME=/^([0-9]{3})_[a-z0-9_]+\.sql$/;
const hasOwn=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const issue=(code,details)=>({code,details});

export function inspectSnapshot(manifest,snapshot,now=Date.now()){
 const findings=[];
 const registered=manifest.registered||[];
 const byName=new Map(registered.map(x=>[x.filename,x.sha256]));
 const byNumber=new Map(registered.map(x=>[Number(x.filename.slice(0,3)),x.filename]));
 const proposalNames=new Set((manifest.forward||[]).map(x=>x.proposedFilename));
 const rows=Array.isArray(snapshot?.rows)?snapshot.rows:null;
 if(!rows){findings.push(issue('RAW_INSTALLED_LEDGER_MISSING','Aggregated counts are not sufficient checksum evidence'));return findings;}
 if(snapshot.schemaVersion!==1||snapshot.readOnlyTransaction!==true)
  findings.push(issue('READ_ONLY_PROVENANCE_MISSING','Require schemaVersion 1 and readOnlyTransaction=true'));
 const time=Date.parse(snapshot.observedAtUtc);
 if(!Number.isFinite(time)||time>now+60000||now-time>48*3600*1000)
  findings.push(issue('STALE_OR_INVALID_OBSERVATION','Take a fresh authorized read-only snapshot'));
 const observed=new Set();
 const numeric=new Map();
 for(let i=0;i<rows.length;i++){
  const r=rows[i];
  if(!r||typeof r.filename!=='string'||!NAME.test(r.filename)||
    typeof r.checksum!=='string'||!HEX.test(r.checksum)){
   findings.push(issue('INVALID_LEDGER_ROW','row '+i));continue;
  }
  if(observed.has(r.filename))findings.push(issue('DUPLICATE_LEDGER_FILENAME',r.filename));
  observed.add(r.filename);
  const n=Number(NAME.exec(r.filename)[1]);
  if(numeric.has(n)&&numeric.get(n)!==r.filename)
   findings.push(issue('INSTALLED_NUMERIC_COLLISION',numeric.get(n)+' vs '+r.filename));
  numeric.set(n,r.filename);
  if(byNumber.has(n)&&byNumber.get(n)!==r.filename)
   findings.push(issue('CANONICAL_NAMESPACE_COLLISION',r.filename+' conflicts with '+byNumber.get(n)));
  if(proposalNames.has(r.filename))
   findings.push(issue('UNADMITTED_FORWARD_PRESENT',r.filename));
  if(!byName.has(r.filename))
   findings.push(issue('UNKNOWN_INSTALLED_MIGRATION',r.filename));
  else if(byName.get(r.filename)!==r.checksum)
   findings.push(issue('HISTORICAL_CHECKSUM_DRIFT',r.filename));
 }
 if(rows.length===0)findings.push(issue('EMPTY_LEDGER_NEEDS_SCHEMA_MARKERS','Do not infer an empty production database'));
 const present=registered.map(r=>observed.has(r.filename));
 let missingEarlier=false;
 let gap=false;
 for(const installed of present){
  if(!installed)missingEarlier=true;
  if(installed&&missingEarlier)gap=true;
 }
 // Mirrors the ONLY known authenticated 080 early-adoption exception in
 // src/migration-manifest.ts; unknown/noncanonical histories still HOLD.
 const early080=rows.length===62 &&
  registered[60]?.filename==='065_g11_coupon_financial_ledger.sql' &&
  registered[61]?.filename==='066_storefront_requests.sql' &&
  registered[62]?.filename==='067_warranty_management.sql' &&
  registered[63]?.filename==='068_g07_cycle_count.sql' &&
  registered[64]?.filename==='069_g08_product_variants.sql' &&
  registered[65]?.filename==='080_product_manufacturer_barcode_aliases.sql' &&
  present.slice(0,61).every(Boolean)&&present.slice(61,65).every(x=>!x) &&
  present[65]&&present.slice(66).every(x=>!x) &&
  observed.size===62;
 if(gap&&!early080)findings.push(issue('UNRECONCILED_HISTORY_GAP','Requires installation-specific additive forward plan'));
 // Order by applied_at is NOT canonical order in existing 72-entry lineage;
 // compare the set only. Never reset historical timestamps.
 return findings;
}

export function reconcileInstallations(manifest,roster,load,now=Date.now()){
 const issues=[];
 const forwardCount=manifest.forward?.length??0;
 const allowedCount=forwardCount===134||forwardCount===135;
 if(manifest.schemaVersion!==1||manifest.registeredCount!==87||
   manifest.registered?.length!==87||!allowedCount||
   manifest.productionSqlAuthorized!==false||manifest.a00NumberReservationApproved!==false)
  issues.push(issue('FORWARD_PACKAGE_NOT_REVIEW_ONLY','Expected immutable 87 + proposed 134/135, not admitted'));
 if(forwardCount===135&&(manifest.forward.at(-1)?.proposedNumber!==236||
   manifest.forward.at(-1)?.sourceKind!=='AGENT3_REVIEW_REQUIRED_MANUAL_REFUND_SUCCESSOR'||
   manifest.addedSuccessor?.after!==235||
   manifest.addedSuccessor?.sourcePath!==manifest.forward.at(-1)?.sourcePath))
  issues.push(issue('FINANCE_SUCCESSOR_236_DEPENDENCY_INVALID','Final 236 must follow 235 exactly'));
 const numbers=new Set();
 for(const f of manifest.forward||[]){
  if(!Number.isInteger(f.proposedNumber)||f.proposedNumber<102||f.proposedNumber>101+forwardCount||
    numbers.has(f.proposedNumber)||!HEX.test(f.sha256)||!HEX.test(f.sourceSha256)||
    !NAME.test(f.proposedFilename)||f.admission!=='A00_REVIEW_REQUIRED_NOT_ADMITTED')
   issues.push(issue('FORWARD_IDENTITY_INVALID',String(f.proposedFilename)));
  numbers.add(f.proposedNumber);
 }
 if(numbers.size!==forwardCount)issues.push(issue('FORWARD_DEPENDENCY_ORDER_UNRESOLVED','Unique ordered steps required'));
 for(let i=0;i<(manifest.forward||[]).length;i++)
  if(manifest.forward[i].proposedNumber!==102+i||manifest.forward[i].forwardOrder!==i+1)
   issues.push(issue('FORWARD_SEQUENCE_GAP','Forward index '+i));
 if(roster?.schemaVersion!==1||!Array.isArray(roster.installations)||!roster.installations.length)
  issues.push(issue('INSTALLATION_ROSTER_MISSING','Provide every affected installation'));
 if(roster?.inventoryDeclaredComplete!==true)
  issues.push(issue('INSTALLATION_CENSUS_NOT_ATTESTED','Owner must account for all historic POSNEXT/Dealer/Electronics installations'));
 const ids=new Set();
 const results=[];
 for(const entry of roster?.installations||[]){
  if(typeof entry.id!=='string'||!/^[a-zA-Z0-9_-]{3,80}$/.test(entry.id)||
     ids.has(entry.id)||typeof entry.evidenceFile!=='string'||!entry.evidenceFile)
  {issues.push(issue('INVALID_OR_DUPLICATE_INSTALLATION','Invalid roster entry'));continue;}
  ids.add(entry.id);
  let findings=[];
  try{
   const snapshot=load(entry.evidenceFile);
   if(snapshot.installationId!==entry.id)
    findings.push(issue('INSTALLATION_ID_MISMATCH',entry.id));
   findings.push(...inspectSnapshot(manifest,snapshot,now));
  }catch(error){findings.push(issue('READ_ONLY_SNAPSHOT_UNAVAILABLE',entry.id+': '+String(error.message)));}
  results.push({installationId:entry.id,verified:findings.length===0,findings});
 }
 const technicalReconciliationPassed=issues.length===0&&results.length>0&&results.every(r=>r.verified);
 return {schemaVersion:1,registeredExpected:87,proposedForward:forwardCount,proposedTotal:87+forwardCount,
  technicalReconciliationPassed,issues,installations:results,
  admission:'A00_REVIEW_HOLD_NO_PRODUCTION_SQL',
  productionSqlAuthorized:false};
}

function loadFromRoster(rosterPath,filename){
 if(isAbsolute(filename))throw Error('Absolute evidence path is not allowed');
 const parent=dirname(rosterPath),full=resolve(parent,filename),rel=relative(parent,full);
 if(rel.startsWith('..')||isAbsolute(rel))throw Error('Evidence must stay inside roster folder');
 return JSON.parse(readFileSync(full,'utf8'));
}

function main(){
 assert.equal(process.argv.length,3,'Usage: node scripts/agent6-reconcile-installations-offline.mjs /path/roster.json');
 const rosterPath=resolve(process.argv[2]);
 const manifest=JSON.parse(readFileSync(MANIFEST,'utf8'));
 const roster=JSON.parse(readFileSync(rosterPath,'utf8'));
 const report=reconcileInstallations(manifest,roster,f=>loadFromRoster(rosterPath,f));
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
 if(!report.technicalReconciliationPassed)process.exitCode=2;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
