/** GL-05E: canonical immediate invoice issuance -> nonposting proposal.
 * Tracked orders, void/refund, fulfillment, COGS and actual posting are separate.
 * This is not an accounting recognition policy for all merchant workflows.
 */
import {createHash} from 'node:crypto';
import {g16PrincipalTx,type G16Principal,type G16Tx} from '../branch/g16-common.js';
import {checkJournalProposal,type JournalAccount,type JournalProposal,type JournalCheck} from './gl-journal-proposal.js';

export type InvoiceIssueSlot='RECEIVABLE'|'SALES_REVENUE'|'SALES_TAX_PAYABLE';
type Slot={accountId:string;accountRevision:string};
export type InvoiceIssueMapping={shopId:string;slots:Partial<Record<InvoiceIssueSlot,Slot>>};
export type InvoiceIssueSource={
 shopId:string;invoiceId:string;status:string;trackedOrder:boolean;issuedAt:string;issuedDay:string;
 totalMinor:string;discountMinor:string;lines:{id:string;totalMinor:string}[];
 tax:{subtotalMinor:string;taxMinor:string;totalMinor:string;policyVersion:string;rateBps:number;calculationMode:string}|null;
};
export type InvoiceIssueResult={mode:'INVOICE_ISSUE_PROPOSAL_ONLY';status:'PROPOSED'|'BLOCKED';
 blockers:string[];proposal:JournalProposal|null;check:JournalCheck|null;
 canPostJournal:false;physicalCogsPosted:false;taxComplianceVerified:false};
const max=9223372036854775807n;
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const amount=(s:unknown):s is string=>typeof s==='string'&&/^(0|[1-9]\d{0,18})$/.test(s)&&BigInt(s)<=max;
const day=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>='2000-01-01'&&s<='9998-12-31'&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const instant=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(s)&&day(s.slice(0,10))&&Number.isFinite(Date.parse(s))&&Number(s.slice(11,13))<24&&Number(s.slice(14,16))<60&&Number(s.slice(17,19))<60;
const fail=(...blockers:string[]):InvoiceIssueResult=>({mode:'INVOICE_ISSUE_PROPOSAL_ONLY',status:'BLOCKED',blockers,proposal:null,check:null,canPostJournal:false,physicalCogsPosted:false,taxComplianceVerified:false});

/** One invoice, bounded canonical line identities and recorded tax snapshot.
 * Same transaction and existing G16 Owner session proof, no customer PII,
 * no report aggregate or current tax setting. Future writer must re-read
 * canonical immutable evidence and lock it in the authorized posting tx.
 */
export async function readInvoiceIssueSourceTx(tx:G16Tx,p:G16Principal,invoiceId:string):Promise<InvoiceIssueSource|null>{
 if(!uuid(invoiceId))throw Error('GL_INVALID_INVOICE_ID');
 await g16PrincipalTx(tx,p,true);
 const r=await tx.query<InvoiceIssueSource>(`
   SELECT i.shop_id::text AS "shopId",i.id::text AS "invoiceId",i.status,i.tracked_order AS "trackedOrder",
    to_char(i.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "issuedAt",
    to_char(i.created_at AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS "issuedDay",
    i.total_minor::text AS "totalMinor",i.discount_minor::text AS "discountMinor",
    COALESCE(l.lines,'[]'::jsonb) AS lines,
    CASE WHEN t.invoice_id IS NULL THEN NULL ELSE jsonb_build_object(
     'subtotalMinor',t.subtotal_minor::text,'taxMinor',t.tax_minor::text,'totalMinor',t.total_minor::text,
     'policyVersion',t.policy_version::text,'rateBps',t.rate_bps,'calculationMode',t.calculation_mode) END AS tax
   FROM public.invoices i LEFT JOIN public.invoice_tax_snapshots t ON t.shop_id=i.shop_id AND t.invoice_id=i.id
   LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',x.id::text,'totalMinor',x.total_minor::text) ORDER BY x.id) AS lines
    FROM (SELECT id,total_minor FROM public.invoice_lines WHERE shop_id=i.shop_id AND invoice_id=i.id ORDER BY id LIMIT 1001) x
   ) l ON true
   WHERE i.shop_id=$1::uuid AND i.id=$2::uuid
 `,[p.actor.shopId,invoiceId]);
 if(r.rows.length>1)throw Error('GL_INVOICE_SOURCE_NOT_UNIQUE');
 return r.rows[0]??null;
}

export function proposeInvoiceIssueJournal(s:InvoiceIssueSource,m:InvoiceIssueMapping,accounts:readonly JournalAccount[]):InvoiceIssueResult{
 if(!uuid(s.shopId)||!uuid(s.invoiceId)||m.shopId!==s.shopId)return fail('INVOICE_TENANT_OR_ID_INVALID');
 // No accrual for unfulfilled tracked orders; no original-only posting for an
 // already voided/refunded invoice until correction/reversal mapping exists.
 if(s.trackedOrder!==false||s.status!=='POSTED')return fail('INVOICE_LIFECYCLE_UNSUPPORTED');
 if(!instant(s.issuedAt)||!day(s.issuedDay)||new Date(Date.parse(s.issuedAt)+21600000).toISOString().slice(0,10)!==s.issuedDay)
  return fail('INVOICE_ISSUE_DATE_INVALID');
 if(!amount(s.totalMinor)||!amount(s.discountMinor)||s.totalMinor==='0'||!Array.isArray(s.lines)||s.lines.length<1||s.lines.length>1000)
  return fail('INVOICE_AMOUNT_OR_LINE_COVERAGE_INVALID');
 const lineIds=new Set<string>();let gross=0n;
 for(const l of s.lines){
  if(!l||!uuid(l.id)||lineIds.has(l.id)||!amount(l.totalMinor))return fail('INVOICE_LINE_INVALID');
  lineIds.add(l.id);gross+=BigInt(l.totalMinor);
 }
 if(gross>max||BigInt(s.discountMinor)>gross)return fail('INVOICE_DISCOUNT_OR_GROSS_INVALID');
 const net=gross-BigInt(s.discountMinor);
 let tax=0n;
 // Existing R09 tax-service and G16 contract: missing snapshot can mean
 // recorded legacy tax-free invoice ONLY when original lines less discount
 // reconcile exactly to the immutable billed total. Never use today's rate.
 if(s.tax!==null){
  const t=s.tax;
  if(!t||!amount(t.subtotalMinor)||!amount(t.taxMinor)||!amount(t.totalMinor)||!amount(t.policyVersion)||
    !Number.isInteger(t.rateBps)||t.rateBps<0||t.rateBps>10000||t.calculationMode!=='EXCLUSIVE'||
    BigInt(t.subtotalMinor)!==net||t.totalMinor!==s.totalMinor||
    BigInt(t.subtotalMinor)+BigInt(t.taxMinor)!==BigInt(t.totalMinor))
   return fail('INVOICE_TAX_SNAPSHOT_MISMATCH');
  tax=BigInt(t.taxMinor);
  // R09 uses half-up exact basis points; reject inconsistent snapshot.
  if((net*BigInt(t.rateBps)+5000n)/10000n!==tax)return fail('INVOICE_TAX_RATE_MISMATCH');
 }
 if(net<=0n||net+tax!==BigInt(s.totalMinor))return fail('INVOICE_RECORDED_TOTAL_MISMATCH');
 const required:readonly [InvoiceIssueSlot,JournalAccount['kind']][]=tax>0n?
  [['RECEIVABLE','ASSET'],['SALES_REVENUE','REVENUE'],['SALES_TAX_PAYABLE','LIABILITY']]:
  [['RECEIVABLE','ASSET'],['SALES_REVENUE','REVENUE']];
 const all=Object.values(m.slots);
 if(all.some(x=>!x||!uuid(x.accountId))||new Set(all.map(x=>x!.accountId)).size!==all.length)
  return fail('INVOICE_ACCOUNT_MAPPING_ALIAS_OR_INVALID');
 for(const [slot,kind] of required){
  const pick=m.slots[slot];if(!pick)return fail('INVOICE_ACCOUNT_MAPPING_MISSING');
  const found=accounts.filter(a=>a.shopId===s.shopId&&a.id===pick.accountId);
  if(found.length!==1||found[0].kind!==kind||!found[0].active||found[0].revision!==pick.accountRevision)
   return fail('INVOICE_ACCOUNT_MAPPING_STALE_OR_WRONG_CATEGORY');
 }
 const sourceDigest=createHash('sha256').update(JSON.stringify(['GL_INVOICE_ISSUE_V1',s.shopId,s.invoiceId,s.issuedAt,
  s.totalMinor,s.discountMinor,[...s.lines].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(l=>[l.id,l.totalMinor]),
  s.tax===null?null:[s.tax.subtotalMinor,s.tax.taxMinor,s.tax.totalMinor,s.tax.policyVersion,s.tax.rateBps,s.tax.calculationMode]])).digest('hex');
 const line=(lineId:string,slot:InvoiceIssueSlot,side:'DEBIT'|'CREDIT',amountMinor:string)=>{
  const a=m.slots[slot]!;return {lineId,...a,side,amountMinor};
 };
 const proposal:JournalProposal={shopId:s.shopId,effectiveDay:s.issuedDay,sourceKind:'INVOICE_ISSUED',sourceId:s.invoiceId,sourceDigest,
  lines:[line('receivable','RECEIVABLE','DEBIT',s.totalMinor),line('revenue','SALES_REVENUE','CREDIT',String(net)),
   ...(tax>0n?[line('sales-tax','SALES_TAX_PAYABLE','CREDIT',String(tax))]:[])]};
 const check=checkJournalProposal(proposal,accounts);
 if(!check.valid)return fail(...check.blockers);
 return {mode:'INVOICE_ISSUE_PROPOSAL_ONLY',status:'PROPOSED',blockers:[],proposal,check,
  canPostJournal:false,physicalCogsPosted:false,taxComplianceVerified:false};
}
