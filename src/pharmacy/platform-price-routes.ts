import type {FastifyInstance,FastifyRequest} from 'fastify';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {cookieName,sessionTokenHash,type Actor} from '../auth.js';
import {authControlClient} from '../auth-control-db.js';
import {HttpError} from '../http-error.js';
import {parseMedicinePriceCsv} from './price-refresh-csv.mjs';
import {previewMedicinePriceRefresh,type MedicinePriceInput} from './price-refresh-preview.mjs';
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const prior=z.strictObject({source:z.enum(['HMS','DGDA','MEDEX']),source_key:z.string().min(1).max(160),previous_mrp_minor:z.string().regex(/^(0|[1-9][0-9]{0,10})$/).nullable()});
const csvInput=z.strictObject({csv:z.string().min(1).max(1_000_000)});
const publishInput=csvInput.extend({
 publicationId:z.string().uuid(),inputSha:digest,previewSha:digest,
 evidenceReference:z.string().trim().min(8).max(240),
 expected:z.array(prior).min(1).max(5000)
});
const key=(r:{source:string;source_key:string})=>JSON.stringify([r.source,r.source_key]);
function invalid(){return new HttpError(422,'MEDICINE_PRICE_INVALID','মূল্যতালিকা, পরিচয় বা অনুমোদনের তথ্য সঠিক নয়');}
function parseCsv(csv:string){
 if(Buffer.byteLength(csv,'utf8')>1_000_000)throw invalid();
 try{
  const rows=parseMedicinePriceCsv(csv);
  if(rows.length>5000)throw Error('PRICE_ROW_LIMIT');
  previewMedicinePriceRefresh([],rows);
  return {rows,inputSha:createHash('sha256').update(csv,'utf8').digest('hex')};
 }catch{throw invalid();}
}
function dbError(e:unknown):never{
 const code=(e as {code?:string})?.code;
 if(code==='42501')throw new HttpError(403,'MEDICINE_PRICE_ADMIN_REQUIRED','প্ল্যাটফর্ম অ্যাডমিন অনুমতি প্রয়োজন');
 if(code==='23505'||code==='40001'||code==='23514')throw new HttpError(409,'MEDICINE_PRICE_CONFLICT','মূল্য বা অনুমোদন বদলেছে; আবার যাচাই করুন');
 if(code==='22023'||code==='22P02')throw invalid();
 if(code==='42883'||code==='42P01')throw new HttpError(503,'MEDICINE_PRICE_NOT_READY','মূল্য আপডেট এখনো চালু হয়নি');
 throw e;
}
export function registerPlatformMedicinePriceRoutes(app:FastifyInstance,requireAdmin:(request:FastifyRequest)=>Promise<Actor>){
 app.get('/api/platform/medicine-prices/history',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(request,reply)=>{
  const actor=await requireAdmin(request);
  const input=z.strictObject({publicationId:z.string().uuid().optional(),offset:z.coerce.number().int().min(0).max(100000).default(0),limit:z.coerce.number().int().min(1).max(100).default(20)}).parse(request.query);
  const client=await authControlClient();
  try{
   const result=await client.query<{history:unknown}>('SELECT public.platform_medicine_price_history($1::uuid,$2::text,$3::uuid,$4::integer,$5::integer) AS history',
    [actor.id,sessionTokenHash(request.cookies[cookieName]??''),input.publicationId??null,input.offset,input.limit]);
   return reply.header('cache-control','no-store').send(result.rows[0]?.history);
  }catch(e){dbError(e);}finally{client.release();}
 });
 app.post('/api/platform/medicine-prices/preview',{bodyLimit:2_500_000,config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async(request,reply)=>{
  const actor=await requireAdmin(request),input=csvInput.parse(request.body);
  const {rows,inputSha}=parseCsv(input.csv);
  const client=await authControlClient();
  try{
   const current=await client.query<MedicinePriceInput>('SELECT * FROM public.platform_medicine_price_preview_rows($1::uuid,$2::text,$3::jsonb)',
    [actor.id,sessionTokenHash(request.cookies[cookieName]??''),JSON.stringify(rows.map(({source,source_key})=>({source,source_key})))]);
   let result;
   try{result=previewMedicinePriceRefresh(current.rows,rows);}catch{throw invalid();}
   return reply.header('cache-control','no-store').send({...result,input_sha256:inputSha});
  }catch(e){dbError(e);}finally{client.release();}
 });
 app.post('/api/platform/medicine-prices/publish',{bodyLimit:2_500_000,config:{rateLimit:{max:5,timeWindow:'1 minute'}}},async(request,reply)=>{
  const actor=await requireAdmin(request),input=publishInput.parse(request.body);
  const {rows,inputSha}=parseCsv(input.csv);
  if(input.inputSha!==inputSha||input.expected.length!==rows.length)throw invalid();
  const expected=new Map(input.expected.map(r=>[key(r),r.previous_mrp_minor]));
  if(expected.size!==rows.length||rows.some(r=>!expected.has(key(r))))throw invalid();
  // Rebuild the approved preview from the exact file and the reviewed previous
  // prices, not today's catalog. PostgreSQL checks every identity and old MRP
  // atomically, and an identical retry can return the original receipt.
  let approved;
  try{approved=previewMedicinePriceRefresh(rows.map(r=>({...r,mrp_minor:expected.get(key(r))!})),rows);}
  catch{throw invalid();}
  if(!approved.publishable||approved.preview_digest!==input.previewSha)throw invalid();
  const client=await authControlClient();
  try{
   const result=await client.query<{changed_count:number;replayed:boolean}>('SELECT * FROM public.platform_publish_medicine_prices($1::uuid,$2::text,$3::uuid,$4::text,$5::text,$6::text,$7::jsonb)',
    [actor.id,sessionTokenHash(request.cookies[cookieName]??''),input.publicationId,inputSha,input.previewSha,input.evidenceReference,JSON.stringify(approved.results)]);
   if(result.rowCount!==1||!Number.isInteger(result.rows[0]?.changed_count)||result.rows[0].changed_count<1)throw Error('INVALID_PRICE_PUBLICATION_RECEIPT');
   return reply.header('cache-control','no-store').send({publicationId:input.publicationId,changedCount:result.rows[0].changed_count,replayed:result.rows[0].replayed,referenceOnly:true});
  }catch(e){dbError(e);}finally{client.release();}
 });
}
