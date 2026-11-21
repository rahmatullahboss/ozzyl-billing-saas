import type {PoolClient} from 'pg';

/** Resolve installed authority independently from env switches. An ACTIVE shop
 * cannot fall back to the legacy global-stock exchange even if the runtime flag
 * is off. No lock/mutation here; original protected writers remain authoritative. */
export async function g10LocationAuthorityActive(tx:PoolClient,shopId:string):Promise<boolean>{
 const schema=await tx.query<{ready:boolean}>("SELECT to_regclass('public.g16_shop_authority') IS NOT NULL AS ready");
 if(!schema.rows[0]?.ready)return false;
 const mode=await tx.query<{mode:string}>("SELECT mode FROM public.g16_shop_authority WHERE shop_id=$1",[shopId]);
 return mode.rows[0]?.mode==='ACTIVE';
}
export async function readG10LocalQuoteStock(tx:PoolClient,input:{shopId:string;invoiceId:string;lineId:string;replacementProductId:string;actorId:string;role:'OWNER'|'CASHIER'}){
 const {shopId,invoiceId,lineId,replacementProductId,actorId,role}=input;
 const r=await tx.query<{locationId:string;branchId:string;availableBase:string;locationName:string}>(`
 SELECT loc.id AS "locationId",loc.branch_id AS "branchId",loc.name AS "locationName",
   COALESCE(s.physical_base-s.reserved_base,0)::text AS "availableBase"
 FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
 JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
 JOIN branches b ON b.shop_id=loc.shop_id AND b.id=loc.branch_id
 LEFT JOIN location_stock s ON s.shop_id=loc.shop_id AND s.location_id=loc.id AND s.product_id=$4
 WHERE l.shop_id=$1 AND l.invoice_id=$2 AND l.id=$3
   AND loc.active AND loc.kind='SALEABLE' AND b.active AND i.issue_branch_id=b.id
   AND ($6='OWNER' OR EXISTS(SELECT 1 FROM branch_memberships m WHERE m.shop_id=b.shop_id AND m.branch_id=b.id
     AND m.user_id=$5 AND m.active AND m.revoked_at IS NULL))
 `,[shopId,invoiceId,lineId,replacementProductId,actorId,role]);
 return r.rows[0]??null;
}
