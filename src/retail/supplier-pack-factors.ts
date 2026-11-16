import {planPurchaseReceiptQuantity, type PurchaseReceiptQuantityPlan}
  from '../../shared/purchase-receiving-quantity.js';

/**
 * MUS-04: immutable supplier-specific pack evidence for the EXISTING PO/GRN
 * writer. Does not create a duplicate payable/stock ledger or change a posted
 * PO. Profiles must come from shop-scoped locked DB rows, not the browser.
 */
export type LockedSupplierPackProfile=Readonly<{
  id:string;shopId:string;supplierId:string;productId:string;
  version:number;packageLabel:string;purchaseUnitCode:string;
  baseUnitsPerPack:string;active:boolean;
}>;
export type SupplierPackPoSnapshot=Readonly<{
  supplierPackProfileId:string;profileVersion:number;shopId:string;
  supplierId:string;productId:string;packageLabel:string;
  purchaseUnitCode:string;baseUnitsPerPack:string;
  orderedPacks:string;costPerPackMinor:string;orderedBaseUnits:string;
}>;
export class SupplierPackError extends RangeError{
  readonly code:string;
  constructor(code:string){super(code);this.name='SupplierPackError';this.code=code;}
}
function fail(code:string):never{throw new SupplierPackError(code);}
function uuid(id:string):boolean{
  return typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}
function exactPositive(n:string,code:string):bigint{
  if(typeof n!=='string'||!/^[1-9][0-9]*$/.test(n))fail(code);
  const result=BigInt(n);
  if(result>1_000_000_000n)fail(code);
  return result;
}
function guardScope(shopId:string,supplierId:string,productId:string):void{
  if(!uuid(shopId)||!uuid(supplierId)||!uuid(productId))
    fail('SUPPLIER_PACK_SCOPE_INVALID');
}
function guardedPlan(
  orderedPacks:string,baseUnitsPerPack:string,receivedBeforeBaseUnits:string,
  receivePacks:string,costPerPackMinor:string
):PurchaseReceiptQuantityPlan{
  try{return planPurchaseReceiptQuantity({
    orderedPacks,baseUnitsPerPack,receivedBeforeBaseUnits,receivePacks,costPerPackMinor
  });}catch{fail('SUPPLIER_PACK_QUANTITY_INVALID');}
}
/** Freeze the factor actually authorized at PO confirmation, not current
 * catalog selling factor or tomorrow's supplier pack template.
 */
export function snapshotSupplierPackAtPo(input:Readonly<{
  shopId:string;supplierId:string;productId:string;
  profile:LockedSupplierPackProfile;
  orderedPacks:string;costPerPackMinor:string;
}>):SupplierPackPoSnapshot{
  const {profile,shopId,supplierId,productId}=input;
  guardScope(shopId,supplierId,productId);
  if(!profile||!uuid(profile.id)||profile.shopId!==shopId||
    profile.supplierId!==supplierId||profile.productId!==productId)
    fail('SUPPLIER_PACK_SCOPE_MISMATCH');
  if(!profile.active||!Number.isSafeInteger(profile.version)||profile.version<1)
    fail('SUPPLIER_PACK_PROFILE_INACTIVE');
  if(!profile.packageLabel||profile.packageLabel!==profile.packageLabel.trim()||
    profile.packageLabel.length>80||!/^[A-Z][A-Z0-9_-]{0,19}$/.test(profile.purchaseUnitCode))
    fail('SUPPLIER_PACK_PROFILE_INVALID');
  const size=exactPositive(profile.baseUnitsPerPack,'SUPPLIER_PACK_FACTOR_INVALID');
  if(typeof input.costPerPackMinor!=='string'||!/^(0|[1-9][0-9]*)$/.test(input.costPerPackMinor))
    fail('SUPPLIER_PACK_COST_INVALID');
  const plan=guardedPlan(input.orderedPacks,size.toString(),'0',
    input.orderedPacks,input.costPerPackMinor);
  return Object.freeze({
    supplierPackProfileId:profile.id,profileVersion:profile.version,
    shopId,supplierId,productId,
    packageLabel:profile.packageLabel,purchaseUnitCode:profile.purchaseUnitCode,
    baseUnitsPerPack:size.toString(),orderedPacks:input.orderedPacks,
    costPerPackMinor:input.costPerPackMinor,orderedBaseUnits:plan.orderedBaseUnits
  });
}
/** Actual receiving must use the historical PO factor under PO/GRN locks.
 * Caller must take this snapshot from immutable tenant-bound PO rows.
 */
export function planReceiptFromHistoricalSupplierPack(input:Readonly<{
  shopId:string;supplierId:string;productId:string;
  original:SupplierPackPoSnapshot;
  receivedBeforeBaseUnits:string;receivePacks:string;
}>):PurchaseReceiptQuantityPlan{
  guardScope(input.shopId,input.supplierId,input.productId);
  const old=input.original;
  if(!old||old.shopId!==input.shopId||old.supplierId!==input.supplierId||
    old.productId!==input.productId)
    fail('SUPPLIER_PACK_SCOPE_MISMATCH');
  exactPositive(old.baseUnitsPerPack,'SUPPLIER_PACK_FACTOR_INVALID');
  const plan=guardedPlan(
    old.orderedPacks,old.baseUnitsPerPack,
    input.receivedBeforeBaseUnits,input.receivePacks,old.costPerPackMinor
  );
  if(plan.orderedBaseUnits!==old.orderedBaseUnits)
    fail('SUPPLIER_PACK_SNAPSHOT_TAMPERED');
  return Object.freeze(plan);
}
