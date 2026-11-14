import {baseUnitsToQuantity,quantityToBaseUnits,type UnitCode} from './quantity-units.js';

/** A scan group is an owner-defined selection shortcut, never independent stock. */
export const SMART_SCAN_CODE=/^B[0-9A-F]{16}$/;
export type SmartScanKind='SINGLE_PACK'|'MIXED_BOX'|'SHELF_BIN';
export type SmartScanMember={productId:string;suggestedBaseUnits:string};
export type SmartScanDefinition={kind:SmartScanKind;label:string;items:SmartScanMember[]};

export function validateSmartScanDefinition(input:SmartScanDefinition):SmartScanDefinition{
  if(!['SINGLE_PACK','MIXED_BOX','SHELF_BIN'].includes(input.kind))
    throw Error('SMART_SCAN_KIND_INVALID');
  const label=input.label.trim();
  if(label.length<2||label.length>100)throw Error('SMART_SCAN_LABEL_INVALID');
  const min=input.kind==='MIXED_BOX'?2:1;
  const max=input.kind==='SINGLE_PACK'?1:50;
  if(!Array.isArray(input.items)||input.items.length<min||input.items.length>max)
    throw Error('SMART_SCAN_MEMBER_COUNT_INVALID');
  const ids=new Set<string>();
  const items=input.items.map(item=>{
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.productId))
      throw Error('SMART_SCAN_PRODUCT_ID_INVALID');
    if(ids.has(item.productId.toLowerCase()))throw Error('SMART_SCAN_DUPLICATE_PRODUCT');
    ids.add(item.productId.toLowerCase());
    if(!/^[1-9][0-9]{0,9}$/.test(item.suggestedBaseUnits)||BigInt(item.suggestedBaseUnits)>1000000000n)
      throw Error('SMART_SCAN_QUANTITY_INVALID');
    return {productId:item.productId,suggestedBaseUnits:item.suggestedBaseUnits};
  });
  return {kind:input.kind,label,items};
}

export type SmartScanCatalogItem={
  id:string;name:string;active:boolean;trackStock:boolean;unitCode?:UnitCode;
  unitPriceMinor:number;availablePieces?:number;barcodeCode:string;
};
export type SmartScanCartLine={id:string;description:string;quantity:string;price:string;productId?:string};

/** Used only after the server has resolved the item in the authenticated shop.
 * The existing checkout remains the authority over final price, stock and ID.
 */
export function addSmartScanQuantity<T extends SmartScanCartLine>(
  current:readonly T[],product:SmartScanCatalogItem,baseUnits:number,
  nextId:()=>string
):T[]{
  if(!product.active||!Number.isSafeInteger(baseUnits)||baseUnits<1||baseUnits>1000000000)
    throw Error('SMART_SCAN_ITEM_UNAVAILABLE');
  const unit=product.unitCode??'PCS';
  const quantity=baseUnitsToQuantity(baseUnits,unit);
  const old=current.find(x=>x.productId===product.id);
  // Distinct same-product prices must never silently coalesce. Existing
  // manual promotions are not overwritten by this selection shortcut.
  if(old&&old.price!==(product.unitPriceMinor/100).toFixed(2))
    throw Error('SMART_SCAN_PRICE_REVIEW_REQUIRED');
  const existingBase=old?quantityToBaseUnits(old.quantity,unit):0;
  const sum=existingBase+baseUnits;
  if(!Number.isSafeInteger(sum)||sum>1000000000)throw Error('SMART_SCAN_QUANTITY_INVALID');
  if(product.trackStock&&(!Number.isSafeInteger(product.availablePieces)||sum>(product.availablePieces??0)))
    throw Error('SMART_SCAN_STOCK_INSUFFICIENT');
  const nextQuantity=baseUnitsToQuantity(sum,unit);
  if(old)return current.map(row=>row.productId===product.id?{...row,quantity:nextQuantity}:row);
  const empty=current.find(row=>!row.description.trim()&&!row.productId);
  const next={id:empty?.id??nextId(),productId:product.id,description:product.name,
    quantity,price:(product.unitPriceMinor/100).toFixed(2)} as T;
  if(empty)return current.map(row=>row.id===empty.id?{...row,...next}:row);
  return [...current,next];
}
