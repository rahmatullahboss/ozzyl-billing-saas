/**
 * ORIGINAL ACTIVE G16 warranty claim resolution. Executes only AFTER the
 * authentic shared original G10+G16 settlement, real serial handover and
 * signed EMI plans are written on the SAME PoolClient. Never self-commits.
 *
 * The PostgreSQL protected command independently rechecks original receipt,
 * G10 pair, G16 source allocations, source/delivery serials and EMI events.
 * Without Agent 3/A00's certified money executor it MUST fail closed.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import type {lockG16WarrantyProtectedSourcesTx} from './exchange-g16-warranty-preflight.js';
import type {writeOriginalApprovedWarrantyNonstockTx}
  from './exchange-g16-warranty-original-return.js';
import type {writeG16WarrantyReplacementDeliveredTx}
  from './exchange-g16-warranty-replacement-sale.js';

type Sources=Awaited<ReturnType<typeof lockG16WarrantyProtectedSourcesTx>>;
type Original=Awaited<ReturnType<typeof writeOriginalApprovedWarrantyNonstockTx>>;
type Replacement=Awaited<ReturnType<typeof writeG16WarrantyReplacementDeliveredTx>>;

export class G16WarrantyResolutionError extends Error{
 readonly statusCode=409;
 constructor(readonly code:string){super(code);}
}
const deny=(code:string):never=>{throw new G16WarrantyResolutionError(code);};

export async function resolveG16WarrantyAfterOriginalMoneyTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 source:Sources,original:Original,replacement:Replacement,
 requestKey:string,note:string
){
 if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
   !/^[A-Za-z0-9_-]{16,100}$/.test(requestKey)||
   typeof note!=='string'||note.trim().length<12||note.trim().length>300||
   !/^[1-9][0-9]*$/.test(source.observedAuthorityEpoch??'')||
   source.originalProtectedLocationRowsLocked!==true||
   original.physicalStepExecutedInOpenTransaction!==true||
   replacement.replacementDeliveredInOpenTransaction!==true||
   replacement.newWarrantyIssuedInOpenTransaction!==true||
   source.postingAllowed!==false||
   original.postingAllowed!==false||replacement.postingAllowed!==false||
   original.claimId!==source.claimId||
   original.originalInvoiceId!==source.originalInvoiceId||
   replacement.replacementSerialUnitId!==source.replacementSerialUnitId||
   replacement.replacementTotalMinor!==source.financialPosition.replacementTotalMinor||
   original.returnId.length===0||replacement.replacementInvoiceId.length===0||
   replacement.replacementInvoiceId===original.originalInvoiceId)
   deny('G16_WARRANTY_RESOLUTION_ORIGINAL_EVIDENCE_REQUIRED');
 const availability=await tx.query<{ready:boolean}>(`
   SELECT to_regprocedure(
    'public.g16_resolve_atomic_warranty_exchange(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,boolean)'
   ) IS NOT NULL AS ready`);
 if(availability.rows[0]?.ready!==true)
   deny('G16_WARRANTY_RESOLUTION_SQL_NOT_ADMITTED');
 const money=await tx.query<{id:string;allocated_minor:string}>(`
   SELECT id,allocated_minor::text
     FROM g10_exchange_allocations
     WHERE shop_id=$1 AND original_invoice_id=$2
       AND original_return_id=$3 AND replacement_invoice_id=$4
       AND actor_user_id=$5
       AND xmin::text=pg_current_xact_id()::text`,[
   actor.shopId,original.originalInvoiceId,original.returnId,
   replacement.replacementInvoiceId,actor.id
 ]);
 const expectedInternal=source.financialPosition.internalCreditPossibleMinor;
 const zeroBacked=expectedInternal==='0'&&
   source.financialPosition.refundablePaidBackingMinor==='0'&&
   source.financialPosition.physicalRefundPossibleMinor==='0';
 if(zeroBacked){
   if(money.rowCount!==0)deny('G16_WARRANTY_RESOLUTION_ZERO_BACKED_CREDIT_FORBIDDEN');
 }else if(money.rowCount!==1||
    money.rows[0].allocated_minor!==expectedInternal)
   deny('G16_WARRANTY_RESOLUTION_ORIGINAL_MONEY_NOT_POSTED');
 const checked=await tx.query<{receipt:{
   claimId:string;eventId:string;originalInvoiceId:string;
   replacementInvoiceId:string;originalReturnId:string;allocationId:string|null;
   originalDueMinor:number;replacementDueMinor:number;
   originalWarrantyResolvedInOpenTransaction:boolean;commitVerified:boolean
 }}>(`
   SELECT public.g16_resolve_atomic_warranty_exchange(
     $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11) AS receipt`,[
   actor.shopId,source.claimId,original.returnId,replacement.replacementInvoiceId,
   replacement.replacementSerialUnitId,actor.id,sessionHash,
   source.observedAuthorityEpoch,requestKey,note.trim(),
   source.customerAgreedSubstituteOrUpgrade===true
 ]);
 const r=checked.rows[0]?.receipt;
 if(!r||!r.eventId||r.claimId!==source.claimId||
   r.originalInvoiceId!==original.originalInvoiceId||
   r.originalReturnId!==original.returnId||
   r.replacementInvoiceId!==replacement.replacementInvoiceId||
   r.allocationId!==(zeroBacked?null:money.rows[0]?.id)||
   r.originalWarrantyResolvedInOpenTransaction!==true||
   r.commitVerified!==false||
   !Number.isSafeInteger(r.originalDueMinor)||r.originalDueMinor<0||
   !Number.isSafeInteger(r.replacementDueMinor)||r.replacementDueMinor<0)
   deny('G16_WARRANTY_RESOLUTION_ORIGINAL_RECEIPT_MISMATCH');
 return Object.freeze({claimId:r.claimId,eventId:r.eventId,
   originalInvoiceId:r.originalInvoiceId,
   replacementInvoiceId:r.replacementInvoiceId,
   originalReturnId:r.originalReturnId,allocationId:r.allocationId,
   originalRemainingDueMinor:String(r.originalDueMinor),
   replacementRemainingDueMinor:String(r.replacementDueMinor),
   resolvedInOpenTransaction:true as const,
   postingAllowed:false as const,commitCertified:false as const});
}
