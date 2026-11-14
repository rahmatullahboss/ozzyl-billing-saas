import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedCourierCodMinor} from '../src/storefront-courier.js';

test('courier COD only accepts exactly matched, unpaid integer minor units',()=>{
  assert.equal(verifiedCourierCodMinor('0','12550','12550'),12550);
  assert.equal(verifiedCourierCodMinor(0,12550,12550),12550);
  assert.equal(verifiedCourierCodMinor('0','0','0'),0);
  assert.equal(verifiedCourierCodMinor('100','12550','12550'),null);
  assert.equal(verifiedCourierCodMinor('0','12551','12550'),null);
  assert.equal(verifiedCourierCodMinor('0','12550','12551'),null);
  assert.equal(verifiedCourierCodMinor('0','-1','-1'),null);
  assert.equal(verifiedCourierCodMinor('0','1000000000001','1000000000001'),null);
});

test('unsafe input types and huge bigint values cannot be rounded to a courier booking',()=>{
  assert.equal(verifiedCourierCodMinor(0,Number.MAX_SAFE_INTEGER+10,Number.MAX_SAFE_INTEGER+10),null);
  assert.equal(verifiedCourierCodMinor('0','9007199254740993','9007199254740993'),null);
  assert.equal(verifiedCourierCodMinor('0','12.50','12.50'),null);
  assert.equal(verifiedCourierCodMinor('0',null,'0'),null);
  assert.equal(verifiedCourierCodMinor('0','abc','abc'),null);
  assert.equal(verifiedCourierCodMinor('0','1000000000000','1000000000000'),1000000000000);
});
