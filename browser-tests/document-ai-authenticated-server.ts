/** Isolated authenticated Chromium QA: original Fastify, disposable PG18, mocked OCR upstream only. */
import {buildApp} from '../src/app.js';
import {pool} from '../src/db.js';
import {config} from '../src/config.js';

const endpoint=new URL(config.databaseUrl);
if(process.env.NODE_ENV!=='test'||process.env.OZZYL_OCR_AUTH_QA!=='isolated-pg18' || config.production
  ||endpoint.hostname!=='127.0.0.1'||endpoint.port!=='55492'
  ||endpoint.username!=='ozzyl_app'||!/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(endpoint.pathname)
  ||config.host!=='127.0.0.1'
  ||config.port!==18868
  ||process.env.POS_DOCUMENT_AI_URL!=='http://127.0.0.1:8798'
  ||!process.env.POS_DOCUMENT_AI_TOKEN ||process.env.POS_DOCUMENT_AI_TOKEN.length<32){
  throw new Error('REFUSE_OCR_AUTH_QA_OUTSIDE_DISPOSABLE_DB');
}
const jobs=new Map<string,{tenant:string;actor:string}>();
const jobId='q'.repeat(32);
const originalFetch=globalThis.fetch;
globalThis.fetch=(async (input:RequestInfo|URL,init?:RequestInit)=>{
  const url=String(input);
  if(!url.startsWith('http://127.0.0.1:8798/v1/jobs'))return originalFetch(input,init);
  const h=new Headers(init?.headers);
  const tenant=h.get('x-ocr-tenant')??'',actor=h.get('x-ocr-actor')??'';
  const auth=h.get('authorization')??'';
  if(auth!=='Bearer '+process.env.POS_DOCUMENT_AI_TOKEN)
    return new Response(JSON.stringify({error:'auth'}),{status:401});
  if(init?.method==='POST'&&url.endsWith('/v1/jobs')){
    jobs.set(jobId,{tenant,actor});
    return new Response(JSON.stringify({version:1,status:'processing',jobId}),{
      status:202,headers:{'content-type':'application/json'}});
  }
  if(init?.method==='GET'&&url.endsWith('/v1/jobs/'+jobId)){
    const seen=jobs.get(jobId);
    if(!seen||seen.tenant!==tenant||seen.actor!==actor)
      return new Response(JSON.stringify({error:'not_found'}),{status:404});
    return new Response(JSON.stringify({
      version:1,status:'ready',result:{
        version:1,text:'Product: Browser QA Item\nUnit Price: BDT 49.00\nQuantity: 2',
        suggestions:{productName:'Browser QA Item',unitPrice:'49.00',quantity:'2'},
        authoritative:false,reviewRequired:true
      }
    }),{status:200,headers:{'content-type':'application/json'}});
  }
  return new Response(JSON.stringify({error:'not_found'}),{status:404});
}) as typeof fetch;
const app=await buildApp();
await app.listen({host:'127.0.0.1',port:18868});
const stop=async()=>{await app.close();await pool.end();};
process.on('SIGTERM',()=>{void stop().then(()=>process.exit(0));});
process.on('SIGINT',()=>{void stop().then(()=>process.exit(0));});
