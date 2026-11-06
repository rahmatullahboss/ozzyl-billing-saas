import type {StockTransaction} from './stock-repository.js';
import type {InvoiceStockLine} from './stock.js';
import type {TrackedOrderHandoverLineInput} from '../shared/order-delivery-contract.js';

/** Every call runs inside the caller's tenant-scoped PostgreSQL transaction. */
export type OrderStockTransaction=StockTransaction;
export type ImmediateStockLine=InvoiceStockLine;
export type TrackedHandoverItem=TrackedOrderHandoverLineInput;
export interface OrderStockBalance {
  productId:string;
  physicalPieces:number;
  reservedPieces:number;
  availablePieces:number;
}
export interface ReservationResult {
  invoiceId:string;
  reservedByLine:Array<{invoiceLineId:string;productId:string;pieces:number}>;
}
export interface HandoverResult {
  invoiceId:string;
  handoverId:string;
  replayed:boolean;
  items:Array<{invoiceLineId:string;handoverLineId:string;quantity:string;stockPieces:number}>;
}
export interface CancellationStockResult {
  invoiceId:string;
  releasedByProduct:Array<{productId:string;pieces:number}>;
  alreadyReleased:boolean;
}
