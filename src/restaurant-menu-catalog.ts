/** REST-09F: read-only, tenant-scoped catalog menu lookup for KOT.
 * Only active, non-stock-tracked saleable menu foods, never ingredient costs.
 * Exact Product IDs and published Recipe availability are preserved to KOT.
 */
import {scopedTx} from './db.js';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';

export type RestaurantMenuProduct={id:string;name:string;unitPriceMinor:number;recipeMapped:boolean};
export function createRestaurantMenuCatalogReader(runTx:typeof scopedTx){
 return async (shopId:string,search:string,limit:number)=>{
  if(search.length>100||limit<1||limit>100||!Number.isInteger(limit))
   throw new RestaurantTicketError(422,'RESTAURANT_MENU_SEARCH_INVALID','Menu অনুসন্ধান অবৈধ');
  return runTx(shopId,async tx=>{
   const rows=await tx.query<{id:string;name:string;unit_price_minor:string;recipe_mapped:boolean}>(`
    SELECT p.id,p.name,p.unit_price_minor::text,
     EXISTS(SELECT 1 FROM public.restaurant_recipe_current c
      WHERE c.shop_id=p.shop_id AND c.menu_product_id=p.id) AS recipe_mapped
    FROM public.catalog_products p
    WHERE p.shop_id=$1 AND p.active=true AND p.track_stock=false
     AND p.unit_price_minor>0
     AND ($2::text='' OR p.name ILIKE '%'||$2||'%'
      OR p.sku ILIKE '%'||$2||'%')
    ORDER BY p.name ASC,p.id ASC
    LIMIT $3`,[shopId,search,limit+1]);
   const products:RestaurantMenuProduct[]=rows.rows.slice(0,limit).map(p=>{
    const price=Number(p.unit_price_minor);
    if(!Number.isSafeInteger(price)||price<1||
       typeof p.name!=='string'||!p.name.trim()||
       typeof p.id!=='string'||!p.id.trim()||
       typeof p.recipe_mapped!=='boolean')
     throw new RestaurantTicketError(409,'RESTAURANT_MENU_SOURCE_UNVERIFIED','Catalog Menu ও Recipe Source যাচাই হয়নি');
    return {id:p.id,name:p.name,unitPriceMinor:price,recipeMapped:p.recipe_mapped};
   });
   return {menuProducts:products,hasMore:rows.rows.length>limit};
  },{readOnly:true});
 };
}
export const readRestaurantMenuCatalog=createRestaurantMenuCatalogReader(scopedTx);
