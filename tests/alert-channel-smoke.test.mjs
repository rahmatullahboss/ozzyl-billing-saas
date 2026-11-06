import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTestAlert} from '../scripts/alert-channel-smoke.mjs';
test('alert-channel probe is explicitly labeled test-only and never fakes an outage',()=>{
  const msg=createTestAlert({recipient:'  nope@example.com  '.trim(),from:'Billing <alerts@example.com>',day:'2026-11-07'});
  assert.deepEqual(msg.to,['nope@example.com']);
  assert.match(msg.subject,/Test Only/);
  assert.match(msg.text,/No backup or storage failure is being reported/);
  assert.match(msg.text,/No production data was changed/);
});
test('probe validates recipient sender and date before any provider request',()=>{
  for(const opts of [
    {recipient:'a@b,c@d',from:'source@example.com',day:'2026-11-07'},
    {recipient:'no-address',from:'source@example.com',day:'2026-11-07'},
    {recipient:'ok@example.com',from:'',day:'2026-11-07'},
    {recipient:'ok@example.com',from:'source@example.com',day:'not-date'}
  ])assert.throws(()=>createTestAlert(opts));
});
