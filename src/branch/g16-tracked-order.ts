/**
 * STOCK-02: G16 ACTIVE implementation of the ORIGINAL tracked-order stock port.
 *
 * This module does not create a transaction, invoice, payment, stock ledger,
 * serial writer, refund, or approval. Callers MUST already be inside the one
 * canonical scopedTx and own the corresponding original business event.
 *
 * The companion UNNUMBERED SQL candidate is deliberately not deployable.
 * Incomplete FIN-P0 return/refund and adjustment pathways remain fail-closed.
 */
import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';
import {g16RuntimeEnabled,prepareG16ImmediateFinanceSourceTx} from './g16-immediate-sale.js';
import type {TrackedHandoverItem} from '../order-stock-types.js';

type Tx=Pick<PoolClient,'query'>;
export type G16OrderContext=Readonly<{
  actorId:string;
  actorRole:'OWNER'|'CASHIER';
  sessionHash:string;
  issueBranchId:string;
  authorityEpoch:string;
  sourceLocationId:string;
  /** Server-generated map of original inserted line IDs, never historical rewrite. */
  originalLineSources?:Readonly<Record<string,string>>;
  /** Only for admitted original delayed ordinary PCS cross-branch orders. */
  crossBranch?:boolean;
  originalLineBranches?:Readonly<Record<string,string>>;
}>;
type Effect={productId:string;stockPieces:number;handoverLineId?:string};

const fail=(code:string,status=409):never=>{throw new HttpError(status,code,'G16: '+code);};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function id(value:string|undefined):string{
  if(!value||!uuid.test(value))fail('G16_ORDER_LOCATION_REQUIRED',422);
  return value!;
}
function dbError(error:unknown):never{
  const e=error as {code?:string;message?:string};
  const status=e.code==='42501'?403:e.code==='23514'||e.code==='23505'?409:0;
  if(!status)throw error;
  const code=typeof e.message==='string'&&/^G16_[A-Z0-9_]{3,90}$/.test(e.message)
    ?e.message:(status===403?'G16_ORDER_SOURCE_DENIED':'G16_ORDER_STOCK_CONFLICT');
  return fail(code,status);
}
async function modeTx(tx:Tx,shopId:string):Promise<{mode:string;epoch:string}|null>{
  if(!g16RuntimeEnabled())return null;
  const a=await tx.query<{mode:string;epoch:string}>(
    'SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
  if(a.rows[0]?.mode==='ACTIVE'){
    const writer=await tx.query<{writer:string|null}>(
      "SELECT to_regprocedure('public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)')::text AS writer");
    if(!writer.rows[0]?.writer)fail('G16_ORDER_STOCK_WRITER_SCHEMA_PENDING');
  }
  return a.rows[0]??null;
}
export async function g16CrossBranchOrderReadyTx(tx:Tx):Promise<boolean>{
  const r=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_cross_branch_order_admitted()') IS NOT NULL AS ready");
  return r.rows[0]?.ready===true;
}
export async function g16CrossBranchPartialReturnReadyTx(tx:Tx):Promise<boolean>{
  const r=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_cross_branch_partial_return_ready()') IS NOT NULL AS ready");
  return r.rows[0]?.ready===true;
}
export async function g16AllRemoteIssueReadyTx(tx:Tx):Promise<boolean>{
  const r=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_all_remote_issue_ready()') IS NOT NULL AS ready");
  return r.rows[0]?.ready===true;
}
/** Reuse the G16 original immediate-sale actor/location/branch Finance preflight.
 * A source-picked branch is *not* an authorization grant.
 */
export async function prepareG16NewOrderTx(
  tx:Tx,shopId:string,actor:{id:string;role:'OWNER'|'CASHIER'},
  sessionHash:string|null|undefined,sourceLocationId:string|undefined,
  _initialPaymentCount:number
):Promise<G16OrderContext|null>{
  if(sourceLocationId&&!g16RuntimeEnabled())fail('G16_LOCATION_RUNTIME_DISABLED',403);
  const authority=await modeTx(tx,shopId);
  if(authority?.mode!=='ACTIVE'){
    if(sourceLocationId)fail('G16_LOCATION_STOCK_NOT_ACTIVE');
    return null;
  }
  const source=id(sourceLocationId);
  const branch=await prepareG16ImmediateFinanceSourceTx(
    tx,shopId,actor,sessionHash??null,source);
  if(!branch||!sessionHash)fail('G16_ORDER_PRINCIPAL_REQUIRED',403);
  return {actorId:actor.id,actorRole:actor.role,sessionHash:sessionHash!,
    issueBranchId:branch!.branchId,authorityEpoch:authority.epoch,
    sourceLocationId:source};
}
/**
 * Check existing original-order provenance, never accept a client-selected
 * handover or cancellation location. All lines must be from one certified
 * issuing branch. Different source locations *within* that branch are
 * acceptable only if the already committed original line identifies them.
 */
export async function resolveG16ExistingOrderTx(
  tx:Tx,shopId:string,actor:{id:string;role:'OWNER'|'CASHIER'},
  sessionHash:string|null|undefined,invoiceId:string
):Promise<G16OrderContext|null>{
  const authority=await modeTx(tx,shopId);
  if(authority?.mode!=='ACTIVE')return null;
  if(!sessionHash||sessionHash.length<16)fail('G16_ORDER_PRINCIPAL_REQUIRED',403);
  const source=await tx.query<{id:string;issue_branch_id:string|null;source_location_id:string|null;
    branch_id:string|null;kind:string|null;active:boolean|null}>(`
    SELECT l.id,i.issue_branch_id,l.source_location_id,loc.branch_id,loc.kind,loc.active
    FROM invoices i JOIN invoice_lines l
      ON l.shop_id=i.shop_id AND l.invoice_id=i.id
    LEFT JOIN inventory_locations loc
      ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    WHERE i.shop_id=$1 AND i.id=$2 AND i.tracked_order=true
      AND l.requires_delivery=true ORDER BY l.id`,[shopId,invoiceId]);
  if(!source.rows.length)fail('G16_ORDER_ORIGINAL_LINES_REQUIRED');
  const branchId=source.rows[0].issue_branch_id;
  if(!branchId||source.rows.some(l=>!l.source_location_id||
      l.kind!=='SALEABLE'||!l.active||!l.branch_id||
      l.issue_branch_id!==branchId))
    fail('G16_ORDER_ORIGINAL_SOURCE_UNPROVEN');
  const crossBranch=source.rows.some(l=>l.branch_id!==branchId);
  if(crossBranch){
    if(actor.role!=='OWNER'||!await g16CrossBranchOrderReadyTx(tx))
      fail('G16_CROSS_BRANCH_ORDINARY_OWNER_REQUIRED',403);
    if(!source.rows.some(l=>l.branch_id===branchId)&&!await g16AllRemoteIssueReadyTx(tx))
      fail('G16_ORDER_ORIGINAL_SOURCE_UNPROVEN');
    try{await tx.query('SELECT public.g16_lock_active_branch($1,$2,$3,$4)',[shopId,branchId,actor.id,actor.role]);}
    catch(error){return dbError(error);}
    for(const l of source.rows){
      const verified=await prepareG16ImmediateFinanceSourceTx(tx,shopId,actor,sessionHash!,l.source_location_id!);
      if(verified?.branchId!==l.branch_id)fail('G16_ORDER_BRANCH_AUTHORITY_MISMATCH',403);
    }
    return {actorId:actor.id,actorRole:actor.role,sessionHash:sessionHash!,
      issueBranchId:branchId!,authorityEpoch:authority.epoch,
      sourceLocationId:(source.rows.find(l=>l.branch_id===branchId)??source.rows[0]).source_location_id!,
      crossBranch:true,originalLineBranches:Object.fromEntries(source.rows.map(l=>[l.id,l.branch_id!])),originalLineSources:Object.fromEntries(source.rows.map(l=>[l.id,l.source_location_id!]))};
  }
  // The current session and grant are revalidated inside EACH security
  // definer call at commit; this early check avoids writing the event header
  // from an unchecked browser-selected branch.
  const verified=await prepareG16ImmediateFinanceSourceTx(
    tx,shopId,actor,sessionHash??null,source.rows[0].source_location_id!);
  if(verified?.branchId!==branchId)fail('G16_ORDER_BRANCH_AUTHORITY_MISMATCH',403);
  return {actorId:actor.id,actorRole:actor.role,sessionHash:sessionHash!,
    issueBranchId:branchId!,authorityEpoch:authority.epoch,
    sourceLocationId:source.rows[0].source_location_id!,originalLineSources:Object.fromEntries(source.rows.map(l=>[l.id,l.source_location_id!]))};
}
async function invoke(
  tx:Tx,shopId:string,invoiceId:string,lineId:string,locationId:string,
  ctx:G16OrderContext,action:'RESERVE'|'HANDOVER'|'RELEASE',
  handoverId?:string,quantity?:string
):Promise<Effect>{
  try{
    const result=await tx.query<{effect:Effect}>(`
      SELECT public.g16_apply_original_tracked_order_line(
        $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11) AS effect`,
      [shopId,invoiceId,lineId,locationId,ctx.actorId,
        ctx.sessionHash,ctx.actorRole,ctx.authorityEpoch,action,
        handoverId??null,quantity??null]);
    const effect=result.rows[0]?.effect;
    if(!effect||!uuid.test(effect.productId)||
        !Number.isSafeInteger(Number(effect.stockPieces))||
        Number(effect.stockPieces)<=0)
      fail('G16_ORDER_WRITER_RESULT_INVALID');
    return {...effect,stockPieces:Number(effect.stockPieces)};
  }catch(error){return dbError(error);}
}
async function linesTx(tx:Tx,shopId:string,invoiceId:string){
  const q=await tx.query<{id:string;product_id:string|null;source_location_id:string|null;
    reserved_pieces:string}>(`
    SELECT id,product_id,source_location_id,reserved_pieces::text
    FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 AND requires_delivery=true
    ORDER BY product_id,id`,[shopId,invoiceId]);
  if(!q.rows.length||q.rows.some(r=>!r.product_id))
    fail('G16_ORDER_TRACKED_PRODUCT_REQUIRED');
  return q.rows;
}
export async function reserveG16TrackedOrderTx(
  tx:Tx,shopId:string,invoiceId:string,ctx:G16OrderContext
){
  const rows=await linesTx(tx,shopId,invoiceId);
  const reservedByLine:Array<{invoiceLineId:string;productId:string;pieces:number}>=[];
  for(const l of rows){
    const result=await invoke(tx,shopId,invoiceId,l.id,ctx.originalLineSources?.[l.id]??ctx.sourceLocationId,ctx,'RESERVE');
    if(result.productId!==l.product_id)fail('G16_ORDER_PRODUCT_SOURCE_MISMATCH');
    reservedByLine.push({invoiceLineId:l.id,productId:result.productId,pieces:result.stockPieces});
  }
  return {invoiceId,reservedByLine};
}
export async function handoverG16TrackedOrderTx(
  tx:Tx,shopId:string,invoiceId:string,handoverId:string,
  items:TrackedHandoverItem[],ctx:G16OrderContext
){
  const all=await linesTx(tx,shopId,invoiceId);
  const source=new Map(all.map(l=>[l.id,l]));
  const requested=[...items].sort((a,b)=>
    (source.get(a.invoiceLineId)?.product_id??'').localeCompare(
      source.get(b.invoiceLineId)?.product_id??'')||
    a.invoiceLineId.localeCompare(b.invoiceLineId));
  if(!requested.length||new Set(requested.map(l=>l.invoiceLineId)).size!==requested.length)
    fail('G16_ORDER_INVALID_HANDOVER_LINES',422);
  const results:Array<{invoiceLineId:string;handoverLineId:string;quantity:string;stockPieces:number}>=[];
  for(const item of requested){
    const line=source.get(item.invoiceLineId);
    if(!line?.source_location_id)fail('G16_ORDER_HANDOVER_SOURCE_UNPROVEN');
    const result=await invoke(tx,shopId,invoiceId,item.invoiceLineId,
      line!.source_location_id!,ctx,'HANDOVER',handoverId,item.quantity);
    if(result.productId!==line!.product_id||!result.handoverLineId)
      fail('G16_ORDER_HANDOVER_RESULT_MISMATCH');
    results.push({invoiceLineId:item.invoiceLineId,handoverLineId:result.handoverLineId!,
      quantity:item.quantity,stockPieces:result.stockPieces});
  }
  return {invoiceId,handoverId,replayed:false,items:results};
}
export async function releaseG16UndeliveredOrderTx(
  tx:Tx,shopId:string,invoiceId:string,ctx:G16OrderContext
){
  const all=await linesTx(tx,shopId,invoiceId);
  const aggregate=new Map<string,number>();
  for(const line of all){
    if(!line.source_location_id||Number(line.reserved_pieces)<=0)
      fail('G16_ORDER_RELEASE_SOURCE_UNPROVEN');
    const result=await invoke(tx,shopId,invoiceId,line.id,
      line.source_location_id!,ctx,'RELEASE');
    if(result.productId!==line.product_id)fail('G16_ORDER_RELEASE_PRODUCT_MISMATCH');
    aggregate.set(result.productId,(aggregate.get(result.productId)??0)+result.stockPieces);
  }
  return {invoiceId,releasedByProduct:[...aggregate].map(([productId,pieces])=>({
    productId,pieces})),alreadyReleased:false};
}
