import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateCashShiftReconciliation} from '../shared/cash-shift-reconciliation.js';
const base={openingFloatMinor:'10000',attributedCashCollectedMinor:'20000',
  attributedCashRefundsMinor:'1000',attributedCashPaidOutMinor:'2500',
  recordedDrawerCashInMinor:'500',countedCashMinor:'27000'};
test('expected cash reconciles only specifically attributed drawer events',()=>{
  assert.deepEqual(calculateCashShiftReconciliation(base),{
    expectedCashMinor:'27000',countedCashMinor:'27000',varianceMinor:'0',result:'BALANCED'
  });
});
test('short count uses signed variance without changing source amounts',()=>{
  const r=calculateCashShiftReconciliation({...base,countedCashMinor:'26950'});
  assert.equal(r.varianceMinor,'-50');assert.equal(r.result,'SHORT');
});
test('overage is separate from cash collection',()=>{
  const r=calculateCashShiftReconciliation({...base,countedCashMinor:'27050'});
  assert.equal(r.varianceMinor,'50');assert.equal(r.result,'OVER');
});
test('zero collection with nonzero float is valid',()=>{
  assert.equal(calculateCashShiftReconciliation({openingFloatMinor:'500',attributedCashCollectedMinor:'0',
    attributedCashRefundsMinor:'0',attributedCashPaidOutMinor:'0',
    recordedDrawerCashInMinor:'0',countedCashMinor:'500'}).result,'BALANCED');
});
test('a paid-out with insufficient drawer evidence is rejected',()=>{
  assert.throws(()=>calculateCashShiftReconciliation({...base,attributedCashPaidOutMinor:'50000'}),/negative expected cash/);
});
test('invalid decimals, signs, exponent and safe-money overflows rejected',()=>{
  for(const v of ['-1','1.5','1e3','01','9007199254740992','']) {
    assert.throws(()=>calculateCashShiftReconciliation({...base,openingFloatMinor:v}));
  }
});
test('the helper remains deterministic across repeated close calculations',()=>{
  assert.deepEqual(calculateCashShiftReconciliation(base),calculateCashShiftReconciliation({...base}));
});
