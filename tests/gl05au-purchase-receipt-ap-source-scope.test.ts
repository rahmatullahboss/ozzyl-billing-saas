import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPurchaseReceiptApSourceScope as project}
 from '../src/retail/gl-purchase-receipt-ap-source-scope.js';
const linked={
 reviewStatus:'INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED',
 receiptCount:'1',linkedReceiptCount:'1',matchedPayableCount:'1',
 missingPayableCount:'0',sourceConflictCount:'0',settlementOrReturnCount:'0',
 scanOverflow:false,purchaseInventoryJournalsCovered:false,
 supplierApJournalsCovered:false,inventoryAssetReconciled:false,
 canPostJournal:false
};
test('GL05AU internally linked GRN and AP never means a posted GL journal',()=>{
 const v=project(linked);
 assert.equal(v.linkedReceiptCount,'1');
 assert.equal(v.matchedPayableCount,'1');
 assert.equal(v.purchaseInventoryJournalsCovered,false);
 assert.equal(v.supplierApJournalsCovered,false);
 assert.equal(v.inventoryAssetReconciled,false);
 assert.equal(v.canPostJournal,false);
});
test('GL05AU absent payable, mismatched cost, settlement each retain distinct source state',()=>{
 const missing=project({...linked,reviewStatus:'PURCHASE_RECEIPT_WITHOUT_RECORDED_AP',
  matchedPayableCount:'0',missingPayableCount:'1'});
 assert.equal(missing.missingPayableCount,'1');
 const mismatch=project({...linked,reviewStatus:'PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT',
  linkedReceiptCount:'0',sourceConflictCount:'1'});
 assert.equal(mismatch.sourceConflictCount,'1');
 const settlement=project({...linked,reviewStatus:'PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED',
  settlementOrReturnCount:'1'});
 assert.equal(settlement.supplierApJournalsCovered,false);
});
test('GL05AU zero recorded sources and overflow never imply full purchase ledger coverage',()=>{
 const none=project({...linked,reviewStatus:'NO_RECORDED_PURCHASE_RECEIPTS',
  receiptCount:'0',linkedReceiptCount:'0',matchedPayableCount:'0'});
 assert.equal(none.purchaseInventoryJournalsCovered,false);
 const overflow=project({...linked,reviewStatus:'PURCHASE_SOURCE_SCAN_OVERFLOW',
  receiptCount:null,linkedReceiptCount:null,matchedPayableCount:null,
  missingPayableCount:null,sourceConflictCount:null,
  settlementOrReturnCount:null,scanOverflow:true});
 assert.equal(overflow.receiptCount,null);
});
test('GL05AU rejects unsupported source status and fabricated GL AP authorization',()=>{
 const cases=[
  {...linked,purchaseInventoryJournalsCovered:true},
  {...linked,supplierApJournalsCovered:true},
  {...linked,inventoryAssetReconciled:true},
  {...linked,canPostJournal:true},
  {...linked,reviewStatus:'constructor'},
  {...linked,reviewStatus:'CANDIDATE_NOT_INSTALLED'},
  {...linked,reviewStatus:'NO_RECORDED_PURCHASE_RECEIPTS'},
  {...linked,reviewStatus:'PURCHASE_RECEIPT_WITHOUT_RECORDED_AP'},
  {...linked,reviewStatus:'PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED'},
  {...linked,reviewStatus:'PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT'},
  {...linked,linkedReceiptCount:'0'},
  {...linked,matchedPayableCount:'0'},
  {...linked,missingPayableCount:'1'},
  {...linked,settlementOrReturnCount:'1'},
  {...linked,sourceConflictCount:'1'},
  {...linked,receiptCount:'101'},
  {...linked,receiptCount:'01'},
  {...linked,scanOverflow:true},
  {...linked,receiptCount:null},
  {...linked,reviewStatus:'PURCHASE_SOURCE_SCAN_OVERFLOW',scanOverflow:true}
 ];
 for(const v of cases)assert.throws(()=>project(v),/GL05AU_/);
});
