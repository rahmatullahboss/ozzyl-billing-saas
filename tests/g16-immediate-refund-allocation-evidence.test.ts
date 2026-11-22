import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {verifyImmediateRefundAllocations as verify} from '../web/retail/immediate-refund-allocation-evidence.js';
const a={paymentId:randomUUID(),amountMinor:60},b={paymentId:randomUUID(),amountMinor:40};
const expected=[a,b];
test('original split refund checks exact payment IDs and amounts independent of ordering',()=>{
 assert.equal(verify([b,a],expected,100),true);
 for(const bad of [null,[],[a],[a,a],[{...a,amountMinor:40},{...b,amountMinor:60}],[a,{...b,paymentId:randomUUID()}],[a,{...b,amountMinor:40.1}],[a,{...b,amountMinor:'40'}]])assert.equal(verify(bad,expected,100),false);
 assert.equal(verify(expected,expected,99),false);
 assert.equal(verify(expected,[a,a],100),false);
 assert.equal(verify([{paymentId:'invalid',amountMinor:100}],[{paymentId:'invalid',amountMinor:100}],100),false);
 assert.equal(verify(expected,expected,Number.MAX_SAFE_INTEGER+1),false);
});
