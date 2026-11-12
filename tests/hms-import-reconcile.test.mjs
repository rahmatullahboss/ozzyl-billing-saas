import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertHmsReferenceSnapshot} from '../src/pharmacy/hms-import-reconcile.mjs';

const source=['102','Brand A','Generic B','500 mg','Tablet','Maker C','10','12050'];
const stored=(overrides={})=>({
 source_key:'102',brand_name:'Brand A',generic_name:'Generic B',
 strength:'500 mg',dosage_form:'Tablet',manufacturer:'Maker C',
 pack_size:'10',mrp_minor:'12050',source_verified:false,...overrides
});
const expected=()=>new Map([['102',source]]);
test('same HMS reference can be safely re-imported without overwriting existing evidence',()=>{
 assert.equal(assertHmsReferenceSnapshot(expected(),[stored()]),1);
 assert.equal(assertHmsReferenceSnapshot(expected(),[stored({source_verified:true})]),1);
});
test('changed master identity, price, or strength cannot silently overwrite a previous row',()=>{
 for(const changes of [
  {brand_name:'Different Brand'},
  {strength:'250 mg'},
  {mrp_minor:'12051'},
  {pack_size:'20'},
  {generic_name:'Changed generic'}
 ])assert.throws(()=>assertHmsReferenceSnapshot(expected(),[stored(changes)]),
  /HMS_REFERENCE_DRIFT_REQUIRES_REVIEW/);
});
test('missing, duplicate, and unrequested keys are rejected without approving a partial import',()=>{
 assert.throws(()=>assertHmsReferenceSnapshot(expected(),[]),/IMPORTED_COUNT_MISMATCH/);
 assert.throws(()=>assertHmsReferenceSnapshot(expected(),[stored(),stored()]),
  /HMS_REFERENCE_DUPLICATE_OR_INVALID/);
 assert.throws(()=>assertHmsReferenceSnapshot(expected(),[stored({source_key:'999'})]),
  /IMPORTED_COUNT_MISMATCH/);
});
test('invalid upstream expected master fields cannot be treated as evidence',()=>{
 assert.throws(()=>assertHmsReferenceSnapshot(new Map([['102',['different']]]),[stored()]),
  /INVALID_APPROVED_REFERENCE/);
});
