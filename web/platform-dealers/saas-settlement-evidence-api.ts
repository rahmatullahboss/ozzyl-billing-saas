import {z} from 'zod';

const uuid=z.string().uuid();
const positive=z.string().regex(/^[1-9]\d{0,14}$/);
const booleanFalse=z.literal(false);
const unverified=z.strictObject({
 evidenceStatus:z.literal('METADATA_ONLY_NOT_PROVIDER_VERIFIED'),
 providerApiVerified:booleanFalse,
 independentProofAccepted:booleanFalse,
 dealerCommissionPosted:booleanFalse,
 payoutAuthorized:booleanFalse
});
const queueItem=z.strictObject({
 request_id:uuid,receipt_id:uuid,shop_id:uuid,
 original_received_minor:positive,
 request_status:z.literal('AWAITING_EXTERNAL_PROOF'),
 requested_at:z.iso.datetime({offset:true}),
 submission_count:z.number().int().min(0).max(10),
 metadata_matches_count:z.number().int().min(0).max(10)
}).refine(v=>v.metadata_matches_count<=v.submission_count,
 {message:'Inconsistent evidence counts'});
const queuePage=unverified.extend({
 items:z.array(queueItem).max(20),
 hasNext:z.boolean(),nextCursor:uuid.nullable()
}).superRefine((p,ctx)=>{
 if(p.hasNext
   ?!p.items.length||p.nextCursor!==p.items.at(-1)?.request_id
   :p.nextCursor!==null)ctx.addIssue({code:'custom',message:'Invalid evidence cursor'});
});
export type EvidenceQueue=z.infer<typeof queuePage>;
export type EvidenceQueueItem=z.infer<typeof queueItem>;
const input=z.strictObject({
 proofRequestId:uuid,
 observedAmountMinor:positive,
 observedPaymentChannel:z.enum(['BKASH_MERCHANT','BANK_TRANSFER']),
 observedExternalReference:z.string().regex(/^[A-Z0-9_/-]{6,64}$/),
 observedSettledAt:z.iso.datetime({offset:true}),
 evidenceSha256:z.string().regex(/^[a-f0-9]{64}$/),
 privateCustodyReference:z.string().regex(/^[A-Z0-9_-]{12,80}$/),
 reason:z.string().trim().min(8).max(500),
 requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)
});
export type EvidenceInput=z.infer<typeof input>;
const result=unverified.extend({
 submissionId:uuid,proofRequestId:uuid,receiptId:uuid,shopId:uuid,
 status:z.literal('EVIDENCE_SUBMITTED_UNVERIFIED'),
 amountMatches:z.boolean(),channelMatches:z.boolean(),
 referenceMatches:z.boolean(),settledAtMatches:z.boolean()
});
export type EvidenceResult=z.infer<typeof result>;

/** SHA256 is used solely to later check document integrity against private
 * custody. A digest, CSV, screenshot or PDF is NEVER bank authenticity proof.
 * The selected file contents and its filename never leave the browser.
 */
export async function digestLocalStatement(file:File):Promise<string>{
 if(file.size<5||file.size>8*1024*1024||
   !/\.(?:pdf|csv)$/i.test(file.name))
   throw new Error('8MB-এর মধ্যে PDF/CSV statement নির্বাচন করুন।');
 const bytes=await file.arrayBuffer();
 const prefix=new Uint8Array(bytes,0,5);
 const isPDF=/\.pdf$/i.test(file.name);
 if(isPDF&&String.fromCharCode(...prefix)!=='%PDF-')
   throw new Error('PDF signature নেই; ফাইল গ্রহণ করা হয়নি।');
 if(!isPDF&&prefix.slice(0,5).some(v=>v===0))
   throw new Error('CSV binary নয়; text statement দিন।');
 if(!globalThis.crypto?.subtle)throw new Error('SHA256 unavailable');
 const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function send(url:string,method:'GET'|'POST',body?:EvidenceInput){
 let response:Response;
 try{
   response=await fetch(url,{
     method,credentials:'same-origin',cache:'no-store',redirect:'error',
     headers:{Accept:'application/json','x-ozzyl-client':'1',
       ...(method==='POST'?{'content-type':'application/json'}:{})},
     ...(method==='POST'?{body:JSON.stringify(body)}:{})
   });
 }catch{throw new Error('Evidence outcome uncertain; original requestKey পুনরায় দিন।');}
 if(!response.ok)throw new Error(
   response.status===503?'Evidence intake feature বন্ধ।':
   response.status===401||response.status===403?'Finance permission নেই।':
   response.status===409?'একই evidence fingerprint আগে জমা হয়েছে অথবা source মেলেনি।':
   'Evidence submission uncertain; original requestKey ব্যবহার করুন।');
 return response.json() as Promise<unknown>;
}
export async function loadEvidenceQueue(cursor?:string):Promise<EvidenceQueue>{
 if(cursor&&!uuid.safeParse(cursor).success)throw new Error('Invalid cursor');
 const parsed=queuePage.parse(await send(
   '/api/platform/saas-settlement-evidence-review?limit=20'+
   (cursor?'&cursor='+cursor:''),'GET'));
 if(parsed.hasNext&&parsed.nextCursor===cursor)
   throw new Error('Nonadvancing cursor');
 return parsed;
}
export async function submitEvidence(metadata:EvidenceInput):Promise<EvidenceResult>{
 const value=input.parse(metadata);
 const parsed=result.parse(await send(
   '/api/platform/saas-settlement-evidence-submissions','POST',value));
 if(parsed.proofRequestId!==value.proofRequestId)
   throw new Error('Unexpected proof request in response');
 return parsed;
}
