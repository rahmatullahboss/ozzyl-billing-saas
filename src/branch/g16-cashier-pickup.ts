import type {G16Principal,G16Tx} from './g16-common.js';
import {g16BranchTx,g16PrincipalTx,g16Fail} from './g16-common.js';
import {g16RuntimeEnabled} from './g16-immediate-sale.js';
import {appendHandover,orderIdempotent,type OrderStockPort} from '../order-delivery-repository.js';

type PickupBody={branchId:string;items:{invoiceLineId:string;quantity:string}[];handedOverOn:string};
async function ready(tx:G16Tx,p:G16Principal){
  if(!g16RuntimeEnabled()||p.actor.role!=='CASHIER')g16Fail('G16_PICKUP_CASHIER_REQUIRED',403);
  const r=await tx.query<{epoch:string;ready:boolean}>(`SELECT epoch::text,
    to_regprocedure('public.g16_cashier_remote_pickup_ready()') IS NOT NULL AS ready
    FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE'`,[p.actor.shopId]);
  if(!r.rows[0]?.ready)g16Fail('G16_PICKUP_NOT_ADMITTED',409);
  await g16PrincipalTx(tx,p);
  return r.rows[0].epoch;
}
/** Only management-granted local and issuing branches. No customer or money data. */
export async function listCashierPickupsTx(tx:G16Tx,p:G16Principal,branchId:string){
  await ready(tx,p);
  await g16BranchTx(tx,p,branchId,'VIEW');
  const rows=await tx.query(`SELECT i.id AS "invoiceId",i.invoice_no::text AS "invoiceNumber",
    l.id AS "invoiceLineId",l.description,loc.name AS "locationName",l.reserved_pieces::text AS "remainingQuantity"
    FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
    JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    JOIN branches issue ON issue.shop_id=i.shop_id AND issue.id=i.issue_branch_id AND issue.active
    JOIN branch_memberships grant_issue ON grant_issue.shop_id=i.shop_id AND grant_issue.branch_id=i.issue_branch_id
      AND grant_issue.user_id=$3 AND grant_issue.active AND grant_issue.revoked_at IS NULL
    JOIN line_location_reservations claim ON claim.shop_id=l.shop_id AND claim.invoice_line_id=l.id
      AND claim.source_location_id=loc.id AND claim.product_id=l.product_id AND claim.invoice_id=i.id
    WHERE i.shop_id=$1 AND i.tracked_order AND i.status='POSTED' AND i.handover_method='PICKUP_LATER'
      AND loc.branch_id=$2 AND loc.branch_id<>i.issue_branch_id AND loc.active AND loc.kind='SALEABLE'
      AND l.requires_delivery AND l.unit_code='PCS' AND COALESCE(l.selling_factor,1)=1 AND claim.reserved_base=l.reserved_pieces AND l.reserved_pieces>0
    ORDER BY i.created_at,i.id,l.line_no LIMIT 200`,[p.actor.shopId,branchId,p.actor.id]);
  return {branchId,items:rows.rows};
}

export async function postCashierPickupTx(tx:G16Tx,p:G16Principal,invoiceId:string,key:string,body:PickupBody,stock:OrderStockPort){
  const epoch=await ready(tx,p),shop=p.actor.shopId;
  const invoice=(await tx.query<{issue_branch_id:string;handover_method:string}>(`SELECT issue_branch_id,handover_method
    FROM invoices WHERE shop_id=$1 AND id=$2 AND tracked_order FOR UPDATE`,[shop,invoiceId])).rows[0];
  if(!invoice||invoice.handover_method!=='PICKUP_LATER'||!invoice.issue_branch_id||invoice.issue_branch_id===body.branchId)
    g16Fail('G16_REMOTE_PICKUP_NOT_FOUND',404);
  // Stable grant order. Recheck both grants before idempotent receipt access.
  for(const branch of [invoice.issue_branch_id,body.branchId].sort())await g16BranchTx(tx,p,branch,'SALE');
  const source=await tx.query<{id:string;source_location_id:string}>(`SELECT l.id,l.source_location_id
    FROM invoice_lines l JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    WHERE l.shop_id=$1 AND l.invoice_id=$2 AND l.id=ANY($3::uuid[]) AND l.requires_delivery
      AND loc.branch_id=$4 AND loc.active AND loc.kind='SALEABLE'`,[shop,invoiceId,body.items.map(x=>x.invoiceLineId),body.branchId]);
  if(source.rows.length!==body.items.length)g16Fail('G16_REMOTE_PICKUP_LINE_DENIED',403);
  return orderIdempotent(tx,shop,p.actor.id,key,'g16_cashier_pickup:'+invoiceId,body,async()=>{
    if(body.handedOverOn!==new Date(Date.now()+6*3600000).toISOString().slice(0,10))
      g16Fail('G16_PICKUP_CURRENT_DATE_REQUIRED',422);
    const handoverId=await appendHandover(tx,shop,p.actor.id,invoiceId,{items:body.items,handedOverOn:body.handedOverOn},stock,{
      actorId:p.actor.id,actorRole:'CASHIER',sessionHash:p.sessionHash,authorityEpoch:epoch,issueBranchId:invoice.issue_branch_id,
      sourceLocationId:source.rows[0].source_location_id,crossBranch:true,
      originalLineBranches:Object.fromEntries(source.rows.map(x=>[x.id,body.branchId])),
      originalLineSources:Object.fromEntries(source.rows.map(x=>[x.id,x.source_location_id]))
    });
    return {invoiceId,branchId:body.branchId,handoverId,items:body.items};
  });
}
