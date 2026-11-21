import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';
import {g16RuntimeEnabled} from './g16-immediate-sale.js';
type Tx=Pick<PoolClient,'query'>;
const fail=(code:string,status=409):never=>{throw new HttpError(status,code,'G16: '+code);};
/** No production admission implied; missing candidate retains the existing fail-closed gate. */
export async function resolveG16SupplierReturnTx(tx:Tx,shopId:string):Promise<string|null>{
 if(!g16RuntimeEnabled())return null;
 const mode=(await tx.query<{mode:string;epoch:string}>('SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1',[shopId])).rows[0];
 if(mode?.mode!=='ACTIVE')return null;
 const writer=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)') IS NOT NULL ready");
 if(!writer.rows[0]?.ready)fail('G16_SUPPLIER_RETURN_LOCATION_WRITER_REQUIRED');
 return mode.epoch;
}
export async function postG16CanonicalSupplierReturnTx(tx:Tx,shopId:string,returnId:string,actor:{id:string;role:'OWNER'|'CASHIER'},sessionHash:string|null,epoch:string):Promise<string>{
 if(!g16RuntimeEnabled()||actor.role!=='OWNER'||!sessionHash||sessionHash.length<16)fail('G16_SUPPLIER_RETURN_PRINCIPAL_DENIED',403);
 try{
  const result=await tx.query<{location:string}>('SELECT public.g16_post_canonical_supplier_return($1,$2,$3,$4,$5,$6::bigint) AS location',[shopId,returnId,actor.id,sessionHash,actor.role,epoch]);
  if(!result.rows[0]?.location)fail('G16_SUPPLIER_RETURN_RESULT_UNPROVEN');
  return result.rows[0].location;
 }catch(e){
  const err=e as {code?:string;message?:string};
  if(err.code==='42501'||err.code==='23514'||err.code==='23505')fail(/^G16_[A-Z0-9_]{3,90}$/.test(err.message??'')?err.message!:'G16_SUPPLIER_RETURN_CONFLICT',err.code==='42501'?403:409);
  throw e;
 }
}
