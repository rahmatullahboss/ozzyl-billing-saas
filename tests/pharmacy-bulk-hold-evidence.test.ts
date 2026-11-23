import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyPharmacyBulkHoldReply} from '../web/retail/pharmacy-bulk-hold-evidence.js';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const body={kind:'QUARANTINE' as const,reason:'Synthetic original inspected hold',evidenceReference:'SYNTHETIC_VERIFIED_HOLD',
 lots:[{batchId:id(1),locationId:id(3)},{batchId:id(2),locationId:id(4)}]};
const receipt={kind:'QUARANTINE',held:[{batchId:id(2),locationId:id(4),actionId:id(6)},{batchId:id(1),locationId:id(3),actionId:id(5)}],
 heldCount:2,physicalStockChanged:false,financialPosting:false,physicalRelocation:false,physicalSegregationStillRequired:true,replayed:false};
test('original bulk hold and exact same-source replay are acknowledged without money or stock claims',()=>{
 assert.deepEqual(verifyPharmacyBulkHoldReply(body,receipt),receipt);
 assert.deepEqual(verifyPharmacyBulkHoldReply(body,{...receipt,replayed:true}).held,receipt.held);
});
test('malformed, duplicate, forged and incomplete acknowledgements stay uncertain',()=>{
 for(const change of [{heldCount:1},{kind:'RECALL'},{held:receipt.held.slice(0,1)},
  {held:[receipt.held[0],receipt.held[0]]},
  {held:[receipt.held[0],{...receipt.held[1],actionId:id(6)}]},
  {held:[receipt.held[0],{...receipt.held[1],locationId:id(9)}]},
  {held:[receipt.held[0],{...receipt.held[1],batchId:id(9)}]},
  {held:[receipt.held[0],{...receipt.held[1],actionId:'not-a-uuid'}]},
  {physicalStockChanged:true},{financialPosting:true},{physicalRelocation:true},
  {physicalSegregationStillRequired:false},{replayed:undefined}]){
   assert.throws(()=>verifyPharmacyBulkHoldReply(body,{...receipt,...change}),/Retry the exact same request/);
 }
 assert.throws(()=>verifyPharmacyBulkHoldReply(body,null),/Retry the exact same request/);
});
test('duplicate submitted ids cannot be represented as a successful bulk receipt',()=>{
 assert.throws(()=>verifyPharmacyBulkHoldReply({...body,lots:[body.lots[0],body.lots[0]]},receipt),/Retry the exact same request/);
});
