import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileHistoricalValuation as reconcile} from '../src/retail/cogs-historical-valuation.js';
const cutoff='2026-11-20T18:00:00Z';
test('authentic original PURCHASE adds asset without recognized COGS; malformed import classification is UNKNOWN',()=>{
 const purchase={id:'purchase',kind:'PURCHASE',
   occurred:'2026-11-19T00:00:00Z',recorded:'2026-11-19T00:00:01Z',
   reversedCost:null,reversedSaleValid:false,
  before:'0',after:'5',delta:'5',version:'2',
  evidenceBefore:'0',evidenceAfter:'5',evidenceDelta:'5',
  assetBefore:'0',assetAfter:'500',unknownBefore:'0',unknownAfter:'0',
  cost:null,purchaseReason:'NON_SALE_PURCHASE_ASSET',receiptCost:'500',
  sourceReceipt:'original-grn-line',sourceEvidence:[],sourceVerified:false};
 assert.equal(reconcile(null,[purchase],cutoff).exactAssetMinor,'500');
 for(const bad of [
  {...purchase,purchaseReason:'MISSING_RECEIPT_PROVENANCE'},
  {...purchase,purchaseReason:null},
  {...purchase,purchaseReason:null,cost:'500'},
  {...purchase,receiptCost:'499'}
 ]){
  const result=reconcile(null,[bad],cutoff);
  assert.equal(result.exactAssetMinor,null);
  assert.equal(result.status,'UNKNOWN');
 }
});
