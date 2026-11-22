import test from 'node:test';
import assert from 'node:assert/strict';
import {originalBatchPrintLines,type OriginalInvoiceBatch} from '../shared/pharmacy-invoice-print.js';
const a:OriginalInvoiceBatch={batchNumber:'B1',expiresOn:'2027-01-01',manufacturer:'M1',soldBase:'3',handoverId:'h1'};
const b:OriginalInvoiceBatch={batchNumber:'B2',expiresOn:'2027-02-01',manufacturer:null,soldBase:'2',handoverId:'h2'};
test('original batch lines expose exact sold pieces in BN/EN and no internal cost',()=>{
 assert.deepEqual(originalBatchPrintLines([a,b],'en'),['Original batch: B1 · Expiry: 2027-01-01 · 3 pcs','Manufacturer: M1','Original batch: B2 · Expiry: 2027-02-01 · 2 pcs']);
 assert.deepEqual(originalBatchPrintLines([a],'bn'),['মূল ব্যাচ: B1 · মেয়াদ: 2027-01-01 · 3 পিস','প্রস্তুতকারক: M1']);
});
test('handover prints only original batch for that physical event',()=>{
 assert.deepEqual(originalBatchPrintLines([a,b],'en','h2'),['Original batch: B2 · Expiry: 2027-02-01 · 2 pcs']);
 assert.deepEqual(originalBatchPrintLines([a,b],'en','missing'),[]);
});
test('ordinary and absent historical evidence does not invent batch identity',()=>{
 assert.deepEqual(originalBatchPrintLines(undefined,'en'),[]);
 assert.deepEqual(originalBatchPrintLines([{...a,soldBase:'0'},{...a,expiresOn:''}],'en'),[]);
});
