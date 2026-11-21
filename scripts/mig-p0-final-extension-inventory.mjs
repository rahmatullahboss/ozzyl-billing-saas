/** New owner candidates after the canonical 36 checkpoint. Source-only QA inventory. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {canonicalExpanded} from './mig-p0-canonical-expanded-inventory.mjs';
import {pendingBytes} from './mig-p0-pending-agent-batches.mjs';
const refs={B:'eb289c3eb20bf8986205d0e5ead480c3b9794d84',C:'6867aa6f27f1d76755c3ab70fa2cc83cb82571b6',D:'050ddb724c66d1c7e55bb154ea6876564c3b9ab6',F:'d955f541c16b8394002a2f6d2e138e857b19e99b'};
export function finalExtensions(){
 const previous=canonicalExpanded();
 const make=(agent,filename,sha256,dependsOn)=>{
   const item={source:refs[agent],agent,filename,sha256,dependsOn,admitted:false};
   assert.doesNotMatch(pendingBytes(item).toString(),/^(BEGIN|COMMIT|ROLLBACK);$/m);
   return item;
 };
 const common=[
 make('C','g16_original_return_payment_allocation_UNNUMBERED.sql','fa78b8383efa22b811651b69870df9d46372052872e006df74c1b4eb099ea489',['g16_original_partial_tracked_return_UNNUMBERED.sql','g16_original_manual_cash_adjustment_UNNUMBERED.sql']),
 make('D','g16_original_pcs_disposal_UNNUMBERED.sql','d886d0fdf5e1ca5ada8e04711aafaca4b0c406884874ba92acb902ef050c3e49',['g16_pcs_quarantine_UNNUMBERED.sql','g16_original_multilocation_return_UNNUMBERED.sql'])
 ];
 const nonstock=make('B','serial_p0_g16_nonstock_disposition_UNNUMBERED.sql','8a8c9cbbc497f94f6bc40f9a2d969225487ef4b3fefa961c260ecdafff4300d7',['serial_p0_g16_warranty_repair_UNNUMBERED.sql','serial_p0_g16_exact_partial_return_UNNUMBERED.sql']);
 for(const prior of previous.bm)pendingBytes({...prior,source:refs.B});
 const variants={latestPack:[...previous.variants.pack,...common],latestRepair:[...previous.variants.repair,nonstock,...common]};
 for(const list of Object.values(variants)){
  const seen=new Set();
  for(const item of list){assert.ok(!seen.has(item.filename)&&!previous.excluded.includes(item.filename));for(const dep of item.dependsOn??[])assert.ok(seen.has(dep),item.filename+' dependency '+dep);seen.add(item.filename);}
 }
 const report='docs/coordination/tasks/AGENT-F-INDEPENDENT-36-CANDIDATE-20261121.md';
 const independent=execFileSync('git',['show',refs.F+':'+report]).toString();
 assert.ok(independent.includes(previous.source)&&independent.includes('107')&&independent.includes('release HOLD'));
 const financeReport='docs/coordination/tasks/FIN-P0-G16-AGENT-C-ALLOCATION-VALUATION-G10-20261121.md';
 const finance=execFileSync('git',['show',refs.C+':'+financeReport]).toString();
 assert.ok(finance.includes(previous.g10[1].atomicDerivative.sha256)&&finance.includes('Not admitted')&&finance.includes('G16 ACTIVE'));
 return {financeReview:{source:refs.C,report:financeReport,legacyExchangeAndAtomicDerivative:'PASS reported by Finance',activeG16Exchange:'HOLD',admissionApproved:false},decision:'HOLD',source:previous.source,refs,independent:{source:refs.F,report,scope:'canonical 36 only; 107 scoped groups and original security reproductions PASS; strict catalog gate still HOLD'},common,nonstock,variants,overlap:previous.overlappingFunctionReplacements,
  note:'A/B partial return variants incompatible without owner reconciliation. G10 derivative QA only; no final production migration numbers.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(finalExtensions(),null,2));
