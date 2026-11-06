import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reportMinor,addReportMinor} from '../src/report-money.js';

test('PostgreSQL aggregate money is exact or explicitly refused, never rounded',()=>{
  assert.equal(reportMinor('0'),0);
  assert.equal(reportMinor('9007199254740991'),Number.MAX_SAFE_INTEGER);
  assert.equal(reportMinor('-9007199254740991'),-Number.MAX_SAFE_INTEGER);
  assert.equal(reportMinor(100n),100);
  for(const value of ['9007199254740992','-9007199254740992','1.5','abc',null,undefined,Number.NaN]){
    assert.throws(()=>reportMinor(value),/REPORT_AMOUNT_/);
  }
  assert.equal(addReportMinor(100,25),125);
  assert.throws(()=>addReportMinor(Number.MAX_SAFE_INTEGER,1),/REPORT_AMOUNT_OVERFLOW/);
});
