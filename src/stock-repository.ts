/**
 * PostgreSQL stock repository. No HTTP/framework imports and no runtime Node APIs.
 * The transaction is supplied by the caller; this module never commits or opens a connection.
 * A future Hono adapter can reuse this contract with a compatible PostgreSQL transaction client.
 */
import type {PoolClient} from 'pg';

export type StockTransaction=Pick<PoolClient,'query'>;
export type ProductStockRow={
  id:string;name:string;active:boolean;track_stock:boolean;stock_on_hand:string;unit_code:import('../shared/quantity-units.js').UnitCode;
};
export type SoldStockRow={
  id:string;product_id:string;delta_pieces:string;movement_id:string;
};
export async function lockProduct(tx:StockTransaction,shopId:string,productId:string){
  const result=await tx.query<ProductStockRow>(
    'SELECT id,name,active,track_stock,unit_code,stock_on_hand::text AS stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,productId]
  );
  return result.rows[0]??null;
}
export async function setStockPieces(tx:StockTransaction,shopId:string,productId:string,count:number){
  return tx.query('UPDATE catalog_products SET stock_on_hand=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shopId,productId,count]);
}
export async function recordSaleStock(
  tx:StockTransaction,shopId:string,actorId:string,productId:string,
  qty:number,before:number,after:number,lineId:string
){
  return tx.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) VALUES($1,$2,$3,'SALE',$4,$5,$6,$7,$8)",
    [shopId,productId,actorId,-qty,before,after,'বিলের পণ্য বিক্রি',lineId]
  );
}
export async function saleMovementsForVoid(tx:StockTransaction,shopId:string,billId:string){
  const result=await tx.query<SoldStockRow>(
    `SELECT l.id,l.product_id,m.delta_pieces::text,m.id AS movement_id
     FROM invoice_lines l JOIN stock_movements m ON m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind='SALE'
     WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.product_id,l.line_no`,
    [shopId,billId]
  );
  return result.rows;
}
export async function lockStockCount(tx:StockTransaction,shopId:string,productId:string){
  const result=await tx.query<{stock_on_hand:string}>(
    'SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,productId]
  );
  return result.rows[0]?Number(result.rows[0].stock_on_hand):null;
}
export async function recordVoidStock(
  tx:StockTransaction,shopId:string,actorId:string,productId:string,
  qty:number,before:number,after:number,lineId:string,saleMovementId:string
){
  return tx.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,reverses_id) VALUES($1,$2,$3,'VOID',$4,$5,$6,$7,$8,$9)",
    [shopId,productId,actorId,qty,before,after,'বাতিল বিলের স্টক ফেরত',lineId,saleMovementId]
  );
}
