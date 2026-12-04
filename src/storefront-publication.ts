import type {PoolClient} from 'pg';
import {HttpError} from './http-error.js';

// Call only inside an authorized OWNER catalog transaction. An omitted preference
// for a new product follows the shop default; existing products require an explicit choice.
export async function setProductStorefrontPublication(
  tx:PoolClient,shopId:string,actorId:string,productId:string,published?:boolean
):Promise<boolean>{
  const product=await tx.query(
    'SELECT active,unit_code,storefront_published FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,productId]);
  if(!product.rowCount)throw new HttpError(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
  const row=product.rows[0];
  const eligible=row.active===true&&row.unit_code==='PCS';
  if(published===true&&!eligible)throw new HttpError(422,'PRODUCT_NOT_ELIGIBLE','শুধু সক্রিয় পিসভিত্তিক পণ্য অনলাইনে প্রকাশ করা যাবে');
  let next=published;
  if(next===undefined){
    if(!eligible)return false;
    const setting=await tx.query('SELECT storefront_auto_publish,storefront_enabled FROM shops WHERE id=$1',[shopId]);
    next=setting.rows[0]?.storefront_auto_publish===true&&setting.rows[0]?.storefront_enabled===true;
  }
  if(row.storefront_published!==next){
    await tx.query('UPDATE catalog_products SET storefront_published=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',
      [shopId,productId,next]);
    await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOREFRONT_PRODUCT_PUBLISHED',$3,$4::jsonb)",
      [shopId,actorId,productId,JSON.stringify({published:next,automatic:published===undefined})]);
  }
  return next;
}
