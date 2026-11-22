import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildPurchaseReceiptDraft,type ReceiptLineDraftSource} from '../web/retail/purchase-receipt-draft.js';
import {emptySerialPackReceipt} from '../web/retail/SerialPackReceiptEditor.js';
const line:ReceiptLineDraftSource={purchaseOrderLineId:'serial',productName:'Phone',packQuantity:'2',baseUnitsPerPack:'2',receivedBaseUnits:'0',pharmacyBatchRequired:false,serialPackRequired:true};
const medicine:ReceiptLineDraftSource={...line,purchaseOrderLineId:'medicine',productName:'Medicine',baseUnitsPerPack:'10',pharmacyBatchRequired:true,serialPackRequired:false};
const location={id:'loc',name:'Warehouse',code:'WH'};
const input={lines:[line,medicine],receiving:{locations:[location],packRequired:true,packReady:true},destination:'loc',reference:' GRN-1 ',
 receivePacks:{serial:'1'},pharmacyReceipt:{},serialCapability:true,serialText:{},
 packDrafts:{serial:{...emptySerialPackReceipt(),boxes:[{id:'box',serialText:'IMEI-01\nIMEI-02'}]}}};
test('mixed PO can receive only a sealed serial line; original location and exact membership preserved',()=>{
 const r=buildPurchaseReceiptDraft(input);
 assert.equal(r.destinationLocationId,'loc');assert.equal(r.reference,'GRN-1');assert.equal(r.lines.length,1);
 assert.deepEqual(r.lines[0].serialNumbers,['IMEI-01','IMEI-02']);assert.equal(r.lines[0].physicalPack?.locationId,'loc');
 assert.equal(r.lines[0].pharmacyBatch,undefined);
});
test('selected medicine requires actual lot, unselected serial line is not submitted',()=>{
 const draft={...input,receivePacks:{medicine:'0.5'},serialText:{},packDrafts:{}};
 assert.throws(()=>buildPurchaseReceiptDraft(draft),/Medicine Batch/);
 const r=buildPurchaseReceiptDraft({...draft,pharmacyReceipt:{medicine:{batchNumber:' LOT-A ',expiresOn:'2027-01-01',sourceReference:' SUPPLIER-01 '}}});
 assert.equal(r.lines.length,1);assert.equal(r.lines[0].receivePacks,'0.5');assert.equal(r.lines[0].pharmacyBatch?.batchNumber,'LOT-A');
});
test('manufacturer-required receipt preserves immutable label input and rejects omission',()=>{
 const draft={...input,lines:[{...medicine,manufacturerRequired:true}],receivePacks:{medicine:'1'},serialText:{},packDrafts:{}};
 const batch={batchNumber:'LOT-A',expiresOn:'2027-01-01',sourceReference:'SUPPLIER-01'};
 assert.throws(()=>buildPurchaseReceiptDraft({...draft,pharmacyReceipt:{medicine:batch}}),/Manufacturer/);
 const result=buildPurchaseReceiptDraft({...draft,pharmacyReceipt:{medicine:{...batch,manufacturer:'  Synthetic Manufacturer  '}}});
 assert.equal(result.lines[0].pharmacyBatch?.manufacturer,'Synthetic Manufacturer');
});
test('reject missing/unlisted location, absent writer, overreceipt, fractional physical pieces and mismatched serial count',()=>{
 for(const x of [{...input,destination:''},{...input,destination:'foreign'},{...input,serialCapability:false},{...input,receivePacks:{serial:'3'}},{...input,receivePacks:{serial:'0.1'}},{...input,receivePacks:{serial:'2'}}])
   assert.throws(()=>buildPurchaseReceiptDraft(x));
});
test('reject duplicated normalized identities within or across receipt lines',()=>{
 assert.throws(()=>buildPurchaseReceiptDraft({...input,packDrafts:{serial:{...emptySerialPackReceipt(),looseText:'IMEI-01\nimei-01'}}}));
 const second={...line,purchaseOrderLineId:'other',serialPackRequired:false};
 assert.throws(()=>buildPurchaseReceiptDraft({...input,lines:[line,second],receivePacks:{serial:'1',other:'1'},serialText:{other:'imei-01\nIMEI-03'}}),/Duplicate serial/);
});
test('legacy no authority/no serial emits original receipt shape; quantity validation still exact',()=>{
 const ordinary={...line,serialPackRequired:false};
 const legacy={...input,lines:[ordinary],receiving:undefined,serialCapability:false};
 assert.deepEqual(buildPurchaseReceiptDraft(legacy),{reference:'GRN-1',lines:[{purchaseOrderLineId:'serial',receivePacks:'1'}]});
 assert.throws(()=>buildPurchaseReceiptDraft({...legacy,receivePacks:{}}));
 assert.throws(()=>buildPurchaseReceiptDraft({...legacy,lines:[{...ordinary,receivedBaseUnits:'3'}]}),/outstanding/);
});
