/**
 * An ephemeral navigation intent from verified stock-movement intelligence to
 * the EXISTING Owner purchase form. It is NOT a purchase order or stock event.
 * Supplier, pack/contents and unit cost are deliberately NOT supplied.
 */
import {reorderForScenario,saleQuantityToBase,type ProductVelocityRow,
  type ReorderScenario} from './product-intelligence-contract.js';
import type {UnitCode} from './quantity-units.js';

export type ReorderPurchasePrefill={
  shopId:string;productId:string;productName:string;unitCode:UnitCode;
  suggestedBaseUnits:string;suggestedQuantity:string;
  source:'REORDER_ADVISORY';
};

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function planReorderPurchaseHandoff(
  shopId:string,row:ProductVelocityRow,scenario:ReorderScenario
):ReorderPurchasePrefill|null{
  const reorder=reorderForScenario(row,scenario);
  if(!reorder||!uuid.test(shopId)||!uuid.test(row.productId)||
     !row.name.trim()||row.name.length>200)return null;
  try{
    const base=BigInt(reorder.suggestedBase);
    if(base<=0n||base>1_000_000_000n ||
       saleQuantityToBase(reorder.suggestedQuantity,row.unitCode)!==base)return null;
    return {
      shopId,productId:row.productId,productName:row.name,
      unitCode:row.unitCode,suggestedBaseUnits:reorder.suggestedBase,
      suggestedQuantity:reorder.suggestedQuantity,source:'REORDER_ADVISORY'
    };
  }catch{return null;}
}
