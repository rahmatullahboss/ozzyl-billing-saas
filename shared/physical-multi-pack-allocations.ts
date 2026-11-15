/**
 * One product may contain sealed BOX and CARTON at once.
 * Both are allocations of the SAME physical base balance; never count twice.
 * Pure planner; A00 must apply all changes under sorted PG allocation locks.
 */
import {planPackReclassification} from './physical-pack-allocations.js';
const MAX=1_000_000_000n;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function bounded(s:string,name:string,positive=false):bigint{
  if(typeof s!=='string'||!/^(0|[1-9][0-9]*)$/.test(s))throw new RangeError(name+'_INVALID');
  const n=BigInt(s);
  if(n>MAX)throw new RangeError(name+'_LIMIT');
  if(positive&&n===0n)throw new RangeError(name+'_ZERO');
  return n;
}
export type SealedUnitAllocation={
  sellingUnitId:string;baseUnitsPerPack:string;sealedPackCount:string
};
export type MultiPackAllocation={
  physicalBaseUnits:string;reservedBaseUnits:string;looseBaseUnits:string;
  sealedUnits:readonly SealedUnitAllocation[];
};
export function validateMultiPackAllocation(state:MultiPackAllocation):void{
  const physical=bounded(state.physicalBaseUnits,'MULTIPACK_PHYSICAL');
  const reserved=bounded(state.reservedBaseUnits,'MULTIPACK_RESERVED');
  const loose=bounded(state.looseBaseUnits,'MULTIPACK_LOOSE');
  if(reserved>physical)throw new RangeError('MULTIPACK_RESERVED_OVER_PHYSICAL');
  if(!Array.isArray(state.sealedUnits)||state.sealedUnits.length>40)
    throw new RangeError('MULTIPACK_PROFILES_LIMIT');
  const known=new Set<string>();
  let sealed=0n;
  for(const item of state.sealedUnits){
    if(!UUID.test(item.sellingUnitId))throw new RangeError('MULTIPACK_PROFILE_INVALID');
    const id=item.sellingUnitId.toLowerCase();
    if(known.has(id))throw new RangeError('MULTIPACK_DUPLICATE_PROFILE');
    known.add(id);
    const factor=bounded(item.baseUnitsPerPack,'MULTIPACK_FACTOR',true);
    const count=bounded(item.sealedPackCount,'MULTIPACK_COUNT');
    sealed+=factor*count;
    if(sealed>MAX)throw new RangeError('MULTIPACK_CAPACITY_LIMIT');
  }
  if(sealed+loose!==physical)
    throw new RangeError('MULTIPACK_STOCK_CONSERVATION');
}
export function planMultiPackReclassification(input:{
  state:MultiPackAllocation;sellingUnitId:string;kind:'OPEN'|'REPACK';packCount:string
}){
  validateMultiPackAllocation(input.state);
  if(BigInt(input.state.reservedBaseUnits)!==0n)
    throw new RangeError('MULTIPACK_RESERVATION_ALLOCATION_REQUIRED');
  const index=input.state.sealedUnits.findIndex(x=>
    x.sellingUnitId.toLowerCase()===input.sellingUnitId.toLowerCase());
  if(index<0)throw new RangeError('MULTIPACK_PROFILE_NOT_FOUND');
  const target=input.state.sealedUnits[index];
  const isolatedPhysical=(BigInt(target.sealedPackCount)*BigInt(target.baseUnitsPerPack)+
    BigInt(input.state.looseBaseUnits)).toString();
  const local=planPackReclassification({
    state:{physicalBaseUnits:isolatedPhysical,reservedBaseUnits:'0',
      sealedPackCount:target.sealedPackCount,
      looseBaseUnits:input.state.looseBaseUnits,
      baseUnitsPerSealedPack:target.baseUnitsPerPack},
    kind:input.kind,packCount:input.packCount
  });
  const after:MultiPackAllocation={
    physicalBaseUnits:input.state.physicalBaseUnits,
    reservedBaseUnits:input.state.reservedBaseUnits,
    looseBaseUnits:local.after.looseBaseUnits,
    sealedUnits:input.state.sealedUnits.map((x,i)=>Object.freeze(
      i===index?{...x,sealedPackCount:local.after.sealedPackCount}:{...x}))
  };
  validateMultiPackAllocation(after);
  return Object.freeze({
    kind:input.kind,sellingUnitId:target.sellingUnitId.toLowerCase(),
    packCount:local.packCount,stockBaseDelta:'0' as const,
    before:Object.freeze({...input.state,sealedUnits:Object.freeze(
      input.state.sealedUnits.map(x=>Object.freeze({...x})))}),
    after:Object.freeze({...after,sealedUnits:Object.freeze(after.sealedUnits)})
  });
}
