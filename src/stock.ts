import type {PoolClient} from 'pg';

export class StockError extends Error {
  constructor(public code:string,message:string,public statusCode=409){super(message);}
}
export const MAX_PIECES=1_000_000_000;
export function piecesFromQuantity(quantity:string):number {
  if(!/^(?:0|[1-9][0-9]*)(?:\.0{1,3})?$/.test(quantity)) throw new StockError('WHOLE_PIECES_REQUIRED','স্টকযুক্ত পণ্যের পরিমাণ পূর্ণ পিস হতে হবে',422);
  const pieces=Number(quantity);
  if(!Number.isSafeInteger(pieces)||pieces<=0||pieces>MAX_PIECES) throw new StockError('WHOLE_PIECES_REQUIRED','স্টকযুক্ত পণ্যের পরিমাণ সঠিক নয়',422);
  return pieces;
}
export type InvoiceStockLine={productId?:string;description:string;quantity:string;invoiceLineId:string};
type ProductRow={id:string;name:string;active:boolean;track_stock:boolean;stock_on_hand:string};

// Acquires row locks in canonical product-id order, including duplicate lines for a product.
// All operations run inside the SAME transaction as invoices, payments and idempotency.
export async function applySaleStock(tx:PoolClient,shopId:string,actorId:string,lines:InvoiceStockLine[]) {
  const ids=[...new Set(lines.flatMap(l=>l.productId?[l.productId]:[]))].sort();
  if(!ids.length)return;
  const products=new Map<string,ProductRow>();
  for(const id of ids){
    const row=await tx.query<ProductRow>(
      'SELECT id,name,active,track_stock,stock_on_hand::text AS stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,id]
    );
    if(!row.rowCount)throw new StockError('PRODUCT_NOT_FOUND','এই দোকানে পণ্যটি পাওয়া যায়নি',422);
    const product=row.rows[0];
    if(!product.active)throw new StockError('PRODUCT_DISABLED','পণ্যটি বর্তমানে বন্ধ আছে',422);
    products.set(id,product);
  }
  for(const line of lines){
    if(!line.productId)continue; // Legacy free-text never decrements stock.
    const product=products.get(line.productId)!;
    if(line.description!==product.name) throw new StockError('PRODUCT_IDENTITY_MISMATCH','নির্বাচিত পণ্যের নাম পরিবর্তন হয়েছে; আবার পণ্যটি বেছে নিন',422);
    if(!product.track_stock)continue; // Explicit untracked catalog selection is safe.
    const qty=piecesFromQuantity(line.quantity);
    const before=Number(product.stock_on_hand);
    if(before<qty)throw new StockError('INSUFFICIENT_STOCK',`পর্যাপ্ত স্টক নেই: ${product.name} — আছে ${before} পিস, চেয়েছেন ${qty} পিস`);
    const after=before-qty;
    await tx.query('UPDATE catalog_products SET stock_on_hand=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shopId,product.id,after]);
    await tx.query(
      "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) VALUES($1,$2,$3,'SALE',$4,$5,$6,$7,$8)",
      [shopId,product.id,actorId,-qty,before,after,'বিলের পণ্য বিক্রি',line.invoiceLineId]
    );
    product.stock_on_hand=String(after);
  }
}

export async function reverseInvoiceStock(tx:PoolClient,shopId:string,actorId:string,billId:string) {
  const lines=await tx.query<{id:string;product_id:string;delta_pieces:string;movement_id:string}>(
    `SELECT l.id,l.product_id,m.delta_pieces::text,m.id AS movement_id
     FROM invoice_lines l JOIN stock_movements m ON m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind='SALE'
     WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.product_id,l.line_no`,[shopId,billId]
  );
  const ids=[...new Set(lines.rows.map(l=>l.product_id))].sort();
  const count=new Map<string,number>();
  for(const id of ids){
    const r=await tx.query<{stock_on_hand:string}>('SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,id]);
    if(!r.rowCount)throw new StockError('PRODUCT_NOT_FOUND','স্টক ফেরতের পণ্যটি পাওয়া যায়নি');
    count.set(id,Number(r.rows[0].stock_on_hand));
  }
  for(const line of lines.rows){
    const qty=-Number(line.delta_pieces);
    const before=count.get(line.product_id)!;
    const after=before+qty;
    if(after>MAX_PIECES)throw new StockError('STOCK_OVERFLOW','স্টক ফেরত দেওয়ার সীমা অতিক্রম করেছে',409);
    await tx.query('UPDATE catalog_products SET stock_on_hand=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shopId,line.product_id,after]);
    await tx.query(
      "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,reverses_id) VALUES($1,$2,$3,'VOID',$4,$5,$6,$7,$8,$9)",
      [shopId,line.product_id,actorId,qty,before,after,'বাতিল বিলের স্টক ফেরত',line.id,line.movement_id]
    );
    count.set(line.product_id,after);
  }
}
