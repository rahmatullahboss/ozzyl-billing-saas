import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  warrantyPolicyInput,warrantyClaimInput,warrantyStatusInput,
  warrantySearchInput,mayTransitionWarrantyClaim
} from '../src/warranty-contract.js';

test('warranty policy is optional and duration is strictly bounded',()=>{
  assert.deepEqual(warrantyPolicyInput.parse({durationMonths:0,provider:'SHOP',terms:''}),{
    durationMonths:0,provider:'SHOP',terms:''
  });
  assert.equal(warrantyPolicyInput.parse({durationMonths:120,provider:'BRAND',terms:'Invoice required'}).durationMonths,120);
  for(const months of [-1,121,1.5,Number.POSITIVE_INFINITY]){
    assert.equal(warrantyPolicyInput.safeParse({durationMonths:months,provider:'SHOP',terms:''}).success,false);
  }
  assert.equal(warrantyPolicyInput.safeParse({durationMonths:12,provider:'OTHER',terms:''}).success,false);
  assert.equal(warrantyPolicyInput.safeParse({durationMonths:12,provider:'SHOP',terms:'',shopId:'forged'}).success,false);
});

test('claim validation rejects missing evidence and malicious payload',()=>{
  const valid=warrantyClaimInput.safeParse({
    coverageId:'123e4567-e89b-42d3-a456-426614174000',
    serialNumber:null,complaint:'Charging port failed'
  });
  assert.equal(valid.success,true);
  assert.equal(warrantyClaimInput.safeParse({
    coverageId:'not-uuid',serialNumber:null,complaint:'broken'
  }).success,false);
  assert.equal(warrantyClaimInput.safeParse({
    coverageId:'123e4567-e89b-42d3-a456-426614174000',complaint:'ok'
  }).success,false);
  assert.equal(warrantySearchInput.safeParse({search:'a'.repeat(101)}).success,false);
});

test('status transitions follow service lifecycle and terminal states cannot reopen',()=>{
  assert.equal(mayTransitionWarrantyClaim('OPEN','IN_REPAIR'),true);
  assert.equal(mayTransitionWarrantyClaim('OPEN','REPLACEMENT_APPROVED'),true);
  assert.equal(mayTransitionWarrantyClaim('IN_REPAIR','RESOLVED'),true);
  assert.equal(mayTransitionWarrantyClaim('REPLACEMENT_APPROVED','RESOLVED'),true);
  assert.equal(mayTransitionWarrantyClaim('RESOLVED','OPEN'),false);
  assert.equal(mayTransitionWarrantyClaim('REJECTED','IN_REPAIR'),false);
  assert.equal(mayTransitionWarrantyClaim('OPEN','OPEN'),false);
  assert.equal(mayTransitionWarrantyClaim('OPEN','RESOLVED'),false);
  assert.equal(warrantyStatusInput.safeParse({status:'REPAID',note:'ok'}).success,false);
  assert.equal(warrantyStatusInput.safeParse({status:'RESOLVED',note:'ok'}).success,false);
});

test('warranty migration holds immutable invoice snapshot, RLS, no cash or stock writes',()=>{
  const sql=readFileSync(new URL('../sql/067_warranty_management.sql',import.meta.url),'utf8');
  for(const table of ['warranty_product_policies','warranty_coverages','warranty_claims','warranty_claim_events']){
    assert.match(sql,new RegExp(table));
  }
  assert.match(sql,/FORCE ROW LEVEL SECURITY/);
  assert.match(sql,/SECURITY DEFINER SET search_path=public,pg_temp/);
  assert.match(sql,/AFTER INSERT ON invoice_lines/);
  assert.match(sql,/AFTER INSERT ON invoice_handover_lines/);
  assert.match(sql,/REVOKE ALL ON TABLE/);
  assert.match(sql,/GRANT SELECT ON warranty_coverages TO ozzyl_app/);
  assert.match(sql,/CREATE TRIGGER warranty_claim_transition_check/);
  assert.match(sql,/CREATE CONSTRAINT TRIGGER warranty_claim_has_event/);
  assert.match(sql,/DEFERRABLE INITIALLY DEFERRED/);
  assert.match(sql,/WARRANTY_CLAIM_INVALID_TRANSITION/);
  assert.match(sql,/WARRANTY_CLAIM_EVENT_REQUIRED/);
  assert.doesNotMatch(sql,/\b(?:UPDATE|DELETE)\s+(?:invoice_payments|stock_movements|refund_records)\b/i);
});
