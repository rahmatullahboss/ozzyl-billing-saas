/** Source-only tests. No database or installed production access. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectSnapshot,reconcileInstallations} from '../scripts/agent6-reconcile-installations-offline.mjs';

const sha='a'.repeat(64);
const makeManifest=()=>({
 schemaVersion:1,registeredCount:87,productionSqlAuthorized:false,a00NumberReservationApproved:false,
 registered:Array.from({length:87},(_,i)=>({filename:String(i+1).padStart(3,'0')+'_canonical.sql',sha256:sha})),
 forward:Array.from({length:134},(_,i)=>({proposedNumber:102+i,forwardOrder:i+1,
  proposedFilename:String(102+i)+'_agent6_forward_test.sql',sha256:sha,sourceSha256:sha,
  admission:'A00_REVIEW_REQUIRED_NOT_ADMITTED'}))
});
const makeRows=(m,n)=>m.registered.slice(0,n).map(x=>({filename:x.filename,checksum:x.sha256,baselined:false}));
const now=Date.parse('2026-11-26T09:00:00Z');
const snapshot=rows=>({schemaVersion:1,installationId:'canonical_1',readOnlyTransaction:true,
 observedAtUtc:'2026-11-26T08:00:00Z',rows});

test('valid canonical prefix passes technical check but admission remains A00 HOLD',()=>{
 const m=makeManifest(),rows=makeRows(m,72);
 const e=snapshot([...rows].reverse()); // observed applied_at order need not be manifest order
 const issues=inspectSnapshot(m,e,now);
 assert.deepEqual(issues,[]);
 const outcome=reconcileInstallations(m,{schemaVersion:1,inventoryDeclaredComplete:true,
  installations:[{id:'canonical_1',evidenceFile:'canonical.json'}]},()=>e,now);
 assert.equal(outcome.technicalReconciliationPassed,true);
 assert.equal(outcome.productionSqlAuthorized,false);
 assert.match(outcome.admission,/HOLD/);
});
test('historical checksum drift, numeric collision and unexpected migration reject',()=>{
 const m=makeManifest(),rows=makeRows(m,3);
 rows[0].checksum='b'.repeat(64);
 rows.push({filename:'002_alternate.sql',checksum:sha});
 rows.push({filename:'202_agent6_forward_test.sql',checksum:sha});
 const codes=inspectSnapshot(m,snapshot(rows),now).map(x=>x.code);
 assert.ok(codes.includes('HISTORICAL_CHECKSUM_DRIFT'));
 assert.ok(codes.includes('CANONICAL_NAMESPACE_COLLISION'));
 assert.ok(codes.includes('UNKNOWN_INSTALLED_MIGRATION'));
 assert.ok(codes.includes('UNADMITTED_FORWARD_PRESENT'));
});
test('no snapshot, stale snapshot and incomplete roster fail closed',()=>{
 const m=makeManifest();
 assert.equal(inspectSnapshot(m,{rows:null},now)[0].code,'RAW_INSTALLED_LEDGER_MISSING');
 const stale=snapshot(makeRows(m,72));stale.observedAtUtc='2026-11-01T00:00:00Z';
 assert.ok(inspectSnapshot(m,stale,now).some(x=>x.code==='STALE_OR_INVALID_OBSERVATION'));
 const outcome=reconcileInstallations(m,{schemaVersion:1,inventoryDeclaredComplete:false,installations:[]},()=>null,now);
 assert.equal(outcome.technicalReconciliationPassed,false);
 assert.ok(outcome.issues.some(x=>x.code==='INSTALLATION_CENSUS_NOT_ATTESTED'));
});
test('historical holes, duplicates, missing installation and wrong identity reject',()=>{
 const m=makeManifest(),rows=makeRows(m,72);
 rows.splice(2,1);rows.push({...rows[0]});
 const codes=inspectSnapshot(m,snapshot(rows),now).map(x=>x.code);
 assert.ok(codes.includes('DUPLICATE_LEDGER_FILENAME'));
 assert.ok(codes.includes('UNRECONCILED_HISTORY_GAP'));
 const outcome=reconcileInstallations(m,{schemaVersion:1,inventoryDeclaredComplete:true,
  installations:[{id:'canonical_1',evidenceFile:'x.json'},{id:'other_install',evidenceFile:'missing.json'}]},
  f=>{if(f==='missing.json')throw Error('No owner export');return {...snapshot(makeRows(m,72)),installationId:'wrong'};},now);
 assert.equal(outcome.technicalReconciliationPassed,false);
 assert.ok(outcome.installations[0].findings.some(x=>x.code==='INSTALLATION_ID_MISMATCH'));
 assert.ok(outcome.installations[1].findings.some(x=>x.code==='READ_ONLY_SNAPSHOT_UNAVAILABLE'));
});
test('only the precise recorded 065/080 exception qualifies, not arbitrary gaps',()=>{
 const m=makeManifest();
 const special={60:'065_g11_coupon_financial_ledger.sql',61:'066_storefront_requests.sql',
  62:'067_warranty_management.sql',63:'068_g07_cycle_count.sql',64:'069_g08_product_variants.sql',
  65:'080_product_manufacturer_barcode_aliases.sql'};
 m.registered[79].filename='099_canonical.sql'; // synthetic fixture must not own another 080 namespace
 for(const [key,name] of Object.entries(special))m.registered[Number(key)].filename=name;
 const rows=[...makeRows(m,61),{filename:special[65],checksum:sha}];
 assert.deepEqual(inspectSnapshot(m,snapshot(rows),now),[]);
 rows[0].filename='002_wrong_lineage.sql';
 assert.ok(inspectSnapshot(m,snapshot(rows),now).some(x=>x.code==='UNKNOWN_INSTALLED_MIGRATION'));
});
test('forward order or duplicated numbers invalidate the packet',()=>{
 const m=makeManifest();m.forward[1].proposedNumber=102;
 const result=reconcileInstallations(m,{schemaVersion:1,inventoryDeclaredComplete:true,
  installations:[{id:'canonical_1',evidenceFile:'e.json'}]},()=>snapshot(makeRows(m,72)),now);
 assert.equal(result.technicalReconciliationPassed,false);
 assert.ok(result.issues.some(x=>x.code==='FORWARD_IDENTITY_INVALID'));
});
