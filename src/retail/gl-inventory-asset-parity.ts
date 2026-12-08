/** GL05P: read-only completed Dhaka-day inventory source vs booked GL position.
 * Uses the existing strict GL04 source-valuations scanner. Numeric equality
 * NEVER establishes journal receipt/source coverage or a certified GL balance.
 */
import type {PoolClient} from 'pg';
import {loadHistoricalOpeningInventory} from './cogs-historical-valuation.js';
import {loadSupplierSettlementReviewTx} from './gl-supplier-settlement-review.js';
import {loadPurchaseReceiptApSourceScopeTx} from './gl-purchase-receipt-ap-source-scope.js';
export type InventoryBookRow={
 accountId:string|null;accountRevision:string|null;mappingRevision:string|null;
 accountValid:boolean;hasMapping:boolean;journalCount:string|null;
 auditedJournalCount:string|null;debitMinor:string|null;creditMinor:string|null;
 bookedAssetMinor:string|null;otherCogsAssetAccounts:string|null;scanOverflow:boolean
};
type Physical={
 through:string;cutoff:string;completeDay:boolean;state:string;
 scannedProducts:number;totalProducts:string;knownProducts:number|null;
 unknownProducts:number|null;exactAssetMinor:string|null;
};
export type InventoryAssetParityStatus='SOURCE_SCAN_INCOMPLETE'|'ACCOUNT_MAPPING_MISSING'|
 'ACCOUNT_MAPPING_STALE'|'BOOKED_JOURNAL_SCAN_OVERFLOW'|
 'NO_BOOKED_INVENTORY_ASSET'|'POSTED_JOURNAL_AUDIT_MISSING'|
 'COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS'|'NUMERIC_DIFFERENCE'|
 'NUMERIC_PARITY_ONLY_UNCERTIFIED';
const u=/^(0|[1-9][0-9]*)$/,i=/^(0|-?[1-9][0-9]*)$/;
const num=(n:unknown,mayNegative=false):bigint=>{
 if(typeof n!=='string'||!(mayNegative?i:u).test(n))throw Error('GL05P_INVALID_MONEY');
 const value=BigInt(n);
 if(value>9223372036854775807n||value< -9223372036854775808n)throw Error('GL05P_MONEY_OVERFLOW');
 return value;
};
const nonnegative=(n:string|null)=>n===null?null:num(n);
export function projectInventoryAssetParity(physical:Physical,book:InventoryBookRow){
 const sourceReady=physical.completeDay===true&&physical.state==='COMPLETE_SCAN'&&
  physical.unknownProducts===0&&physical.knownProducts===physical.scannedProducts&&
  String(physical.scannedProducts)===physical.totalProducts&&
  physical.exactAssetMinor!==null;
 const knownAsset=physical.exactAssetMinor!==null?num(physical.exactAssetMinor):null;
 const mapped=book.hasMapping===true&&book.accountValid===true&&Boolean(book.accountId);
 let amount:bigint|null=null,diff:bigint|null=null;
 if(book.journalCount!==null&&book.auditedJournalCount!==null&&
  book.debitMinor!==null&&book.creditMinor!==null&&book.bookedAssetMinor!==null){
  const deb=nonnegative(book.debitMinor)!,cred=nonnegative(book.creditMinor)!;
  const balance=num(book.bookedAssetMinor,true),count=nonnegative(book.journalCount)!,
    audit=nonnegative(book.auditedJournalCount)!;
  if(audit>count||deb-cred!==balance)throw Error('GL05P_BOOKED_SOURCE_INCONSISTENT');
  amount=balance;
  if(sourceReady&&mapped&&count>0n&&audit===count&&
    book.otherCogsAssetAccounts==='0'&&!book.scanOverflow)
   diff=knownAsset!-balance;
 }
 const extra=nonnegative(book.otherCogsAssetAccounts);
 let status:InventoryAssetParityStatus='SOURCE_SCAN_INCOMPLETE';
 if(!sourceReady)status='SOURCE_SCAN_INCOMPLETE';
 else if(!book.hasMapping)status='ACCOUNT_MAPPING_MISSING';
 else if(!mapped)status='ACCOUNT_MAPPING_STALE';
 else if(book.scanOverflow)status='BOOKED_JOURNAL_SCAN_OVERFLOW';
 else if(!book.journalCount||num(book.journalCount)===0n)status='NO_BOOKED_INVENTORY_ASSET';
 else if(book.auditedJournalCount===null||num(book.auditedJournalCount)<num(book.journalCount))
  status='POSTED_JOURNAL_AUDIT_MISSING';
 else if(extra===null||extra>0n)status='COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS';
 else if(diff===null||diff!==0n)status='NUMERIC_DIFFERENCE';
 else status='NUMERIC_PARITY_ONLY_UNCERTIFIED';
 return {mode:'INVENTORY_ASSET_NUMERIC_PARITY_READONLY' as const,status,
  through:physical.through,cutoff:physical.cutoff,scope:'SHOP_GLOBAL_TRACKED_COHORT' as const,
  sourceScanState:physical.state,completeDay:physical.completeDay,
  trackedProducts:physical.totalProducts,unknownProducts:physical.unknownProducts,
  verifiedOnlySourceAssetMinor:sourceReady?knownAsset!.toString():null,
  mappedAccountId:book.accountId,accountValid:book.accountValid,mappingRevision:book.mappingRevision,
  postedInventoryJournalCount:book.journalCount,postedAuditedCount:book.auditedJournalCount,
  bookedInventoryAssetMinor:book.scanOverflow||book.journalCount===null||
   num(book.journalCount)===0n?null:amount?.toString()??null,
  differenceMinor:book.scanOverflow?null:diff?.toString()??null,
  allSourceProductsVerified:sourceReady,bookedAmountVsSourceEqual:status==='NUMERIC_PARITY_ONLY_UNCERTIFIED',
  inventoryAssetBalanceReconciled:false as const,sourceJournalsFullyCovered:false as const,
  returnsCovered:false as const,openingLedgerImported:false as const,
  financialStatementsCertified:false as const,canPostJournal:false as const
 };
}
export async function loadInventoryAssetParityTx(tx:PoolClient,shopId:string){
 const date=(await tx.query<{day:string}>(`SELECT to_char(
  (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date-1,
  'YYYY-MM-DD') AS day`)).rows[0]?.day;
 if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('GL05P_INVALID_COMPLETED_DAY');
 const physical=await loadHistoricalOpeningInventory(tx,shopId,date);
 const mapped=await tx.query<InventoryBookRow>(`SELECT
  account_id AS "accountId",account_revision AS "accountRevision",
  mapping_revision AS "mappingRevision",account_valid AS "accountValid",
  has_mapping AS "hasMapping",journal_count::text AS "journalCount",
  audited_journal_count::text AS "auditedJournalCount",
  debit_minor AS "debitMinor",credit_minor AS "creditMinor",
  booked_asset_minor AS "bookedAssetMinor",
  other_cogs_asset_accounts::text AS "otherCogsAssetAccounts",
  scan_overflow AS "scanOverflow"
  FROM public.g17_inventory_asset_posted_position($1::uuid,$2::date)`,[shopId,date]);
 if(mapped.rows.length!==1)throw Error('GL05P_BOOKED_POSITION_INCONSISTENT');
 const supplierSettlement=await loadSupplierSettlementReviewTx(tx,shopId,date);
 const purchaseAp=await loadPurchaseReceiptApSourceScopeTx(tx,shopId,date);
 return {...projectInventoryAssetParity(physical,mapped.rows[0]),
  supplierSettlementSourceReview:supplierSettlement,
  purchaseReceiptApSourceScope:purchaseAp};
}
