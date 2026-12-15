/** REST-09H: one canonical invoice for ALREADY prepared Recipe menu items.
 * This code never writes ingredient stock or a synthetic Menu Product SALE.
 * It creates only the authenticated G16 payment provenance context after
 * proving the original current-transaction Restaurant invoice and prep source.
 * Full restaurant billing remains separately default OFF.
 */
import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';
import {g16RuntimeEnabled,type G16BillContext} from './branch/g16-immediate-sale.js';

type Tx=Pick<PoolClient,'query'>;
type Actor={id:string;role:'OWNER'|'CASHIER'};
type Line={invoiceLineId:string;productId?:string|null};
type FinanceSource={branchId:string;sourceLocationId:string};
const deny=(code:string,status=409):never=>{
 throw new HttpError(status,code,'Restaurant Recipe-এর মূল KOT/G16 Stock ও Invoice source যাচাই হয়নি');
};
export async function attestG16PreparedRestaurantMenuTx(
 tx:Tx,shopId:string,actor:Actor,sessionHash:string|null,invoiceId:string,
 sourceLocationId:string|undefined,financeSource:FinanceSource|null,
 sourceTicketId:string,lines:readonly Line[]
):Promise<G16BillContext>{
 // Keep verified non-null source identities available throughout the TX.
 if(!financeSource||!sourceLocationId||!sessionHash)
  throw new HttpError(403,'RESTAURANT_G16_SOURCE_REQUIRED',
   'Restaurant Recipe-এর মূল KOT/G16 Stock ও Invoice source যাচাই হয়নি');
 if(!g16RuntimeEnabled()||financeSource.sourceLocationId!==sourceLocationId||
    sessionHash.length<16||!invoiceId||!sourceTicketId||
    lines.length<1||lines.length>50)
  deny('RESTAURANT_G16_SOURCE_REQUIRED',403);
 const authority=await tx.query<{mode:string;epoch:string}>(
  'SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
 const activeAuthority=authority.rows[0];
 if(!activeAuthority||activeAuthority.mode!=='ACTIVE'||!activeAuthority.epoch)
  deny('RESTAURANT_G16_ACTIVE_REQUIRED',403);
 await tx.query('SELECT public.g16_assert_actor($1,$2,$3,$4,false)',
   [shopId,actor.id,sessionHash,actor.role]);
 const loc=await tx.query<{branch_id:string}>(`
   SELECT l.branch_id FROM inventory_locations l
   JOIN branches b ON b.shop_id=l.shop_id AND b.id=l.branch_id
   WHERE l.shop_id=$1 AND l.id=$2 AND l.kind='SALEABLE'
     AND l.active AND b.active AND l.branch_id IS NOT NULL`,[shopId,sourceLocationId]);
 if(loc.rows.length!==1||loc.rows[0].branch_id!==financeSource.branchId)
  deny('RESTAURANT_G16_LOCATION_OR_BRANCH_CHANGED',403);
 await tx.query('SELECT public.g16_lock_active_branch($1,$2,$3,$4)',
  [shopId,financeSource.branchId,actor.id,actor.role]);
 const ticket=await tx.query<{status:string}>(`
   SELECT status FROM restaurant_tickets
   WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shopId,sourceTicketId]);
 if(ticket.rows[0]?.status!=='BILL_REQUESTED')
  deny('RESTAURANT_G16_TICKET_NOT_READY');
 const batchLocations=await tx.query<{id:string;source_location_id:string;missing_gl:string}>(`
   SELECT b.id,b.source_location_id,
     CASE WHEN l.batch_id IS NULL THEN '1' ELSE '0' END AS missing_gl
   FROM restaurant_preparation_batches b
   LEFT JOIN restaurant_preparation_journal_links l
     ON l.shop_id=b.shop_id AND l.batch_id=b.id
   WHERE b.shop_id=$1 AND b.ticket_id=$2
   ORDER BY b.id LIMIT 201`,[shopId,sourceTicketId]);
 if(batchLocations.rows.length<1||batchLocations.rows.length>200||
    batchLocations.rows.some(b=>b.source_location_id!==sourceLocationId||b.missing_gl!=='0'))
  deny('RESTAURANT_G16_PREP_LOCATION_OR_GL_UNVERIFIED');
 const lineIds=lines.map(l=>l.invoiceLineId);
 if(new Set(lineIds).size!==lineIds.length||lines.some(l=>!l.productId))
  deny('RESTAURANT_G16_INVOICE_LINE_IDENTITY_INVALID');
 const all=await tx.query<{id:string;product_id:string;track_stock:boolean;
   line_xid:string;invoice_xid:string;cashier_user_id:string;
   status:string;issue_branch_id:string;unit_code:string;
   selling_unit_id:string|null;bundle_base_factor:string|null;
   scale_base_units:string|null;serial_profile:boolean}>(`
  SELECT l.id,l.product_id,p.track_stock,l.xmin::text AS line_xid,
   i.xmin::text AS invoice_xid,i.cashier_user_id,i.status,i.issue_branch_id,
   l.unit_code,l.selling_unit_id,l.bundle_base_factor::text,l.scale_base_units::text,
   EXISTS(SELECT 1 FROM electronics_product_profiles ep
    WHERE ep.shop_id=p.shop_id AND ep.product_id=p.id AND ep.serial_tracking_enabled)
    AS serial_profile
  FROM invoice_lines l
  JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
  JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
  JOIN restaurant_recipe_current r ON r.shop_id=p.shop_id AND r.menu_product_id=p.id
  WHERE l.shop_id=$1 AND i.id=$2 ORDER BY l.line_no,l.id LIMIT 51`,
  [shopId,invoiceId]);
 const current=await tx.query<{xid:string}>('SELECT pg_current_xact_id()::text AS xid');
 const xid=current.rows[0]?.xid;
 if(!xid||all.rows.length!==lines.length||all.rows.length>50)
  deny('RESTAURANT_G16_INVOICE_SCOPE_INVALID');
 const expected=new Map(lines.map(l=>[l.invoiceLineId,l.productId]));
 for(const l of all.rows){
  if(!expected.has(l.id)||expected.get(l.id)!==l.product_id||
     l.track_stock!==false||l.unit_code!=='PCS'||
     l.line_xid!==xid||l.invoice_xid!==xid||
     l.cashier_user_id!==actor.id||l.status!=='POSTED'||
     l.issue_branch_id!==financeSource.branchId||l.selling_unit_id!==null||
     l.bundle_base_factor!==null||l.scale_base_units!==null||l.serial_profile)
   deny('RESTAURANT_G16_MENU_INVOICE_DRIFT');
 }
 const already=await tx.query<{count:string}>(`
  SELECT count(*)::text AS count FROM stock_movements
  WHERE shop_id=$1 AND invoice_line_id=ANY($2::uuid[])`,[shopId,lineIds]);
 if(already.rows[0]?.count!=='0')
  deny('RESTAURANT_G16_DOUBLE_DEDUCTION_DENIED');
 return {sourceLocationId,authorityEpoch:activeAuthority.epoch,
  actorId:actor.id,actorRole:actor.role,sessionHash,invoiceId};
}
