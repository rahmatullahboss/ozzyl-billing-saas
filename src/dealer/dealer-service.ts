import type { FastifyRequest } from 'fastify';
import { HttpError } from '../http-error.js';
import {requireDealer,dealerAuthorityForRequest,requirePlatformAdmin} from './dealer-auth.js';
import {
  controlTx, adminCommand, audit, getDealer, getActiveDealer, getSignedContract,
  persistApplication, listDealers, listApplications, listContracts,
  listTerritories, listOwnLeads, listOwnShops, dealerAnalytics, listActiveTerritoryCatalog,
  listAdminTerritoryGrants
} from './dealer-repository.js';
import type { ControlTx } from './dealer-repository.js';
import type { Application, LeadInput } from './dealer-schema.js';
import {dealerPublicInquiryCredentialReady,submitPublicDealerInquiry} from './public-ingress-db.js';
import type { ManualClaimInput,ManualReviewInput } from './manual-evidence-schema.js';
import {saveManualClaim,reviewManualClaim,listManualClaims} from './manual-evidence-repository.js';
import type {ManualFinanceInput} from './manual-finance-schema.js';
import type {ManualAllocationInput} from './manual-allocation-schema.js';
import type {SaasEntitlementInput} from './saas-entitlement-schema.js';
import type {SaasRefundReviewCaseInput} from './saas-refund-review-case-schema.js';
import type {SaasSettlementProofRequestInput} from './saas-settlement-proof-request-schema.js';
import type {SaasSettlementEvidenceInput} from './saas-settlement-evidence-schema.js';
import type {SaasEvidenceIndependentReviewInput}
  from './saas-evidence-independent-review-schema.js';
import {listEvidenceIndependentReview,recordEvidenceIndependentReview}
  from './saas-evidence-independent-review-repository.js';
import {listProviderAuthRiskReadiness}
  from './provider-auth-risk-repository.js';
import {listSaasSettlementEvidenceQueue,submitSaasSettlementEvidence}
  from './saas-settlement-evidence-repository.js';
import {listSaasSettlementProofRequestSources,requestSaasSettlementExternalProof}
  from './saas-settlement-proof-request-repository.js';
import {listSaasRefundReviewCaseSources,openSaasRefundReviewCase}
  from './saas-refund-review-case-repository.js';
import {listApprovedEntitlementCharges,activateSaasEntitlement,listSaasEntitlements}
  from './saas-entitlement-repository.js';
import type {ManualSaasRefundInput} from './manual-saas-refund-schema.js';
import {listCertifiedSaasRefundSources,postCertifiedSaasRefund,
  listCertifiedSaasRefunds,listSaasNetReconciliation}
  from './manual-saas-refund-repository.js';
import type {ManualSaasReceiptInput} from './manual-saas-receipt-schema.js';
import {ownerCertifiedSources,postManualSaasCollectionReceipt,listManualSaasCollectionReceipts}
  from './manual-saas-receipt-repository.js';
import type {ManualClearingInput} from './manual-clearing-schema.js';
import {recordManualClearingCandidate,listReceivingAccounts,listManualClearingCandidates}
  from './manual-clearing-repository.js';
import type {CommissionPreviewInput} from './commission-eligibility-preview-schema.js';
import {createCommissionEligibilityPreview,listCommissionEligibilityPreviews}
  from './commission-eligibility-preview-repository.js';
import {listNetCommissionReadiness} from './net-commission-readiness-repository.js';
import {listCommissionReleaseAudit} from './commission-release-audit.js';
import {createManualAllocationCandidate,listManualAllocationCandidates}
  from './manual-allocation-repository.js';
import {hasManualFinanceAuthority,recordFinanceAttestation,listFinanceAttestations,listFinanceQueue}
  from './manual-finance-repository.js';

export type DealerFlags={
  /** A00-owned public marketing feature gate, OFF until approved. */
  publicEnabled?:boolean;
  /** Operator feature switch: insufficient alone to enable public PII intake. */
  applicationEnabled?:boolean;
  /** A00 must substantiate counsel/owner approval, actual legal notice and contact; OFF by default. */
  privacyLegalApproved?:boolean;
  /** A00 must substantiate trusted ingress and effective multi-instance abuse controls; OFF by default. */
  abuseControlsVerified?:boolean;
  /** Exact version of the independently approved and published consent text. */
  approvedPrivacyVersion?:string;
  /** A00 enables ONLY after reviewed auth, DB grants and independent dealer permission QA. */
  portalEnabled?:boolean;
  /** Independent dealer control-plane admin gate: OFF by default, separate from existing platform-admin authentication. */
  adminEnabled?:boolean;
  /** A00 enables ONLY after private signed-contract legal authority is approved. */
  signedContractsEnabled?:boolean;
  /** CP63: evidence-only operator inbox, independently OFF by default.
   * Never certifies collection, subscriptions, dealer commission or payouts. */
  manualEvidenceEnabled?:boolean;
  /** Finance evidence attestation only, not subscription receipt or commission.
   * Requires separately appointed Finance authority; OFF in production. */
  manualFinanceEnabled?:boolean;
  /** CP65 proposal stage; never certifies collection, income or subscription. */
  manualAllocationEnabled?:boolean;
  /** CP66 only previews gross 50%; collection/earnings/payout remain OFF. */
  commissionEligibilityPreviewEnabled?:boolean;
  /** CP67 trusted-account clearing proposal. Never paid or PSP-verified. OFF. */
  manualClearingCandidateEnabled?:boolean;
  /** CP68: owner-originated manual bank/MFS statement, separate Finance poster. OFF. */
  ownerCertifiedReceiptEnabled?:boolean;
  /** CP69 manual refund/chargeback compensation, no entitlement or payout. OFF. */
  manualSaasRefundEnabled?:boolean;
  /** CP70 paid entitlement from independent owner charge and no refunds. OFF. */
  ownerApprovedEntitlementEnabled?:boolean;
  /** CP74 case intake is NOT a refund decision or access/earning change. OFF. */
  refundReviewCaseIntakeEnabled?:boolean;
  /** CP75 asks for external bank/PSP proof, does NOT verify settlement. OFF. */
  settlementProofRequestEnabled?:boolean;
  /** CP76: metadata-only private custody record. NEVER a verified PSP payment. */
  settlementEvidenceIntakeEnabled?:boolean;
  /** CP77 independent triage: HOLD/REJECT/REVOKE only, no approval. OFF. */
  evidenceIndependentReviewEnabled?:boolean;
  /** CP78 risk/readiness ONLY; never verified money, earnings, payouts. OFF. */
  providerAuthRiskReadinessEnabled?:boolean;
  /** CP73: INTERNAL source-only net commission readiness; no external
   * verified PSP collection, earned liability, approval or payout. OFF. */
  netCommissionReadinessEnabled?:boolean;
  /** CP79 audit is READ-ONLY, independent of all money/entitlement gates. */
  commissionReleaseAuditEnabled?:boolean;
  /** Secret must be provided by A00 through secure runtime environment, not git/config defaults. */
  fingerprintSecret?:string;
  /** Must match approved privacy notice and operator-run deletion procedure. */
  applicationRetentionDays?:number;
};
const unavailable=()=>{throw new HttpError(503,'DEALER_NOT_AVAILABLE','ডিলার সেবা এখন চালু নেই');};
const conflict=(code:string,message:string):never=>{throw new HttpError(409,code,message);};
const notFound=():never=>{throw new HttpError(404,'NOT_FOUND','তথ্য পাওয়া যায়নি');};
const secretFrom=(flags:DealerFlags)=>{
  if(!flags.fingerprintSecret || flags.fingerprintSecret.length<32)unavailable();
  return flags.fingerprintSecret!;
};
/** A00-provided flags are NOT legal proof. Release only after independent legal,
 * contact, ingress, privacy and backup evidence is recorded and approved. */
export function dealerIntakeReady(flags:DealerFlags={}):boolean{
 return flags.publicEnabled===true&&flags.applicationEnabled===true&&
  flags.privacyLegalApproved===true&&flags.abuseControlsVerified===true&&
  flags.approvedPrivacyVersion==='dealer-inquiry-v1-2026-11-07'&&
  typeof flags.fingerprintSecret==='string'&&flags.fingerprintSecret.length>=32&&
  Number.isInteger(flags.applicationRetentionDays)&&
  (flags.applicationRetentionDays??0)>=1&&(flags.applicationRetentionDays??0)<=365&&
  dealerPublicInquiryCredentialReady();
}
export function dealerService(flags:DealerFlags={}){
  async function adminWrite<T>(request:FastifyRequest,input:{requestKey:string},kind:string,
      execute:(tx:ControlTx,actorId:string)=>Promise<T>):Promise<T>{
    if(flags.adminEnabled!==true)unavailable();
    const actor=await requirePlatformAdmin(request);
    return controlTx(dealerAuthorityForRequest(request,actor.id),async tx=>
      adminCommand(tx,actor.id,kind,input,()=>execute(tx,actor.id)));
  }
  async function dealerRead<T>(request:FastifyRequest,
    read:(id:string,tx:ControlTx)=>Promise<T>):Promise<T>{
    if(!flags.portalEnabled)unavailable();
    const actor=await requireDealer(request);
    return controlTx(dealerAuthorityForRequest(request,actor.id,actor.dealerId),
      tx=>read(actor.dealerId,tx));
  }
  async function adminRead<T>(request:FastifyRequest,read:(tx:ControlTx)=>Promise<T>):Promise<T>{
    if(flags.adminEnabled!==true)unavailable();
    const actor=await requirePlatformAdmin(request);
    return controlTx(dealerAuthorityForRequest(request,actor.id),tx=>read(tx));
  }
  return {
    getProgram(){
      return {available:flags.publicEnabled===true,applicationEnabled:dealerIntakeReady(flags),
        privacyConsentVersion:'dealer-inquiry-v1-2026-11-07',
        dealerPortalEnabled:flags.portalEnabled===true};
    },
    async submitApplication(input:Application,sourceIp=''){
      if(!dealerIntakeReady(flags))unavailable();
      // Public form data goes ONLY through a separate contact-only PG login;
      // no anonymous Dealer Admin transaction or generic POS DML.
      return submitPublicDealerInquiry(input,sourceIp,
        secretFrom(flags),flags.applicationRetentionDays!);
    },
    async dealerMe(request:FastifyRequest){
      if(!flags.portalEnabled)unavailable();
      const actor=await requireDealer(request);
      return controlTx(dealerAuthorityForRequest(request,actor.id,actor.dealerId),
        async _tx=>({dealerId:actor.dealerId,name:actor.dealerName,
          user:{id:actor.id,name:actor.name},status:'ACTIVE' as const,revoked:false}));
    },
    async territories(request:FastifyRequest,cursor:string|undefined,limit:number){
      return dealerRead(request,(id,tx)=>listTerritories(id,cursor,limit,tx));
    },
    async shops(request:FastifyRequest,cursor:string|undefined,limit:number){
      return dealerRead(request,(id,tx)=>listOwnShops(id,cursor,limit,tx));
    },
    async leads(request:FastifyRequest,cursor:string|undefined,limit:number){
      return dealerRead(request,(id,tx)=>listOwnLeads(id,cursor,limit,tx));
    },
    async createLead(_request:FastifyRequest,_input:LeadInput){
      // B03: Client-supplied consentRef is not proof of prospect consent.
      // Keep lead PII writes completely disabled until verified server-side
      // consent evidence, lawful retention and an independently tested owner exist.
      unavailable();
    },
    async dealers(request:FastifyRequest,cursor:string|undefined,limit:number,status:string){
      return adminRead(request,tx=>listDealers(cursor,limit,status,tx));
    },
    async dealer(request:FastifyRequest,id:string){
      return adminRead(request,tx=>getDealer(tx,id));
    },
    async registerDealer(request:FastifyRequest,input:{
      displayName:string;legalName:string;phone:string;email?:string;reason:string;requestKey:string;
    }){
      return adminWrite(request,input,'DEALER_REGISTER',async(tx,actorId)=>{
        const r=await tx.query(
          "INSERT INTO dealers(display_name,legal_name,phone,email,status,created_by) VALUES($1,$2,$3,$4,'PENDING',$5) RETURNING id,status",
          [input.displayName,input.legalName,input.phone,input.email??null,actorId]);
        await audit(tx,actorId,'DEALER_REGISTERED',r.rows[0].id,input.reason);
        return {dealerId:r.rows[0].id as string,status:'PENDING' as const};
      });
    },
    async approveDealer(request:FastifyRequest,id:string,input:{userId:string;reason:string;requestKey:string}){
      return adminWrite(request,input,'DEALER_APPROVE:'+id,async(tx,actorId)=>{
        const d=await getDealer(tx,id,true);
        if(d.status!=='PENDING')conflict('INVALID_STATE','শুধু অপেক্ষমাণ ডিলার অনুমোদন করা যাবে');
        const identity=await tx.query(
          'SELECT public.dealer_lock_verified_user($1::uuid) AS verified',[input.userId]);
        if(identity.rows[0]?.verified!==true)
          conflict('VERIFIED_IDENTITY_REQUIRED','যাচাইকৃত ব্যবহারকারী প্রয়োজন');
        const m=await tx.query('SELECT status FROM dealer_memberships WHERE dealer_id=$1 AND user_id=$2 FOR UPDATE',
          [id,input.userId]);
        if(m.rowCount && m.rows[0].status!=='ACTIVE')
          conflict('MEMBERSHIP_REVOKED','বাতিলকৃত membership নতুন করে স্বয়ংক্রিয়ভাবে চালু করা যাবে না');
        await tx.query("UPDATE dealers SET status='ACTIVE',approved_by=$2,approved_at=now() WHERE id=$1",[id,actorId]);
        await tx.query(
          "INSERT INTO dealer_memberships(dealer_id,user_id,status,approved_by) VALUES($1,$2,'ACTIVE',$3) ON CONFLICT (dealer_id,user_id) DO NOTHING",
          [id,input.userId,actorId]);
        await audit(tx,actorId,'DEALER_APPROVED',id,input.reason,{userId:input.userId});
        return {dealerId:id,status:'ACTIVE' as const,userId:input.userId};
      });
    },
    async suspendDealer(request:FastifyRequest,id:string,input:{reason:string;requestKey:string}){
      return adminWrite(request,input,'DEALER_SUSPEND:'+id,async(tx,actorId)=>{
        const d=await getDealer(tx,id,true);
        if(d.status==='SUSPENDED')conflict('INVALID_STATE','এই ডিলার ইতিমধ্যে স্থগিত');
        await tx.query("UPDATE dealers SET status='SUSPENDED',suspended_at=now() WHERE id=$1",[id]);
        await tx.query("UPDATE dealer_memberships SET status='REVOKED',revoked_at=now() WHERE dealer_id=$1 AND status='ACTIVE'",[id]);
        await audit(tx,actorId,'DEALER_SUSPENDED',id,input.reason);
        return {dealerId:id,status:'SUSPENDED' as const};
      });
    },
    async manualClaims(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualEvidenceEnabled!==true)unavailable();
      return adminRead(request,tx=>listManualClaims(tx,cursor,limit));
    },
    async submitManualClaim(request:FastifyRequest,input:ManualClaimInput){
      if(flags.manualEvidenceEnabled!==true)unavailable();
      const paidTime=Date.parse(input.paidAt);
      if(!Number.isFinite(paidTime)||paidTime>Date.now()+300000)
        conflict('INVALID_PAYMENT_DATE','ভবিষ্যতের পেমেন্ট সময় দেওয়া যাবে না');
      return adminWrite(request,input,'MANUAL_SAAS_CLAIM',async(tx,actorId)=>{
        const result=await saveManualClaim(tx,actorId,input);
        await audit(tx,actorId,'MANUAL_SAAS_CLAIM_RECORDED',result.claimId,input.reason);
        return result;
      });
    },
    async reviewManualClaim(request:FastifyRequest,id:string,input:ManualReviewInput){
      if(flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'MANUAL_SAAS_REVIEW:'+id,async(tx,actorId)=>{
        const result=await reviewManualClaim(tx,actorId,id,input);
        await audit(tx,actorId,'MANUAL_SAAS_EVIDENCE_REVIEWED',id,input.reason,
          {decision:input.decision,reviewId:result.reviewId});
        return result;
      });
    },
    async financeCapability(request:FastifyRequest){
      if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>({
        eligible:await hasManualFinanceAuthority(tx,actor.id),
        attestationOnly:true as const,collectionVerified:false as const,
        commissionPosted:false as const
      }));
    },
    async financeQueue(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listFinanceQueue(tx,cursor,limit);
      });
    },
    async financeAttestations(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listFinanceAttestations(tx,cursor,limit);
      });
    },
    async financeAttest(request:FastifyRequest,id:string,input:ManualFinanceInput){
      if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const checkedTime=Date.parse(input.statementCheckedAt);
      if(!Number.isFinite(checkedTime)||checkedTime>Date.now()+300000)
        conflict('INVALID_FINANCE_DATE','ভবিষ্যতের statement verification সময় গ্রহণযোগ্য নয়');
      return adminWrite(request,input,'MANUAL_FINANCE_ATTEST:'+id,async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await recordFinanceAttestation(tx,actorId,id,input);
        await audit(tx,actorId,'MANUAL_FINANCE_ATTESTED',id,input.reason,
          {attestationId:result.attestationId});
        return result;
      });
    },
    async allocationCandidates(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listManualAllocationCandidates(tx,cursor,limit);
      });
    },
    async createAllocationCandidate(request:FastifyRequest,input:ManualAllocationInput){
      if(flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'MANUAL_SAAS_ALLOCATION',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await createManualAllocationCandidate(tx,actorId,input);
        await audit(tx,actorId,'MANUAL_SAAS_ALLOCATION_PROPOSED',
          result.allocationId,input.reason,{financeAttestationId:input.financeAttestationId});
        return result;
      });
    },
    async commissionEligibilityPreviews(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.commissionEligibilityPreviewEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listCommissionEligibilityPreviews(tx,cursor,limit);
      });
    },
    async createCommissionEligibilityPreview(request:FastifyRequest,input:CommissionPreviewInput){
      if(flags.commissionEligibilityPreviewEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'DEALER_COMMISSION_ELIGIBILITY_PREVIEW',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await createCommissionEligibilityPreview(tx,actorId,input);
        await audit(tx,actorId,'DEALER_COMMISSION_ELIGIBILITY_PREVIEWED',
          result.previewId,input.reason,{allocationCandidateId:input.allocationCandidateId});
        return result;
      });
    },
    async commissionReleaseAudit(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.commissionReleaseAuditEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listCommissionReleaseAudit(tx,cursor,limit);
      });
    },
    async netCommissionReadiness(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.netCommissionReadinessEnabled!==true||
         flags.commissionEligibilityPreviewEnabled!==true||
         flags.ownerApprovedEntitlementEnabled!==true||
         flags.manualSaasRefundEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listNetCommissionReadiness(tx,cursor,limit);
      });
    },
    async approvedReceivingAccounts(request:FastifyRequest){
      if(flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listReceivingAccounts(tx);
      });
    },
    async clearingCandidates(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listManualClearingCandidates(tx,cursor,limit);
      });
    },
    async createClearingCandidate(request:FastifyRequest,input:ManualClearingInput){
      if(flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const proposedAt=Date.parse(input.observedSettledAt);
      if(!Number.isFinite(proposedAt)||proposedAt>Date.now()+5*60000)
        conflict('INVALID_SETTLEMENT_DATE','ভবিষ্যতের settlement observation গ্রহণযোগ্য নয়');
      return adminWrite(request,input,'MANUAL_SAAS_CLEARING_CANDIDATE',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await recordManualClearingCandidate(tx,actorId,input);
        await audit(tx,actorId,'MANUAL_SAAS_CLEARING_CANDIDATE_RECORDED',
          result.candidateId,input.reason,{allocationCandidateId:input.allocationCandidateId});
        return result;
      });
    },
    async ownerCertifiedSources(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return ownerCertifiedSources(tx,cursor,limit);
      });
    },
    async postedManualReceipts(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listManualSaasCollectionReceipts(tx,cursor,limit);
      });
    },
    async postManualReceipt(request:FastifyRequest,input:ManualSaasReceiptInput){
      if(flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'OWNER_CERTIFIED_SAAS_MANUAL_RECEIPT',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await postManualSaasCollectionReceipt(tx,actorId,input);
        await audit(tx,actorId,'OWNER_CERTIFIED_SAAS_MANUAL_RECEIPT_POSTED',
          result.receiptId,input.reason,{certificateId:input.certificateId});
        return result;
      });
    },
    async certifiedSaasRefundSources(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualSaasRefundEnabled!==true||
        flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listCertifiedSaasRefundSources(tx,cursor,limit);
      });
    },
    async postedSaasRefunds(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualSaasRefundEnabled!==true||
        flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listCertifiedSaasRefunds(tx,cursor,limit);
      });
    },
    async reconciledSaasReceipts(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.manualSaasRefundEnabled!==true||
        flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listSaasNetReconciliation(tx,cursor,limit);
      });
    },
    async postCertifiedSaasRefund(request:FastifyRequest,input:ManualSaasRefundInput){
      if(flags.manualSaasRefundEnabled!==true||
        flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'OWNER_CERTIFIED_SAAS_MANUAL_REFUND',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await postCertifiedSaasRefund(tx,actorId,input);
        await audit(tx,actorId,'OWNER_CERTIFIED_SAAS_MANUAL_REFUND_POSTED',
          result.refundId,input.reason,{receiptId:input.receiptId,
            certificateId:input.certificateId});
        return result;
      });
    },
    async ownerApprovedEntitlementCharges(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.ownerApprovedEntitlementEnabled!==true||
        flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listApprovedEntitlementCharges(tx,cursor,limit);
      });
    },
    async postedSaasEntitlements(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.ownerApprovedEntitlementEnabled!==true||
        flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listSaasEntitlements(tx,cursor,limit);
      });
    },
    async activateOwnerApprovedEntitlement(request:FastifyRequest,input:SaasEntitlementInput){
      if(flags.ownerApprovedEntitlementEnabled!==true||
        flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'OWNER_APPROVED_SAAS_ENTITLEMENT',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await activateSaasEntitlement(tx,actorId,input);
        await audit(tx,actorId,'OWNER_APPROVED_SAAS_ENTITLEMENT_ACTIVATED',
          result.activationId,input.reason,{receiptId:input.receiptId,
            priceCertificateId:input.priceCertificateId});
        return result;
      });
    },
    async saasRefundReviewCaseSources(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.refundReviewCaseIntakeEnabled!==true||
        flags.ownerApprovedEntitlementEnabled!==true||
        flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listSaasRefundReviewCaseSources(tx,cursor,limit);
      });
    },
    async openSaasRefundReviewCase(request:FastifyRequest,input:SaasRefundReviewCaseInput){
      if(flags.refundReviewCaseIntakeEnabled!==true||
        flags.ownerApprovedEntitlementEnabled!==true||
        flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'SAAS_REFUND_REVIEW_CASE_INTAKE',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await openSaasRefundReviewCase(tx,actorId,input);
        await audit(tx,actorId,'SAAS_REFUND_REVIEW_CASE_OPENED',
          result.caseId,input.reason,{refundId:input.refundId,activationId:result.activationId});
        return result;
      });
    },
    async settlementProofRequestSources(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.settlementProofRequestEnabled!==true||
        flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listSaasSettlementProofRequestSources(tx,cursor,limit);
      });
    },
    async requestSettlementExternalProof(request:FastifyRequest,input:SaasSettlementProofRequestInput){
      if(flags.settlementProofRequestEnabled!==true||
        flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'SAAS_SETTLEMENT_EXTERNAL_PROOF_REQUEST',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await requestSaasSettlementExternalProof(tx,actorId,input);
        await audit(tx,actorId,'SAAS_SETTLEMENT_EXTERNAL_PROOF_REQUESTED',
          result.requestId,input.reason,{receiptId:input.receiptId});
        return result;
      });
    },
    async settlementEvidenceQueue(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listSaasSettlementEvidenceQueue(tx,cursor,limit);
      });
    },
    async submitSettlementEvidence(request:FastifyRequest,input:SaasSettlementEvidenceInput){
      if(flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'SAAS_SETTLEMENT_EVIDENCE_UNVERIFIED_INTAKE',
        async(tx,actorId)=>{
          if(!await hasManualFinanceAuthority(tx,actorId))
            throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
          const result=await submitSaasSettlementEvidence(tx,actorId,input);
          await audit(tx,actorId,'SAAS_SETTLEMENT_EVIDENCE_QUARANTINED',
            result.submissionId,input.reason,{proofRequestId:input.proofRequestId,
              metadataAmountMatches:result.amountMatches,
              metadataReferenceMatches:result.referenceMatches});
          return result;
        });
    },
    async evidenceIndependentReviewQueue(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.evidenceIndependentReviewEnabled!==true||
         flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listEvidenceIndependentReview(tx,cursor,limit);
      });
    },
    async reviewSettlementEvidence(request:FastifyRequest,input:SaasEvidenceIndependentReviewInput){
      if(flags.evidenceIndependentReviewEnabled!==true||
         flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)unavailable();
      return adminWrite(request,input,'SAAS_EVIDENCE_INDEPENDENT_REVIEW',async(tx,actorId)=>{
        if(!await hasManualFinanceAuthority(tx,actorId))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        const result=await recordEvidenceIndependentReview(tx,actorId,input);
        await audit(tx,actorId,'SAAS_EVIDENCE_REVIEW_RECORDED',
          result.reviewId,input.reason,{submissionId:input.submissionId,
             action:input.action});
        return result;
      });
    },
    async providerAuthenticationRiskReadiness(request:FastifyRequest,cursor:string|undefined,limit:number){
      if(flags.providerAuthRiskReadinessEnabled!==true||
         flags.evidenceIndependentReviewEnabled!==true||
         flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)unavailable();
      const actor=await requirePlatformAdmin(request);
      return adminRead(request,async tx=>{
        if(!await hasManualFinanceAuthority(tx,actor.id))
          throw new HttpError(403,'FINANCE_PERMISSION_REQUIRED','Finance অনুমতি নেই');
        return listProviderAuthRiskReadiness(tx,cursor,limit);
      });
    },
    async territoryCatalog(request:FastifyRequest,cursor:string|undefined,limit:number){
      return adminRead(request,tx=>listActiveTerritoryCatalog(cursor,limit,tx));
    },
    async territoryGrants(request:FastifyRequest,id:string,cursor:string|undefined,limit:number){
      return adminRead(request,async tx=>{
        await getDealer(tx,id);
        return listAdminTerritoryGrants(id,cursor,limit,tx);
      });
    },
    async contracts(request:FastifyRequest,id:string,cursor:string|undefined,limit:number){
      return adminRead(request,tx=>listContracts(id,cursor,limit,tx));
    },
    async addContract(request:FastifyRequest,id:string,input:{
      version:number;termStart:string;termEnd:string;termsHash:string;feeQuoteMinor:string;
      commissionBps:number;status:'DRAFT'|'SIGNED';reason:string;requestKey:string;
    }){
      return adminWrite(request,input,'DEALER_CONTRACT:'+id,async(tx,actorId)=>{
        await getDealer(tx,id,true);
        if(input.status==='SIGNED' && !flags.signedContractsEnabled)
          conflict('LEGAL_SIGNOFF_REQUIRED','অনুমোদিত লিখিত চুক্তির প্রমাণ ছাড়া সাইন করা যাবে না');
        const r=await tx.query(
          'INSERT INTO dealer_contracts(dealer_id,version,term_start,term_end,terms_hash,fee_quote_minor,commission_bps,status,approved_by) '+
          'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,version,status,commission_bps,commission_policy_version,commission_policy_id',
          [id,input.version,input.termStart,input.termEnd,input.termsHash,input.feeQuoteMinor,input.commissionBps,input.status,actorId]);
        await audit(tx,actorId,'CONTRACT_CREATED',r.rows[0].id,input.reason,{dealerId:id,version:input.version,termsHash:input.termsHash});
        return {contractId:r.rows[0].id as string,dealerId:id,version:input.version,status:input.status};
      });
    },
    async grantTerritory(request:FastifyRequest,id:string,input:{
      territoryId:string;effectiveFrom:string;effectiveTo?:string|null;exclusive:boolean;
      contractId?:string;reason:string;requestKey:string;
    }){
      return adminWrite(request,input,'DEALER_TERRITORY:'+id,async(tx,actorId)=>{
        await getActiveDealer(tx,id);
        // Serialize all grants for this territory without granting UPDATE on geography.
        await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',[input.territoryId]);
        const territory=await tx.query('SELECT public.dealer_lock_active_territory($1) AS allowed',[input.territoryId]);
        if(territory.rows[0]?.allowed!==true)notFound();
        const contract=await getSignedContract(tx,id);
        const contractId=contract.id;
        if(input.contractId && input.contractId!==contractId)conflict('CONTRACT_MISMATCH','ভুল চুক্তি');
        const period={term_start:contract.termStart,term_end:contract.termEnd};
        const effectiveEnd=input.effectiveTo??new Date(period.term_end).toISOString();
        if(Date.parse(input.effectiveFrom)<Date.now()-60000 ||
          Date.parse(input.effectiveFrom)<new Date(period.term_start).getTime() ||
          Date.parse(effectiveEnd)>new Date(period.term_end).getTime())
          conflict('TERRITORY_PERIOD_INVALID','সক্রিয় চুক্তির মেয়াদের বাইরে এলাকা বরাদ্দ করা যাবে না');
        const overlap=await tx.query(
          'SELECT id FROM dealer_territory_grants WHERE territory_id=$1 AND status=$2 '+
          "AND tstzrange(effective_from,COALESCE(effective_to,'infinity'::timestamptz),'[)') "+
          "&& tstzrange($3::timestamptz,COALESCE($4::timestamptz,'infinity'::timestamptz),'[)') "+
          'AND (exclusive OR $5::boolean) LIMIT 1',
          [input.territoryId,'ACTIVE',input.effectiveFrom,effectiveEnd,input.exclusive]);
        if(overlap.rowCount)conflict('TERRITORY_CONFLICT','একই সময়ে পরস্পরবিরোধী এলাকা অনুমোদিত নয়');
        const r=await tx.query(
          "INSERT INTO dealer_territory_grants(dealer_id,territory_id,contract_id,effective_from,effective_to,exclusive,status,approved_by) "+
          "VALUES($1,$2,$3,$4,$5,$6,'ACTIVE',$7) RETURNING id",
          [id,input.territoryId,contractId,input.effectiveFrom,effectiveEnd,input.exclusive,actorId]);
        await audit(tx,actorId,'TERRITORY_GRANTED',r.rows[0].id,input.reason,{dealerId:id,territoryId:input.territoryId});
        return {grantId:r.rows[0].id as string,dealerId:id,territoryId:input.territoryId};
      });
    },
    async applications(request:FastifyRequest,cursor:string|undefined,limit:number){
      return adminRead(request,tx=>listApplications(cursor,limit,tx));
    },
    async decideApplication(request:FastifyRequest,id:string,input:{
      decision:'APPROVE'|'REJECT';reason:string;requestKey:string;
    }){
      return adminWrite(request,input,'APPLICATION_DECISION:'+id,async(tx,actorId)=>{
        const r=await tx.query('SELECT status,purge_after FROM dealer_applications WHERE id=$1 FOR UPDATE',[id]);
        if(!r.rowCount)notFound();
        if(r.rows[0].status!=='PENDING')conflict('INVALID_STATE','আবেদনের সিদ্ধান্ত ইতিমধ্যে হয়েছে');
        if(new Date(r.rows[0].purge_after).getTime()<=Date.now())
          conflict('APPLICATION_EXPIRED','সংরক্ষণের মেয়াদ শেষ হয়েছে');
        const status=input.decision==='APPROVE'?'APPROVED':'REJECTED';
        await tx.query('UPDATE dealer_applications SET status=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$1',
          [id,status,actorId]);
        await audit(tx,actorId,'APPLICATION_'+status,id,input.reason);
        return {applicationId:id,status};
      });
    },
    async transfer(_request:FastifyRequest,_input:{
      shopId:string;toDealerId:string;territoryGrantId:string;
      expectedFromDealerId?:string|null;reason:string;requestKey:string;
    }){
      // B02: Shop geography has no independently certified canonical territory
      // mapping. A grant alone cannot authorize an attribution transfer.
      // Do not expose an opt-in flag to bypass this missing proof.
      unavailable();
    },
    async analytics(request:FastifyRequest){
      return adminRead(request,tx=>dealerAnalytics(tx));
    }
  };
}
