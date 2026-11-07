import type {PoolClient} from 'pg';
import {config} from '../config.js';
import {MAX_TAX_BPS,type TaxConfirmation,type TaxPolicyInputDto,type TaxQuote,type TaxSnapshot} from './tax-schema.js';

export class TaxError extends Error {
  constructor(public readonly statusCode:number,public readonly code:string,message:string){super(message);}
}
export type TaxPolicy={enabled:boolean;rateBps:number;version:string};
type QueryTx=Pick<PoolClient,'query'>;
const maxSafe=BigInt(Number.MAX_SAFE_INTEGER);
const noPolicy:TaxPolicy={enabled:false,rateBps:0,version:'0'};
/** Historical tax money is NUMERIC/BIGINT in PostgreSQL. Never coerce an
 * out-of-range decimal to an imprecise JavaScript Number for receipt display. */
export function exactHistoricalTaxMinor(value:unknown):number {
  const text=String(value);
  if(!/^(0|[1-9][0-9]*)$/.test(text))
    throw new TaxError(409,'INVALID_TAX_SNAPSHOT','Historical tax snapshot contains invalid money');
  const exact=BigInt(text);
  if(exact>maxSafe)
    throw new TaxError(409,'TAX_SNAPSHOT_OVERFLOW','Historical tax snapshot exceeds exact JS minor-unit range');
  return Number(exact);
}

/** The runtime gate is hard-disabled in production, regardless of shop DB state or env. */
export function taxQaActivationAvailable(){
  return !config.production && process.env.OZZYL_TAX_QA_ENABLED==='true';
}
function amountAsBigInt(value:number,field:string):bigint{
  if(!Number.isSafeInteger(value)||value<0)throw new TaxError(422,'INVALID_AMOUNT',field+' must be a non-negative safe integer');
  return BigInt(value);
}
export function calculateExclusiveTax(subtotalMinor:number,rateBps:number):{taxMinor:number;totalMinor:number}{
  const subtotal=amountAsBigInt(subtotalMinor,'subtotalMinor');
  if(!Number.isSafeInteger(rateBps)||rateBps<0||rateBps>MAX_TAX_BPS)
    throw new TaxError(422,'INVALID_TAX_RATE','Rate must be 0–10000 integer basis points');
  // Round once at invoice level, ties away from zero (non-negative only).
  const tax=(subtotal*BigInt(rateBps)+5000n)/10000n;
  const total=subtotal+tax;
  if(tax>maxSafe||total>maxSafe)throw new TaxError(422,'AMOUNT_OVERFLOW','Tax invoice exceeds exact safe integer range');
  return {taxMinor:Number(tax),totalMinor:Number(total)};
}
export function quoteTax(subtotalMinor:number,policy:TaxPolicy):TaxQuote{
  const enabled=taxQaActivationAvailable()&&policy.enabled;
  const rateBps=enabled?policy.rateBps:0;
  const money=calculateExclusiveTax(subtotalMinor,rateBps);
  return {enabled,rateBps,policyVersion:policy.version,calculationMode:'EXCLUSIVE',
    subtotalMinor,taxMinor:money.taxMinor,totalMinor:money.totalMinor,requiresConfirmation:enabled};
}
export async function readTaxPolicy(tx:QueryTx,shopId:string,lock=false):Promise<TaxPolicy>{
  // Materialize default policy before locking so first activation cannot race an untaxed sale.
  if(lock)await tx.query('INSERT INTO shop_tax_policies(shop_id) VALUES($1) ON CONFLICT(shop_id) DO NOTHING',[shopId]);
  const r=await tx.query('SELECT enabled,rate_bps,version::text AS version FROM shop_tax_policies WHERE shop_id=$1'+(lock?' FOR SHARE':''),[shopId]);
  if(!r.rowCount)return {...noPolicy};
  return {enabled:r.rows[0].enabled===true,rateBps:Number(r.rows[0].rate_bps),version:String(r.rows[0].version)};
}
export async function updateTaxPolicy(tx:QueryTx,shopId:string,userId:string,input:TaxPolicyInputDto):Promise<TaxPolicy>{
  if(input.enabled&&!taxQaActivationAvailable())throw new TaxError(409,'TAX_ACTIVATION_BLOCKED','Production tax activation is not approved');
  // Insert or update atomically; rows serialize updates through a unique shop_id key.
  const r=await tx.query(`INSERT INTO shop_tax_policies(shop_id,enabled,rate_bps,changed_by)
    VALUES($1,$2,$3,$4)
    ON CONFLICT(shop_id) DO UPDATE SET
      enabled=EXCLUDED.enabled,rate_bps=EXCLUDED.rate_bps,changed_by=EXCLUDED.changed_by,
      version=shop_tax_policies.version+1,updated_at=now()
    RETURNING enabled,rate_bps,version::text AS version`,[shopId,input.enabled,input.rateBps,userId]);
  await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,detail)
    VALUES($1,$2,'TAX_POLICY_CHANGED',$3::jsonb)`,[shopId,userId,JSON.stringify({
    enabled:input.enabled,rateBps:input.rateBps,version:String(r.rows[0].version),mode:'EXCLUSIVE'
  })]);
  return {enabled:r.rows[0].enabled,rateBps:Number(r.rows[0].rate_bps),version:String(r.rows[0].version)};
}
export function confirmTaxQuote(quote:TaxQuote,confirmation?:TaxConfirmation):void{
  if(!quote.enabled){
    if(confirmation)throw new TaxError(409,'TAX_QUOTE_STALE','Tax is disabled; do not send a stale tax confirmation');
    return;
  }
  if(!confirmation)throw new TaxError(409,'TAX_CONFIRMATION_REQUIRED','Confirm tax-inclusive grand total before posting');
  if(confirmation.policyVersion!==quote.policyVersion ||
     confirmation.subtotalMinor!==quote.subtotalMinor ||
     confirmation.rateBps!==quote.rateBps ||
     confirmation.taxMinor!==quote.taxMinor ||
     confirmation.totalMinor!==quote.totalMinor)
    throw new TaxError(409,'TAX_QUOTE_STALE','Tax settings or billed amount changed; preview and confirm again');
}
/** Call inside the EXISTING invoice posting transaction, after idempotency replay, before invoice insert. */
export async function prepareTaxCheckout(tx:QueryTx,shopId:string,subtotalMinor:number,confirmation?:TaxConfirmation){
  const policy=await readTaxPolicy(tx,shopId,true);
  const quote=quoteTax(subtotalMinor,policy);
  confirmTaxQuote(quote,confirmation);
  return quote;
}
/** One immutable snapshot per posted invoice; caller owns invoice and uses its original transaction. */
export async function persistInvoiceTaxSnapshot(tx:QueryTx,shopId:string,invoiceId:string,quote:TaxQuote){
  const r=await tx.query(`INSERT INTO invoice_tax_snapshots
    (shop_id,invoice_id,subtotal_minor,tax_minor,total_minor,rate_bps,policy_version,calculation_mode)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT(shop_id,invoice_id) DO NOTHING
    RETURNING invoice_id`,[shopId,invoiceId,quote.subtotalMinor,quote.taxMinor,quote.totalMinor,
    quote.rateBps,quote.policyVersion,quote.calculationMode]);
  if(!r.rowCount)throw new TaxError(409,'TAX_SNAPSHOT_EXISTS','Invoice tax evidence already exists');
}
/** Missing snapshot means a legacy tax-free bill: never infer historical amounts from today's policy. */
export async function readInvoiceTaxSnapshot(tx:QueryTx,shopId:string,invoiceId:string):Promise<TaxSnapshot|null>{
  const r=await tx.query(`SELECT subtotal_minor,tax_minor,total_minor,rate_bps,
    policy_version::text AS policy_version,calculation_mode
    FROM invoice_tax_snapshots WHERE shop_id=$1 AND invoice_id=$2`,[shopId,invoiceId]);
  if(!r.rowCount)return null;
  const x=r.rows[0];
  return {subtotalMinor:exactHistoricalTaxMinor(x.subtotal_minor),taxMinor:exactHistoricalTaxMinor(x.tax_minor),totalMinor:exactHistoricalTaxMinor(x.total_minor),
    rateBps:Number(x.rate_bps),policyVersion:String(x.policy_version),calculationMode:'EXCLUSIVE'};
}
