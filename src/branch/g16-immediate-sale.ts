/**
 * G16 P0 isolated bridge: the ORIGINAL invoice/payment/idempotency transaction
 * remains the only posting transaction. No second database connection or
 * location-stock writer. Active shops require a verified SALEABLE branch
 * source, immutable invoice line, current session and narrow DB definer.
 *
 * This is NOT a general branch-order adapter: tracked reservations, GRN,
 * returns, refunds, bundles and scaling stay fail-closed on G16 ACTIVE.
 */
import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';
type Tx=Pick<PoolClient,'query'>;
type ImmediateLine={invoiceLineId:string;productId?:string|null};
export type G16BillContext=Readonly<{
  sourceLocationId:string;
  authorityEpoch:string;
  actorId:string;
  actorRole:'OWNER'|'CASHIER';
  sessionHash:string;
  invoiceId:string;
}>;
const fail=(code:string,status=409):never=>{throw new HttpError(status,code,'G16: '+code);};
/** Postgres constraints/permission failures are business errors, not HTTP 500s.
 * Never expose arbitrary SQL error text, table names or session identities.
 */
function g16DatabaseError(error:unknown):never{
  const e=error as {code?:string;message?:string};
  const status=e.code==='42501'?403:
    e.code==='23514'||e.code==='23505'?409:0;
  if(status){
    if(e.code==='23514'&&e.message==='PHARMACY_BATCH_MRP_EXCEEDED')throw new HttpError(409,e.message,'নির্বাচিত ব্যাচের MRP-এর বেশি দাম। মূল্য কমান অথবা আলাদা লাইনে বিক্রি করুন।');
    const safe=typeof e.message==='string'&&/^G16_[A-Z0-9_]{3,90}$/.test(e.message)
      ?e.message:(status===403?'G16_POSTING_DENIED':'G16_STOCK_OR_INVOICE_CONFLICT');
    return fail(safe,status);
  }
  throw error;
}
export const g16RuntimeEnabled=()=>process.env.OZZYL_G16_RUNTIME_ENABLED==='true';
/**
 * Resolve the original issuing/collection branch BEFORE the original invoice
 * and payment INSERTs. Finance guards check both at BEFORE INSERT.
 * The active-branch lock remains held by this canonical transaction.
 */
export async function prepareG16ImmediateFinanceSourceTx(
  tx:Tx,shopId:string,actor:{id:string;role:'OWNER'|'CASHIER'},
  sessionHash:string|null,sourceLocationId:string|undefined
):Promise<{branchId:string;sourceLocationId:string}|null>{
  if(!g16RuntimeEnabled()){
    if(sourceLocationId)fail('G16_LOCATION_RUNTIME_DISABLED',403);
    return null;
  }
  const authority=await tx.query<{mode:string}>(
    'SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
  if(authority.rows[0]?.mode!=='ACTIVE'){
    if(sourceLocationId)fail('G16_LOCATION_STOCK_NOT_ACTIVE');
    return null;
  }
  if(!sourceLocationId||!sessionHash||sessionHash.length<16)
    fail('G16_LOCATION_AND_SESSION_REQUIRED',403);
  try{
    await tx.query('SELECT public.g16_assert_actor($1,$2,$3,$4,false)',
      [shopId,actor.id,sessionHash,actor.role]);
    const location=await tx.query<{branch_id:string}>(`
      SELECT branch_id FROM inventory_locations
      WHERE shop_id=$1 AND id=$2 AND kind='SALEABLE'
        AND active=true AND branch_id IS NOT NULL`,[shopId,sourceLocationId]);
    if(!location.rows[0])fail('G16_BILL_SALEABLE_LOCATION_REQUIRED',403);
    const branchId=location.rows[0].branch_id;
    await tx.query('SELECT public.g16_lock_active_branch($1,$2,$3,$4)',
      [shopId,branchId,actor.id,actor.role]);
    return {branchId,sourceLocationId:sourceLocationId!};
  }catch(error){return g16DatabaseError(error);}
}
export async function maybePostG16ImmediateSaleTx(
  tx:Tx,shopId:string,
  actor:{id:string;role:'OWNER'|'CASHIER'},sessionHash:string|null,
  invoiceId:string,sourceLocationId:string|undefined,
  lines:readonly ImmediateLine[]
):Promise<G16BillContext|null>{
  if(!g16RuntimeEnabled()){
    if(sourceLocationId)fail('G16_LOCATION_RUNTIME_DISABLED',403);
    return null;
  }
  const a=await tx.query<{mode:string;epoch:string}>(
    'SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1',
    [shopId]);
  if(a.rows[0]?.mode!=='ACTIVE'){
    if(sourceLocationId)fail('G16_LOCATION_STOCK_NOT_ACTIVE');
    return null;
  }
  if(!sourceLocationId||!sessionHash||sessionHash.length<16)
    return fail('G16_LOCATION_AND_SESSION_REQUIRED',403);
  if(!lines.length||lines.some(l=>!l.productId))
    fail('G16_TRACKED_PRODUCT_LINES_ONLY');
  const unique=new Set(lines.map(l=>l.invoiceLineId));
  if(unique.size!==lines.length)fail('G16_DUPLICATE_BILL_LINE');
  // App already created invoice and immutable server-priced snapshots in the
  // same Tx. Stored DB function independently validates physical PCS quantity,
  // branch grant, idempotency, global stock, opening provenance and epoch.
  // Lock products in canonical product-id order. Within a product, posting
  // MUST follow immutable invoice line_no/order, not random invoice-line UUID:
  // FEFO price-split lines are intentionally priced oldest lot first. Product
  // row locking serializes concurrent same-product checkout transactions.
  for(const line of lines.map((line,order)=>({...line,order})).sort((x,y)=>
    String(x.productId).localeCompare(String(y.productId))||x.order-y.order)){
    try{
      await tx.query(
        'SELECT public.g16_post_canonical_immediate_sale($1,$2,$3,$4,$5,$6,$7::bigint)',
        [shopId,line.invoiceLineId,sourceLocationId,actor.id,sessionHash,
         actor.role,a.rows[0].epoch]);
    }catch(error){return g16DatabaseError(error);}
  }
  return {sourceLocationId,authorityEpoch:a.rows[0].epoch,
    actorId:actor.id,actorRole:actor.role,sessionHash,invoiceId};
}
/** Bind original posted payment provenance without touching any amount field. */
export async function stampG16OriginalPaymentTx(
  tx:Tx,shopId:string,paymentId:string,ctx:G16BillContext|null
):Promise<void>{
  if(!ctx)return;
  try{
    await tx.query(
      'SELECT public.g16_stamp_canonical_invoice_payment($1,$2,$3,$4,$5,$6,$7::bigint)',
      [shopId,ctx.invoiceId,paymentId,ctx.actorId,ctx.sessionHash,
       ctx.actorRole,ctx.authorityEpoch]);
  }catch(error){return g16DatabaseError(error);}
}
