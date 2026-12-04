/**
 * GL-05B: canonical invoice payment row -> nonposting journal proposal.
 * No public endpoint, journal writer, settlement verification or account defaults.
 * A caller must provide Owner-configured, revision-bound semantic account slots.
 */
import {createHash} from 'node:crypto';
import {g16PrincipalTx,type G16Principal,type G16Tx} from '../branch/g16-common.js';
import {checkJournalProposal,type JournalAccount,type JournalProposal,type JournalCheck} from './gl-journal-proposal.js';

export type PaymentSlot='RECEIVABLE'|'CASH_RECORDED_CLEARING'|'MANUAL_BANK_CLEARING'|'MANUAL_MOBILE_CLEARING';
export type PaymentAccountMapping={shopId:string;slots:Partial<Record<PaymentSlot,{accountId:string;accountRevision:string}>>};
export type PaymentSource={
  shopId:string;paymentId:string;invoiceId:string;method:string;amountMinor:string;
  receivedOn:string|null;recordedAt:string|null;recordedDhakaDay:string|null;
  invoiceCreatedAt:string;invoiceDhakaDay:string;
};
export type PaymentMappingResult={
  mode:'PAYMENT_PROPOSAL_ONLY';status:'PROPOSED'|'BLOCKED';blockers:string[];
  proposal:JournalProposal|null;check:JournalCheck|null;
  settlementVerified:false;physicalCashVerified:false;canPostJournal:false;
};
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const day=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>='2000-01-01'&&s<='9998-12-31'&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const instant=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(s)&&day(s.slice(0,10))&&Number.isFinite(Date.parse(s))&&Number(s.slice(11,13))<24&&Number(s.slice(14,16))<60&&Number(s.slice(17,19))<60;
const dhakaDay=(s:string)=>new Date(Date.parse(s)+21600000).toISOString().slice(0,10);
const positive=(s:unknown):s is string=>typeof s==='string'&&/^[1-9]\d{0,18}$/.test(s)&&BigInt(s)<=9223372036854775807n;
const methods={CASH:'CASH_RECORDED_CLEARING',MANUAL_BANK:'MANUAL_BANK_CLEARING',MANUAL_MOBILE:'MANUAL_MOBILE_CLEARING'} as const;
const blocked=(...blockers:string[]):PaymentMappingResult=>({mode:'PAYMENT_PROPOSAL_ONLY',status:'BLOCKED',blockers,proposal:null,check:null,settlementVerified:false,physicalCashVerified:false,canPostJournal:false});

/** Read exactly one canonical payment ID under the existing G16 Owner proof.
 * No legacy date fallback, no aggregates, no customer reference/PII. The reader
 * does not establish source eligibility, an open period or a posted receivable.
 * Future posting must repeat this read with the necessary locks in its own tx.
 */
export async function readPaymentSourceTx(tx:G16Tx,principal:G16Principal,paymentId:string):Promise<PaymentSource|null>{
  if(!uuid(paymentId))throw Error('GL_INVALID_PAYMENT_ID');
  await g16PrincipalTx(tx,principal,true);
  const q=await tx.query<PaymentSource>(`
    SELECT p.shop_id::text AS "shopId",p.id::text AS "paymentId",i.id::text AS "invoiceId",
      p.method,p.amount_minor::text AS "amountMinor",
      to_char(p.received_on,'YYYY-MM-DD') AS "receivedOn",
      to_char(p.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "recordedAt",
      to_char(p.received_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS "recordedDhakaDay",
      to_char(i.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "invoiceCreatedAt",
      to_char(i.created_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS "invoiceDhakaDay"
    FROM public.invoice_payments p JOIN public.invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
    WHERE p.shop_id=$1::uuid AND p.id=$2::uuid
  `,[principal.actor.shopId,paymentId]);
  if(q.rows.length>1)throw Error('GL_PAYMENT_SOURCE_NOT_UNIQUE');
  return q.rows[0]??null;
}

export function proposePaymentJournal(source:PaymentSource,mapping:PaymentAccountMapping,
  accounts:readonly JournalAccount[]):PaymentMappingResult{
  if(!uuid(source.shopId)||!uuid(source.paymentId)||!uuid(source.invoiceId)||source.shopId!==mapping.shopId)
    return blocked('PAYMENT_TENANT_OR_ID_INVALID');
  if(!Object.hasOwn(methods,source.method))return blocked('UNSUPPORTED_PAYMENT_METHOD');
  if(!positive(source.amountMinor))return blocked('NONPOSITIVE_OR_INVALID_PAYMENT');
  // Backdated collection days are allowed only inside the explicitly recorded
  // interval; missing/legacy timestamps, pre-invoice dates and future dates fail.
  if(!instant(source.recordedAt)||!instant(source.invoiceCreatedAt)||
     !day(source.receivedOn)||!day(source.recordedDhakaDay)||!day(source.invoiceDhakaDay)||
     source.recordedAt<source.invoiceCreatedAt||
     source.recordedDhakaDay!==dhakaDay(source.recordedAt)||
     source.invoiceDhakaDay!==dhakaDay(source.invoiceCreatedAt)||
     source.receivedOn<source.invoiceDhakaDay||source.receivedOn>source.recordedDhakaDay)
    return blocked('PAYMENT_DATE_EVIDENCE_INCOMPLETE');
  const debitSlot=methods[source.method as keyof typeof methods];
  const receivable=mapping.slots.RECEIVABLE,debit=mapping.slots[debitSlot];
  if(!receivable||!debit)return blocked('MISSING_ACCOUNT_MAPPING');
  // No semantic alias: cash, bank, mobile and receivables are distinct accounts.
  const assigned=Object.values(mapping.slots);
  if(assigned.some(x=>!x||!uuid(x.accountId))||
     new Set(assigned.map(x=>x!.accountId)).size!==assigned.length)
    return blocked('ACCOUNT_MAPPING_ALIAS_OR_INVALID');
  for(const slot of [receivable,debit]){
    const found=accounts.filter(a=>a.shopId===source.shopId&&a.id===slot.accountId);
    if(found.length!==1||found[0].kind!=='ASSET'||!found[0].active||found[0].revision!==slot.accountRevision)
      return blocked('ACCOUNT_MAPPING_STALE_OR_WRONG_CATEGORY');
  }
  const sourceDigest=createHash('sha256').update(JSON.stringify(['GL_PAYMENT_SOURCE_V1',source.shopId,
    source.paymentId,source.invoiceId,source.method,source.amountMinor,source.receivedOn,
    source.recordedAt,source.invoiceCreatedAt])).digest('hex');
  const proposal:JournalProposal={shopId:source.shopId,effectiveDay:source.receivedOn,
    sourceKind:'INVOICE_PAYMENT_RECORDED',sourceId:source.paymentId,sourceDigest,lines:[
      {lineId:'recorded-clearing',accountId:debit.accountId,accountRevision:debit.accountRevision,side:'DEBIT',amountMinor:source.amountMinor},
      {lineId:'receivable',accountId:receivable.accountId,accountRevision:receivable.accountRevision,side:'CREDIT',amountMinor:source.amountMinor}
    ]};
  const check=checkJournalProposal(proposal,accounts);
  if(!check.valid)return blocked(...check.blockers);
  return {mode:'PAYMENT_PROPOSAL_ONLY',status:'PROPOSED',blockers:[],proposal,check,
    settlementVerified:false,physicalCashVerified:false,canPostJournal:false};
}
