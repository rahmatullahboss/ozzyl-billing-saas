import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acquisitionRational} from '../src/retail/pharmacy-sale-cost-proof.js';
const lot=(batchId:string,pieces:string,originalBase:string,originalCostMinor:string)=>({batchId,batchNumber:batchId,manufacturer:null,receiptLineId:batchId,pieces,originalBase,originalCostMinor,valid:true});
test('original batch acquisition is exact rational, rounds only once for comparison',()=>{
 assert.deepEqual(acquisitionRational([lot('a','1','3','100'),lot('b','1','7','100')],2n),
 {numeratorMinor:'1000',denominator:'21',roundedComparisonMinor:'48'});
 assert.deepEqual(acquisitionRational([lot('a','2','3','100'),lot('b','1','3','100')],3n),
 {numeratorMinor:'100',denominator:'1',roundedComparisonMinor:'100'});
});
test('unverified or duplicated lot, incomplete movement or invalid quantity never returns a cost',()=>{
 const a=lot('a','1','3','100');
 assert.equal(acquisitionRational([a,a],2n),null);
 assert.equal(acquisitionRational([a],2n),null);
 assert.equal(acquisitionRational([{...a,valid:false}],1n),null);
 assert.equal(acquisitionRational([{...a,pieces:'4'}],4n),null);
 assert.equal(acquisitionRational([{...a,originalBase:'0'}],1n),null);
});
