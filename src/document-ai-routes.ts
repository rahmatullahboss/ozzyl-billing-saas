/**
 * Draft-only private PaddleOCR bridge for Ozzyl Billing.
 *
 * The route cannot create financial/stock/customer records. Every request is
 * authenticated against the original shop membership and subscription.
 * OCR model credentials never leave the Fastify server.
 */
import type {FastifyInstance, FastifyRequest} from 'fastify';
import {readFileSync} from 'node:fs';
import {z} from 'zod';
import type {ShopActor} from './auth.js';

type Guard = (request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
type OcrGuardOptions={requireShop:Guard;requireActive:(member:ShopActor)=>void};
type OcrJob={version:1;status:'processing';jobId:string};
type OcrResult={version:1;status:'ready';text:string;reviewRequired:true;authoritative:false;suggestions:Record<string,string>};
const safeShop=z.object({shopId:z.string().uuid()});
const safeJob=z.object({shopId:z.string().uuid(),jobId:z.string().regex(/^[a-zA-Z0-9_-]{24,64}$/)});
const submission=z.object({imageDataUrl:z.string().min(80).max(1_600_000)});
const validFields=new Set(['amount','chequeNumber','reference','invoiceNumber','supplierName',
 'productName','sku','unitPrice','costPrice','quantity','customerName','phone','address','date']);
const originPattern=/^(?:http:\/\/(?:127\.0\.0\.1|localhost):8798|http:\/\/10\.253\.191\.5:8799)$/;
const requestTimeout=15_000;
const maxWebpBytes=1_125_000;

export function ocrPrivateConfiguration() {
 const origin=(process.env.POS_DOCUMENT_AI_URL||'').trim();
 let token=(process.env.POS_DOCUMENT_AI_TOKEN||'').trim();
 // Docker secrets are preferred over an environment variable. Only the
 // reviewed read-only mount path is allowed, never an arbitrary filesystem URL.
 if(process.env.POS_DOCUMENT_AI_TOKEN_FILE){
   if(process.env.POS_DOCUMENT_AI_TOKEN_FILE!=='/run/secrets/ozzyl_document_ai_pos')return null;
   try { token=readFileSync(process.env.POS_DOCUMENT_AI_TOKEN_FILE,'utf8').trim(); }
   catch { return null; }
 }
 // Explicit opt-in; no public URL or missing credential fallback.
 if(!originPattern.test(origin)||token.length<32)return null;
 return {origin,token};
}

function decodeWebp(value:string):Buffer {
 const found=/^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!found)throw new Error('BAD_OCR_IMAGE');
 const image=Buffer.from(found[1],'base64');
 if(image.length<32||image.length>maxWebpBytes ||
    image.subarray(0,4).toString('ascii')!=='RIFF' ||
    image.subarray(8,12).toString('ascii')!=='WEBP')throw new Error('BAD_OCR_IMAGE');
 return image;
}

function safeSuggestions(input:unknown):Record<string,string> {
 if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('BAD_OCR_RESPONSE');
 const out:Record<string,string>={};
 for(const [key,value] of Object.entries(input)){
   if(validFields.has(key)&&typeof value==='string'&&value.length<=160)out[key]=value;
 }
 return out;
}

function forwardHeaders(token:string,shopId:string,actorId:string):Headers {
 return new Headers({Authorization:'Bearer '+token,'X-OCR-Tenant':shopId,'X-OCR-Actor':actorId});
}

export function registerDocumentAIRoutes(app:FastifyInstance,{requireShop,requireActive}:OcrGuardOptions){
 app.post('/api/shops/:shopId/document-ai/jobs',{
   bodyLimit:2*1024*1024,
   config:{rateLimit:{max:4,timeWindow:'1 minute'}},
 },async(request,reply)=>{
   reply.header('Cache-Control','private, no-store');
   const {shopId}=safeShop.parse(request.params);
   const member=await requireShop(request,shopId);
   requireActive(member);
   const settings=ocrPrivateConfiguration();
   if(!settings)return reply.code(503).send({code:'OCR_UNAVAILABLE',message:'OCR সার্ভিস এখন সংযুক্ত নেই। হাতে তথ্য দিন।'});
   const {imageDataUrl}=submission.parse(request.body);
   let photo:Buffer;
   try { photo=decodeWebp(imageDataUrl); }
   catch {return reply.code(422).send({code:'BAD_OCR_IMAGE',message:'সঠিক WebP ছবি নির্বাচন করুন।'});}
   const form=new FormData();
   form.set('file',new Blob([new Uint8Array(photo)],{type:'image/webp'}),'scan.webp');
   try{
     const response=await fetch(settings.origin+'/v1/jobs',{
       method:'POST',redirect:'manual',headers:forwardHeaders(settings.token,shopId,member.id),
       body:form,signal:AbortSignal.timeout(requestTimeout),
     });
     if(response.status===429)return reply.code(429).send({code:'OCR_BUSY',message:'OCR-এ আরেকটি ছবি পড়া হচ্ছে।'});
     if(response.status!==202)return reply.code(503).send({code:'OCR_UNAVAILABLE',message:'OCR সার্ভিস প্রস্তুত নয়।'});
     const result=await response.json() as Partial<OcrJob>;
     if(result.version!==1||result.status!=='processing'||!result.jobId ||
        !/^[a-zA-Z0-9_-]{24,64}$/.test(result.jobId))throw new Error('BAD_OCR_RESPONSE');
     return reply.code(202).send({version:1,status:'processing',jobId:result.jobId});
   }catch{return reply.code(503).send({code:'OCR_UNAVAILABLE',message:'OCR সার্ভিসে সংযোগ পাওয়া যায়নি।'});}
 });
 app.get('/api/shops/:shopId/document-ai/jobs/:jobId',{
   config:{rateLimit:{max:40,timeWindow:'1 minute'}},
 },async(request,reply)=>{
   reply.header('Cache-Control','private, no-store');
   const {shopId,jobId}=safeJob.parse(request.params);
   const member=await requireShop(request,shopId);
   requireActive(member);
   const settings=ocrPrivateConfiguration();
   if(!settings)return reply.code(503).send({code:'OCR_UNAVAILABLE'});
   try{
     const upstream=await fetch(settings.origin+'/v1/jobs/'+jobId,{
       method:'GET',redirect:'manual',headers:forwardHeaders(settings.token,shopId,member.id),
       signal:AbortSignal.timeout(requestTimeout),
     });
     if(upstream.status===404)return reply.code(404).send({code:'OCR_JOB_NOT_FOUND'});
     if(upstream.status===202)return reply.code(202).send({version:1,status:'processing'});
     if(upstream.status!==200)return reply.code(503).send({code:'OCR_UNAVAILABLE'});
     const value=await upstream.json() as {
       version?:number;status?:string;result?:{
         version?:number;text?:unknown;reviewRequired?:boolean;authoritative?:boolean;suggestions?:unknown;
       };
     };
     if(value.version!==1||value.status!=='ready'||value.result?.version!==1||
        typeof value.result.text!=='string'||value.result.text.length>32000||
        value.result.reviewRequired!==true||value.result.authoritative!==false)throw Error('BAD_OCR_RESPONSE');
     const suggestions=safeSuggestions(value.result.suggestions);
     const result:OcrResult={version:1,status:'ready',text:value.result.text.slice(0,6000),
       suggestions,reviewRequired:true,authoritative:false};
     return reply.code(200).send(result);
   }catch{return reply.code(503).send({code:'OCR_UNAVAILABLE'});}
 });
}
