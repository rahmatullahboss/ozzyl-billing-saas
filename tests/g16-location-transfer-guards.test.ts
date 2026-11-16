import test from 'node:test';
import assert from 'node:assert/strict';
import {
  g16ToBaseUnits,g16LocationAvailable,g16AssertProgress,g16PlanDispatch,
  g16PlanReceipt,g16CanCancelWithoutReversal,g16AssertConservation,
  type G16TransferProgress
} from '../shared/g16-location-transfer-guards.js';

const progress=(requestedBase=10,approvedBase=10):G16TransferProgress=>({
  requestedBase,approvedBase,dispatchedBase:0,
  acceptedBase:0,quarantinedBase:0,lostBase:0,returnedBase:0
});
const stock=(physicalBase:number,reservedBase=0)=>({physicalBase,reservedBase});
const disposition=(acceptedBase=0,quarantinedBase=0,lostBase=0,returnedBase=0)=>({
  acceptedBase,quarantinedBase,lostBase,returnedBase
});
const rejected=(fn:()=>unknown,code:string)=>assert.throws(fn,new RegExp(code));

test('G16 exact measured-unit conversion reuses canonical base quantity',()=>{
  assert.equal(g16ToBaseUnits('1.250','KG'),1250);
  assert.equal(g16ToBaseUnits('2.005','L'),2005);
  assert.equal(g16ToBaseUnits('1.25','M'),1250);
  assert.equal(g16ToBaseUnits('1.1','CM'),11);
  rejected(()=>g16ToBaseUnits('0.001','PCS'),'STOCK_BASE_PRECISION');
  rejected(()=>g16ToBaseUnits('0','PCS'),'G16_ZERO_QUANTITY');
});
test('G16 location availability excludes reserved stock',()=>{
  assert.equal(g16LocationAvailable(stock(20,8)),12);
  assert.equal(g16LocationAvailable(stock(8,8)),0);
});
test('G16 inconsistent negative, fractional or over-reserved stock rejects',()=>{
  rejected(()=>g16LocationAvailable(stock(-1)),'G16_INVALID_PHYSICAL');
  rejected(()=>g16LocationAvailable(stock(3.5)),'G16_INVALID_PHYSICAL');
  rejected(()=>g16LocationAvailable(stock(1,2)),'G16_RESERVED_EXCEEDS_PHYSICAL');
});
test('G16 transfer must have nonzero requested and approved <= requested',()=>{
  rejected(()=>g16AssertProgress(progress(0,0)),'G16_INVALID_TRANSFER_BOUNDS');
  rejected(()=>g16AssertProgress(progress(4,5)),'G16_INVALID_TRANSFER_BOUNDS');
});
test('G16 negative or fractional progress is forbidden',()=>{
  rejected(()=>g16AssertProgress({...progress(),lostBase:-1}),'G16_INVALID_LOST');
  rejected(()=>g16AssertProgress({...progress(),acceptedBase:0.1}),'G16_INVALID_ACCEPTED');
});
test('G16 dispatch rejects unapproved, zero and excess requests',()=>{
  rejected(()=>g16PlanDispatch(progress(10,0),stock(10),1),'G16_NOT_APPROVED');
  rejected(()=>g16PlanDispatch(progress(),stock(10),0),'G16_ZERO_DISPATCH');
  rejected(()=>g16PlanDispatch(progress(),stock(30),11),'G16_OVER_DISPATCH');
});
test('G16 dispatch cannot consume reserved units',()=>{
  rejected(()=>g16PlanDispatch(progress(15,15),stock(20,8),15),'G16_RESERVED_OR_INSUFFICIENT_STOCK');
  assert.equal(g16PlanDispatch(progress(),stock(20,8),10).sourceAfter.physicalBase,10);
});
test('G16 dispatch decrements only requested physical, adds in-transit',()=>{
  const x=g16PlanDispatch(progress(),stock(20,8),10);
  assert.deepEqual(x.sourceAfter,stock(10,8));
  assert.equal(x.inTransitAdded,10);
  assert.equal(x.progress.dispatchedBase,10);
  assert.equal(g16AssertProgress(x.progress),10);
});
test('G16 cumulative dispatch cannot exceed approved quantity',()=>{
  const x=g16PlanDispatch(progress(),stock(20),9);
  rejected(()=>g16PlanDispatch(x.progress,x.sourceAfter,2),'G16_OVER_DISPATCH');
  assert.equal(g16PlanDispatch(x.progress,x.sourceAfter,1).progress.dispatchedBase,10);
});
test('G16 first partial receipt preserves unresolved transit',()=>{
  const x=g16PlanDispatch(progress(),stock(20),10);
  const r=g16PlanReceipt(x.progress,disposition(7),stock(0),stock(0));
  assert.equal(r.destinationAfter.physicalBase,7);
  assert.equal(r.inTransitRemaining,3);
  assert.equal(r.inTransitRemoved,7);
  assert.equal(r.progress.acceptedBase,7);
});
test('G16 second receipt can close transfer without over-credit',()=>{
  const x=g16PlanDispatch(progress(),stock(20),10);
  const one=g16PlanReceipt(x.progress,disposition(7),stock(0),stock(0));
  const two=g16PlanReceipt(one.progress,disposition(3),one.destinationAfter,one.quarantineAfter);
  assert.equal(two.inTransitRemaining,0);
  assert.equal(two.destinationAfter.physicalBase,10);
  rejected(()=>g16PlanReceipt(two.progress,disposition(1),two.destinationAfter,two.quarantineAfter),'G16_OVER_RECEIPT');
});
test('G16 damaged units are quarantined, not sold as good stock',()=>{
  const x=g16PlanDispatch(progress(),stock(20),10);
  const r=g16PlanReceipt(x.progress,disposition(7,2,1),stock(0),stock(0));
  assert.equal(r.destinationAfter.physicalBase,7);
  assert.equal(r.quarantineAfter.physicalBase,2);
  assert.equal(r.progress.lostBase,1);
  assert.equal(r.inTransitRemaining,0);
  g16AssertConservation({originalOwnedBase:20,
    currentLocationPhysicalBase:[x.sourceAfter.physicalBase,r.destinationAfter.physicalBase,r.quarantineAfter.physicalBase],
    inTransitBase:r.inTransitRemaining,approvedLostBase:r.progress.lostBase});
});
test('G16 return-to-origin is separate from saleable destination receipt',()=>{
  const x=g16PlanDispatch(progress(),stock(20),10);
  const r=g16PlanReceipt(x.progress,disposition(7,0,0,2),stock(0),stock(0));
  assert.equal(r.destinationAfter.physicalBase,7);
  assert.equal(r.sourceReturnAdded,2);
  assert.equal(r.inTransitRemaining,1);
  g16AssertConservation({originalOwnedBase:20,
    currentLocationPhysicalBase:[x.sourceAfter.physicalBase+r.sourceReturnAdded,r.destinationAfter.physicalBase],
    inTransitBase:r.inTransitRemaining,approvedLostBase:0});
});
test('G16 over-receipt and empty receipt always reject',()=>{
  const x=g16PlanDispatch(progress(),stock(20),10);
  rejected(()=>g16PlanReceipt(x.progress,disposition(0),stock(0),stock(0)),'G16_EMPTY_RECEIPT');
  rejected(()=>g16PlanReceipt(x.progress,disposition(7,4),stock(0),stock(0)),'G16_OVER_RECEIPT');
});
test('G16 receive capacity overflow never silently truncates base units',()=>{
  const x=g16PlanDispatch(progress(),stock(20),10);
  rejected(()=>g16PlanReceipt(x.progress,disposition(10),stock(1_000_000_000),stock(0)),'G16_DESTINATION_OVERFLOW');
});
test('G16 cannot cancel dispatched stock as if it were an untouched request',()=>{
  assert.equal(g16CanCancelWithoutReversal(progress()),true);
  const x=g16PlanDispatch(progress(),stock(20),3);
  assert.equal(g16CanCancelWithoutReversal(x.progress),false);
});
test('G16 mismatched owned physical and in-transit must fail reconciliation',()=>{
  g16AssertConservation({originalOwnedBase:20,
    currentLocationPhysicalBase:[10,7],inTransitBase:3,approvedLostBase:0});
  rejected(()=>g16AssertConservation({originalOwnedBase:20,
    currentLocationPhysicalBase:[10,8],inTransitBase:3,approvedLostBase:0}),'G16_CONSERVATION_MISMATCH');
});
test('G16 original input objects are not mutated by planning',()=>{
  const p=progress(),s=stock(20,8);
  const beforeP=JSON.stringify(p),beforeS=JSON.stringify(s);
  const x=g16PlanDispatch(p,s,10);
  const d=stock(0),q=stock(0);
  g16PlanReceipt(x.progress,disposition(7),d,q);
  assert.equal(JSON.stringify(p),beforeP);
  assert.equal(JSON.stringify(s),beforeS);
  assert.deepEqual(d,stock(0));
});
