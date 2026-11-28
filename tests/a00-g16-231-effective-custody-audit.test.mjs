import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const read=p=>readFileSync(join(root,p));
const audit=JSON.parse(read('docs/coordination/tasks/A00-G16-231-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json'));
const required=[
 'sql/candidates/a00_sealed_loose_return_compat_UNNUMBERED.sql',
 'sql/candidates/agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql',
 'sql/candidates/serial_p0_g16_exact_partial_return_UNNUMBERED.sql',
 'sql/candidates/serial_p0_g16_nonstock_disposition_UNNUMBERED.sql',
 'sql/candidates/serial_p0_joint_nonstock_disposition_UNNUMBERED.sql',
 'sql/candidates/serial_p0_joint_partial_nonstock_UNNUMBERED.sql',
 'sql/candidates/serial_p0_sealed_sale_custody_UNNUMBERED.sql'
];
const fun=new Map(audit.activeReplacementCatalog.functions.map(x=>[x.name,x]));
const triggers=new Map(audit.activeReplacementCatalog.triggers.map(x=>[x.name,x]));
test('original 7 alternatives have immutable actual source hashes and are not misrepresented as admitted',()=>{
 assert.equal(audit.schema,'FULL_NUMBERED_231_DISPOSABLE_PG18');
 assert.equal(audit.migrationLedger,231);
 assert.equal(audit.historicalOriginals,87);
 assert.equal(audit.productionSqlAuthorized,false);
 assert.equal(audit.status,'REVIEW_REQUIRED_NOT_ADMITTED');
 assert.deepEqual(audit.alternatives.map(x=>x.path),required);
 for(const item of audit.alternatives){
  assert.equal(createHash('sha256').update(read(item.path)).digest('hex'),item.sha256,item.path+' source changed');
  assert.equal(item.semanticEquivalenceCertified,false,'Structural audit is not semantic approval');
  assert.ok(item.absentIn231&&Array.isArray(item.absentIn231.functions));
  assert.ok(Array.isArray(item.absentIn231.triggers));
  assert.equal('absentIn230' in item,false,'231 audit must not carry obsolete 230 name');
 }
});
test('all seven overlapping unnumbered alternatives remain excluded from the exact 231 forward manifest',()=>{
 const manifest=JSON.parse(read('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'));
 assert.equal(manifest.decision,'ADMISSION_HOLD');
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,144);
 const sources=manifest.forward.map(item=>item.sourcePath);
 assert.equal(new Set(sources).size,144,'Unexpected repeated forward source');
 for(const item of audit.alternatives){
  assert.ok(!sources.includes(item.path),'Overlapping unnumbered sidecar accidentally admitted: '+item.path);
  assert.ok(item.overlappingNumberedWriterNames.length>0,'Candidate no longer reviewed as overlapping');
  assert.equal(item.semanticEquivalenceCertified,false,'Exclusion does not prove semantic equivalence');
 }
});

test('actual 231 PG18 installed protected and deferred replacement guards, not seven unordered overwrites',()=>{
 const expected=[
  'g16_restore_original_full_tracked_return',
  'g16_restore_original_sealed_full_return',
  'g16_restore_original_loose_full_return',
  'g16_serial_combined_partial_line_complete',
  'g16_partial_mixed_return_complete',
  'g16_serial_partial_return_evidence_guard',
  'g16_serial_nonstock_event_guard',
  'g16_serial_unit_custody_guard',
  'cogs_record_stock_movement'
 ];
 for(const name of expected)assert.equal(fun.get(name)?.present,true,'Missing installed '+name);
 for(const name of ['g16_serial_combined_partial_line_complete','g16_partial_mixed_return_complete']){
  const trig=triggers.get(name);
  assert.equal(trig?.present,true);
  assert.equal(trig.attachedTo,'invoice_order_partial_return_lines');
  assert.equal(trig.deferrable,true);
  assert.equal(trig.deferred,true);
 }
 assert.equal(triggers.get('serial_partial_return_evidence_guard')?.attachedTo,
  'electronics_serial_partial_return_units');
 assert.deepEqual(fun.get('g16_serial_combined_partial_line_complete').keyInvariantMarkers,
  {countBound:true,eventMatch:true,replaySameTx:true});
});
test('actual 231 migration runner fails on disabled serial constraint or wrong trigger routine',()=>{
 const qa=read('scripts/a00-v1-231-migration-security-qa.mjs').toString();
 assert.match(qa,/A00_231_G16_ORIGINAL_SERIAL_CONSTRAINTS_ENABLED_AND_ROUTINE_BOUND_PASS/);
 assert.match(qa,/tgenabled/);
 assert.match(qa,/tgfoid::regprocedure/);
 assert.match(qa,/Serial constraint disabled\/replica-only/);
 assert.match(qa,/Serial constraint wrong execution routine/);
 assert.match(qa,/A00_231_G16_GENERIC_APP_CANNOT_DISABLE_SERIAL_GUARDS_PASS/);
 assert.match(qa,/DISABLE TRIGGER/);
 assert.match(qa,/e.code==='42501'/);
 assert.match(qa,/g16_partial_mixed_return_complete/);
 assert.match(qa,/g16_serial_combined_partial_line_complete/);
});

test('legacy unnumbered helpers absent, canonical exact-count replacements present, equivalence still requires physical acceptance',()=>{
 const old=Object.fromEntries(audit.alternatives.map(x=>[x.path,x]));
 assert.deepEqual(old[required[0]].absentIn231.functions,['g16_restore_original_sealed_return_internal']);
 assert.deepEqual(old[required[2]].absentIn231.functions,[
  'g16_serial_partial_return_history_guard','g16_serial_partial_line_complete'
 ]);
 assert.deepEqual(old[required[5]].absentIn231.functions,['g16_joint_serial_partial_complete']);
 assert.equal(fun.get('g16_restore_original_full_tracked_return').keyInvariantMarkers.sealedDispatch,false);
 assert.equal(fun.get('g16_restore_original_full_tracked_return').keyInvariantMarkers.looseDispatch,false);
 assert.equal(old[required[1]].absentIn231.functions.length,0);
 assert.equal(old[required[3]].absentIn231.functions.length,0);
 assert.equal(old[required[4]].absentIn231.functions.length,0);
 assert.equal(old[required[6]].absentIn231.functions.length,0);
 const original='scripts/agent-a-sealed-sales-pg18-qa.ts';
 const source=read(original).toString();
 assert.ok(source.includes('AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_QA'));
 // Original legacy-only test intentionally expects a pre-new-COGS unknown-cost
 // source, not fully-numbered 231; never alter production valuation to fake it.
 const wrapper=read('scripts/a00-v1-231-g16-partial-returns-qa.mjs').toString();
 assert.doesNotMatch(wrapper,/AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_QA/);
});
