import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {checkOpeningDraft,openingSourceKinds, type OpeningDraftLine, type OpeningAccount} from '../../shared/gl-opening-draft.js';
import {compareOpeningSources} from '../../shared/gl-opening-source-comparison.js';
import {projectOpeningEvidenceAudit,type OpeningEvidenceAuditSource} from '../../shared/gl-opening-evidence-audit.js';
import {g16HistoricalDueTx} from '../branch/g16-finance-period.js';
import {loadHistoricalOpeningInventory} from './cogs-historical-valuation.js';
import {loadOpeningSupplierPayables} from './gl-opening-supplier-payables.js';
import {projectPostedJournalAccounts,type JournalAccountRow} from './gl-journal-report.js';
import {loadCogsSourceAdmissionTx} from './gl-cogs-source-admission.js';
import {loadCogsJournalReconciliationTx} from './gl-cogs-journal-reconciliation.js';
import {loadInventoryAssetParityTx} from './gl-inventory-asset-parity.js';
import {loadGrnApJournalReadbackTx} from './gl-grn-ap-journal-readback.js';
import {loadSupplierApGlReconciliationTx} from './gl-supplier-ap-reconciliation.js';
import {loadSupplierApSourceAggregateTx} from './gl-supplier-ap-source-aggregate.js';
import {loadSupplierPaymentEvidenceTx} from './gl-supplier-ap-payment-evidence.js';
import {loadReturnCogsSourceTx} from './gl-return-cogs-source.js';

/** V11-09: Owner-only nonposting CoA configuration. PostgreSQL does the
 * mandatory cryptographic Owner proof and revocation check a second time. */
const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid});
const code=z.string().regex(/^[A-Z][A-Z0-9.-]{1,23}$/);
const kind=z.enum(['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE']);
const body=z.strictObject({
  id:uuid,code,name:z.string().trim().min(2).max(120),
  kind,active:z.boolean(),
  expectedRevision:z.number().int().safe().min(0).max(9007199254740990)
});
const fiscalBody=z.strictObject({
  fiscalYearStartMonth:z.number().int().min(1).max(12),
  expectedRevision:z.number().int().safe().min(0).max(9007199254740990)
});
const openingLine=z.strictObject({
  source:z.enum(Object.keys(openingSourceKinds) as [keyof typeof openingSourceKinds,...(keyof typeof openingSourceKinds)[]]),
  accountId:uuid,accountRevision:z.string().regex(/^[1-9][0-9]{0,15}$/),
  evidenceRef:z.string().min(1).max(160).refine(v=>v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v)),
  amountMinor:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),side:z.enum(['DEBIT','CREDIT'])
});
const openingBody=z.strictObject({
  openingDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fiscalPolicyRevision:z.number().int().safe().min(1),
  expectedRevision:z.number().int().safe().min(0).max(9007199254740990),
  lines:z.array(openingLine).min(1).max(1000)
});
type OpeningRow={openingDate:string;fiscalPolicyRevision:string;lines:OpeningDraftLine[];revision:string;updatedAt:string};
const openingSelected=`to_char(opening_date,'YYYY-MM-DD') AS "openingDate",
  fiscal_policy_revision::text AS "fiscalPolicyRevision",lines,
  revision::text AS revision,updated_at AS "updatedAt"`;
type FiscalRow={
  fiscalYearStartMonth:number;timezone:'Asia/Dhaka';
  cadence:'MONTHLY';revision:string;
};
type ChartRow={
  id:string;code:string;name:string;kind:z.infer<typeof kind>;
  active:boolean;revision:string;createdAt:string;updatedAt:string
};
function ownerToken(request:FastifyRequest){
  const raw=request.cookies[cookieName];
  if(!raw||raw.length>256)throw new HttpError(401,'G17_UNAUTHENTICATED','লগইন প্রয়োজন');
  return raw;
}
export async function assertOwner(request:FastifyRequest,shopId:string){
  ownerToken(request);
  if(!await actorFromRequest(request))
    throw new HttpError(401,'G17_UNAUTHENTICATED','লগইন প্রয়োজন');
  const actor=await shopActor(request,shopId);
  if(!actor||actor.role!=='OWNER')
    throw new HttpError(403,'G17_OWNER_ONLY','Chart of Accounts শুধু দোকানের মালিক পরিচালনা করতে পারবেন');
  if(!activeSubscription(actor))
    throw new HttpError(403,'G17_SUBSCRIPTION_INACTIVE','সাবস্ক্রিপশন সক্রিয় নয়');
}
export async function authTransaction<T>(request:FastifyRequest,shopId:string,
  fn:(tx:PoolClient)=>Promise<T>,readOnly=false){
  return scopedTx(shopId,async tx=>{
    await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[ownerToken(request)]);
    return fn(tx);
  },readOnly?{isolation:'REPEATABLE READ',readOnly:true}:{});
}
const selected='id,code,name,kind,active,revision::text AS revision,'+
  'created_at AS "createdAt",updated_at AS "updatedAt"';
function errorMapping(error:unknown):never{
  const code=(error as {code?:string})?.code;
  if(code==='42501')throw new HttpError(403,'G17_OWNER_REVOKED','মালিকের সেশন/অনুমতি পরিবর্তিত হয়েছে');
  if(code==='23505')throw new HttpError(409,'G17_DUPLICATE_ACCOUNT','অন্য account-এর code/identity আগে থেকেই আছে');
  if(code==='40001')throw new HttpError(409,'G17_STALE_REVISION','অন্য পরিবর্তন আগে হয়েছে; তালিকা refresh করুন');
  if(code==='57014')throw new HttpError(503,'G17_REPORT_SCAN_TIMEOUT','যাচাইয়ের সময়সীমা শেষ; কোনো আংশিক মোট নিশ্চিত হয়নি।');
  if(code==='23514'||code==='22001'||code==='22003'||code==='22007'||code==='22008')
    throw new HttpError(422,'G17_INVALID_ACCOUNT','Account-এর তথ্য অনুমোদিত সীমার বাইরে');
  throw error;
}
async function openingReply(tx:PoolClient,shopId:string,draft:OpeningRow|null){
  const fiscal=await tx.query<FiscalRow>(`SELECT fiscal_year_start_month AS "fiscalYearStartMonth",
    timezone_name AS timezone,period_cadence AS cadence,revision::text AS revision
    FROM public.g17_fiscal_policy_get($1::uuid)`,[shopId]);
  const date=await tx.query<{todayDhaka:string}>(`SELECT to_char(
    now() AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS "todayDhaka"`);
  const chart=await tx.query<OpeningAccount>(`SELECT ${selected}
    FROM public.g17_chart_accounts_list($1::uuid)`,[shopId]);
  const policy=fiscal.rows[0]??null;
  return {mode:'OPENING_DRAFT_ONLY' as const,draft,policy,todayDhaka:date.rows[0].todayDhaka,
    preflight:draft?checkOpeningDraft(chart.rows,draft.lines):null,
    fiscalStale:!!draft&&draft.fiscalPolicyRevision!==policy?.revision,
    evidenceVerified:false as const,canImportOpeningBalances:false as const,canPostJournal:false as const};
}
const reviewSelected=`id,draft_revision::text AS "draftRevision",
  to_char(opening_date,'YYYY-MM-DD') AS "openingDate",fiscal_policy_revision::text AS "fiscalPolicyRevision",
  line_index AS "lineIndex",line_snapshot AS line,decision,note,reviewed_by AS "reviewedBy",reviewed_at AS "reviewedAt"`;
const reviewRevision=z.string().regex(/^[1-9][0-9]{0,15}$/);
const reviewInput=z.strictObject({
  id:uuid,draftRevision:reviewRevision,lineIndex:z.number().int().min(0).max(999),
  decision:z.enum(['REFERENCE_REVIEWED','NEEDS_CORRECTION']),
  note:z.string().min(1).max(300).refine(v=>v.trim()===v&&Array.from(v).every(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)!==127))
});
const reviewBoundary={mode:'OPENING_REFERENCE_REVIEW_ONLY' as const,evidenceVerified:false as const,canImportOpeningBalances:false as const,canPostJournal:false as const};
const documentInput=z.strictObject({
  id:uuid,draftRevision:reviewRevision,lineIndex:z.number().int().min(0).max(999),
  sha256:z.string().regex(/^[0-9a-f]{64}$/),
  byteSize:z.number().int().min(1).max(10*1024*1024),
  mimeType:z.enum(['application/pdf','image/png','image/jpeg','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
});
const documentSelected=`id,draft_revision::text AS "draftRevision",to_char(opening_date,'YYYY-MM-DD') AS "openingDate",
 fiscal_revision::text AS "fiscalRevision",line_index AS "lineIndex",line_snapshot AS line,
 document_sha256 AS sha256,byte_size::text AS "byteSize",mime_type AS "mimeType",
 recorded_by AS "recordedBy",recorded_at AS "recordedAt"`;
const documentBoundary={mode:'OPENING_DOCUMENT_FINGERPRINT_ONLY' as const,
  originalFileStored:false as const,serverHashVerified:false as const,evidenceVerified:false as const,
  canImportOpeningBalances:false as const,canPostJournal:false as const};
const mappingAccount=z.strictObject({accountId:uuid,accountRevision:reviewRevision});
const legacyMappingSlots=z.strictObject({
  RECEIVABLE:mappingAccount.optional(),CASH_RECORDED_CLEARING:mappingAccount.optional(),
  MANUAL_BANK_CLEARING:mappingAccount.optional(),MANUAL_MOBILE_CLEARING:mappingAccount.optional()
});
const mappingSlots=legacyMappingSlots.extend({SALES_REVENUE:mappingAccount.optional(),SALES_TAX_PAYABLE:mappingAccount.optional()});
const mappingInput=z.strictObject({requestId:uuid,expectedRevision:z.number().int().safe().min(0).max(9007199254740990),slots:mappingSlots});
const allMappingSlots=mappingSlots.extend({INVENTORY_ASSET:mappingAccount.optional(),COGS_EXPENSE:mappingAccount.optional(),SUPPLIER_AP_PAYABLE:mappingAccount.nullable().optional(),SUPPLIER_REFUND_RECEIVABLE:mappingAccount.nullable().optional(),SUPPLIER_RETURN_LOSS:mappingAccount.nullable().optional(),SUPPLIER_RETURN_GAIN:mappingAccount.nullable().optional(),SALARY_EXPENSE:mappingAccount.nullable().optional(),SALARY_PAYABLE:mappingAccount.nullable().optional(),SALARY_TAX_PAYABLE:mappingAccount.nullable().optional(),SALARY_STATUTORY_PAYABLE:mappingAccount.nullable().optional(),SALARY_ADVANCE_RECEIVABLE:mappingAccount.nullable().optional()});
const allMappingInput=mappingInput.extend({slots:allMappingSlots});
const legacyMappingInput=mappingInput.extend({slots:legacyMappingSlots});
type MappingRow={requestId:string;revision:string;slots:z.infer<typeof allMappingSlots>;configuredAt:string};
function legacyMapping(row:MappingRow|null):MappingRow|null{
  if(!row)return null;
  const {SALES_REVENUE,SALES_TAX_PAYABLE,INVENTORY_ASSET,COGS_EXPENSE,SUPPLIER_AP_PAYABLE,SUPPLIER_REFUND_RECEIVABLE,SUPPLIER_RETURN_LOSS,SUPPLIER_RETURN_GAIN,SALARY_EXPENSE,SALARY_PAYABLE,SALARY_TAX_PAYABLE,SALARY_STATUTORY_PAYABLE,SALARY_ADVANCE_RECEIVABLE,...slots}=row.slots;
  return {...row,slots};
}
function sixSlotMapping(row:MappingRow|null):MappingRow|null{
  if(!row)return null;
  const {INVENTORY_ASSET,COGS_EXPENSE,SUPPLIER_AP_PAYABLE,SUPPLIER_REFUND_RECEIVABLE,SUPPLIER_RETURN_LOSS,SUPPLIER_RETURN_GAIN,SALARY_EXPENSE,SALARY_PAYABLE,SALARY_TAX_PAYABLE,SALARY_STATUTORY_PAYABLE,SALARY_ADVANCE_RECEIVABLE,...slots}=row.slots;
  return {...row,slots};
}
const mappingSelected='request_id AS "requestId",revision::text AS revision,slots,configured_at AS "configuredAt"';
async function mappingReply(tx:PoolClient,shopId:string,mapping:MappingRow|null){
  const rows=await tx.query<OpeningAccount>(`SELECT ${selected} FROM public.g17_chart_accounts_list($1::uuid)`,[shopId]);
  const candidate=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g17_post_supplier_return_candidate(uuid,uuid)') IS NOT NULL AS ready");
  const staleSlots=Object.entries(mapping?.slots??{}).filter(([key,slot])=>!slot||
    !rows.rows.some(a=>a.id===slot.accountId&&a.active&&a.kind===((key==='SALES_REVENUE'||key==='SUPPLIER_RETURN_GAIN')?'REVENUE':(key==='SALES_TAX_PAYABLE'||key==='SUPPLIER_AP_PAYABLE'||key==='SALARY_PAYABLE'||key==='SALARY_TAX_PAYABLE'||key==='SALARY_STATUTORY_PAYABLE')?'LIABILITY':(key==='COGS_EXPENSE'||key==='SUPPLIER_RETURN_LOSS'||key==='SALARY_EXPENSE')?'EXPENSE':'ASSET')&&a.revision===slot.accountRevision)).map(([key])=>key);
  const payroll=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g17_post_payroll_expense_engine(uuid,uuid,uuid,uuid,bigint,uuid,bigint)') IS NOT NULL AS ready");
  const classified=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g17_hr_finance_review(uuid,uuid,text,uuid,uuid,date,bigint,text,text)') IS NOT NULL AS ready");
  return {mode:'PAYMENT_MAPPING_CONFIG_ONLY' as const,mapping,staleSlots,payrollMappingSupported:payroll.rows[0]?.ready===true,classifiedPayrollMappingSupported:classified.rows[0]?.ready===true,
    canPostJournal:false as const,settlementVerified:false as const,supplierAdjustmentMappingSupported:candidate.rows[0]?.ready===true};
}
const periodMonth=z.string().regex(/^\d{4}-\d{2}-01$/).refine(v=>{
  const t=Date.parse(v+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
});
const periodInput=z.strictObject({
  periodStart:periodMonth,status:z.enum(['OPEN','CLOSED']),
  expectedRevision:z.number().int().safe().min(0).max(9007199254740990),
  requestId:uuid,reason:z.string().trim().min(8).max(300)
});
type PeriodRow={periodStart:string;status:'OPEN'|'CLOSED';revision:string;changedAt:string;lastRequestId:string};
const periodColumns=`to_char(period_start,'YYYY-MM-DD') AS "periodStart",
  status,revision::text AS revision,changed_at AS "changedAt",last_request_id AS "lastRequestId"`;
const journalDay=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{
 const t=Date.parse(v+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
});
const journalReportQuery=z.strictObject({
 from:journalDay,to:journalDay,beforeDay:journalDay.optional(),beforeId:uuid.optional()
}).superRefine((v,ctx)=>{
 if(v.from>v.to||Date.parse(v.to)-Date.parse(v.from)>366*86400000||
   Boolean(v.beforeDay)!==Boolean(v.beforeId))
   ctx.addIssue({code:'custom',message:'INVALID_JOURNAL_DATE_OR_CURSOR'});
});
type JournalEntryView={
 journalId:string;effectiveDay:string;sourceKind:string;sourceId:string;
 debitMinor:string;creditMinor:string;receiptDigest:string;lines:unknown;recordedAt:string
};
export function registerGlChartRoutes(app:FastifyInstance):void{
  // GL-05K source evidence admission ONLY. Never writes a ledger entry.
  // Do not treat the SQL055 source predicate as financial posting approval.
  app.get('/api/shops/:shopId/accounting/cogs-source/:invoiceId',
    {config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async(request,reply)=>{
      reply.header('Cache-Control','private, no-store');
      const {shopId,invoiceId}=z.strictObject({shopId:uuid,invoiceId:uuid}).parse(request.params);
      await assertOwner(request,shopId);
      try{
        return await authTransaction(request,shopId,
          async tx=>loadCogsSourceAdmissionTx(tx,shopId,invoiceId),true);
      }catch(error){return errorMapping(error);}
    });
  // GL05M: compare exact source-cost proof and immutable stored journal/audit.
  // It never authorizes posting and does not imply a balanced inventory opening.
  app.get('/api/shops/:shopId/accounting/cogs-reconciliation/:invoiceId',
    {config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
      reply.header('Cache-Control','private, no-store');
      const {shopId,invoiceId}=z.strictObject({shopId:uuid,invoiceId:uuid}).parse(request.params);
      await assertOwner(request,shopId);
      try{return await authTransaction(request,shopId,
        async tx=>loadCogsJournalReconciliationTx(tx,shopId,invoiceId),true);
      }catch(error){return errorMapping(error);}
    });
  // GL05P: Owner-only previous *completed* Dhaka-day physical valuation
  // compared with a mapped journal asset account, numerical parity only.
  app.get('/api/shops/:shopId/accounting/inventory-asset-parity',
    {config:{rateLimit:{max:3,timeWindow:'1 minute'}}},async(request,reply)=>{
      reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
      const {shopId}=params.parse(request.params);
      await assertOwner(request,shopId);
      try{return await authTransaction(request,shopId,
        async tx=>loadInventoryAssetParityTx(tx,shopId),true);
      }catch(error){return errorMapping(error);}
    });
  // GL05AZ: exact Purchase Receipt original AP journal storage/audit readback.
  // This is NOT journal writer permission or current-source SHA256 certification.
  app.get('/api/shops/:shopId/accounting/grn-ap-journal/:receiptId',
   {config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
    const {shopId,receiptId}=z.strictObject({shopId:uuid,receiptId:uuid}).parse(request.params);
    await assertOwner(request,shopId);
    try{return await authTransaction(request,shopId,async tx=>{
      await tx.query("SELECT set_config('statement_timeout','7000',true)");
      return loadGrnApJournalReadbackTx(tx,shopId,receiptId);
    },true);}catch(error){return errorMapping(error);}
   });
  // GL05Q: physically returned original COGS source only; no reversal write.
  // Original SALE cost and linked RESTOCK both must have immutable provenance.
  app.get('/api/shops/:shopId/accounting/supplier-ap-reconciliation/:receiptId',
    {config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(request,reply)=>{
     reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
     const {shopId,receiptId}=z.strictObject({shopId:uuid,receiptId:uuid}).parse(request.params);
     await assertOwner(request,shopId);
     try{return await authTransaction(request,shopId,async tx=>{
       await tx.query("SELECT set_config('statement_timeout','7000',true)");
       return loadSupplierApGlReconciliationTx(tx,shopId,receiptId);
     },true);}catch(error){return errorMapping(error);}
    });
   // GL05BT: Owner-only bounded full-source scan for receipt ↔ payable linkage.
   // A linked operational record never certifies external payment, a journal
   // or independent mapping approval. At >100 rows it fails closed as overflow.
   app.get('/api/shops/:shopId/accounting/supplier-ap-source-integrity',
    {config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(request,reply)=>{
     reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
     const {shopId}=params.parse(request.params);
     await assertOwner(request,shopId);
     try{return await authTransaction(request,shopId,async tx=>{
      await tx.query("SELECT set_config('statement_timeout','7000',true)");
      return loadSupplierApSourceAggregateTx(tx,shopId);
     },true);}catch(error){return errorMapping(error);}
    });
   // GL05BZ: recorded-only supplier payment methods; never external settlement.
   app.get('/api/shops/:shopId/accounting/supplier-ap-payment-evidence',
    {config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(request,reply)=>{
     reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
     const {shopId}=params.parse(request.params);
     await assertOwner(request,shopId);
     try{return await authTransaction(request,shopId,async tx=>{
      await tx.query("SELECT set_config('statement_timeout','7000',true)");
      return loadSupplierPaymentEvidenceTx(tx,shopId);
     },true);}catch(error){return errorMapping(error);}
    });
   // GL05BN: Owner receipt picker for read-only AP↔GL reconciliation.
   // A bounded keyset page of real supplier payables, never fabricated
   // settlement or a journal posting approval. No source table mutations.
   app.get('/api/shops/:shopId/accounting/supplier-ap-receipts',
    {config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
     reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
     const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
     const cursor=z.strictObject({
      beforeAt:z.string().datetime({offset:true}).optional(),
      beforeId:uuid.optional()
     }).refine(x=>Boolean(x.beforeAt)===Boolean(x.beforeId),{
      message:'Both receipt cursor fields are required'}).parse(request.query);
     try{return await authTransaction(request,shopId,async tx=>{
      await tx.query("SELECT set_config('statement_timeout','5000',true)");
      const q=await tx.query<{receiptId:string;receivedAt:Date;originalMinor:string}>(`
       SELECT r.id AS "receiptId",r.created_at AS "receivedAt",
        p.original_amount_minor::text AS "originalMinor"
       FROM public.purchase_receipts r
       JOIN public.purchase_payables p ON p.shop_id=r.shop_id AND p.receipt_id=r.id
       WHERE r.shop_id=$1::uuid AND p.shop_id=$1::uuid
        AND ($2::timestamptz IS NULL OR (r.created_at,r.id)<($2::timestamptz,$3::uuid))
       ORDER BY r.created_at DESC,r.id DESC LIMIT 21
      `,[shopId,cursor.beforeAt??null,cursor.beforeId??null]);
      const items=q.rows.slice(0,20).map(r=>({
       receiptId:r.receiptId,receivedAt:r.receivedAt.toISOString(),
       originalMinor:r.originalMinor
      }));
      const last=items[items.length-1];
      return {mode:'SUPPLIER_AP_RECEIPT_CHOICES_READONLY' as const,items,
       nextCursor:q.rows.length>20&&last?{beforeAt:last.receivedAt,beforeId:last.receiptId}:null,
       journalPostingEnabled:false as const,bankSettlementVerified:false as const,
       canPostJournal:false as const};
     },true);}catch(error){return errorMapping(error);}
    });
   // GL05Q original COGS readback.
   app.get('/api/shops/:shopId/accounting/return-cogs-source/:invoiceId',
   {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
    const {shopId,invoiceId}=z.strictObject({shopId:uuid,invoiceId:uuid}).parse(request.params);
    await assertOwner(request,shopId);
    try{return await authTransaction(request,shopId,
      async tx=>loadReturnCogsSourceTx(tx,shopId,invoiceId),true);
    }catch(error){return errorMapping(error);}
   });
  // GL-06A: read ONLY immutable posted journals. Not operational finance,
  // not an audited opening statement, and does not enable financial posting.
  app.get('/api/shops/:shopId/accounting/journal-reports',
   {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const q=journalReportQuery.parse(request.query);
    try{return await authTransaction(request,shopId,async tx=>{
      const summary=await tx.query<JournalAccountRow>(`SELECT
        account_id AS "accountId",account_code AS "accountCode",
        account_name AS "accountName",account_kind AS "accountKind",
        debit_minor AS "debitMinor",credit_minor AS "creditMinor",
        period_debit_minor AS "periodDebitMinor",period_credit_minor AS "periodCreditMinor"
        FROM public.g17_journal_account_summary($1::uuid,$2::date,$3::date)`,
        [shopId,q.from,q.to]);
      const projection=projectPostedJournalAccounts(summary.rows);
      const result=await tx.query<JournalEntryView>(`SELECT
        journal_id AS "journalId",effective_day AS "effectiveDay",
        source_kind AS "sourceKind",source_id AS "sourceId",
        debit_minor AS "debitMinor",credit_minor AS "creditMinor",
        receipt_digest AS "receiptDigest",lines,recorded_at AS "recordedAt"
        FROM public.g17_journal_entries_list(
          $1::uuid,$2::date,$3::date,$4::date,$5::uuid,31)`,
        [shopId,q.from,q.to,q.beforeDay??null,q.beforeId??null]);
      const items=result.rows.slice(0,30);
      const last=items[items.length-1];
      return {mode:'JOURNAL_POSTED_ONLY' as const,from:q.from,to:q.to,
        ...projection,entries:items,
        nextCursor:result.rows.length>30&&last?{beforeDay:last.effectiveDay,beforeId:last.journalId}:null,
        journalOnly:true as const,sourceCoverageVerified:false as const,
        openingEvidenceVerified:false as const,statementsCertified:false as const,
        canPostJournal:false as const};
    },true);}catch(error){return errorMapping(error);}
   });
  // GL-04H: exact current-revision local document custody/integrity.
  // Never confuses byte-identity, Owner reference notes or recorded POS totals
  // with independent provider verification or authorization to post.
  app.get('/api/shops/:shopId/accounting/opening-draft/evidence-audit',
    {config:{rateLimit:{max:4,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const {revision}=z.strictObject({revision:reviewRevision}).parse(request.query);
    try{return await authTransaction(request,shopId,async tx=>{
      await tx.query("SELECT set_config('statement_timeout','7000',true)");
      const result=await tx.query<OpeningEvidenceAuditSource>(`SELECT
        line_index AS "lineIndex",line_snapshot AS line,
        fingerprint_count::text AS "fingerprintCount",
        custody_count::text AS "custodyCount",
        bytes_integrity_count::text AS "bytesIntegrityCount",
        bytes_failed_count::text AS "bytesFailedCount",
        latest_review_decision AS "latestReviewDecision",
        latest_review_at AS "latestReviewAt"
        FROM public.g17_opening_evidence_audit($1::uuid,$2::bigint)`,[shopId,revision]);
      return {...projectOpeningEvidenceAudit(result.rows),draftRevision:revision};
    },true);}catch(error){return errorMapping(error);}
  });
  app.get('/api/shops/:shopId/accounting/opening-draft/document-fingerprints',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const {revision,offset}=z.strictObject({revision:reviewRevision,
      offset:z.string().regex(/^(0|[1-9][0-9]{0,5})$/).default('0')}).parse(request.query);
    try{return await authTransaction(request,shopId,async tx=>{
      const rows=await tx.query(`SELECT ${documentSelected}
        FROM public.g17_opening_document_list($1::uuid,$2::bigint,$3::integer)`,[shopId,revision,offset]);
      const status=await tx.query<{id:string;stored:boolean}>(`SELECT id,stored
        FROM public.g17_opening_custody_status($1::uuid,$2::bigint,$3::integer)`,
        [shopId,revision,offset]);
      const saved=new Map(status.rows.map(e=>[e.id,e.stored]));
      return {...documentBoundary,draftRevision:revision,
        events:rows.rows.slice(0,50).map(e=>({...e,originalStored:saved.get(e.id)===true})),
        nextOffset:rows.rows.length>50?Number(offset)+50:null};
    },true);}catch(error){return errorMapping(error);}
  });
  app.post('/api/shops/:shopId/accounting/opening-draft/document-fingerprints',
    {config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const input=documentInput.parse(request.body);
    try{return await authTransaction(request,shopId,async tx=>{
      const rows=await tx.query(`SELECT ${documentSelected}
        FROM public.g17_opening_document_add($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::text,$6::bigint,$7::text)`,
        [shopId,input.id,input.draftRevision,input.lineIndex,input.sha256,input.byteSize,input.mimeType]);
      if(rows.rowCount!==1)throw Error('G17_DOCUMENT_RECEIPT_INCONSISTENT');
      return {...documentBoundary,event:rows.rows[0]};
    });}catch(error){return errorMapping(error);}
  });
  // Compatibility for existing native clients. Legacy reads never reveal the
  // new slots; legacy writes preserve them under the same revision CAS.
  app.get('/api/shops/:shopId/accounting/payment-mapping',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    try{return await authTransaction(request,shopId,async tx=>{
      const r=await tx.query<MappingRow>(`SELECT ${mappingSelected} FROM public.g17_payment_mapping_get($1::uuid)`,[shopId]);
      return mappingReply(tx,shopId,legacyMapping(r.rows[0]??null));
    },true);}catch(error){return errorMapping(error);}
  });
  app.put('/api/shops/:shopId/accounting/payment-mapping',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const input=legacyMappingInput.parse(request.body);
    try{return await authTransaction(request,shopId,async tx=>{
      const r=await tx.query<MappingRow>(`SELECT ${mappingSelected} FROM public.g17_payment_mapping_put($1::uuid,$2::uuid,$3::bigint,$4::jsonb)`,
        [shopId,input.requestId,input.expectedRevision,JSON.stringify(input.slots)]);
      if(r.rowCount!==1)throw Error('G17_PAYMENT_MAPPING_INCONSISTENT');
      return mappingReply(tx,shopId,legacyMapping(r.rows[0]));
    });}catch(error){return errorMapping(error);}
  });
  app.get('/api/shops/:shopId/accounting/account-mapping',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    try{return await authTransaction(request,shopId,async tx=>{
      const r=await tx.query<MappingRow>(`SELECT ${mappingSelected} FROM public.g17_payment_mapping_get($1::uuid)`,[shopId]);
      return mappingReply(tx,shopId,sixSlotMapping(r.rows[0]??null));
    },true);}catch(error){return errorMapping(error);}
  });
  app.put('/api/shops/:shopId/accounting/account-mapping',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const input=mappingInput.parse(request.body);
    try{return await authTransaction(request,shopId,async tx=>{
      const r=await tx.query<MappingRow>(`SELECT ${mappingSelected} FROM public.g17_account_mapping_put($1::uuid,$2::uuid,$3::bigint,$4::jsonb)`,
        [shopId,input.requestId,input.expectedRevision,JSON.stringify(input.slots)]);
      if(r.rowCount!==1)throw Error('G17_PAYMENT_MAPPING_INCONSISTENT');
      return mappingReply(tx,shopId,sixSlotMapping(r.rows[0]));
    });}catch(error){return errorMapping(error);}
  });
  // GL265 full 8-slot Owner configuration. Existing 4- and 6-slot routes
  // remain compatibility views and cannot erase newer mapping categories.
  app.get('/api/shops/:shopId/accounting/all-account-mapping',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    try{return await authTransaction(request,shopId,async tx=>{
      const r=await tx.query<MappingRow>(`SELECT ${mappingSelected} FROM public.g17_payment_mapping_get($1::uuid)`,[shopId]);
      return mappingReply(tx,shopId,r.rows[0]??null);
    },true);}catch(error){return errorMapping(error);}
  });
  app.put('/api/shops/:shopId/accounting/all-account-mapping',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const input=allMappingInput.parse(request.body);
    try{return await authTransaction(request,shopId,async tx=>{
      const r=await tx.query<MappingRow>(`SELECT ${mappingSelected} FROM public.g17_all_account_mapping_put($1::uuid,$2::uuid,$3::bigint,$4::jsonb)`,
        [shopId,input.requestId,input.expectedRevision,JSON.stringify(input.slots)]);
      if(r.rowCount!==1)throw Error('G17_MAPPING_RECEIPT_MISSING');
      return mappingReply(tx,shopId,r.rows[0]);
    });}catch(error){return errorMapping(error);}
  });
  app.get('/api/shops/:shopId/accounting/opening-draft/reviews',
    {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const {revision,offset}=z.strictObject({revision:reviewRevision,
      offset:z.string().regex(/^(0|[1-9][0-9]{0,5})$/).default('0')}).parse(request.query);
    try{
      return await authTransaction(request,shopId,async tx=>{
        const result=await tx.query(`SELECT ${reviewSelected}
          FROM public.g17_opening_review_list($1::uuid,$2::bigint,$3::integer)`,[shopId,revision,offset]);
        return {...reviewBoundary,draftRevision:revision,events:result.rows.slice(0,50),
          nextOffset:result.rows.length>50?Number(offset)+50:null};
      },true);
    }catch(error){return errorMapping(error);}
  });
  app.post('/api/shops/:shopId/accounting/opening-draft/reviews',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const input=reviewInput.parse(request.body);
    try{
      return await authTransaction(request,shopId,async tx=>{
        const result=await tx.query(`SELECT ${reviewSelected}
          FROM public.g17_opening_review_add($1::uuid,$2::uuid,$3::bigint,$4::integer,$5::text,$6::text)`,
          [shopId,input.id,input.draftRevision,input.lineIndex,input.decision,input.note]);
        if(result.rowCount!==1)throw Error('G17_REVIEW_INCONSISTENT');
        return {...reviewBoundary,event:result.rows[0]};
      });
    }catch(error){return errorMapping(error);}
  });
  app.get('/api/shops/:shopId/accounting/opening-draft/source-comparison',
    {config:{rateLimit:{max:4,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const {revision}=z.strictObject({revision:z.string().regex(/^[1-9][0-9]{0,15}$/)}).parse(request.query);
    try{
      return await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<OpeningRow>(`SELECT ${openingSelected}
          FROM public.g17_opening_draft_get($1::uuid)`,[shopId]);
        const draft=rows.rows[0];
        if(!draft||draft.revision!==revision)throw new HttpError(409,'G17_STALE_REVISION','সংরক্ষিত খসড়া পরিবর্তিত হয়েছে; আবার লোড করুন।');
        const policy=await tx.query<{revision:string}>(`SELECT revision::text AS revision
          FROM public.g17_fiscal_policy_get($1::uuid)`,[shopId]);
        const chart=await tx.query<OpeningAccount>(`SELECT ${selected}
          FROM public.g17_chart_accounts_list($1::uuid)`,[shopId]);
        const fiscalStale=policy.rows[0]?.revision!==draft.fiscalPolicyRevision;
        const openingDate=draft.openingDate;
        // Shop-wide historical due; no branch selector, no browser-supplied source.
        // Do not query unsupported dates or stale policies; never substitute zero.
        const source=!fiscalStale&&openingDate>='2000-01-01'&&openingDate<='9998-12-31'
          ?{from:openingDate,to:openingDate,timeZone:'Asia/Dhaka',includesHistoricalDue:true,
              historicalDue:await g16HistoricalDueTx(tx,shopId,null,{from:openingDate,to:openingDate})}
          :null;
        // Scan expensive historical sources only for corresponding saved lines.
        // Inventory is the previous complete Dhaka day's recorded WAC cohort,
        // not today's stock multiplied by today's catalog price.
        const eligible=!fiscalStale&&openingDate>'2000-01-01'&&openingDate<='9998-12-31';
        const previous=eligible?new Date(Date.parse(openingDate+'T00:00:00Z')-86400000).toISOString().slice(0,10):null;
        const stock=previous&&draft.lines.some(l=>l.source==='INVENTORY')
          ?await loadHistoricalOpeningInventory(tx,shopId,previous):null;
        const inventory=stock?{
          basis:stock.scope,cutoffAt:new Date(stock.cutoff).toISOString(),
          complete:stock.completeDay&&stock.state==='COMPLETE_SCAN',
          exactMinor:stock.exactAssetMinor,knownCount:stock.knownProducts===null?null:String(stock.knownProducts),
          unknownCount:stock.unknownProducts===null?null:String(stock.unknownProducts),
          totalCount:stock.totalProducts,scannedCount:String(stock.scannedProducts),scanLimit:stock.scanLimit,scanState:stock.state
        }:null;
        const payables=eligible&&draft.lines.some(l=>l.source==='SUPPLIER_PAYABLE')
          ?await loadOpeningSupplierPayables(tx,shopId,openingDate):null;
        return compareOpeningSources({openingDate,revision:draft.revision,fiscalStale,
          lines:draft.lines,accounts:chart.rows,source,inventory,payables});
      },true);
    }catch(error){return errorMapping(error);}
  });
  app.get('/api/shops/:shopId/accounting/opening-draft',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    try{
      return await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<OpeningRow>(`SELECT ${openingSelected}
          FROM public.g17_opening_draft_get($1::uuid)`,[shopId]);
        return openingReply(tx,shopId,rows.rows[0]??null);
      },true);
    }catch(error){return errorMapping(error);}
  });
  app.put('/api/shops/:shopId/accounting/opening-draft',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const input=openingBody.parse(request.body);
    try{
      return await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<OpeningRow>(`SELECT ${openingSelected}
          FROM public.g17_opening_draft_put($1::uuid,$2::date,$3::bigint,$4::jsonb,$5::bigint)`,
          [shopId,input.openingDate,input.fiscalPolicyRevision,JSON.stringify(input.lines),input.expectedRevision]);
        if(rows.rowCount!==1)throw Error('G17_OPENING_DRAFT_INCONSISTENT');
        return openingReply(tx,shopId,rows.rows[0]);
      });
    }catch(error){return errorMapping(error);}
  });
  app.get('/api/shops/:shopId/accounting/chart',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    try{
      const accounts=await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<ChartRow>(`SELECT ${selected}
          FROM public.g17_chart_accounts_list($1::uuid)`,[shopId]);
        return rows.rows;
      },true);
      return {
        mode:'CHART_CONFIG_ONLY' as const,
        noBalance:true as const,noJournalPosting:true as const,
        fiscalPeriodPolicyChecked:false as const,accounts
      };
    }catch(error){return errorMapping(error);}
  });
  app.post('/api/shops/:shopId/accounting/chart',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const input=body.parse(request.body);
    try{
      const account=await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<ChartRow>(`SELECT ${selected}
          FROM public.g17_chart_account_put($1::uuid,$2::uuid,$3::text,$4::text,
            $5::text,$6::boolean,$7::bigint)`,[
          shopId,input.id,input.code,input.name,input.kind,input.active,
          input.expectedRevision
        ]);
        if(rows.rowCount!==1)throw new Error('G17_CHART_INCONSISTENT');
        return rows.rows[0];
      });
      reply.code(input.expectedRevision===0?201:200);
      return {mode:'CHART_CONFIG_ONLY' as const,noBalance:true as const,
        noJournalPosting:true as const,account};
    }catch(error){return errorMapping(error);}
  });
  // V11-10: Calendar policy configuration only. Never changes financial
  // reporting filters or enables a financial posting/close workflow.
  app.get('/api/shops/:shopId/accounting/fiscal-calendar',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    try{
      return await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<FiscalRow>(`SELECT
          fiscal_year_start_month AS "fiscalYearStartMonth",
          timezone_name AS timezone,period_cadence AS cadence,
          revision::text AS revision
          FROM public.g17_fiscal_policy_get($1::uuid)`,[shopId]);
        const date=await tx.query<{todayDhaka:string}>(`SELECT to_char(
          now() AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS "todayDhaka"`);
        return {mode:'FISCAL_CONFIG_ONLY' as const,configured:rows.rowCount===1,
          policy:rows.rows[0]??null,todayDhaka:date.rows[0].todayDhaka,
          canOpenPeriod:false as const,canClosePeriod:false as const,
          canPostJournal:false as const,financeReportsChanged:false as const};
      },true);
    }catch(error){return errorMapping(error);}
  });
  app.put('/api/shops/:shopId/accounting/fiscal-calendar',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const input=fiscalBody.parse(request.body);
    try{
      const policy=await authTransaction(request,shopId,async tx=>{
        const r=await tx.query<FiscalRow>(`SELECT
          fiscal_year_start_month AS "fiscalYearStartMonth",
          timezone_name AS timezone,period_cadence AS cadence,
          revision::text AS revision
          FROM public.g17_fiscal_policy_put($1::uuid,$2::smallint,$3::bigint)`,
          [shopId,input.fiscalYearStartMonth,input.expectedRevision]);
        if(r.rowCount!==1)throw Error('G17_FISCAL_POLICY_INCONSISTENT');
        return r.rows[0];
      });
      return {mode:'FISCAL_CONFIG_ONLY' as const,policy,configured:true as const,
        canOpenPeriod:false as const,canClosePeriod:false as const,
        canPostJournal:false as const,financeReportsChanged:false as const};
    }catch(error){return errorMapping(error);}
  });
  // Actual monthly accounting period state; no external certification/activation.
  // The journal DB trigger rejects a missing/closed period, including privileged
  // direct insert. A period being OPEN does not itself authorize source posting.
  app.get('/api/shops/:shopId/accounting/periods',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const {before}=z.strictObject({before:periodMonth.optional()}).parse(request.query);
    try{return await authTransaction(request,shopId,async tx=>{
      const rows=await tx.query<PeriodRow>(`SELECT ${periodColumns}
        FROM public.g17_period_list($1::uuid,$2::date)`,[shopId,before??null]);
      const today=await tx.query<{todayDhaka:string}>(`SELECT to_char(
        clock_timestamp() AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS "todayDhaka"`);
      return {mode:'PERIOD_CONTROL' as const,periods:rows.rows,todayDhaka:today.rows[0].todayDhaka,
        nextBefore:rows.rows.length===60?rows.rows[59].periodStart:null,
        canPostJournal:false as const};
    },true);}catch(error){return errorMapping(error);}
  });
  app.get('/api/shops/:shopId/accounting/periods/:periodStart/events',
    {config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId,periodStart}=z.strictObject({shopId:uuid,periodStart:periodMonth}).parse(request.params);
    await assertOwner(request,shopId);
    try{return await authTransaction(request,shopId,async tx=>{
      const rows=await tx.query(`SELECT to_char(period_start,'YYYY-MM-DD') AS "periodStart",
        revision::text AS revision,request_id AS "requestId",status,reason,
        actor_id AS "actorId",changed_at AS "changedAt"
        FROM public.g17_period_events_list($1::uuid,$2::date)`,[shopId,periodStart]);
      return {mode:'PERIOD_AUDIT_ONLY' as const,events:rows.rows};
    },true);}catch(error){return errorMapping(error);}
  });
  app.put('/api/shops/:shopId/accounting/periods',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
    const input=periodInput.parse(request.body);
    try{return await authTransaction(request,shopId,async tx=>{
      const rows=await tx.query<PeriodRow>(`SELECT ${periodColumns}
        FROM public.g17_period_set($1::uuid,$2::date,$3::bigint,$4::text,$5::uuid,$6::text)`,
        [shopId,input.periodStart,input.expectedRevision,input.status,input.requestId,input.reason]);
      if(rows.rowCount!==1)throw Error('G17_PERIOD_RECEIPT_MISSING');
      return {mode:'PERIOD_CONTROL' as const,period:rows.rows[0],
        canPostJournal:false as const};
    });}catch(error){return errorMapping(error);}
  });
}
