import {z} from 'zod';

const uuid=z.string().uuid();
const falseOnly=z.literal(false);
const blocked=z.strictObject({
 evidenceStatus:z.literal('METADATA_ONLY_NOT_PROVIDER_VERIFIED'),
 providerApiVerified:falseOnly,
 independentProofAccepted:falseOnly,
 dealerCommissionPosted:falseOnly,
 payoutAuthorized:falseOnly,
 merchantAccessChanged:falseOnly
});
const action=z.enum([
 'HOLD_FOR_PROVIDER_AUTHENTICATION','REJECT_EVIDENCE','REVOKE_EVIDENCE'
]);
const status=z.union([action,z.literal('PENDING_REVIEW')]);
const source=z.strictObject({
 submission_id:uuid,proof_request_id:uuid,receipt_id:uuid,shop_id:uuid,
 submitted_at:z.iso.datetime({offset:true}),
 source_status:z.literal('EVIDENCE_SUBMITTED_UNVERIFIED'),
 amount_matches:z.boolean(),channel_matches:z.boolean(),
 reference_matches:z.boolean(),settled_at_matches:z.boolean(),
 review_status:status,last_reviewed_at:z.iso.datetime({offset:true}).nullable()
}).refine(v=>(v.review_status==='PENDING_REVIEW')===(v.last_reviewed_at===null),
 {message:'Review status and timestamp conflict'});
const page=blocked.extend({
 items:z.array(source).max(20),
 hasNext:z.boolean(),nextCursor:uuid.nullable()
}).superRefine((p,ctx)=>{
 if(p.hasNext?(!p.items.length||p.nextCursor!==p.items.at(-1)?.submission_id):
   p.nextCursor!==null)ctx.addIssue({code:'custom',message:'Invalid review cursor'});
});
export type IndependentReviewPage=z.infer<typeof page>;
export type IndependentReviewSource=z.infer<typeof source>;
const command=z.strictObject({
 submissionId:uuid,action,reason:z.string().trim().min(12).max(500),
 requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)
});
export type IndependentReviewCommand=z.infer<typeof command>;
const result=blocked.extend({
 reviewId:uuid,submissionId:uuid,proofRequestId:uuid,receiptId:uuid,
 shopId:uuid,status:action
});
export type IndependentReviewResult=z.infer<typeof result>;

async function call(url:string,method:'GET'|'POST',body?:IndependentReviewCommand){
 let r:Response;
 try{
   r=await fetch(url,{method,cache:'no-store',credentials:'same-origin',
     redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',
       ...(method==='POST'?{'content-type':'application/json'}:{})},
     ...(method==='POST'?{body:JSON.stringify(body)}:{})});
 }catch{throw new Error('Review result uncertain; retry with the SAME requestKey.');}
 if(!r.ok)throw new Error(
   r.status===503?'Independent evidence review is disabled.':
   r.status===401||r.status===403?'Independent Finance authority denied.':
   r.status===409?'Evidence already held or closed, or reviewer/source mismatch.':
   'Review outcome uncertain; retry with the SAME requestKey.');
 return r.json() as Promise<unknown>;
}
export async function loadIndependentEvidenceReviews(cursor?:string):Promise<IndependentReviewPage>{
 if(cursor&&!uuid.safeParse(cursor).success)throw new Error('Invalid review cursor');
 const data=page.parse(await call('/api/platform/saas-evidence-independent-review?limit=20'+
   (cursor?'&cursor='+cursor:''),'GET'));
 if(data.hasNext&&data.nextCursor===cursor)throw new Error('Review pagination did not advance');
 return data;
}
export async function recordIndependentEvidenceReview(
 input:IndependentReviewCommand
):Promise<IndependentReviewResult>{
 const validated=command.parse(input);
 const output=result.parse(await call('/api/platform/saas-evidence-independent-reviews',
   'POST',validated));
 if(output.submissionId!==validated.submissionId||output.status!==validated.action)
   throw new Error('Evidence review response source/action mismatch');
 return output;
}
