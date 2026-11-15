/**
 * Framework-independent stock domain service.
 * A caller must supply the SAME tenant-scoped PostgreSQL transaction used for invoice,
 * payment, audit and idempotency posting. No Fastify, Hono, Node or HTTP dependency.
 */
import {
  lockProduct,lockStockCount,setStockPieces,recordSaleStock,
  saleMovementsForVoid,recordVoidStock,
  type StockTransaction,type ProductStockRow
} from './stock-repository.js';

export class StockError extends Error {
  constructor(public code:string,message:string,public statusCode=409){super(message);}
}
export const MAX_PIECES=1_000_000_000;
import {quantityToBaseUnits,type UnitCode} from '../shared/quantity-units.js';
export function piecesFromQuantity(quantity:string,unit:UnitCode='PCS'):number{
  try{
    const pieces=quantityToBaseUnits(quantity,unit);
    if(pieces<=0)throw new Error('INVALID_STOCK_QUANTITY');
    return pieces;
  }catch{
    const code=unit==='PCS'?'WHOLE_PIECES_REQUIRED':'INVALID_MEASURED_QUANTITY';
    throw new StockError(code,unit==='PCS'?'স্টকযুক্ত পণ্যের পরিমাণ পূর্ণ পিস হতে হবে':'পরিমাণ নির্বাচিত ইউনিটের নির্ভুলতার সঙ্গে মেলেনি',422);
  }
}
export type InvoiceStockLine={productId?:string;description:string;quantity:string;invoiceLineId:string;
  sellingFactor?:string|null;sellingUnitId?:string|null};

// Canonical row lock order avoids A/B vs B/A cashier deadlocks.
// Both successful debit and stock movement are atomic with invoice commit.
export async function applySaleStock(
  tx:StockTransaction,shopId:string,actorId:string,lines:InvoiceStockLine[]
){
  const ids=[...new Set(lines.flatMap(line=>line.productId?[line.productId]:[]))].sort();
  if(!ids.length)return;
  const products=new Map<string,ProductStockRow>();
  for(const id of ids){
    const product=await lockProduct(tx,shopId,id);
    if(!product)throw new StockError('PRODUCT_NOT_FOUND','এই দোকানে পণ্যটি পাওয়া যায়নি',422);
    if(!product.active)throw new StockError('PRODUCT_DISABLED','পণ্যটি বর্তমানে বন্ধ আছে',422);
    products.set(id,product);
  }
  for(const line of lines){
    if(!line.productId)continue; // Legacy free text never touches stock.
    const product=products.get(line.productId)!;
    if(line.description!==product.name)
      throw new StockError('PRODUCT_IDENTITY_MISMATCH','নির্বাচিত পণ্যের নাম পরিবর্তন হয়েছে; আবার পণ্যটি বেছে নিন',422);
    if(!product.track_stock)continue; // Product-level stock OFF: sell normally, no decrement.
    const qty=piecesFromQuantity(line.quantity,product.unit_code);
    const before=Number(product.stock_on_hand);
    if(before<qty)throw new StockError('INSUFFICIENT_STOCK',`পর্যাপ্ত স্টক নেই: ${product.name} — বিক্রয়যোগ্য স্টক চাওয়া পরিমাণের কম`);
    const after=before-qty;
    await setStockPieces(tx,shopId,product.id,after);
    await recordSaleStock(tx,shopId,actorId,product.id,qty,before,after,line.invoiceLineId);
    product.stock_on_hand=String(after);
  }
}

// Caller holds the invoice row FOR UPDATE and checks POSTED before invoking.
// Reverses exactly the original SALE movements, even if product tracking is now OFF.
export async function reverseInvoiceStock(
  tx:StockTransaction,shopId:string,actorId:string,billId:string
){
  const lines=await saleMovementsForVoid(tx,shopId,billId);
  const ids=[...new Set(lines.map(line=>line.product_id))].sort();
  const counts=new Map<string,number>();
  for(const id of ids){
    const current=await lockStockCount(tx,shopId,id);
    if(current===null)throw new StockError('PRODUCT_NOT_FOUND','স্টক ফেরতের পণ্যটি পাওয়া যায়নি');
    counts.set(id,current);
  }
  for(const line of lines){
    const qty=-Number(line.delta_pieces);
    const before=counts.get(line.product_id)!;
    const after=before+qty;
    if(!Number.isSafeInteger(qty)||qty<=0||after>MAX_PIECES)
      throw new StockError('STOCK_OVERFLOW','স্টক ফেরত দেওয়ার সীমা অতিক্রম করেছে');
    await setStockPieces(tx,shopId,line.product_id,after);
    await recordVoidStock(tx,shopId,actorId,line.product_id,qty,before,after,line.id,line.movement_id);
    counts.set(line.product_id,after);
  }
}
