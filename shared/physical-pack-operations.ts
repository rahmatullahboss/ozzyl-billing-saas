import {
  planPackReclassification,validatePackAllocation,
  type PackAllocationState
} from './physical-pack-allocations.js';

/** Pure evidence, NOT a stock writer. Canonical damage is posted by A00's writer. */
export type PhysicalPackAction='OPEN'|'REPACK'|'PACKAGING_DAMAGED'|'DAMAGE_STOCK'|'EXPIRE'|'REVERSE';
export type PriorPackEvent={
  kind:'OPEN'|'REPACK';
  packCount:string;
  before:PackAllocationState;
  after:PackAllocationState;
};
export type PhysicalPackPlan={
  kind:PhysicalPackAction;
  packCount:string;
  reason:string;
  before:Readonly<PackAllocationState>;
  after:Readonly<PackAllocationState>;
  sealedPackDelta:string;
  looseBaseDelta:string;
  stockBaseDelta:string;
  requiresCanonicalLossWriter:boolean;
};
const MAX=1_000_000_000n;
function positive(input:string,field:string):bigint{
  if(typeof input!=='string'||!/^[1-9][0-9]*$/.test(input))throw new RangeError(field+'_INVALID');
  const n=BigInt(input);
  if(n>MAX)throw new RangeError(field+'_LIMIT');
  return n;
}
function same(a:PackAllocationState,b:PackAllocationState):boolean{
  return a.physicalBaseUnits===b.physicalBaseUnits&&
    a.reservedBaseUnits===b.reservedBaseUnits&&
    a.sealedPackCount===b.sealedPackCount&&
    a.looseBaseUnits===b.looseBaseUnits&&
    a.baseUnitsPerSealedPack===b.baseUnitsPerSealedPack;
}
export function planPhysicalPackOperation(input:{
  state:PackAllocationState;
  kind:PhysicalPackAction;
  packCount:string;
  reason:string;
  prior?:PriorPackEvent;
}):PhysicalPackPlan{
  validatePackAllocation(input.state);
  if(typeof input.reason!=='string'||input.reason.trim().length<8||input.reason.length>240)
    throw new RangeError('PACK_REASON_REQUIRED');
  const kind=input.kind;
  if(!['OPEN','REPACK','PACKAGING_DAMAGED','DAMAGE_STOCK','EXPIRE','REVERSE'].includes(kind))
    throw new RangeError('PACK_ACTION_INVALID');
  const count=positive(input.packCount,'PACK_COUNT');
  const state=input.state;
  if(BigInt(state.reservedBaseUnits)!==0n)
    throw new RangeError('PACK_RESERVATION_ALLOCATION_REQUIRED');
  let after:PackAllocationState,sealed:bigint,loose:bigint,stock:bigint;
  if(kind==='REVERSE'){
    const prior=input.prior;
    if(!prior||!['OPEN','REPACK'].includes(prior.kind)||prior.packCount!==input.packCount)
      throw new RangeError('PACK_REVERSAL_EVIDENCE_REQUIRED');
    validatePackAllocation(prior.before);validatePackAllocation(prior.after);
    if(!same(state,prior.after))throw new RangeError('PACK_REVERSAL_STATE_CHANGED');
    const result=planPackReclassification({
      state,kind:prior.kind==='OPEN'?'REPACK':'OPEN',packCount:input.packCount
    });
    if(!same(result.after,prior.before))throw new RangeError('PACK_REVERSAL_MISMATCH');
    after=result.after;
    sealed=BigInt(result.sealedPackDelta);
    loose=BigInt(result.looseBaseDelta);
    stock=0n;
  }else if(kind==='OPEN'||kind==='REPACK'||kind==='PACKAGING_DAMAGED'){
    const result=planPackReclassification({
      state,kind:kind==='REPACK'?'REPACK':'OPEN',packCount:input.packCount
    });
    after=result.after;
    sealed=BigInt(result.sealedPackDelta);
    loose=BigInt(result.looseBaseDelta);
    stock=0n;
  }else{
    // Product damage/expiry is a real stock LOSS, never merely a packaging reclass.
    const factor=BigInt(state.baseUnitsPerSealedPack);
    const lost=count*factor;
    if(lost>MAX)throw new RangeError('PACK_LOSS_LIMIT');
    if(BigInt(state.sealedPackCount)<count)
      throw new RangeError('PACK_INSUFFICIENT_SEALED');
    if(BigInt(state.physicalBaseUnits)<lost)
      throw new RangeError('PACK_STOCK_INTEGRITY');
    after={
      ...state,physicalBaseUnits:(BigInt(state.physicalBaseUnits)-lost).toString(),
      sealedPackCount:(BigInt(state.sealedPackCount)-count).toString()
    };
    sealed=-count;loose=0n;stock=-lost;
  }
  validatePackAllocation(after);
  if(BigInt(after.physicalBaseUnits)-BigInt(state.physicalBaseUnits)!==stock)
    throw new Error('PACK_STOCK_CONSERVATION');
  return Object.freeze({
    kind,packCount:count.toString(),reason:input.reason.trim(),
    before:Object.freeze({...state}),after:Object.freeze({...after}),
    sealedPackDelta:sealed.toString(),looseBaseDelta:loose.toString(),
    stockBaseDelta:stock.toString(),requiresCanonicalLossWriter:stock<0n
  });
}
