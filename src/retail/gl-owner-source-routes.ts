import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {HttpError} from '../http-error.js';
import {assertOwner,authTransaction} from './gl-chart-routes.js';

const uuid=z.string().uuid();
const revision=z.string().regex(/^[1-9][0-9]{0,15}$/);
const params=z.strictObject({shopId:uuid});
const input=z.strictObject({
  id:uuid,draftRevision:revision,lineIndex:z.number().int().min(0).max(999),
  documentId:uuid,amountMinor:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
  sourceCutoffDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  decision:z.enum(['OWNER_CONFIRMED','OWNER_WITHDRAWN']),
  note:z.string().min(1).max(240).refine(s=>s===s.trim()&&
    Array.from(s).every(ch=>ch.charCodeAt(0)>=32&&ch.charCodeAt(0)!==127))
});
const select=`id,draft_revision::text AS "draftRevision",
 to_char(opening_date,'YYYY-MM-DD') AS "openingDate",
 fiscal_revision::text AS "fiscalRevision",line_index AS "lineIndex",
 line_snapshot AS line,document_id AS "documentId",
 amount_minor::text AS "amountMinor",
 to_char(source_cutoff_date,'YYYY-MM-DD') AS "sourceCutoffDate",
 decision,note,recorded_by AS "recordedBy",recorded_at AS "recordedAt"`;
const boundary={
 mode:'OPENING_OWNER_SOURCE_ASSERTION_ONLY' as const,
 ownerAttestationOnly:true as const,
 independentBankOrSupplierVerified:false as const,
 sourceAmountsIndependentlyVerified:false as const,
 evidenceVerified:false as const,
 sourceEligibleForPosting:false as const,
 canImportOpeningBalances:false as const,canPostJournal:false as const
};
function headers(reply:any){reply.header('Cache-Control','private, no-store')
 .header('Pragma','no-cache').header('X-Content-Type-Options','nosniff');}
function error(error:unknown):never{
 const code=(error as {code?:string})?.code;
 if(code==='42501')throw new HttpError(403,'G17_OWNER_REVOKED','মালিকের অনুমতি বাতিল হয়েছে');
 if(code==='40001')throw new HttpError(409,'G17_OWNER_SOURCE_CONFLICT','Draft, দলিল বা অঙ্ক মেলেনি; রিলোড করুন');
 if(['23514','22003','22007','22008'].includes(code??''))
   throw new HttpError(422,'G17_OWNER_SOURCE_INVALID','অঙ্ক, cutoff তারিখ বা উৎসের তথ্য সঠিক নয়');
 throw error;
}
/** Owner attested only; neither bank evidence verification nor journal eligibility. */
export function registerGlOwnerSourceRoutes(app:FastifyInstance):void{
 const base='/api/shops/:shopId/accounting/opening-draft/owner-source-assertions';
 app.get(base,{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},
 async(request,reply)=>{
  headers(reply);const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
  const {revision:rev}=z.strictObject({revision}).parse(request.query);
  try{
   return await authTransaction(request,shopId,async tx=>{
    const rows=await tx.query(`SELECT ${select}
      FROM public.g17_opening_owner_source_latest($1::uuid,$2::bigint)`,[shopId,rev]);
    return {...boundary,draftRevision:rev,latest:rows.rows};
   },true);
  }catch(e){return error(e);}
 });
 app.get(base+'/documents',{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},
 async(request,reply)=>{
  headers(reply);const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
  const q=z.strictObject({revision,lineIndex:z.coerce.number().int().min(0).max(999)}).parse(request.query);
  try{
   return await authTransaction(request,shopId,async tx=>{
    await tx.query("SELECT set_config('statement_timeout','7000',true)");
    const rows=await tx.query(`SELECT id,sha256,mime_type AS "mimeType",
       byte_size::text AS "byteSize",recorded_at AS "recordedAt"
       FROM public.g17_opening_owner_source_documents($1::uuid,$2::bigint,$3::integer)`,
      [shopId,q.revision,q.lineIndex]);
    return {...boundary,draftRevision:q.revision,lineIndex:q.lineIndex,
      originalDocuments:rows.rows};
   },true);
  }catch(e){return error(e);}
 });
 app.get(base+'/history',{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},
 async(request,reply)=>{
  headers(reply);const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
  const q=z.strictObject({revision,lineIndex:z.coerce.number().int().min(0).max(999),
    offset:z.coerce.number().int().min(0).max(100000).default(0)}).parse(request.query);
  try{
   return await authTransaction(request,shopId,async tx=>{
     const rows=await tx.query(`SELECT ${select}
       FROM public.g17_opening_owner_source_history($1::uuid,$2::bigint,$3::integer,$4::integer)`,
       [shopId,q.revision,q.lineIndex,q.offset]);
     return {...boundary,draftRevision:q.revision,lineIndex:q.lineIndex,
       events:rows.rows.slice(0,50),nextOffset:rows.rows.length>50?q.offset+50:null};
   },true);
  }catch(e){return error(e);}
 });
 app.post(base,{config:{rateLimit:{max:8,timeWindow:'1 minute'}}},
 async(request,reply)=>{
  headers(reply);const {shopId}=params.parse(request.params);await assertOwner(request,shopId);
  const payload=input.parse(request.body);
  try{
   return await authTransaction(request,shopId,async tx=>{
    const rows=await tx.query(`SELECT ${select}
      FROM public.g17_opening_owner_source_put($1::uuid,$2::uuid,$3::bigint,
       $4::integer,$5::uuid,$6::bigint,$7::date,$8::text,$9::text)`,
      [shopId,payload.id,payload.draftRevision,payload.lineIndex,
       payload.documentId,payload.amountMinor,payload.sourceCutoffDate,
       payload.decision,payload.note]);
    const event=rows.rows[0] as {id:string;draftRevision:string;lineIndex:number;
      documentId:string;amountMinor:string;sourceCutoffDate:string;decision:string;note:string}|undefined;
    if(rows.rowCount!==1||!event||event.id!==payload.id||
       event.draftRevision!==payload.draftRevision||event.lineIndex!==payload.lineIndex||
       event.documentId!==payload.documentId||event.amountMinor!==payload.amountMinor||
       event.sourceCutoffDate!==payload.sourceCutoffDate||
       event.decision!==payload.decision||event.note!==payload.note)
      throw Error('G17_OWNER_SOURCE_RECEIPT_INCONSISTENT');
    return {...boundary,event};
   });
  }catch(e){return error(e);}
 });
}
