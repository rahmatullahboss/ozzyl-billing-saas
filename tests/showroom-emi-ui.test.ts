import assert from 'node:assert/strict';
import test from 'node:test';
import {validateEmiTerms,validateCollectionMinor} from '../web/showroom-emi-api.js';

test('EMI UI accepts weekly/monthly date terms but never projects money',()=>{
  assert.equal(validateEmiTerms({frequency:'MONTHLY',installmentCount:6,firstDueOn:'2027-01-31'}),null);
  assert.equal(validateEmiTerms({frequency:'WEEKLY',installmentCount:1,firstDueOn:'2028-02-29'}),null);
  assert.equal(validateEmiTerms({frequency:'MONTHLY',installmentCount:60,firstDueOn:'2027-06-01'}),null);
});
test('EMI UI rejects zero, fractional, negative or over-limit counts',()=>{
  for(const count of [0,-1,1.5,61,Number.NaN]){
    assert.equal(validateEmiTerms({frequency:'WEEKLY',installmentCount:count,firstDueOn:'2027-01-01'}),'count');
  }
});
test('EMI UI rejects bad calendar dates without JS rollover',()=>{
  for(const date of ['2027-02-29','2027-04-31','2027-13-01','2027-1-1','today','2027-02-30']){
    assert.equal(validateEmiTerms({frequency:'MONTHLY',installmentCount:3,firstDueOn:date}),'date');
  }
});
test('EMI UI rejects unknown frequencies at runtime',()=>{
  assert.equal(validateEmiTerms({frequency:'DAILY' as 'WEEKLY',installmentCount:3,firstDueOn:'2027-02-01'}),'frequency');
});
test('EMI collection input accepts exact minor-unit boundary',()=>{
  assert.equal(validateCollectionMinor(1,1),true);
  assert.equal(validateCollectionMinor(10001,10001),true);
  assert.equal(validateCollectionMinor(1,10001),true);
});
test('EMI collection cannot accept overpayment or zero or negative',()=>{
  for(const amount of [0,-1,10002,Number.POSITIVE_INFINITY,Number.NaN,0.1]){
    assert.equal(validateCollectionMinor(amount,10001),false);
  }
});
test('EMI collection blocks unsafe/stale remaining value and float',()=>{
  for(const due of [-1,0,1.5,Number.MAX_SAFE_INTEGER+1,Number.NaN]){
    assert.equal(validateCollectionMinor(1,due),false);
  }
  assert.equal(validateCollectionMinor(Number.MAX_SAFE_INTEGER+1,Number.MAX_SAFE_INTEGER),false);
});
