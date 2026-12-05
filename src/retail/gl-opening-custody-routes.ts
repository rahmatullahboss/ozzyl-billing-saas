import type {FastifyInstance} from 'fastify';
import {createHash} from 'node:crypto';
import {TextDecoder} from 'node:util';
import {z} from 'zod';
import {HttpError} from '../http-error.js';
import {assertOwner,authTransaction} from './gl-chart-routes.js';

const MAX=10*1024*1024;
const MIME=['application/pdf','image/png','image/jpeg','text/csv',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] as const;
const mime=z.enum(MIME);
const params=z.strictObject({shopId:z.string().uuid(),id:z.string().uuid()});
const responseBoundary={mode:'OPENING_DOCUMENT_CUSTODY_ONLY' as const,
  originalFileStored:true as const,serverHashVerified:true as const,
  independentSourceVerified:false as const,evidenceVerified:false as const,
  canImportOpeningBalances:false as const,canPostJournal:false as const};
function allowedContent(body:Buffer,type:string):boolean{
 if(body.length<1||body.length>MAX)return false;
 if(type==='application/pdf')return body.subarray(0,5).equals(Buffer.from('%PDF-'));
 if(type==='image/png')return body.length>12&&body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(type==='image/jpeg')return body.length>4&&body.subarray(0,3).equals(Buffer.from([255,216,255]))&&body.subarray(-2).equals(Buffer.from([255,217]));
 if(type==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
   return body.length>10&&body.subarray(0,4).equals(Buffer.from([80,75,3,4]));
 if(type==='text/csv'){
   try{
     const txt=new TextDecoder('utf-8',{fatal:true}).decode(body);
     return !txt.includes('\0')&&!/[\x01-\x08\x0b\x0e-\x1f]/.test(txt);
   }catch{return false;}
 }
 return false;
}
function privateHeaders(reply:any){
 reply.header('Cache-Control','private, no-store, max-age=0')
  .header('Pragma','no-cache').header('X-Content-Type-Options','nosniff')
  .header('Referrer-Policy','no-referrer')
  .header('Content-Security-Policy',"default-src 'none'; sandbox");
}
/** Raw bytes stay inside the existing PostgreSQL DB backup boundary.
 * Only a linked GL259 fingerprint may get a real original; never mark
 * independent evidence or opening posting eligible. */
export function registerGlOpeningCustodyRoutes(app:FastifyInstance):void{
 void app.register(async group=>{
   for(const type of MIME){
     group.addContentTypeParser(type,{parseAs:'buffer',bodyLimit:MAX},(_req,body,done)=>done(null,body));
   }
   const base='/api/shops/:shopId/accounting/opening-draft/document-fingerprints/:id/file';
   group.put(base,{bodyLimit:MAX,config:{rateLimit:{max:8,timeWindow:'1 hour'}}},
     async(request,reply)=>{
       privateHeaders(reply);
       const {shopId,id}=params.parse(request.params);
       await assertOwner(request,shopId);
       const type=mime.parse(request.headers['content-type']);
       const body=request.body;
       if(!Buffer.isBuffer(body)||!allowedContent(body,type))
         throw new HttpError(422,'G17_INVALID_OR_UNSAFE_DOCUMENT','ফাইলের ধরন, গঠন বা আকার অনুমোদিত নয়');
       const digest=createHash('sha256').update(body).digest('hex');
       try{
         const row=await authTransaction(request,shopId,async tx=>{
           const r=await tx.query<{id:string;sha256:string;byteSize:string;mimeType:string;storedAt:string;replayed:boolean}>(
             `SELECT id,sha256,byte_size AS "byteSize",mime_type AS "mimeType",
               stored_at AS "storedAt",replayed
               FROM public.g17_opening_custody_put($1::uuid,$2::uuid,$3::bytea,$4::text)`,
             [shopId,id,body,type]);
           return r.rows[0];
         });
         if(!row||row.id!==id||row.sha256!==digest||row.byteSize!==String(body.byteLength)||
           row.mimeType!==type)throw Error('G17_CUSTODY_RECEIPT_INCONSISTENT');
         return {...responseBoundary,event:row};
       }catch(e){
         if((e as {code?:string}).code==='42501')throw new HttpError(403,'G17_OWNER_REVOKED','অনুমতি বাতিল হয়েছে');
         if((e as {code?:string}).code==='40001')throw new HttpError(409,'G17_DOCUMENT_MISMATCH','সংরক্ষিত fingerprint-এর সঙ্গে ফাইল মিলছে না অথবা ফাইল পরিবর্তিত হয়েছে');
         if((e as {code?:string}).code==='23514')throw new HttpError(422,'G17_DOCUMENT_INVALID','অবৈধ দলিল');
         throw e;
       }
     });
   group.get(base,{config:{rateLimit:{max:16,timeWindow:'1 minute'}}},
     async(request,reply)=>{
       privateHeaders(reply);
       const {shopId,id}=params.parse(request.params);await assertOwner(request,shopId);
       let row;
       try{
         row=await authTransaction(request,shopId,async tx=>{
           const r=await tx.query<{body:Buffer;sha256:string;byteSize:string;mimeType:string}>(
             'SELECT body,sha256,byte_size AS "byteSize",mime_type AS "mimeType" FROM public.g17_opening_custody_get($1::uuid,$2::uuid)',
             [shopId,id]);
           return r.rows[0];
         },true);
       }catch(e){
         if((e as {code?:string}).code==='42501')throw new HttpError(403,'G17_OWNER_REVOKED','অনুমতি বাতিল হয়েছে');
         throw e;
       }
       if(!row)throw new HttpError(404,'G17_ORIGINAL_NOT_FOUND','এখনও মূল দলিল সংরক্ষিত হয়নি');
       const bytes=Buffer.from(row.body);
       if(bytes.length>MAX||bytes.length===0||String(bytes.length)!==row.byteSize||
         createHash('sha256').update(bytes).digest('hex')!==row.sha256||!allowedContent(bytes,row.mimeType))
         throw new HttpError(503,'G17_ORIGINAL_INTEGRITY_FAILURE','সংরক্ষিত দলিলের অখণ্ডতা নিশ্চিত নয়');
       const ext:Record<string,string>={
         'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg',
         'text/csv':'csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx'};
       reply.header('Content-Type',row.mimeType).header('Content-Disposition',
         'attachment; filename="opening-document-'+id+'.'+ext[row.mimeType]+'"');
       return reply.send(bytes);
     });
 });
}
