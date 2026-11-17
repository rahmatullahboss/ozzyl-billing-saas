import test from 'node:test';
import assert from 'node:assert/strict';
import {
 g16AssertBranchGrant,g16AssertCutoverEvidence,g16AssertTransferRoute,
 g16NextTransferStatus,g16CheckEventReplay,
 type G16CutoverEvidence,type G16TransferRoute
} from '../shared/g16-branch-warehouse-contract.js';
import type {G16TransferProgress} from '../shared/g16-location-transfer-guards.js';

const branch=()=>({
 shopId:'shop-a',branchId:'branch-a',branchShopId:'shop-a',userId:'user-a',
 role:'CASHIER' as const,membershipActive:true,subscriptionActive:true,
 branchActive:true,grantActive:true,grantShopId:'shop-a',
 grantUserId:'user-a',grantBranchId:'branch-a'
});
const product=()=>({
 shopId:'shop-a',productId:'sku-a',tracked:true,legacyPhysicalBase:20,legacyReservedBase:8,
 locationCounts:[
   {shopId:'shop-a',locationId:'store-a',kind:'SALEABLE' as const,countedPhysicalBase:15,verified:true},
   {shopId:'shop-a',locationId:'warehouse-a',kind:'WAREHOUSE' as const,countedPhysicalBase:5,verified:true}
 ],
 openReservations:[{invoiceLineId:'line-a',locationId:'store-a',reservedBase:8,originalSourceVerified:true}]
});
const evidence=():G16CutoverEvidence=>({
 shopId:'shop-a',writerFenceConfirmed:true,authorityEpoch:1,
 sourceEventWatermark:'event-100',physicalCountEvidenceDigest:'digest-verified',
 products:[product()]
});
const route=():G16TransferRoute=>({
 shopId:'shop-a',sourceShopId:'shop-a',destinationShopId:'shop-a',
 sourceLocationId:'store-a',destinationLocationId:'warehouse-a',
 sourceKind:'SALEABLE',destinationKind:'WAREHOUSE',
 sourceActive:true,destinationActive:true
});
const progress=(requestedBase=10,approvedBase=10,dispatchedBase=0,acceptedBase=0):G16TransferProgress=>({
 requestedBase,approvedBase,dispatchedBase,acceptedBase,
 quarantinedBase:0,lostBase:0,returnedBase:0
});
const rejects=(fn:()=>unknown,code:string)=>assert.throws(fn,new RegExp(code));

test('G16 cashier with active same-shop grant may pass branch preflight',()=>{
 assert.doesNotThrow(()=>g16AssertBranchGrant(branch(),'SALE'));
});
test('G16 cashier cannot administer branches or approve transfers',()=>{
 rejects(()=>g16AssertBranchGrant(branch(),'ADMIN'),'G16_OWNER_ONLY');
 rejects(()=>g16AssertBranchGrant(branch(),'TRANSFER_APPROVE'),'G16_OWNER_ONLY');
});
test('G16 branch ownership cannot override shop tenant isolation',()=>{
 rejects(()=>g16AssertBranchGrant({...branch(),branchShopId:'shop-b'},'VIEW'),'G16_CROSS_SHOP_BRANCH');
});
test('G16 current membership and subscription must both remain active',()=>{
 rejects(()=>g16AssertBranchGrant({...branch(),membershipActive:false},'SALE'),'G16_BRANCH_OR_MEMBERSHIP_INACTIVE');
 rejects(()=>g16AssertBranchGrant({...branch(),subscriptionActive:false},'SALE'),'G16_BRANCH_OR_MEMBERSHIP_INACTIVE');
 rejects(()=>g16AssertBranchGrant({...branch(),branchActive:false},'SALE'),'G16_BRANCH_OR_MEMBERSHIP_INACTIVE');
});
test('G16 unrelated or revoked cashier grants fail closed',()=>{
 rejects(()=>g16AssertBranchGrant({...branch(),grantActive:false},'VIEW'),'G16_BRANCH_GRANT_REQUIRED');
 rejects(()=>g16AssertBranchGrant({...branch(),grantBranchId:'branch-b'},'SALE'),'G16_BRANCH_GRANT_REQUIRED');
 rejects(()=>g16AssertBranchGrant({...branch(),grantShopId:'shop-b'},'SALE'),'G16_BRANCH_GRANT_REQUIRED');
 rejects(()=>g16AssertBranchGrant({...branch(),grantUserId:'user-b'},'SALE'),'G16_BRANCH_GRANT_REQUIRED');
});
test('G16 shop owner does not need cashier grant, but still needs active shop and branch',()=>{
 assert.doesNotThrow(()=>g16AssertBranchGrant({...branch(),role:'OWNER',grantActive:false},'ADMIN'));
 rejects(()=>g16AssertBranchGrant({...branch(),role:'OWNER',membershipActive:false},'ADMIN'),'G16_BRANCH_OR_MEMBERSHIP_INACTIVE');
 rejects(()=>g16AssertBranchGrant({...branch(),role:'OWNER',branchShopId:'shop-b'},'ADMIN'),'G16_CROSS_SHOP_BRANCH');
});
test('G16 verified single SKU opening reconciles exact physical and reserved',()=>{
 const r=g16AssertCutoverEvidence(evidence());
 assert.deepEqual(r,{productCount:1,physicalBaseByProduct:[{productId:'sku-a',physicalBase:20,reservedBase:8}]});
});
test('G16 refuses authority switch without writer fence, epoch and snapshot proof',()=>{
 rejects(()=>g16AssertCutoverEvidence({...evidence(),writerFenceConfirmed:false}),'G16_WRITER_FENCE_REQUIRED');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),authorityEpoch:0}),'G16_WRITER_FENCE_REQUIRED');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),sourceEventWatermark:''}),'G16_SOURCE_WATERMARK_REQUIRED');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),physicalCountEvidenceDigest:''}),'G16_COUNT_EVIDENCE_REQUIRED');
});
test('G16 cannot fabricate physical allocations to cure a discrepancy',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,locationCounts:[p.locationCounts[0]]}]}),'G16_OPENING_PHYSICAL_MISMATCH');
});
test('G16 requires physical counts and verified source, not guessed distribution',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,locationCounts:[]}]}),'G16_UNKNOWN_PHYSICAL_ORIGIN');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,locationCounts:[{...p.locationCounts[0],verified:false},p.locationCounts[1]]}]}),'G16_UNVERIFIED_LOCATION_COUNT');
});
test('G16 cannot allocate a shop or product from another tenant',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,shopId:'shop-b'}]}),'G16_CROSS_SHOP_PRODUCT');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,locationCounts:[{...p.locationCounts[0],shopId:'shop-b'},p.locationCounts[1]]}]}),'G16_CROSS_SHOP_LOCATION');
});
test('G16 refuses duplicated SKU or duplicated physical site',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[p,p]}),'G16_DUPLICATE_PRODUCT');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,locationCounts:[p.locationCounts[0],p.locationCounts[0]]}]}),'G16_DUPLICATE_LOCATION');
});
test('G16 unknown source of active invoice reservations stops cutover',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,openReservations:[{...p.openReservations[0],originalSourceVerified:false}]}]}),'G16_RESERVATION_ORIGIN_UNKNOWN');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,openReservations:[{...p.openReservations[0],locationId:'unmapped'}]}]}),'G16_RESERVATION_LOCATION_UNKNOWN');
});
test('G16 reserved physical must match open invoice evidence and location capacity',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,openReservations:[]}]}),'G16_OPENING_RESERVED_MISMATCH');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,openReservations:[{...p.openReservations[0],reservedBase:18}]}]}),'G16_RESERVED_EXCEEDS_PHYSICAL');
});
test('G16 duplicate reservation-line assignment cannot silently split across branches',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,openReservations:[p.openReservations[0],p.openReservations[0]]}]}),'G16_DUPLICATE_RESERVATION_LINE');
});
test('G16 quarantine is not a destination for ordinary reserved stock',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{
   ...p,locationCounts:[{...p.locationCounts[0],kind:'QUARANTINE'},p.locationCounts[1]]
 }]}),'G16_QUARANTINE_RESERVATION');
});
test('G16 untracked product cannot be manufactured into a location-stock ledger',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,tracked:false}]}),'G16_UNTRACKED_ALLOCATION');
});
test('G16 exact integer quantities exclude floats, negatives and overflow',()=>{
 const p=product();
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,legacyPhysicalBase:20.5}]}),'G16_INVALID_LEGACY_PHYSICAL');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,legacyReservedBase:-1}]}),'G16_INVALID_LEGACY_RESERVED');
 rejects(()=>g16AssertCutoverEvidence({...evidence(),products:[{...p,legacyPhysicalBase:1_000_000_001}]}),'G16_INVALID_LEGACY_PHYSICAL');
});
test('G16 same-shop store to warehouse route is permitted for review',()=>{
 assert.doesNotThrow(()=>g16AssertTransferRoute(route()));
});
test('G16 never accepts cross-shop transfer, even via destination substitution',()=>{
 rejects(()=>g16AssertTransferRoute({...route(),destinationShopId:'shop-b'}),'G16_CROSS_SHOP_TRANSFER');
 rejects(()=>g16AssertTransferRoute({...route(),sourceShopId:'shop-b'}),'G16_CROSS_SHOP_TRANSFER');
});
test('G16 transfer cannot loop to same location or enter disabled site',()=>{
 rejects(()=>g16AssertTransferRoute({...route(),destinationLocationId:'store-a'}),'G16_SAME_LOCATION_TRANSFER');
 rejects(()=>g16AssertTransferRoute({...route(),sourceActive:false}),'G16_INACTIVE_LOCATION');
 rejects(()=>g16AssertTransferRoute({...route(),destinationActive:false}),'G16_INACTIVE_LOCATION');
});
test('G16 ordinary dispatch refuses quarantine source or destination',()=>{
 rejects(()=>g16AssertTransferRoute({...route(),sourceKind:'QUARANTINE'}),'G16_QUARANTINE_DISPATCH_REQUIRES_RELEASE');
 rejects(()=>g16AssertTransferRoute({...route(),destinationKind:'QUARANTINE'}),'G16_QUARANTINE_DESTINATION_REQUIRES_DISPOSITION');
});
test('G16 zero dispatch cannot be called received or partially received',()=>{
 assert.equal(g16NextTransferStatus('APPROVED',progress()),'APPROVED');
 assert.equal(g16NextTransferStatus('REQUESTED',progress(10,0)),'REQUESTED');
});
test('G16 partially dispatched but fully received is still only partially received',()=>{
 assert.equal(g16NextTransferStatus('DISPATCHED',progress(10,10,5,5)),'PARTIALLY_RECEIVED');
 assert.equal(g16NextTransferStatus('DISPATCHED',progress(10,10,5,0)),'DISPATCHED');
});
test('G16 full dispatch with pending goods remains a partial receipt',()=>{
 assert.equal(g16NextTransferStatus('DISPATCHED',progress(10,10,10,7)),'PARTIALLY_RECEIVED');
 assert.equal(g16NextTransferStatus('DISPATCHED',progress(10,10,10,10)),'RECEIVED');
});
test('G16 requested and terminal states are not mutated from an invalid replay',()=>{
 rejects(()=>g16NextTransferStatus('REQUESTED',progress()),'G16_REQUEST_NOT_APPROVED');
 rejects(()=>g16NextTransferStatus('CANCELLED',progress()),'G16_TERMINAL_TRANSFER');
 rejects(()=>g16NextTransferStatus('RECEIVED',progress()),'G16_TERMINAL_TRANSFER');
});
test('G16 same event key and digest is recognized as replay, not a second movement',()=>{
 const claim={shopId:'shop-a',operation:'TRANSFER_RECEIPT',key:'key-1',payloadDigest:'hash-1'};
 assert.deepEqual(g16CheckEventReplay(claim,null),{replay:false});
 assert.deepEqual(g16CheckEventReplay(claim,{...claim,eventId:'event-1'}),{replay:true,eventId:'event-1'});
});
test('G16 modified payload with reused key is rejected',()=>{
 const claim={shopId:'shop-a',operation:'TRANSFER_RECEIPT',key:'key-1',payloadDigest:'hash-1'};
 rejects(()=>g16CheckEventReplay(claim,{...claim,eventId:'event-1',payloadDigest:'hash-2'}),'G16_IDEMPOTENCY_CONFLICT');
 rejects(()=>g16CheckEventReplay(claim,{...claim,eventId:'event-1',shopId:'shop-b'}),'G16_IDEMPOTENCY_CONFLICT');
});
