import type {G16Tx,G16Principal} from './g16-common.js';
import {g16BranchTx,g16Fail,g16LocationTx,g16PrincipalTx} from './g16-common.js';

/**
 * G16-FIN: source-origin selection inside the SAME existing money/stock
 * transaction. This module deliberately NEVER inserts money, stock, audit or
 * replay rows. A00 must integrate it at each canonical posting call site.
 *
 * No historic branch inference: a missing/ambiguous current source is denied,
 * not guessed from the invoice, user, shop or a prior delivery.
 */
export type G16FinanceOrigin =
  | Readonly<{kind:'INVOICE_ISSUE';branchId:string;stockKind:'STOCK_TRACKED'|'NON_STOCK';
      sourceLocationIds:readonly string[]}>
  | Readonly<{kind:'COLLECTION'|'REFUND';branchId:string;method:string;
      cashShiftId?:string}>
  | Readonly<{kind:'VOID';branchId:string}>
  | Readonly<{kind:'SHIFT_OPEN';branchId:string}>
  | Readonly<{kind:'SHIFT_EVENT';branchId:string;cashShiftId:string}>;

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function id(value:string):string{
  if(!uuid.test(value))g16Fail('G16_FIN_INVALID_SOURCE_ID',422);
  return value;
}
async function requireShiftTx(
  tx:G16Tx,p:G16Principal,shiftId:string,branchId:string,allowOwner=false
):Promise<void>{
  // A normal app DB role does not have row-lock grants on cash_shifts. The
  // existing canonical cash writer must lock this same OPEN shift and assert
  // branch equality again when appending its drawer event.
  const r=await tx.query<{branch_id:string|null;cashier_user_id:string;status:string}>(`
    SELECT branch_id,cashier_user_id,status FROM cash_shifts
    WHERE shop_id=$1 AND id=$2`,[p.actor.shopId,id(shiftId)]);
  const shift=r.rows[0];
  if(!shift||shift.status!=='OPEN')g16Fail('G16_FIN_SHIFT_NOT_OPEN');
  if(shift.branch_id!==branchId)g16Fail('G16_FIN_SHIFT_BRANCH_MISMATCH');
  if(shift.cashier_user_id!==p.actor.id && !(allowOwner&&p.actor.role==='OWNER'))
    g16Fail('G16_FIN_NOT_OWN_DRAWER',403);
}
export async function g16ResolveFinanceOriginTx(
  tx:G16Tx,p:G16Principal,source:G16FinanceOrigin
):Promise<string>{
  const branchId=id(source.branchId);
  await g16PrincipalTx(tx,p,source.kind==='VOID');
  // This locks current branch grant/session evidence via the existing G16
  // source-owner boundary; a UI-selected branch is NOT self-authorizing.
  await g16BranchTx(tx,p,branchId,
    source.kind==='INVOICE_ISSUE'?'SALE':'VIEW');
  if(source.kind==='INVOICE_ISSUE'){
    if(source.stockKind==='STOCK_TRACKED'&&source.sourceLocationIds.length===0)
      g16Fail('G16_FIN_TRACKED_SOURCE_REQUIRED');
    if(source.stockKind==='NON_STOCK'&&source.sourceLocationIds.length!==0)
      g16Fail('G16_FIN_NONSTOCK_LOCATION_FORBIDDEN');
    const seen=new Set<string>();
    for(const locationId of source.sourceLocationIds){
      if(seen.has(locationId))continue;
      seen.add(locationId);
      const loc=await g16LocationTx(tx,p,id(locationId),'SALE');
      if(loc.branch_id!==branchId)
        g16Fail('G16_FIN_MIXED_OR_SHARED_SOURCE_BRANCH');
    }
    // For service/non-stock sales the authorized terminal branch is explicit.
    // For tracked goods, A00 must pass EVERY actual canonical stock source;
    // it may not pass [] merely to bypass mismatched source locations.
  }else if(source.kind==='COLLECTION'||source.kind==='REFUND'){
    if(source.method==='CASH'){
      if(!source.cashShiftId)g16Fail('G16_FIN_CASH_SHIFT_REQUIRED');
      await requireShiftTx(tx,p,source.cashShiftId!,branchId,source.kind==='REFUND');
    }else if(source.cashShiftId){
      // A non-cash event must never enter a physical cash drawer.
      g16Fail('G16_FIN_NONCASH_DRAWER_FORBIDDEN');
    }
  }else if(source.kind==='SHIFT_EVENT'){
    await requireShiftTx(tx,p,source.cashShiftId,branchId,true);
  }
  return branchId;
}
