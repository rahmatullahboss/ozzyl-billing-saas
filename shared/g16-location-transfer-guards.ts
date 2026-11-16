/**
 * G16 B2/B4 pure guards: prepare values for the EXISTING canonical stock writer.
 * NEVER a stock ledger, DB transaction, branch grant or transfer event writer.
 * A00 must approve the authority epoch, branch checks and migration before use.
 *
 * All quantities are exact base units of ONE product (pieces/grams/ml/mm).
 * No floating stock and no cross-SKU arithmetic.
 */
import {quantityToBaseUnits,type UnitCode} from './quantity-units.js';

export const G16_MAX_BASE_UNITS=1_000_000_000;
export type G16LocationBalance=Readonly<{physicalBase:number;reservedBase:number}>;
export type G16TransferProgress=Readonly<{
  requestedBase:number;
  approvedBase:number;
  dispatchedBase:number;
  acceptedBase:number;
  quarantinedBase:number;
  lostBase:number;
  returnedBase:number;
}>;
export type G16ReceiptDisposition=Readonly<{
  acceptedBase:number;
  quarantinedBase:number;
  lostBase:number;
  returnedBase:number;
}>;

function fail(code:string):never{throw new Error(code);}
function units(value:number,code:string):number{
  if(!Number.isSafeInteger(value)||value<0||value>G16_MAX_BASE_UNITS)fail(code);
  return value;
}
function safeAdd(a:number,b:number,code:string):number{
  const next=a+b;
  return units(next,code);
}
/** Conversion reuses the canonical precise quantity unit rules; never rounds. */
export function g16ToBaseUnits(qty:string,unit:UnitCode):number{
  const converted=quantityToBaseUnits(qty,unit);
  if(converted===0)fail('G16_ZERO_QUANTITY');
  return converted;
}
/** Input to the canonical writer's lock/guard, never a cached stock authority. */
export function g16LocationAvailable(balance:G16LocationBalance):number{
  const physical=units(balance.physicalBase,'G16_INVALID_PHYSICAL');
  const reserved=units(balance.reservedBase,'G16_INVALID_RESERVED');
  if(reserved>physical)fail('G16_RESERVED_EXCEEDS_PHYSICAL');
  return physical-reserved;
}
export function g16AssertProgress(p:G16TransferProgress):number{
  const requested=units(p.requestedBase,'G16_INVALID_REQUESTED');
  const approved=units(p.approvedBase,'G16_INVALID_APPROVED');
  const dispatched=units(p.dispatchedBase,'G16_INVALID_DISPATCHED');
  if(requested===0||approved>requested||dispatched>approved)
    fail('G16_INVALID_TRANSFER_BOUNDS');
  const accounted=[
    units(p.acceptedBase,'G16_INVALID_ACCEPTED'),
    units(p.quarantinedBase,'G16_INVALID_QUARANTINE'),
    units(p.lostBase,'G16_INVALID_LOST'),
    units(p.returnedBase,'G16_INVALID_RETURNED')
  ].reduce((sum,n)=>safeAdd(sum,n,'G16_ACCOUNTED_OVERFLOW'),0);
  if(accounted>dispatched)fail('G16_OVER_RECEIPT');
  return dispatched-accounted;
}
/** Request/approval have no physical stock effect. Approval is NOT permission. */
export function g16PlanDispatch(
  progress:G16TransferProgress,source:G16LocationBalance,dispatchBase:number
):Readonly<{progress:G16TransferProgress;sourceAfter:G16LocationBalance;inTransitAdded:number}>{
  g16AssertProgress(progress);
  const qty=units(dispatchBase,'G16_INVALID_DISPATCH_QUANTITY');
  if(qty===0)fail('G16_ZERO_DISPATCH');
  if(progress.approvedBase===0)fail('G16_NOT_APPROVED');
  const total=safeAdd(progress.dispatchedBase,qty,'G16_DISPATCH_OVERFLOW');
  if(total>progress.approvedBase)fail('G16_OVER_DISPATCH');
  if(g16LocationAvailable(source)<qty)fail('G16_RESERVED_OR_INSUFFICIENT_STOCK');
  return {
    progress:Object.freeze({...progress,dispatchedBase:total}),
    sourceAfter:Object.freeze({...source,physicalBase:source.physicalBase-qty}),
    inTransitAdded:qty
  };
}
/**
 * Receipt can split into good accepted, physically quarantined, proven lost,
 * and verified return-to-origin. These outputs are *validation*, not writes.
 *
 * The canonical writer must append immutable, idempotent evidence and apply
 * all location/in-transit changes within its existing scoped transaction.
 */
export function g16PlanReceipt(
  progress:G16TransferProgress,disposition:G16ReceiptDisposition,
  destination:G16LocationBalance,quarantine:G16LocationBalance
):Readonly<{
  progress:G16TransferProgress;
  destinationAfter:G16LocationBalance;
  quarantineAfter:G16LocationBalance;
  sourceReturnAdded:number;
  inTransitRemoved:number;
  inTransitRemaining:number;
}>{
  const pending=g16AssertProgress(progress);
  g16LocationAvailable(destination);
  g16LocationAvailable(quarantine);
  const amounts=[
    units(disposition.acceptedBase,'G16_INVALID_RECEIPT'),
    units(disposition.quarantinedBase,'G16_INVALID_DAMAGE'),
    units(disposition.lostBase,'G16_INVALID_LOST'),
    units(disposition.returnedBase,'G16_INVALID_RETURN')
  ];
  const applied=amounts.reduce((sum,n)=>safeAdd(sum,n,'G16_RECEIPT_OVERFLOW'),0);
  if(applied===0)fail('G16_EMPTY_RECEIPT');
  if(applied>pending)fail('G16_OVER_RECEIPT');
  const destinationPhysical=safeAdd(destination.physicalBase,amounts[0],'G16_DESTINATION_OVERFLOW');
  const quarantinePhysical=safeAdd(quarantine.physicalBase,amounts[1],'G16_QUARANTINE_OVERFLOW');
  const next:Object=Object.freeze({
    ...progress,
    acceptedBase:safeAdd(progress.acceptedBase,amounts[0],'G16_ACCEPTED_OVERFLOW'),
    quarantinedBase:safeAdd(progress.quarantinedBase,amounts[1],'G16_QUARANTINE_OVERFLOW'),
    lostBase:safeAdd(progress.lostBase,amounts[2],'G16_LOST_OVERFLOW'),
    returnedBase:safeAdd(progress.returnedBase,amounts[3],'G16_RETURN_OVERFLOW')
  });
  const newProgress=next as G16TransferProgress;
  return {
    progress:newProgress,
    destinationAfter:Object.freeze({...destination,physicalBase:destinationPhysical}),
    quarantineAfter:Object.freeze({...quarantine,physicalBase:quarantinePhysical}),
    sourceReturnAdded:amounts[3],
    inTransitRemoved:applied,
    inTransitRemaining:g16AssertProgress(newProgress)
  };
}
/** Cancel without physical side effects only while nothing was dispatched. */
export function g16CanCancelWithoutReversal(progress:G16TransferProgress):boolean{
  g16AssertProgress(progress);
  return progress.dispatchedBase===0;
}
/**
 * Conservation invariant for SAME-SKU post-dispatch/receipt accounting.
 * 'lost' is cumulatively evidenced loss, not stock available for checkout.
 */
export function g16AssertConservation(input:Readonly<{
  originalOwnedBase:number;
  currentLocationPhysicalBase:readonly number[];
  inTransitBase:number;
  approvedLostBase:number;
}>):void{
  const original=units(input.originalOwnedBase,'G16_INVALID_OPENING');
  let actual=units(input.inTransitBase,'G16_INVALID_IN_TRANSIT');
  actual=safeAdd(actual,units(input.approvedLostBase,'G16_INVALID_LOSS'),'G16_CONSERVATION_OVERFLOW');
  for(const n of input.currentLocationPhysicalBase)
    actual=safeAdd(actual,units(n,'G16_INVALID_LOCATION_PHYSICAL'),'G16_CONSERVATION_OVERFLOW');
  if(actual!==original)fail('G16_CONSERVATION_MISMATCH');
}
