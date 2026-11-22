import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const source=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const root='sql/candidates/';
const body=(file:string)=>source(root+file).split('CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()')[1].split('$$')[1];
test('joint pharmacy cost extension preserves exact 96-candidate baseline and three unadmitted successor hashes',()=>{
 const m=JSON.parse(source('docs/pharmacy/AGENT-E-JOINT-99-QA-MANIFEST-20261122.json'));
 const original=JSON.parse(source(m.baseManifest));
 assert.equal(m.status,'QA_ONLY_NOT_ADMITTED');assert.equal(m.baselineLedgerEntries,87);assert.equal(m.baseCandidates,96);
 // A00 owns its manifest and may append new rows later. Original 96 must stay exact.
 assert.ok(original.candidates.length>=96);
 for(const [i,c] of original.candidates.slice(0,96).entries()){assert.equal(c.order,i+1);assert.equal(c.admission,'NOT_ADMITTED');assert.equal(sha(source(c.path)),c.sha256);}
 for(const [i,c] of m.candidates.entries()){assert.equal(c.order,97+i);assert.equal(c.admission,'NOT_ADMITTED');assert.equal(sha(source(c.path)),c.sha256);}
 assert.equal(m.candidates.length,3);
});
test('joint COGS successor equals original pharmacy disposal plus the two exact A00 immediate salvage clauses',()=>{
 const disposal=body('agent_c_g16_pharmacy_located_disposal_wac_UNNUMBERED.sql');
 const salvage=body('agent_a_immediate_nonstock_salvage_UNNUMBERED.sql');
 const actual=body('agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql');
 const start1='          AND (NEW.order_return_id IS NOT NULL OR NEW.order_partial_return_id IS NOT NULL OR (';
 const end1='          ))';
 const start2="            AND m.product_id=NEW.product_id AND (m.kind='RETURN' OR (";
 const end2="q.sale_movement_id=m.reverses_id)))";
 function exact(start:string,end:string){const a=salvage.indexOf(start);assert.ok(a>=0);const z=salvage.indexOf(end,a);assert.ok(z>a);return salvage.slice(a,z+end.length);}
 const old1='          AND (NEW.order_return_id IS NOT NULL OR NEW.order_partial_return_id IS NOT NULL)';
 const old2="            AND m.product_id=NEW.product_id AND m.kind='RETURN'";
 assert.equal(disposal.split(old1).length,2);assert.equal(disposal.split(old2).length,2);
 assert.equal(actual,disposal.replace(old1,exact(start1,end1)).replace(old2,exact(start2,end2)));
 assert.ok(source(root+'agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql').includes(sha(disposal)));
});
