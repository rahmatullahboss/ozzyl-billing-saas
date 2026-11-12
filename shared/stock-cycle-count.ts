import {isUnitCode,quantityToBaseUnits,type UnitCode} from './quantity-units.js';

/**
 * G07 phase 0: side-effect-free plan used AFTER the server locks a product and
 * validates tenant/role. A saved physical count is evidence, NOT a stock write.
 * The future approver must compare a transactionally incremented stock revision
 * (not only quantity, which misses sale+return ABA races) before posting.
 */
export type CycleCountPlanInput={
  unitCode:UnitCode;
  countedQuantity:string;
  observedBaseUnits:string;
  observedStockRevision:string;
  lockedBaseUnits:string;
  lockedStockRevision:string;
  reservedBaseUnits:string;
  varianceReason?:string|null;
};
export type CycleCountPlan={
  beforeBaseUnits:string;
  countedBaseUnits:string;
  reservedBaseUnits:string;
  availableAfterBaseUnits:string;
  varianceBaseUnits:string;
  kind:'MATCH'|'SHRINKAGE'|'SURPLUS';
  requiresApproval:boolean;
  stockRevision:string;
  varianceReason:string|null;
};
const MAX=1_000_000_000n;
function exactNatural(raw:string,field:string):bigint{
  if(typeof raw!=='string'||!/^(0|[1-9]\d*)$/.test(raw))throw new RangeError(field+': invalid integer');
  const n=BigInt(raw);
  if(n>MAX)throw new RangeError(field+': exceeds inventory limit');
  return n;
}
function exactRevision(raw:string,field:string):bigint{
  if(typeof raw!=='string'||!/^(0|[1-9]\d*)$/.test(raw))throw new RangeError(field+': invalid revision');
  return BigInt(raw);
}
export function planCycleCount(input:CycleCountPlanInput):CycleCountPlan{
  if(!isUnitCode(input.unitCode))throw new RangeError('COUNT_UNIT_INVALID');
  const observed=exactNatural(input.observedBaseUnits,'observedBaseUnits');
  const locked=exactNatural(input.lockedBaseUnits,'lockedBaseUnits');
  const reserved=exactNatural(input.reservedBaseUnits,'reservedBaseUnits');
  const observedRevision=exactRevision(input.observedStockRevision,'observedStockRevision');
  const lockedRevision=exactRevision(input.lockedStockRevision,'lockedStockRevision');
  if(observed!==locked||observedRevision!==lockedRevision)
    throw new RangeError('COUNT_STOCK_STALE');
  if(reserved>locked)throw new RangeError('COUNT_RESERVATION_INVARIANT');
  const counted=BigInt(quantityToBaseUnits(input.countedQuantity,input.unitCode));
  if(counted<reserved)throw new RangeError('COUNT_BELOW_RESERVED');
  const variance=counted-locked;
  const reason=(input.varianceReason??'').trim();
  if(variance!==0n&&(reason.length<5||reason.length>300))
    throw new RangeError('COUNT_VARIANCE_REASON_REQUIRED');
  return Object.freeze({
    beforeBaseUnits:locked.toString(),
    countedBaseUnits:counted.toString(),
    reservedBaseUnits:reserved.toString(),
    availableAfterBaseUnits:(counted-reserved).toString(),
    varianceBaseUnits:variance.toString(),
    kind:variance===0n?'MATCH':variance<0n?'SHRINKAGE':'SURPLUS',
    requiresApproval:variance!==0n,
    stockRevision:lockedRevision.toString(),
    varianceReason:variance===0n?null:reason
  });
}
