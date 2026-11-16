/**
 * Optional sealed/loose physical-pack allocation arithmetic (P1).
 *
 * This helper only proposes a reclassification. It NEVER posts stock,
 * touches COGS, reserves a customer's goods or writes a transaction.
 * The caller must lock and revalidate the canonical product stock row,
 * its allocations and the actor's shop authorization in the SAME PG tx.
 */
export type PackAllocationState={
  physicalBaseUnits:string;
  reservedBaseUnits:string;
  sealedPackCount:string;
  looseBaseUnits:string;
  baseUnitsPerSealedPack:string;
};
export type PackReclassification={
  kind:'OPEN'|'REPACK';
  packCount:string;
  sealedPackDelta:string;
  looseBaseDelta:string;
  stockBaseDelta:'0';
  after:PackAllocationState;
};
const MAX_BASE=1_000_000_000n;
function safeNat(raw:string,field:string):bigint{
  if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw))
    throw new RangeError(field+'_INVALID');
  const result=BigInt(raw);
  if(result>MAX_BASE)throw new RangeError(field+'_LIMIT');
  return result;
}
function positive(raw:string,field:string):bigint{
  const v=safeNat(raw,field);
  if(v===0n)throw new RangeError(field+'_ZERO');
  return v;
}
export function validatePackAllocation(input:PackAllocationState):void{
  const physical=safeNat(input.physicalBaseUnits,'PACK_PHYSICAL');
  const reserved=safeNat(input.reservedBaseUnits,'PACK_RESERVED');
  const sealed=safeNat(input.sealedPackCount,'PACK_SEALED');
  const loose=safeNat(input.looseBaseUnits,'PACK_LOOSE');
  const factor=positive(input.baseUnitsPerSealedPack,'PACK_FACTOR');
  if(reserved>physical)throw new RangeError('PACK_RESERVED_EXCEEDS_STOCK');
  if(sealed*factor+loose!==physical)
    throw new RangeError('PACK_DOUBLE_COUNT_OR_MISSING_STOCK');
}
/** OPEN consumes one sealed package and moves its contents to loose stock.
 *  REPACK does the inverse. Physical total never changes.
 *
 * Until allocation-specific reservations are supported, ANY outstanding
 * reservation causes fail-closed behavior (even if it might physically work).
 */
export function planPackReclassification(input:{
  state:PackAllocationState;
  kind:'OPEN'|'REPACK';
  packCount:string;
}):PackReclassification{
  validatePackAllocation(input.state);
  if(input.kind!=='OPEN'&&input.kind!=='REPACK')
    throw new RangeError('PACK_ACTION_INVALID');
  const count=positive(input.packCount,'PACK_COUNT');
  const physical=BigInt(input.state.physicalBaseUnits);
  const reserved=BigInt(input.state.reservedBaseUnits);
  const sealed=BigInt(input.state.sealedPackCount);
  const loose=BigInt(input.state.looseBaseUnits);
  const factor=BigInt(input.state.baseUnitsPerSealedPack);
  if(reserved!==0n)throw new RangeError('PACK_RESERVATION_ALLOCATION_REQUIRED');
  const affected=count*factor;
  if(affected>MAX_BASE)throw new RangeError('PACK_ACTION_LIMIT');
  const opening=input.kind==='OPEN';
  if(opening&&sealed<count)throw new RangeError('PACK_INSUFFICIENT_SEALED');
  if(!opening&&loose<affected)throw new RangeError('PACK_INSUFFICIENT_LOOSE');
  const nextSealed=opening?sealed-count:sealed+count;
  const nextLoose=opening?loose+affected:loose-affected;
  if(nextSealed*factor+nextLoose!==physical)
    throw new Error('PACK_RECLASSIFICATION_INVARIANT');
  return Object.freeze({
    kind:input.kind,packCount:count.toString(),
    sealedPackDelta:(opening?-count:count).toString(),
    looseBaseDelta:(opening?affected:-affected).toString(),
    stockBaseDelta:'0' as const,
    after:{
      physicalBaseUnits:physical.toString(),reservedBaseUnits:'0',
      sealedPackCount:nextSealed.toString(),
      looseBaseUnits:nextLoose.toString(),
      baseUnitsPerSealedPack:factor.toString()
    }
  });
}
