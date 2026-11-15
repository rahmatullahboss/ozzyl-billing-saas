import {
  planMixedBundle,
  type BundleComponentInput
} from './mixed-bundle-quote.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX=1_000_000_000n;
const MAX_MONEY=10_000_000_000n;
function nat(x:string,label:string,nonzero=false,limit=MAX):bigint{
  if(typeof x!=='string'||!/^(0|[1-9][0-9]*)$/.test(x))throw new RangeError(label+'_INVALID');
  const n=BigInt(x);if(n>limit)throw new RangeError(label+'_LIMIT');
  if(nonzero&&n===0n)throw new RangeError(label+'_ZERO');
  return n;
}
/** Caller MUST load these profiles/prices from the current shop's DB transaction.
 * Browser-supplied factors, versions and money are NEVER authoritative.
 */
export type AuthorizedRecipeComponent=BundleComponentInput&{
  sellingUnitId:string;
  sellingUnitVersion:string;
  allocatedPriceMinorPerBundle:string;
};
export type BundleComponentSnapshot={
  componentIndex:number;
  productId:string;
  sellingUnitId:string;
  sellingUnitVersion:string;
  sellingUnitCode:string;
  quantityPerBundle:string;
  baseUnitsPerSellingUnit:string;
  baseUnitsPerBundle:string;
  soldBaseUnits:string;
  allocatedMinorTotal:string;
};
export type BundleSaleSnapshot={
  recipeId:string;
  recipeVersion:string;
  bundleQuantity:string;
  unitPriceMinor:string;
  totalMinor:string;
  components:readonly BundleComponentSnapshot[];
  stockTotals:readonly {productId:string;totalBaseUnits:string}[];
};
export function snapshotAuthorizedBundle(input:{
  recipeId:string;recipeVersion:string;bundleQuantity:string;
  unitPriceMinor:string;components:readonly AuthorizedRecipeComponent[];
}):BundleSaleSnapshot{
  if(!UUID.test(input.recipeId))throw new RangeError('BUNDLE_RECIPE_INVALID');
  nat(input.recipeVersion,'BUNDLE_RECIPE_VERSION',true);
  const plan=planMixedBundle(input);
  // Must be possible to hand over exactly ONE bundle even in a partial handover.
  const one=planMixedBundle({...input,bundleQuantity:'1'});
  const price=nat(input.unitPriceMinor,'BUNDLE_PRICE',false,MAX_MONEY);
  let assigned=0n;
  const components=plan.components.map((row,index)=>{
    const trusted=input.components[index];
    if(!UUID.test(trusted.sellingUnitId))
      throw new RangeError('BUNDLE_PROFILE_INVALID');
    nat(trusted.sellingUnitVersion,'BUNDLE_PROFILE_VERSION',true);
    const allocation=nat(trusted.allocatedPriceMinorPerBundle,'BUNDLE_ALLOCATION',false,MAX_MONEY);
    assigned+=allocation;
    if(assigned>price)throw new RangeError('BUNDLE_ALLOCATION_EXCEEDS_PRICE');
    return Object.freeze({
      componentIndex:index,productId:row.productId,
      sellingUnitId:trusted.sellingUnitId.toLowerCase(),
      sellingUnitVersion:trusted.sellingUnitVersion,
      sellingUnitCode:row.sellingUnitCode,
      quantityPerBundle:row.quantityPerBundle,
      baseUnitsPerSellingUnit:row.baseUnitsPerSellingUnit,
      baseUnitsPerBundle:one.components[index].totalBaseUnits,
      soldBaseUnits:row.totalBaseUnits,
      allocatedMinorTotal:(allocation*BigInt(plan.bundleQuantity)).toString()
    });
  });
  if(assigned!==price)throw new RangeError('BUNDLE_ALLOCATION_PRICE_MISMATCH');
  return Object.freeze({
    recipeId:input.recipeId.toLowerCase(),recipeVersion:input.recipeVersion,
    bundleQuantity:plan.bundleQuantity,unitPriceMinor:plan.unitPriceMinor,
    totalMinor:plan.lineTotalMinor,components:Object.freeze(components),
    stockTotals:Object.freeze(plan.stockTotals.map(x=>Object.freeze({...x})))
  });
}
/** Delta only. Outer invoice transaction must lock products sorted and
 * invoke the canonical stock writer exactly once per idempotent handover event.
 */
export function planBundleHandover(input:{
  snapshot:BundleSaleSnapshot;
  alreadyDeliveredBundles:string;
  deliverBundles:string;
}){
  const prior=nat(input.alreadyDeliveredBundles,'BUNDLE_ALREADY_DELIVERED');
  const delta=nat(input.deliverBundles,'BUNDLE_DELIVER',true);
  const total=nat(input.snapshot.bundleQuantity,'BUNDLE_SOLD',true);
  if(prior+delta>total)throw new RangeError('BUNDLE_OVERDELIVERY');
  const stock=new Map<string,bigint>();
  for(const c of input.snapshot.components){
    const required=nat(c.baseUnitsPerBundle,'BUNDLE_COMPONENT_BASE',true)*delta;
    const id=c.productId;
    stock.set(id,(stock.get(id)??0n)+required);
  }
  return Object.freeze({
    deliveredBundles:(prior+delta).toString(),
    componentDebits:Object.freeze([...stock].sort(([a],[b])=>a.localeCompare(b))
      .map(([productId,baseUnits])=>Object.freeze({productId,baseUnits:baseUnits.toString()})))
  });
}
/** Credit derived from ORIGINAL immutable component allocation, not today's
 * mutable catalog price. Previous credit must match immutable event history.
 * This is received-stock return only; unhanded cancellation is a separate path.
 */
export function planBundleReceivedReturn(input:{
  snapshot:BundleSaleSnapshot;
  componentIndex:number;
  deliveredBaseUnits:string;
  previouslyReturnedBaseUnits:string;
  alreadyCreditedMinor:string;
  newReceivedBaseUnits:string;
}){
  if(!Number.isSafeInteger(input.componentIndex)||input.componentIndex<0)
    throw new RangeError('BUNDLE_COMPONENT_INDEX_INVALID');
  const c=input.snapshot.components[input.componentIndex];
  if(!c)throw new RangeError('BUNDLE_COMPONENT_NOT_FOUND');
  const sold=nat(c.soldBaseUnits,'BUNDLE_SOLD_BASE',true);
  const delivered=nat(input.deliveredBaseUnits,'BUNDLE_DELIVERED_BASE');
  const prior=nat(input.previouslyReturnedBaseUnits,'BUNDLE_RETURNED_BASE');
  const newly=nat(input.newReceivedBaseUnits,'BUNDLE_RETURN_BASE',true);
  const priorCredit=nat(input.alreadyCreditedMinor,'BUNDLE_PRIOR_CREDIT',false,MAX_MONEY);
  if(delivered>sold||prior>delivered||prior+newly>delivered)
    throw new RangeError('BUNDLE_RETURN_EXCEEDS_HANDOVER');
  const allocated=nat(c.allocatedMinorTotal,'BUNDLE_ALLOCATED_MONEY',false,MAX_MONEY);
  const expectedPrior=allocated*prior/sold;
  if(priorCredit!==expectedPrior)throw new RangeError('BUNDLE_RETURN_CREDIT_DRIFT');
  const newCredit=allocated*(prior+newly)/sold;
  return Object.freeze({
    componentIndex:input.componentIndex,productId:c.productId,
    restoreBaseUnits:newly.toString(),
    newCreditMinor:(newCredit-priorCredit).toString(),
    cumulativeCreditMinor:newCredit.toString(),
    cumulativeReturnedBaseUnits:(prior+newly).toString()
  });
}
