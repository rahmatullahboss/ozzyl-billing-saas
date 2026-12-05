import test from 'node:test';
import assert from 'node:assert/strict';
import {projectInventoryAssetParity,type InventoryBookRow} from '../src/retail/gl-inventory-asset-parity.js';
const source={
 through:'2026-12-04',cutoff:'2026-12-04T18:00:00.000000Z',
 completeDay:true,state:'COMPLETE_SCAN',scannedProducts:2,
 totalProducts:'2',knownProducts:2,unknownProducts:0,exactAssetMinor:'500'
};
const book:InventoryBookRow={
 accountId:'11111111-1111-4111-8111-111111111111',
 accountRevision:'2',mappingRevision:'3',
 accountValid:true,hasMapping:true,journalCount:'2',
 auditedJournalCount:'2',debitMinor:'650',creditMinor:'150',
 bookedAssetMinor:'500',otherCogsAssetAccounts:'0',scanOverflow:false
};
test('GL05P exact monetary equality is explicitly UNCERTIFIED',()=>{
 const r=projectInventoryAssetParity(source,book);
 assert.equal(r.status,'NUMERIC_PARITY_ONLY_UNCERTIFIED');
 assert.equal(r.verifiedOnlySourceAssetMinor,'500');
 assert.equal(r.bookedInventoryAssetMinor,'500');
 assert.equal(r.differenceMinor,'0');
 assert.equal(r.bookedAmountVsSourceEqual,true);
 assert.equal(r.inventoryAssetBalanceReconciled,false);
 assert.equal(r.sourceJournalsFullyCovered,false);
 assert.equal(r.financialStatementsCertified,false);
 assert.equal(r.canPostJournal,false);
});
test('GL05P incomplete source never falsely asserts total or zero',()=>{
 for(const variant of [
 {...source,unknownProducts:1,knownProducts:1,exactAssetMinor:null},
 {...source,state:'SCAN_BUDGET_EXCEEDED',exactAssetMinor:null,knownProducts:null,unknownProducts:null},
 {...source,completeDay:false},
 {...source,scannedProducts:1},
 {...source,totalProducts:'3'},
 ]){
  const r=projectInventoryAssetParity(variant,book);
  assert.equal(r.status,'SOURCE_SCAN_INCOMPLETE');
  assert.equal(r.verifiedOnlySourceAssetMinor,null);
  assert.equal(r.bookedAmountVsSourceEqual,false);
 }
});
test('GL05P mapping absence/stale and no booked journal remain unresolved',()=>{
 const cases=[
 [{...book,hasMapping:false,accountId:null,accountValid:false},'ACCOUNT_MAPPING_MISSING'],
 [{...book,accountValid:false},'ACCOUNT_MAPPING_STALE'],
 [{...book,journalCount:'0',auditedJournalCount:'0',debitMinor:'0',creditMinor:'0',
   bookedAssetMinor:'0'},'NO_BOOKED_INVENTORY_ASSET'],
 [{...book,journalCount:'3',auditedJournalCount:'2'},'POSTED_JOURNAL_AUDIT_MISSING'],
 [{...book,otherCogsAssetAccounts:'1'},'COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS'],
 [{...book,bookedAssetMinor:'400',debitMinor:'550',creditMinor:'150'},'NUMERIC_DIFFERENCE'],
 [{...book,scanOverflow:true,journalCount:null,auditedJournalCount:null,
   debitMinor:null,creditMinor:null,bookedAssetMinor:null,
   otherCogsAssetAccounts:null},'BOOKED_JOURNAL_SCAN_OVERFLOW']
 ] as const;
 for(const [row,status] of cases){
  const r=projectInventoryAssetParity(source,row);
  assert.equal(r.status,status);
  if(status==='NO_BOOKED_INVENTORY_ASSET')assert.equal(r.bookedInventoryAssetMinor,null);
  if(status==='NO_BOOKED_INVENTORY_ASSET'||status==='POSTED_JOURNAL_AUDIT_MISSING'||
    status==='COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS'||status==='BOOKED_JOURNAL_SCAN_OVERFLOW')
   assert.equal(r.differenceMinor,null);
  assert.equal(r.inventoryAssetBalanceReconciled,false);
  assert.equal(r.canPostJournal,false);
 }
});
test('GL05P invalid balances and false audit counts fail closed',()=>{
 for(const row of [
  {...book,auditedJournalCount:'3'},
  {...book,debitMinor:'600'},
  {...book,bookedAssetMinor:'500.0'},
  {...book,creditMinor:'-1'},
 ])assert.throws(()=>projectInventoryAssetParity(source,row),/GL05P_/);
});
