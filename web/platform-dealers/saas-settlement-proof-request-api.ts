import {z} from 'zod';

/** CP75: never describe an owner-reviewed receipt as PSP/bank API verified. */
const uuid=z.string().uuid();
const positive=z.string().regex(/^[1-9]\d{0,14}$/);
const noPayment=z.strictObject({
  providerApiVerified:z.literal(false),
  independentProofAccepted:z.literal(false),
  dealerCommissionPosted:z.literal(false),
  payoutAuthorized:z.literal(false)
});
const source=z.strictObject({
  receipt_id:uuid,shop_id:uuid,received_minor:positive,
  request_id:uuid.nullable(),request_status:z.literal('AWAITING_EXTERNAL_PROOF').nullable(),
  created_at:z.iso.datetime({offset:true})
}).refine(v=>(v.request_id===null)===(v.request_status===null),
  {message:'Contradictory proof-request source'});
const page=noPayment.extend({
  items:z.array(source).max(20),hasNext:z.boolean(),nextCursor:uuid.nullable(),
  sourceStatus:z.literal('OWNER_REVIEWED_INTERNAL_SOURCE_ONLY')
}).superRefine((p,ctx)=>{
  if(p.hasNext?(!p.items.length||p.nextCursor!==p.items.at(-1)?.receipt_id):p.nextCursor!==null)
    ctx.addIssue({code:'custom',message:'Invalid proof-request pagination cursor'});
});
export type SettlementProofSource=z.infer<typeof source>;
export type SettlementProofPage=z.infer<typeof page>;
export const settlementProofInput=z.strictObject({
  receiptId:uuid,reason:z.string().trim().min(8).max(500),
  requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)
});
export type SettlementProofInput=z.infer<typeof settlementProofInput>;
const result=noPayment.extend({
  requestId:uuid,receiptId:uuid,shopId:uuid,receivedMinor:positive,
  status:z.literal('AWAITING_EXTERNAL_PROOF')
});
export type SettlementProofResult=z.infer<typeof result>;
async function fetchProof(url:string,method:'GET'|'POST',input?:SettlementProofInput){
 let response:Response;
 try{
   response=await fetch(url,{method,credentials:'same-origin',cache:'no-store',
     redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',
       ...(method==='POST'?{'content-type':'application/json'}:{})},
     ...(method==='POST'?{body:JSON.stringify(input)}:{})});
 }catch{throw new Error('Request outcome uncertain; retry using the original key.');}
 if(!response.ok){
   throw new Error(response.status===503?'Proof request feature is disabled.':
     response.status===401||response.status===403?'Finance authorization denied.':
     response.status===409?'A proof request already exists or source is invalid.':
     'Request outcome uncertain; retry using the original key.');
 }
 return response.json() as Promise<unknown>;
}
export async function loadSettlementProofSources(cursor?:string):Promise<SettlementProofPage>{
 if(cursor&&!uuid.safeParse(cursor).success)throw new Error('Invalid source cursor');
 const raw=await fetchProof('/api/platform/saas-settlement-proof-request-sources?limit=20'+
   (cursor?'&cursor='+cursor:''),'GET');
 const parsed=page.parse(raw);
 if(parsed.hasNext&&parsed.nextCursor===cursor)throw new Error('Nonadvancing source cursor');
 return parsed;
}
export async function requestSettlementProof(input:SettlementProofInput):Promise<SettlementProofResult>{
 const valid=settlementProofInput.parse(input);
 const raw=await fetchProof('/api/platform/saas-settlement-proof-requests','POST',valid);
 const parsed=result.parse(raw);
 if(parsed.receiptId!==valid.receiptId)throw new Error('Unexpected receipt in proof response');
 return parsed;
}
