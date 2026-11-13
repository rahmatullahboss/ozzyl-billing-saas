/**
 * Deterministic synthetic acceptance for the future durable M3 queue.
 * This is deliberately NOT a production sender, worker, webhook receiver or
 * real contact registry. All refs/templates must start TEST_.
 */
import {assessG11Recipient,remainingG11Budget,isG11Due,
  type G11AudienceProof,type CampaignChannel,type MarketingAdapter
} from './g11-campaign-operations.js';

type SyntheticJobInput=Readonly<{
  id:string;shopId:string;campaignId:string;customerId:string;
  channel:CampaignChannel;recipientRef:string;templateId:string;
  proof:G11AudienceProof;scheduledStart:string;scheduledEnd:string;
  unitCostMinor:string;budgetMinor:string;language:'bn'|'en';
}>;
export type SyntheticResult=Readonly<{
  state:'QUEUED'|'TEST_ACCEPTED'|'SUPPRESSED'|'FAILED'|'NO_ACTION';
  sends:number;testOnly:true;
}>;
export class G11SyntheticQueue{
  private jobs=new Map<string,SyntheticJobInput>();
  private status=new Map<string,SyntheticResult>();
  private inFlight=new Map<string,Promise<SyntheticResult>>();
  private suppression=new Set<string>();
  private budget=new Map<string,bigint>();
  private seenByCustomerDay=new Set<string>();
  private killSwitch=true;
  constructor(private readonly adapter:MarketingAdapter,
    enabledForSyntheticAcceptance:boolean){
    if(!enabledForSyntheticAcceptance||process.env.NODE_ENV==='production')
      throw Error('G11_SYNTHETIC_QUEUE_DISABLED');
  }
  enableSyntheticDispatch():void{this.killSwitch=false;}
  disable():void{this.killSwitch=true;}
  stop(shopId:string,customerId:string,channel:CampaignChannel):void{
    this.suppression.add([shopId,customerId,channel].join(':'));
  }
  enqueue(input:SyntheticJobInput):SyntheticResult{
    if(!input.id.startsWith('TEST_')||!input.recipientRef.startsWith('TEST_')||
       !input.templateId.startsWith('TEST_')||!input.campaignId.startsWith('TEST_'))
      throw Error('G11_SYNTHETIC_PROOF_REQUIRED');
    if(this.jobs.has(input.id)){
      if(JSON.stringify(this.jobs.get(input.id))!==JSON.stringify(input))
        throw Error('G11_SYNTHETIC_IDEMPOTENCY_CONFLICT');
      return this.status.get(input.id)!;
    }
    const proof=assessG11Recipient(input.proof);
    if(input.shopId!==input.proof.shopId||!proof.allowed)
      return {state:'SUPPRESSED',sends:0,testOnly:true};
    const reserved=this.budget.get(input.campaignId)??0n;
    const capacity=remainingG11Budget({budgetMinor:input.budgetMinor,
      reservedMinor:reserved.toString(),spentMinor:'0',nextUnitCostMinor:input.unitCostMinor,
      killSwitch:false});
    if(!capacity.canReserve)return {state:'SUPPRESSED',sends:0,testOnly:true};
    this.jobs.set(input.id,input);
    this.budget.set(input.campaignId,reserved+BigInt(input.unitCostMinor));
    const state:SyntheticResult={state:'QUEUED',sends:0,testOnly:true};
    this.status.set(input.id,state);
    return state;
  }
  async dispatch(id:string,now:string,currentProof:G11AudienceProof):Promise<SyntheticResult>{
    const existing=this.inFlight.get(id);if(existing)return existing;
    const task=this.dispatchOnce(id,now,currentProof);
    this.inFlight.set(id,task);
    try{return await task;}finally{this.inFlight.delete(id);}
  }
  private async dispatchOnce(id:string,now:string,currentProof:G11AudienceProof):Promise<SyntheticResult>{
    const job=this.jobs.get(id);
    if(!job)throw Error('G11_SYNTHETIC_JOB_NOT_FOUND');
    const before=this.status.get(id)!;
    if(before.state!=='QUEUED')return before;
    if(this.killSwitch||!isG11Due(job.scheduledStart,job.scheduledEnd,now))
      return {state:'NO_ACTION',sends:0,testOnly:true};
    const key=[job.shopId,job.customerId,job.channel].join(':');
    const safe=assessG11Recipient(currentProof);
    const day=now.slice(0,10);
    const frequency=[key,day].join(':');
    if(!safe.allowed||currentProof.shopId!==job.shopId||
       this.suppression.has(key)||this.seenByCustomerDay.has(frequency)){
      this.release(job);
      const out:SyntheticResult={state:'SUPPRESSED',sends:0,testOnly:true};
      this.status.set(id,out);
      return out;
    }
    this.seenByCustomerDay.add(frequency);
    try{
      const receipt=await this.adapter.send({
        deliveryKey:id.slice(5),channel:job.channel,
        verifiedRecipientRef:job.recipientRef,approvedTemplateId:job.templateId,
        locale:job.language
      });
      if(receipt.adapter!=='TEST'||receipt.status!=='ACCEPTED_TEST'||
         receipt.chargedMinor!=='0')throw Error('G11_SYNTHETIC_RECEIPT_INVALID');
      this.release(job);
      const out:SyntheticResult={state:'TEST_ACCEPTED',sends:1,testOnly:true};
      this.status.set(id,out);
      return out;
    }catch{
      // A test-provider failure cannot alter POS billing or claim sent/delivered.
      this.release(job);
      const out:SyntheticResult={state:'FAILED',sends:0,testOnly:true};
      this.status.set(id,out);
      return out;
    }
  }
  private release(job:SyntheticJobInput){
    this.budget.set(job.campaignId,
      (this.budget.get(job.campaignId)??0n)-BigInt(job.unitCostMinor));
  }
}
