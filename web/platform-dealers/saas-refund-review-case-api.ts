/** CP74: Finance may OPEN a review case, never decide suspension/earning.
 * All sources are human owner-reviewed, NOT independently provider API verified.
 */
export type RefundCaseSource={
 refund_id:string;receipt_id:string;activation_id:string;shop_id:string;
 refund_minor:string;case_id:string|null;case_status:'AWAITING_POLICY'|null;
 created_at:string
};
export type RefundCasePage={
 items:RefundCaseSource[];hasNext:boolean;nextCursor:string|null;
 sourceStatus:'OWNER_REVIEWED_REFUND_STATEMENT_ONLY';
 providerApiVerified:false;refundDecisionApproved:false;
 merchantAccessChanged:false;dealerCommissionPosted:false;payoutAuthorized:false
};
export type RefundCaseCommand={
 refundId:string;reason:string;requestKey:string
};
export type RefundCaseResult={
 caseId:string;refundId:string;receiptId:string;activationId:string;
 shopId:string;refundMinor:string;status:'AWAITING_POLICY';
 decisionAvailable:false;providerApiVerified:false;
 refundDecisionApproved:false;merchantAccessChanged:false;
 dealerCommissionPosted:false;payoutAuthorized:false
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const positive=/^[1-9]\d{0,14}$/;
const obj=(value:unknown):value is Record<string,unknown>=>
 value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value:Record<string,unknown>,keys:string[])=>{
 const present=Object.keys(value).sort(),expected=[...keys].sort();
 return present.length===expected.length&&present.every((key,i)=>key===expected[i]);
};
const invalid=():never=>{throw new Error('Refund case evidence validation failed — no service or payment change.');};
async function call(path:string,method:'GET'|'POST',body?:RefundCaseCommand){
 let response:Response;
 try{
   response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',
     redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',
       ...(method==='POST'?{'content-type':'application/json'}:{})},
     ...(method==='POST'?{body:JSON.stringify(body)}:{})});
 }catch{throw new Error('Refund case request uncertain — retry original requestKey.');}
 if(!response.ok)throw new Error(response.status===503?'Refund review case intake is disabled.':
   response.status===401||response.status===403?'Finance permission denied.':
   response.status===409?'Case exists or source/actor mismatch.':
   'Refund case result uncertain — retry original requestKey.');
 return response.json() as Promise<unknown>;
}
const flags={
 providerApiVerified:false,refundDecisionApproved:false,merchantAccessChanged:false,
 dealerCommissionPosted:false,payoutAuthorized:false
};
export async function loadRefundCaseSources(cursor?:string):Promise<RefundCasePage>{
 if(cursor&&!uuid.test(cursor))invalid();
 const raw=await call('/api/platform/saas-refund-review-case-sources?limit=20'+
   (cursor?'&cursor='+cursor:''),'GET');
 if(!obj(raw))throw new Error('Refund case evidence validation failed — invalid envelope.');
 const result=raw;
 if(!exact(result,[
   'items','hasNext','nextCursor','sourceStatus',...Object.keys(flags)
 ])||!Array.isArray(result.items)||result.items.length>20||
   typeof result.hasNext!=='boolean'||
   !(result.nextCursor===null||typeof result.nextCursor==='string'&&uuid.test(result.nextCursor))||
   result.sourceStatus!=='OWNER_REVIEWED_REFUND_STATEMENT_ONLY'||
   !Object.entries(flags).every(([k,v])=>result[k]===v))invalid();
 const items=result.items as unknown[];
 for(const input of items){
   if(!obj(input))throw new Error('Refund case evidence validation failed — invalid row.');
   if(!exact(input,[
     'refund_id','receipt_id','activation_id','shop_id','refund_minor',
     'case_id','case_status','created_at'
   ])||!['refund_id','receipt_id','activation_id','shop_id'].every(k=>
     typeof input[k]==='string'&&uuid.test(input[k]))||
     !(typeof input.refund_minor==='string'&&positive.test(input.refund_minor))||
     !(input.case_id===null||typeof input.case_id==='string'&&uuid.test(input.case_id))||
     !(input.case_status===null||input.case_status==='AWAITING_POLICY')||
     (input.case_id===null)!==(input.case_status===null)||
     typeof input.created_at!=='string'||!Number.isFinite(Date.parse(input.created_at)))invalid();
 }
 if(result.hasNext){
   const last=items.at(-1);
   if(!obj(last)||result.nextCursor!==last.refund_id||
     result.nextCursor===cursor)invalid();
 }else if(result.nextCursor!==null)invalid();
 return result as RefundCasePage;
}
export async function openRefundReviewCase(body:RefundCaseCommand):Promise<RefundCaseResult>{
 if(!obj(body)||!exact(body,['refundId','reason','requestKey'])||
   !uuid.test(body.refundId)||body.reason.trim().length<8||body.reason.length>500||
   !/^[A-Za-z0-9_-]{16,100}$/.test(body.requestKey))invalid();
 const result=await call('/api/platform/saas-refund-review-cases','POST',body);
 if(!obj(result)||!exact(result,[
   'caseId','refundId','receiptId','activationId','shopId','refundMinor','status',
   'decisionAvailable',...Object.keys(flags)
 ])||!['caseId','refundId','receiptId','activationId','shopId'].every(k=>
   typeof result[k]==='string'&&uuid.test(result[k]))||
   result.refundId!==body.refundId||
   !(typeof result.refundMinor==='string'&&positive.test(result.refundMinor))||
   result.status!=='AWAITING_POLICY'||result.decisionAvailable!==false||
   !Object.entries(flags).every(([k,v])=>result[k]===v))invalid();
 return result as RefundCaseResult;
}
