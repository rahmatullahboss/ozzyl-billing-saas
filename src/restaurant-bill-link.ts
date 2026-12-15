/** REST-05: canonical Restaurant ticket -> existing /bills, NEVER a second writer.
 * All checks/links run inside the *same* scoped invoice transaction, after
 * the original idempotency ledger lock and before any invoice/payment/stock write.
 */
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {HttpError} from './http-error.js';
import {requireRestaurantTransactionalActivation,type RestaurantTxActor} from './restaurant-transactional-access.js';
import {restaurantDeploymentReady} from './restaurant-setting-repository.js';
import {assertRestaurantRecipeSaleSafeTx} from './restaurant-recipe-sale-guard.js';

type RestaurantSource={ticketId:string;expectedVersion:number;confirmedPricing:true};
type CheckoutLine={
 description:string;quantity:string;unitPriceMinor:number;productId?:string;
 sellingUnitId?:string;bundleRecipeId?:string;scaleBarcode?:string;
 serialNumbers?:string[];physicalPackIds?:string[];saveToCatalog?:boolean
};
const fail=(code:string,message:string):never=>{throw new HttpError(409,code,message)};
export const restaurantBillLinkDeploymentEnabled=()=>process.env.OZZYL_RESTAURANT_BILL_LINK_ENABLED==='true';

export async function prepareRestaurantBillLinkTx(tx:PoolClient,actor:RestaurantTxActor,
  source:RestaurantSource,lines:CheckoutLine[]){
 if(!restaurantDeploymentReady()||!restaurantBillLinkDeploymentEnabled())
   throw new HttpError(503,'RESTAURANT_BILL_LINK_DISABLED','Restaurant থেকে বিল পোস্টিং এখনো চালু হয়নি');
 await requireRestaurantTransactionalActivation(tx,actor,false);
 const lock=await tx.query<{id:string;version:string;status:string}>(
  'SELECT id,version::text,status FROM public.restaurant_tickets WHERE shop_id=$1 AND id=$2 FOR UPDATE',
  [actor.shopId,source.ticketId]);
 const current=lock.rows[0];
 if(!current)throw new HttpError(404,'RESTAURANT_TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
 if(current.status==='BILLED')fail('RESTAURANT_TICKET_ALREADY_BILLED','এই টিকিট থেকে আগে বিল করা হয়েছে');
 if(current.status!=='BILL_REQUESTED')fail('RESTAURANT_TICKET_NOT_READY','টিকিট বিলের অনুরোধ অবস্থায় নেই');
 if(current.version!==String(source.expectedVersion))fail('RESTAURANT_TICKET_REVISION_STALE','টিকিট পরিবর্তিত হয়েছে, আবার যাচাই করুন');
 if(lines.length>50||lines.length<1)fail('RESTAURANT_BILL_LINE_COUNT','টিকিটে ১–৫০ আইটেম থাকতে হবে');
 const items=await tx.query<{id:string;product_id:string|null;name_snapshot:string;qty:number;status:string}>(
  "SELECT id,product_id,name_snapshot,qty,status FROM public.restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2 AND status<>'VOIDED' ORDER BY created_at,id LIMIT 51",
  [actor.shopId,source.ticketId]);
 if(items.rows.length!==lines.length)fail('RESTAURANT_BILL_ITEMS_CHANGED','টিকিটের আইটেম পুনরায় যাচাই করুন');
 const productIds:string[]=[];
 for(let i=0;i<items.rows.length;i++){
  const item=items.rows[i],line=lines[i];
  if(item.name_snapshot!==line.description||item.product_id!==(line.productId??null)||
    String(item.qty)!==line.quantity)
    fail('RESTAURANT_BILL_ITEMS_CHANGED','টিকিটের লাইন, পরিমাণ বা পণ্য বদলে গেছে');
  if(line.saveToCatalog||line.sellingUnitId||line.bundleRecipeId||line.scaleBarcode||
    line.serialNumbers?.length||line.physicalPackIds?.length)
    fail('RESTAURANT_BILL_UNSUPPORTED_VARIANT','Restaurant টিকিটে এই বিশেষ ইউনিট বা পণ্য অপশন অনুমোদিত নয়');
  if(!Number.isSafeInteger(line.unitPriceMinor)||line.unitPriceMinor<=0)
    fail('RESTAURANT_BILL_PRICE_REQUIRED','প্রতিটি খাবারের বর্তমান মূল্য যাচাই করুন');
  if(item.product_id)productIds.push(item.product_id);
 }
 // Catalog-linked lines must use the exact currently active store price.
 // Unlinked ticket items require an affirmative, manually entered price.
 if(productIds.length){
  const products=await tx.query<{id:string;unit_price_minor:string;active:boolean}>(
   'SELECT id,unit_price_minor::text,active FROM public.catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[]) FOR SHARE',
   [actor.shopId,[...new Set(productIds)].sort()]);
  const byId=new Map(products.rows.map(p=>[p.id,p]));
  for(const line of lines){
   if(!line.productId)continue;
   const catalog=byId.get(line.productId);
   if(!catalog||!catalog.active||catalog.unit_price_minor!==String(line.unitPriceMinor))
    fail('RESTAURANT_CATALOG_PRICE_CHANGED','মেনুর বর্তমান মূল্য পরিবর্তিত হয়েছে, আবার যাচাই করুন');
  }
 }
  const recipePrepared=await assertRestaurantRecipeSaleSafeTx(tx,actor.shopId,productIds,source.ticketId);
 const snapshot=createHash('sha256').update(JSON.stringify({
  shopId:actor.shopId,ticketId:source.ticketId,version:source.expectedVersion,
  items:items.rows.map(x=>({id:x.id,productId:x.product_id,name:x.name_snapshot,qty:x.qty,status:x.status})),
  lines:lines.map(x=>({description:x.description,quantity:x.quantity,productId:x.productId??null,unitPriceMinor:x.unitPriceMinor}))
 })).digest('hex');
 return {ticketId:source.ticketId,version:source.expectedVersion,snapshot,recipePrepared};
}

export async function finishRestaurantBillLinkTx(tx:PoolClient,actor:RestaurantTxActor,
 prepared:{ticketId:string;version:number;snapshot:string;recipePrepared?:boolean},invoiceId:string){
 const result=await tx.query(
  `UPDATE public.restaurant_tickets
      SET status='BILLED',closed_by=$3,closed_at=transaction_timestamp(),
          updated_at=transaction_timestamp(),version=version+1
    WHERE shop_id=$1 AND id=$2 AND status='BILL_REQUESTED' AND version=$4
    RETURNING id`,
  [actor.shopId,prepared.ticketId,actor.id,prepared.version]);
 if(result.rowCount!==1)fail('RESTAURANT_TICKET_REVISION_STALE','টিকিটের বিলিং অবস্থা পরিবর্তিত হয়েছে');
 await tx.query(`INSERT INTO public.restaurant_ticket_bill_links
  (shop_id,ticket_id,invoice_id,ticket_version,snapshot_sha256,linked_by)
  VALUES($1,$2,$3,$4,$5,$6)`,[actor.shopId,prepared.ticketId,invoiceId,prepared.version,prepared.snapshot,actor.id]);
 await tx.query(`INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
   VALUES($1,$2,'RESTAURANT_TICKET_BILLED',$3,$4::jsonb)`,
   [actor.shopId,actor.id,invoiceId,JSON.stringify({ticketId:prepared.ticketId,ticketVersion:prepared.version,snapshotSha256:prepared.snapshot})]);
 if(prepared.recipePrepared){
   const role=(actor as RestaurantTxActor&{role?:string}).role;
   if(role!=='OWNER'&&role!=='CASHIER')
     fail('RESTAURANT_FOOD_SOLD_ACTOR_MISSING','মূল Restaurant Billing Role পাওয়া যায়নি');
   // Fully prepared KOT was validated before original invoice creation. The
   // owner/cashier source is rechecked by SQL347 in this same bill transaction.
   const recorded=await tx.query<{classified:number}>(`
     SELECT public.restaurant_classify_prepared_food_sold(
       $1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text) AS classified`,
     [actor.shopId,prepared.ticketId,invoiceId,actor.id,actor.sessionHash,role]);
   if(!recorded.rows[0]||!Number.isInteger(recorded.rows[0].classified)||
       recorded.rows[0].classified<1)
     fail('RESTAURANT_FOOD_SOLD_CLASSIFICATION_MISSING','রান্নার Stock ও বিক্রির Audit মেলেনি');
 }
}