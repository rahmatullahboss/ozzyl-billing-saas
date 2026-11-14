import type {PoolClient} from 'pg';
import type {ManufacturerBarcode} from '../shared/barcode-standards.js';
/** Caller owns the same tenant-scoped transaction as the product writer. */
export async function replaceManufacturerBarcodes(
  tx:PoolClient,shopId:string,productId:string,aliases:readonly ManufacturerBarcode[],actorId:string
){
  const old=await tx.query('SELECT gtin14 FROM product_barcode_aliases WHERE shop_id=$1 AND product_id=$2 ORDER BY gtin14',[shopId,productId]);
  const before=old.rows.map(x=>String(x.gtin14));
  const after=aliases.map(x=>x.gtin14).sort();
  if(JSON.stringify(before)===JSON.stringify(after))return;
  await tx.query('DELETE FROM product_barcode_aliases WHERE shop_id=$1 AND product_id=$2',[shopId,productId]);
  for(const alias of aliases){
    await tx.query('INSERT INTO product_barcode_aliases(shop_id,product_id,code,gtin14) VALUES($1,$2,$3,$4)',
      [shopId,productId,alias.code,alias.gtin14]);
  }
  await tx.query(
    "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'PRODUCT_MANUFACTURER_BARCODES_CHANGED',$3,$4::jsonb)",
    [shopId,actorId,productId,JSON.stringify({before,after})]
  );
}
