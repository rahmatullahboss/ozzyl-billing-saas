import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {HttpError} from '../http-error.js';
import {lockAndQuoteBundle} from './mus03-bundle-checkout-adapter.js';
import type {SellingCheckoutLine} from '../selling-unit-checkout.js';
import type {BundleSaleSnapshot} from '../../shared/mixed-bundle-fulfilment.js';

export type BundleCheckoutRequest=SellingCheckoutLine&{
  saveToCatalog?:boolean;
  bundleRecipeId?:string;
  bundleRecipeVersion?:string;
  bundleQuantity?:string;
  scaleBarcode?:string;
  // Exact serial/IMEI selection is retained only on an ordinary product line.
  // Mixed-bundle component expansion does not permit arbitrary serial binding.
  serialNumbers?:string[];
  physicalPackIds?:string[];
};
export type BundleLineAuthority={
  groupId:string;recipeId:string;recipeVersion:string;componentIndex:number;
  sellingUnitId:string;baseFactor:string;baseUnits:string;
};
export type ExpandedCheckoutLine=SellingCheckoutLine&{
  saveToCatalog?:boolean;
  bundleAuthority?:BundleLineAuthority;
  requiresDelivery?:boolean;
  scaleBarcode?:string;
  serialNumbers?:string[];
  physicalPackIds?:string[];
};
export type BundleCheckoutGroup={
  groupId:string;snapshot:BundleSaleSnapshot;
};
const reject=(code:string,why:string,status=422):never=>{throw new HttpError(status,code,why);};
const MAX_BILL_LINES=50;
type Tx=Pick<PoolClient,'query'>;

/** The caller owns original idempotency, membership, invoice, payments and stock tx.
 * Never post a second bill or accept client-supplied recipe factor/price/snapshot.
 */
export async function expandMixedBundleCheckoutTx(
  tx:Tx,actor:ShopActor,raw:readonly BundleCheckoutRequest[]
):Promise<{lines:ExpandedCheckoutLine[];groups:BundleCheckoutGroup[]}>{
  const lines:ExpandedCheckoutLine[]=[],groups:BundleCheckoutGroup[]=[];
  if(raw.length<1||raw.length>MAX_BILL_LINES)
    reject('BUNDLE_LINES_INVALID','বিলের লাইনের সংখ্যা সঠিক নয়');
  if(raw.some(l=>l.physicalPackIds?.length)&&raw.some(l=>l.bundleRecipeId||l.scaleBarcode))
    reject('SERIAL_PACK_MIXED_BUNDLE_UNSUPPORTED','Sealed packs cannot be combined with bundle recipes or scale checkout');
  for(const line of raw){
    if(!line.bundleRecipeId){
      if(line.bundleQuantity!==undefined||line.bundleRecipeVersion!==undefined)
        reject('BUNDLE_RECIPE_REQUIRED','Bundle ID দিন');
      lines.push({...line});
      continue;
    }
    if(line.productId||line.sellingUnitId||line.saveToCatalog||line.sellingPriceMode)
      reject('BUNDLE_PLACEHOLDER_INVALID','Bundle placeholder-এ সাধারণ পণ্য বা ইউনিট দেওয়া যাবে না');
    if(!line.bundleRecipeVersion||!line.bundleQuantity||
       !/^[1-9][0-9]{0,5}$/.test(line.bundleQuantity))
      reject('BUNDLE_VERSION_OR_QUANTITY_INVALID','Bundle version ও পরিমাণ দিন');
    if(line.quantity!==line.bundleQuantity)
      reject('BUNDLE_STALE_QUANTITY','Bundle-এর পরিমাণ বদলে গেছে; নতুন quote নিন',409);
    const quoted=await lockAndQuoteBundle(tx,actor,{
      recipeId:line.bundleRecipeId!,recipeVersion:line.bundleRecipeVersion!,
      bundleQuantity:line.bundleQuantity!
    });
    const {snapshot}=quoted;
    if(BigInt(line.unitPriceMinor)!==BigInt(snapshot.unitPriceMinor))
      reject('BUNDLE_STALE_PRICE','Bundle-এর বর্তমান দাম বদলেছে; নতুন quote নিন',409);
    const uniqueIds=[...new Set(snapshot.components.map(c=>c.productId))].sort();
    const names=new Map<string,string>();
    for(const id of uniqueIds){
      const result=await tx.query<{name:string;active:boolean}>(
        'SELECT name,active FROM catalog_products WHERE shop_id=$1 AND id=$2',
        [actor.shopId,id]);
      if(!result.rows[0]?.active)reject('BUNDLE_COMPONENT_INACTIVE','Bundle-এর পণ্য বন্ধ');
      names.set(id,result.rows[0].name);
    }
    // The canonical invoice stores a single integer unit price per expanded
    // component. Silently truncating a non-divisible allocation would make
    // invoice total, coupon eligibility and original bundle price disagree.
    const bundleCount=BigInt(snapshot.bundleQuantity);
    const allocatedTotal=snapshot.components.reduce(
      (sum,c)=>sum+BigInt(c.allocatedMinorTotal),0n);
    if(bundleCount<1n||allocatedTotal!==BigInt(snapshot.totalMinor)||
       snapshot.components.some(c=>BigInt(c.allocatedMinorTotal)<0n||
         BigInt(c.allocatedMinorTotal)%bundleCount!==0n))
      reject('BUNDLE_ALLOCATION_NOT_EXACT',
        'Bundle-এর লাইনভিত্তিক মূল্য মেলেনি; নতুন quote নিন',409);
    const groupId=randomUUID();
    for(const c of snapshot.components){
      const value=BigInt(c.allocatedMinorTotal)/BigInt(snapshot.bundleQuantity);
      const factor=BigInt(c.baseUnitsPerBundle);
      if(value<0n||value>10_000_000_000n||factor<1n||factor>1_000_000_000n)
        reject('BUNDLE_COMPONENT_LIMIT','Bundle component সীমা অতিক্রম করেছে');
      lines.push({
        productId:c.productId,description:names.get(c.productId)!,
        quantity:snapshot.bundleQuantity,unitPriceMinor:Number(value),
        bundleAuthority:{
          groupId,recipeId:snapshot.recipeId,recipeVersion:snapshot.recipeVersion,
          componentIndex:c.componentIndex,sellingUnitId:c.sellingUnitId,
          baseFactor:c.baseUnitsPerBundle,baseUnits:c.soldBaseUnits
        }
      });
    }
    groups.push({groupId,snapshot});
    if(lines.length>MAX_BILL_LINES)
      reject('BUNDLE_TOO_MANY_COMPONENTS','এক বিলে সর্বোচ্চ ৫০টি component');
  }
  return {lines,groups};
}
