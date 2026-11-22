/**
 * POS-INVOICE-03 — scoped capability access to existing immutable invoice rows.
 * A00 owns route registration, numbered SQL, and post-sale/SMS orchestration.
 * Never log request bodies, tokens, hashes or returned URLs.
 */
import {requireShopCommerceCapability} from './commerce-shop-capability-authority.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {createInvoiceShareToken,hashInvoiceShareToken,verifyInvoiceShareToken} from './customer-invoice-token.js';
import {readInvoiceTaxSnapshot} from './retail/tax-service.js';
import {readOriginalInvoiceBatchesTx} from './pharmacy/invoice-batch-history.js';
import type {PublicInvoiceBatch} from '../shared/pharmacy-invoice-print.js';

const uuid=z.string().uuid();
const scoped=z.object({shopId:uuid});
const byInvoice=scoped.extend({invoiceId:uuid});
const HEX=/^[0-9a-f]{64}$/;
const ONE_DAY=86_400_000;
const BAD_LINK={code:'NOT_FOUND',message:'Invoice link unavailable'};
type Actor={id:string;role:string};
type ScopedTx=<T>(shopId:string,fn:(tx:PoolClient)=>Promise<T>)=>Promise<T>;
type ScheduleRow={number:number;dueOn:string;amountMinor:number;paidMinor:number;remainingMinor:number;status:string};
export type CustomerPublicInvoice={
  invoice:{
    number:string;issuedAt:string;status:string;totalMinor:number;
    storeName:string;storeAddress:string;storePhone:string;storeLogoDataUrl:null;footer:string;
    customerName:string|null;customerPhone:null;customerAddress:null;
    lines:{description:string;quantity:string;unitPriceMinor:number;lineTotalMinor:number;unitCode?:string;originalBatches?:PublicInvoiceBatch[]}[];
    payments:{method:string;amountMinor:number}[];
    discountMinor:number;discountMode:'NONE'|'FIXED'|'PERCENT';discountRateBps:number;
    subtotalMinor?:number;taxMinor?:number;taxRateBps?:number;
    trackedOrder:boolean;creditAdjustedMinor:number;adjustedTotalMinor:number;
    internalCreditAppliedMinor:number;internalCreditReleasedMinor:number;
    refundRecordedMinor:number;netReceivedMinor:number;dueMinor:number;
  };
  original:{totalMinor:number;initialPaidMinor:number|null};
  current:{status:string;collectedMinor:number;refundedMinor:number;creditMinor:number;
    internalCreditAppliedMinor:number;internalCreditReleasedMinor:number;
    outstandingMinor:number;payments:{method:string;amountMinor:number;receivedAt:string|null}[]};
  installments:ScheduleRow[];
};
export type CustomerInvoiceRouteDeps={
  scopedTx:ScopedTx;
  /** MUST authenticate active shop membership and enforce subscription state. */
  authorize:(request:FastifyRequest,shopId:string)=>Promise<Actor>;
  appOrigin:string; // trusted deployment setting, never request Host
  /** EMI-01 adapter; omit only until A00 integrates verified EMI tables. */
  schedule?:(tx:PoolClient,shopId:string,invoiceId:string)=>Promise<ScheduleRow[]>;
  now?:()=>Date;
};

function finiteMinor(raw:unknown):number{
  const s=String(raw);
  if(!/^(0|[1-9]\d*)$/.test(s))throw new Error('INVALID_MINOR_EVIDENCE');
  const value=BigInt(s);
  if(value>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('UNSAFE_MINOR_EVIDENCE');
  return Number(value);
}
function todayDhaka(d:Date):string {
  return new Date(d.getTime()+6*3_600_000).toISOString().slice(0,10);
}
function allowedIssue(actor:Actor,invoice:{cashier_user_id:string;created_at:Date|string},now:Date):boolean{
  return actor.role==='OWNER'||(actor.role==='CASHIER'&&actor.id===invoice.cashier_user_id&&
    todayDhaka(new Date(invoice.created_at))===todayDhaka(now));
}
function publicHeaders(reply:{header:(name:string,value:string)=>unknown}):void{
  reply.header('Cache-Control','private, no-store, max-age=0');
  reply.header('Pragma','no-cache');
  reply.header('Referrer-Policy','no-referrer');
  reply.header('X-Robots-Tag','noindex, nofollow, noarchive, nosnippet');
  reply.header('Cross-Origin-Resource-Policy','same-origin');
}
export function customerInvoiceUrl(origin:string,shopId:string,token:string):string{
  if(!uuid.safeParse(shopId).success||!hashInvoiceShareToken(token))throw new Error('INVALID_LINK');
  const base=new URL(origin);
  if((base.protocol!=='https:'&&!(base.protocol==='http:'&&
    ['localhost','127.0.0.1'].includes(base.hostname)))||base.username||base.password||
    base.pathname!=='/'||base.search||base.hash)throw new Error('INVALID_ORIGIN');
  const url=new URL('/invoice/'+shopId,base);
  // The fragment is never transmitted in HTTP request URLs, access logs or referrers.
  url.hash=token;
  return url.toString();
}
/**
 * Generate an independent, short-lived viewer capability for a notification.
 * MUST run inside the same shop-scoped transaction as SMS lease creation.
 * Previously issued links remain valid until expiry or explicit revocation.
 * A00 must apply the forward-only index change before enabling this code.
 */
export async function issueCustomerInvoiceNotificationLink(
  tx:PoolClient,shopId:string,invoiceId:string,appOrigin:string,
  issuedAt=new Date(),ttlDays=30,issuedByUserId?:string
):Promise<string>{
  if(!Number.isInteger(ttlDays)||ttlDays<1||ttlDays>90)
    throw new Error('CUSTOMER_SHARE_TTL_INVALID');
  const r=await tx.query(
    'SELECT status,cashier_user_id,customer_id FROM invoices '+
    'WHERE shop_id=$1 AND id=$2 FOR SHARE',[shopId,invoiceId]);
  const invoice=r.rows[0];
  if(r.rowCount!==1||invoice.status!=='POSTED'||!invoice.customer_id)
    throw new Error('CUSTOMER_SHARE_INVOICE_NOT_ELIGIBLE');
  const expiry=new Date(issuedAt.getTime()+ttlDays*ONE_DAY);
  const generated=createInvoiceShareToken();
  await tx.query(
    'INSERT INTO customer_invoice_shares '+
    '(shop_id,invoice_id,token_hash,created_by,created_at,expires_at) '+
    'VALUES($1,$2,$3,$4,$5,$6)',
    [shopId,invoiceId,generated.tokenHashHex,issuedByUserId??invoice.cashier_user_id,issuedAt,expiry]);
  return customerInvoiceUrl(appOrigin,shopId,generated.token);
}
export function customerInvoiceViewPath(pathname:string):string|null{
  const match=/^\/invoice\/([0-9a-f-]{36})\/?$/.exec(pathname);
  return match&&uuid.safeParse(match[1]).success?match[1]:null;
}
function notFound(reply:{code:(status:number)=>{send:(data:unknown)=>unknown}}){
  return reply.code(404).send(BAD_LINK);
}
async function authorizeInvoice(deps:CustomerInvoiceRouteDeps,tx:PoolClient,
  actor:Actor,shopId:string,invoiceId:string,now:Date,allowHistorical=false){
  const membership=await tx.query(
    'SELECT role FROM memberships WHERE shop_id=$1 AND user_id=$2 AND active=true AND invite_revoked_at IS NULL',
    [shopId,actor.id]);
  if(!membership.rowCount||membership.rows[0].role!==actor.role)return null;
  const invoice=await tx.query(
    'SELECT id,cashier_user_id,created_at,status FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,invoiceId]);
  const row=invoice.rows[0];
  if(!row||(!allowHistorical&&row.status!=='POSTED')||
    (allowHistorical&&!['POSTED','VOIDED','REFUNDED'].includes(row.status))||
    !allowedIssue(actor,row,now))return null;
  return row;
}
async function publicProjection(tx:PoolClient,shopId:string,invoiceId:string,
  schedule?:CustomerInvoiceRouteDeps['schedule']):Promise<CustomerPublicInvoice|null>{
  const inv=await tx.query(
    'SELECT i.invoice_no::text,i.created_at,i.status,i.total_minor::text,i.discount_minor::text,'+
    'i.discount_mode,i.discount_rate_bps,i.customer_name,i.tracked_order,'+
    's.name,s.receipt_address,s.receipt_phone,s.receipt_footer '+
    'FROM invoices i JOIN shops s ON s.id=i.shop_id '+
    'WHERE i.shop_id=$1 AND i.id=$2',[shopId,invoiceId]);
  const row=inv.rows[0];
  if(!row||!['POSTED','VOIDED','REFUNDED'].includes(row.status))return null;
  const taxSnapshot=await readInvoiceTaxSnapshot(tx,shopId,invoiceId);
  // One transaction owns a single pg client. Do not queue concurrent queries
  // on that client: pg 9 removes the legacy implicit query queue.
  const lineResult=await tx.query('SELECT id,description,quantity::text,unit_price_minor::text,total_minor::text,unit_code '+
      'FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no',[shopId,invoiceId]);
  const paymentResult=await tx.query('SELECT method,amount_minor::text,received_at FROM invoice_payments '+
      'WHERE shop_id=$1 AND invoice_id=$2 ORDER BY received_at NULLS FIRST,id',[shopId,invoiceId]);
  const refundResult=await tx.query('SELECT amount_minor::text,method FROM refund_records '+
      'WHERE shop_id=$1 AND invoice_id=$2',[shopId,invoiceId]);
  const creditResult=await tx.query('SELECT credit_minor::text FROM invoice_order_returns '+
      'WHERE shop_id=$1 AND invoice_id=$2 UNION ALL '+
      'SELECT credit_minor::text FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
      [shopId,invoiceId]);
  const batchHistory=await readOriginalInvoiceBatchesTx(tx,shopId,invoiceId);
  const total=BigInt(row.total_minor);
  if(taxSnapshot&&BigInt(taxSnapshot.totalMinor)!==total)throw new Error('PUBLIC_TAX_EVIDENCE_MISMATCH');
  const collected=paymentResult.rows.reduce<bigint>((n,r)=>n+BigInt(r.amount_minor),0n);
  const refunded=refundResult.rows.reduce<bigint>((n,r)=>n+BigInt(r.amount_minor),0n);
  const actualCollected=paymentResult.rows.filter(r=>r.method!=='EXCHANGE_CREDIT')
    .reduce<bigint>((n,r)=>n+BigInt(r.amount_minor),0n);
  const actualRefunded=refundResult.rows.filter(r=>r.method!=='EXCHANGE_CREDIT')
    .reduce<bigint>((n,r)=>n+BigInt(r.amount_minor),0n);
  const internalCreditApplied=collected-actualCollected;
  const internalCreditReleased=refunded-actualRefunded;
  const credits=creditResult.rows.reduce<bigint>((n,r)=>n+BigInt(r.credit_minor),0n);
  const adjusted=total-credits,net=collected-refunded;
  const due=row.status==='POSTED'?adjusted-net:0n;
  if(total<0n||adjusted<0n||net<0n||due<0n)throw new Error('PUBLIC_INVOICE_INTEGRITY');
  const initialRows=paymentResult.rows.filter(r=>r.received_at===null);
  // Quick POS inserts original payments without received_at. Tracked sales use
  // dated initial payments, indistinguishable from later collection without
  // EMI-01 original agreement. Do not mislabel a mutable paid_minor as original.
  const initialPaid=row.tracked_order?null:initialRows.reduce<bigint>((n,r)=>n+BigInt(r.amount_minor),0n);
  const instalments=schedule?await schedule(tx,shopId,invoiceId):[];
  return {
    invoice:{
      number:String(row.invoice_no).padStart(6,'0'),issuedAt:new Date(row.created_at).toISOString(),
      status:row.status,totalMinor:finiteMinor(total),
      storeName:String(row.name??''),storeAddress:String(row.receipt_address??''),
      storePhone:String(row.receipt_phone??''),storeLogoDataUrl:null,
      footer:String(row.receipt_footer??''),customerName:row.customer_name??null,
      customerPhone:null,customerAddress:null,
      lines:lineResult.rows.map(r=>({
        description:String(r.description),quantity:String(r.quantity),
        unitPriceMinor:finiteMinor(r.unit_price_minor),lineTotalMinor:finiteMinor(r.total_minor),
        unitCode:r.unit_code??undefined,
        ...(batchHistory.has(r.id)?{originalBatches:batchHistory.get(r.id)!.map(({batchNumber,expiresOn,manufacturer,soldBase})=>({batchNumber,expiresOn,manufacturer,soldBase}))}:{})
      })),
      payments:initialRows.filter(r=>r.method!=='EXCHANGE_CREDIT').map(r=>({
        method:String(r.method),amountMinor:finiteMinor(r.amount_minor)})),
      discountMinor:finiteMinor(row.discount_minor),discountMode:row.discount_mode,
      discountRateBps:Number(row.discount_rate_bps),trackedOrder:Boolean(row.tracked_order),
      ...(taxSnapshot?{subtotalMinor:taxSnapshot.subtotalMinor,
        taxMinor:taxSnapshot.taxMinor,taxRateBps:taxSnapshot.rateBps}:{}),
      creditAdjustedMinor:finiteMinor(credits),adjustedTotalMinor:finiteMinor(adjusted),
      refundRecordedMinor:finiteMinor(actualRefunded),netReceivedMinor:finiteMinor(net),
      internalCreditAppliedMinor:finiteMinor(internalCreditApplied),
      internalCreditReleasedMinor:finiteMinor(internalCreditReleased),
      dueMinor:finiteMinor(due)
    },
    original:{totalMinor:finiteMinor(total),initialPaidMinor:initialPaid===null?null:finiteMinor(initialPaid)},
    current:{
      status:row.status,collectedMinor:finiteMinor(actualCollected),
      refundedMinor:finiteMinor(actualRefunded),creditMinor:finiteMinor(credits),
      internalCreditAppliedMinor:finiteMinor(internalCreditApplied),
      internalCreditReleasedMinor:finiteMinor(internalCreditReleased),
      outstandingMinor:finiteMinor(due),
      payments:paymentResult.rows.filter(r=>r.method!=='EXCHANGE_CREDIT')
        .map(r=>({method:String(r.method),amountMinor:finiteMinor(r.amount_minor),
          receivedAt:r.received_at?new Date(r.received_at).toISOString():null}))
    },
    installments:instalments
  };
}

/**
 * Public customer read is POST with the token in JSON body, never URL or query.
 * A00 must register these routes AFTER origin/CSRF, rate-limit and error hooks.
 */
export function registerCustomerInvoiceRoutes(app:FastifyInstance,deps:CustomerInvoiceRouteDeps):void{
  const now=deps.now??(()=>new Date());
  const limit={config:{rateLimit:{max:12,timeWindow:'1 minute'}},logLevel:'silent' as const};
  app.post('/api/shops/:shopId/bills/:invoiceId/customer-link',
    {config:{rateLimit:{max:12,timeWindow:'1 minute'}},logLevel:'silent'},
    async(request,reply)=>{
      const {shopId,invoiceId}=byInvoice.parse(request.params);
      const actor=await deps.authorize(request,shopId);
      const ttl=z.object({ttlDays:z.number().int().min(1).max(90).optional()}).parse(request.body??{});
      const created=now(),expiry=new Date(created.getTime()+(ttl.ttlDays??30)*ONE_DAY);
      const value=await deps.scopedTx(shopId,async tx=>{
        if(!await authorizeInvoice(deps,tx,actor,shopId,invoiceId,created))return null;
        await requireShopCommerceCapability(tx,shopId,'DIGITAL_INVOICE');
        const url=await issueCustomerInvoiceNotificationLink(
          tx,shopId,invoiceId,deps.appOrigin,created,ttl.ttlDays??30,actor.id);
        return {url,expiresAt:expiry.toISOString()};
      });
      if(!value)return notFound(reply);
      publicHeaders(reply);
      return reply.code(201).send(value);
    });
  app.post('/api/shops/:shopId/bills/:invoiceId/customer-link/revoke',
    {config:{rateLimit:{max:12,timeWindow:'1 minute'}},logLevel:'silent'},
    async(request,reply)=>{
      const {shopId,invoiceId}=byInvoice.parse(request.params);
      const actor=await deps.authorize(request,shopId);
      const changed=await deps.scopedTx(shopId,async tx=>{
        if(!await authorizeInvoice(deps,tx,actor,shopId,invoiceId,now(),true))return false;
        await tx.query('UPDATE customer_invoice_shares SET revoked_at=clock_timestamp(),revoked_by=$3 '+
          'WHERE shop_id=$1 AND invoice_id=$2 AND revoked_at IS NULL',
          [shopId,invoiceId,actor.id]);
        return true;
      });
      if(!changed)return notFound(reply);
      publicHeaders(reply);
      return reply.send({revoked:true});
    });
  app.get('/api/shops/:shopId/bills/:invoiceId/customer-link/status',
    {config:{rateLimit:{max:30,timeWindow:'1 minute'}},logLevel:'silent'},
    async(request,reply)=>{
      const {shopId,invoiceId}=byInvoice.parse(request.params);
      const actor=await deps.authorize(request,shopId);
      const status=await deps.scopedTx(shopId,async tx=>{
        const invoice=await authorizeInvoice(deps,tx,actor,shopId,invoiceId,now(),true);
        if(!invoice)return null;
        const shares=await tx.query(
          'SELECT expires_at,revoked_at,created_at,last_accessed_at,access_count::text '+
          'FROM customer_invoice_shares WHERE shop_id=$1 AND invoice_id=$2 '+
          'ORDER BY created_at DESC,id DESC LIMIT 1',[shopId,invoiceId]);
        const current=shares.rows[0];
        const state=!current?'NONE':current.revoked_at?'REVOKED':
          new Date(current.expires_at).getTime()<=now().getTime()?'EXPIRED':'ACTIVE';
        return {status:state,invoiceStatus:invoice.status,
          expiresAt:current?new Date(current.expires_at).toISOString():null,
          issuedAt:current?new Date(current.created_at).toISOString():null,
          lastAccessedAt:current?.last_accessed_at?new Date(current.last_accessed_at).toISOString():null,
          accessCount:current?finiteMinor(current.access_count):0,
          // Never return or reconstruct plaintext bearer links.
          urlAvailable:false};
      });
      if(!status)return notFound(reply);
      publicHeaders(reply);
      return reply.send(status);
    });
  app.post('/api/public/customer-invoices/:shopId/view',limit,async(request,reply)=>{
    publicHeaders(reply);
    const {shopId}=scoped.parse(request.params);
    const body=request.body;
    const token=(body&&typeof body==='object'&&'token' in body)?(body as {token:unknown}).token:null;
    if(typeof token!=='string')return notFound(reply);
    const hash=hashInvoiceShareToken(token);
    if(!hash||!HEX.test(hash))return notFound(reply);
    const output=await deps.scopedTx(shopId,async tx=>{
      const r=await tx.query('SELECT id,invoice_id,token_hash,expires_at,revoked_at '+
        'FROM customer_invoice_shares WHERE shop_id=$1 AND token_hash=$2',[shopId,hash]);
      const link=r.rows[0];
      if(!link||!verifyInvoiceShareToken(token,String(link.token_hash).trim())||
        link.revoked_at||new Date(link.expires_at).getTime()<=now().getTime())return null;
      const projection=await publicProjection(tx,shopId,link.invoice_id,deps.schedule);
      if(!projection)return null;
      // Recheck under write lock after reading to close revoke/reissue races.
      const confirmed=await tx.query('UPDATE customer_invoice_shares '+
        'SET last_accessed_at=clock_timestamp(),access_count=access_count+1 '+
        'WHERE shop_id=$1 AND id=$2 AND token_hash=$3 AND revoked_at IS NULL '+
        'AND expires_at>clock_timestamp() RETURNING id',[shopId,link.id,hash]);
      if(!confirmed.rowCount)return null;
      await tx.query('INSERT INTO customer_invoice_share_access(shop_id,share_id) VALUES($1,$2)',
        [shopId,link.id]);
      return projection;
    });
    if(!output)return notFound(reply);
    return reply.send(output);
  });
}
