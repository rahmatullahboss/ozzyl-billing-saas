/**
 * G16 supplier receiving in the ORIGINAL Purchase Receipts transaction.
 * This is only an adapter to one restricted canonical SQL posting boundary;
 * it creates no shadow inventory engine or second transaction.
 *
 * Feature OFF by default. Missing opening / reservation / origin evidence
 * always stops the original receipt, invoice, payment and stock commit.
 */
import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';
import {g16RuntimeEnabled} from './g16-immediate-sale.js';

type Tx=Pick<PoolClient,'query'>;
export type G16Receiving=Readonly<{locationId:string;authorityEpoch:string}>;
const fail=(code:string,status=409):never=>{throw new HttpError(status,code,'G16: '+code);};

function databaseError(error:unknown):never{
  const e=error as {code?:string;message?:string};
  const status=e.code==='42501'?403:e.code==='23514'||e.code==='23505'?409:0;
  if(!status)throw error;
  const safe=typeof e.message==='string'&&/^G16_[A-Z0-9_]{3,90}$/.test(e.message)
    ?e.message:status===403?'G16_RECEIPT_DENIED':'G16_RECEIPT_CONFLICT';
  return fail(safe,status);
}

/** Resolve authority before any receipt money/stock effects in the caller Tx. */
export async function resolveG16ReceivingTx(
  tx:Tx,shopId:string,destinationLocationId:string|undefined
):Promise<G16Receiving|null>{
  if(!g16RuntimeEnabled()){
    if(destinationLocationId)fail('G16_LOCATION_RUNTIME_DISABLED',403);
    return null;
  }
  const q=await tx.query<{mode:string;epoch:string}>(
    'SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
  if(q.rows[0]?.mode!=='ACTIVE'){
    if(destinationLocationId)fail('G16_LOCATION_STOCK_NOT_ACTIVE');
    return null;
  }
  if(!destinationLocationId)fail('G16_RECEIVING_LOCATION_REQUIRED',422);
  return {locationId:destinationLocationId!,authorityEpoch:q.rows[0].epoch};
}

export async function postG16CanonicalReceiptLineTx(
  tx:Tx,shopId:string,actor:{id:string;role:'OWNER'|'CASHIER'},
  sessionHash:string|null,ctx:G16Receiving,receiptLineId:string
):Promise<void>{
  if(!g16RuntimeEnabled())fail('G16_LOCATION_RUNTIME_DISABLED',403);
  if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16)
    fail('G16_RECEIVING_OWNER_SESSION_REQUIRED',403);
  try{
    await tx.query(
      'SELECT public.g16_post_canonical_grn($1,$2,$3,$4,$5,$6,$7::bigint)',
      [shopId,receiptLineId,ctx.locationId,actor.id,sessionHash,actor.role,
       ctx.authorityEpoch]);
  }catch(error){databaseError(error);}
}
