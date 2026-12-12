import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crmLeadActivityCreateSchema} from '../src/crm/lead-activity-schema.ts';

test('crm lead activity schema accepts valid input', ()=>{
  const v=crmLeadActivityCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',leadId:'22222222-2222-4222-8222-222222222222',activityType:'CALL',body:'Called customer'});
  assert.equal(v.activityType,'CALL');
});
test('crm lead activity schema rejects bad type/body', ()=>{
  assert.throws(()=>crmLeadActivityCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',leadId:'22222222-2222-4222-8222-222222222222',activityType:'SMS',body:'x'}));
  assert.throws(()=>crmLeadActivityCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',leadId:'22222222-2222-4222-8222-222222222222',activityType:'NOTE',body:''}));
});
