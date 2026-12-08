import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http-error.js';
import {
  applicationInput,applicationParams,approveDealerInput,contractInput,createLeadInput,
  dateListQuery,dealerListQuery,dealerParams,decisionInput,listQuery,registerDealerInput,
  suspendDealerInput,territoryGrantInput,transferInput
} from './dealer-schema.js';
import {manualClaimInput,manualReviewInput,manualClaimParams} from './manual-evidence-schema.js';
import {manualFinanceInput,manualFinanceParams} from './manual-finance-schema.js';
import {manualAllocationInput} from './manual-allocation-schema.js';
import {commissionPreviewInput} from './commission-eligibility-preview-schema.js';
import {manualClearingInput} from './manual-clearing-schema.js';
import {manualSaasReceiptInput} from './manual-saas-receipt-schema.js';
import {manualSaasRefundInput} from './manual-saas-refund-schema.js';
import {saasEntitlementInput} from './saas-entitlement-schema.js';
import {saasRefundReviewCaseInput} from './saas-refund-review-case-schema.js';
import {saasSettlementProofRequestInput} from './saas-settlement-proof-request-schema.js';
import {saasSettlementEvidenceInput} from './saas-settlement-evidence-schema.js';
import {saasEvidenceIndependentReviewInput} from './saas-evidence-independent-review-schema.js';
import { dealerService, dealerIntakeReady, type DealerFlags } from './dealer-service.js';
import { requirePlatformAdmin, dealerAuthorityForRequest } from './dealer-auth.js';
import {controlTx,type ControlTx} from './dealer-repository.js';
import {verifiedDealerMembershipChoices} from './platform-db.js';
import {requireVerifiedActor} from './dealer-auth.js';
import {cookieName,sessionTokenHash} from '../auth.js';
import {configuredCommissionPublishInput,configuredCommissionPreviewInput} from './configured-commission-schema.js';
import {readConfiguredCommissionSettings,publishConfiguredCommissionSettings,previewStoredCommissionSettings} from './configured-commission-repository.js';

/**
 * Integration handoff: A00 calls registerDealerRoutes(app, A00-approved flags).
 * Existing app-wide cookie, origin, x-ozzyl-client, rate-limit plugin and error handler
 * remain in src/app.ts and MUST execute before these routes.
 * Defaults deliberately disable submission, portal, platform dealer admin and signed contracts.
 */
export function registerDealerRoutes(app:FastifyInstance,flags:DealerFlags={}){
  const dealer=dealerService(flags);
  const noCache={ 'cache-control':'no-store' };
  // Route-level fail-closed checks run before Zod validation or any dealer DB call.
  // Service-level gates remain authoritative: neither may be removed by A00 wiring.
  const closed=():never=>{throw new HttpError(503,'DEALER_NOT_AVAILABLE','ডিলার সেবা এখন চালু নেই');};
  const adminGate=async(request:import('fastify').FastifyRequest)=>{
    if(flags.adminEnabled!==true)closed();
    // Reject unauthorized actors before parsing any private admin payload.
    // The service and transaction independently recheck current admin grants.
    await requirePlatformAdmin(request);
  };
  const applicationGate=async()=>{if(!dealerIntakeReady(flags))closed();};
  // These have no independently verified underlying authority, even when other flags are enabled.
  const leadWriteGate=async()=>{closed();};
  const transferGate=async()=>{closed();};

  const safe=async <T>(fn:()=>Promise<T>):Promise<T>=>{
    try{return await fn();}
    catch(error){
      const code=(error as {code?:string})?.code;
      if(code==='DEALER_PUBLIC_RATE_LIMITED'||code==='53300')
        throw new HttpError(429,'DEALER_INQUIRY_RATE_LIMITED','অনেকবার আবেদন করা হয়েছে, পরে আবার চেষ্টা করুন');
      if(code==='DEALER_PUBLIC_INGRESS_UNAVAILABLE'||code==='42501')
        throw new HttpError(503,'DEALER_NOT_AVAILABLE','ডিলার আবেদন সাময়িকভাবে বন্ধ');
      if(code==='22023')
        throw new HttpError(422,'INVALID_APPLICATION','আবেদনের তথ্য বা সম্মতি অবৈধ');
      if(code==='DEALER_PLATFORM_DB_UNAVAILABLE')
        throw new HttpError(503,'DEALER_NOT_AVAILABLE','ডিলার সেবা এখন চালু নেই');
      if(code==='DEALER_PLATFORM_AUTH_REVOKED')
        throw new HttpError(403,'FORBIDDEN','এই তথ্য দেখার অনুমতি নেই');
      if(code==='23505'||code==='23P01'||code==='23514'||code==='23503')
        throw new HttpError(409,'CONFLICT','তথ্যের মধ্যে বিরোধ পাওয়া গেছে');
      if(code==='55P03'||code==='40P01'||code==='40001'||code==='57014')
        throw new HttpError(503,'RETRY_LATER','অনুরোধ যাচাই করা যায়নি, পরে আবার চেষ্টা করুন');
      throw error;
    }
  };
  // Authenticated capability handshake works even before Dealer schema exists.
  // It never reads private Dealer records or enables any feature by itself.
  app.get('/api/platform/dealer-capabilities',{preHandler:requirePlatformAdmin},
    async(request,reply)=>{
      let ready=false;
      if(flags.adminEnabled===true){
        const actor=await requirePlatformAdmin(request);
        const evidence=dealerAuthorityForRequest(request,actor.id);
        try{
          // Verify actual restricted connection, current session authority and
          // installed COM-02 schema before exposing the admin UI.
          await controlTx(evidence,tx=>readConfiguredCommissionSettings(tx,evidence,Date.now()));
          ready=true;
        }catch(error){
          request.log.warn({code:(error as {code?:string})?.code??'DEALER_PROBE_FAILED'},'Dealer capability unavailable');
        }
      }
      return reply.headers(noCache).send({
        adminReady:ready,writesReady:ready,privateContractsReady:ready
      });
    });
  app.get('/api/public/dealer-program',async(_request,reply)=>{
    reply.headers(noCache);
    return dealer.getProgram();
  });
  app.post('/api/public/dealer-applications',
    {preHandler:applicationGate,config:{rateLimit:{max:4,timeWindow:'1 hour'}}},
    async(request,reply)=>{
      const input=applicationInput.parse(request.body);
      const result=await safe(()=>dealer.submitApplication(input,request.ip));
      return reply.headers(noCache).code(202).send(result);
    });
  app.get('/api/dealer/memberships',async(request,reply)=>{
    if(flags.portalEnabled!==true)closed();
    const actor=await requireVerifiedActor(request);
    const token=request.cookies[cookieName];
    if(!token)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const choices=await safe(()=>verifiedDealerMembershipChoices(actor.id,sessionTokenHash(token)));
    return reply.headers(noCache).send({choices});
  });
  app.get('/api/dealer/me',async(request,reply)=>{
    return reply.headers(noCache).send(await safe(()=>dealer.dealerMe(request)));
  });
  app.get('/api/dealer/territories',async(request,reply)=>{
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.territories(request,cursor,limit)));
  });
  app.get('/api/dealer/shops',async(request,reply)=>{
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.shops(request,cursor,limit)));
  });
  app.get('/api/dealer/leads',async(request,reply)=>{
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.leads(request,cursor,limit)));
  });
  app.post('/api/dealer/leads',{preHandler:leadWriteGate,config:{rateLimit:{max:12,timeWindow:'1 hour'}}},
    async(request,reply)=>{
      const input=createLeadInput.parse(request.body);
      return reply.headers(noCache).code(201).send(await safe(()=>dealer.createLead(request,input)));
    });
  app.get('/api/dealer/commissions',async(request,reply)=>{
    dateListQuery.parse(request.query);
    await dealer.dealerMe(request);
    return reply.headers(noCache).send({available:false,reason:'VERIFIED_COLLECTION_NOT_CERTIFIED',
      items:[],nextCursor:null});
  });
  app.get('/api/dealer/payouts',async(request,reply)=>{
    listQuery.parse(request.query);
    await dealer.dealerMe(request);
    return reply.headers(noCache).send({available:false,reason:'PAYOUT_DISABLED',
      items:[],nextCursor:null});
  });
  app.get('/api/platform/dealers',{preHandler:adminGate},async(request,reply)=>{
    const {cursor,limit,status}=dealerListQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.dealers(request,cursor,limit,status)));
  });
  app.post('/api/platform/dealers',{preHandler:adminGate},async(request,reply)=>{
    const input=registerDealerInput.parse(request.body);
    return reply.headers(noCache).code(201).send(await safe(()=>dealer.registerDealer(request,input)));
  });
  app.get('/api/platform/dealers/:dealerId',{preHandler:adminGate},async(request,reply)=>{
    const {dealerId}=dealerParams.parse(request.params);
    return reply.headers(noCache).send(await safe(()=>dealer.dealer(request,dealerId)));
  });
  app.post('/api/platform/dealers/:dealerId/approve',{preHandler:adminGate},async(request,reply)=>{
    const {dealerId}=dealerParams.parse(request.params);
    const input=approveDealerInput.parse(request.body);
    return reply.headers(noCache).send(await safe(()=>dealer.approveDealer(request,dealerId,input)));
  });
  app.post('/api/platform/dealers/:dealerId/suspend',{preHandler:adminGate},async(request,reply)=>{
    const {dealerId}=dealerParams.parse(request.params);
    const input=suspendDealerInput.parse(request.body);
    return reply.headers(noCache).send(await safe(()=>dealer.suspendDealer(request,dealerId,input)));
  });
  app.get('/api/platform/dealers/:dealerId/contracts',{preHandler:adminGate},async(request,reply)=>{
    const {dealerId}=dealerParams.parse(request.params),{cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.contracts(request,dealerId,cursor,limit)));
  });
  app.post('/api/platform/dealers/:dealerId/contracts',{preHandler:adminGate},async(request,reply)=>{
    const {dealerId}=dealerParams.parse(request.params),input=contractInput.parse(request.body);
    return reply.headers(noCache).code(201).send(await safe(()=>dealer.addContract(request,dealerId,input)));
  });
  app.get('/api/platform/dealer-territories',{preHandler:adminGate},async(request,reply)=>{
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.territoryCatalog(request,cursor,limit)));
  });
  app.get('/api/platform/dealers/:dealerId/territory-grants',{preHandler:adminGate},
    async(request,reply)=>{
      const {dealerId}=dealerParams.parse(request.params),{cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(await safe(()=>dealer.territoryGrants(request,dealerId,cursor,limit)));
    });
  app.post('/api/platform/dealers/:dealerId/territory-grants',{preHandler:adminGate},async(request,reply)=>{
    const {dealerId}=dealerParams.parse(request.params),input=territoryGrantInput.parse(request.body);
    return reply.headers(noCache).code(201).send(await safe(()=>dealer.grantTerritory(request,dealerId,input)));
  });
  app.get('/api/platform/dealer-applications',{preHandler:adminGate},async(request,reply)=>{
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.applications(request,cursor,limit)));
  });
  app.post('/api/platform/dealer-applications/:applicationId/decision',{preHandler:adminGate},async(request,reply)=>{
    const {applicationId}=applicationParams.parse(request.params),input=decisionInput.parse(request.body);
    return reply.headers(noCache).send(await safe(()=>dealer.decideApplication(request,applicationId,input)));
  });
  app.post('/api/platform/shop-attributions/transfer',{preHandler:[transferGate,adminGate]},async(request,reply)=>{
    const input=transferInput.parse(request.body);
    return reply.headers(noCache).send(await safe(()=>dealer.transfer(request,input)));
  });
  app.get('/api/platform/dealer-analytics',{preHandler:adminGate},async(request,reply)=>{
    dateListQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.analytics(request)));
  });
  // CP63 evidence-only workflow. App normally supplies empty flags.
  // A claim is NOT a verified collection or subscription entitlement.
  app.get('/api/platform/manual-subscription-claims',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.manualClaims(request,cursor,limit)));
  });
  app.post('/api/platform/manual-subscription-claims',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualEvidenceEnabled!==true)closed();
    const input=manualClaimInput.parse(request.body);
    return reply.headers(noCache).code(201).send(
      await safe(()=>dealer.submitManualClaim(request,input)));
  });
  app.post('/api/platform/manual-subscription-claims/:claimId/review',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.manualEvidenceEnabled!==true)closed();
      const {claimId}=manualClaimParams.parse(request.params);
      const input=manualReviewInput.parse(request.body);
      return reply.headers(noCache).code(201).send(
        await safe(()=>dealer.reviewManualClaim(request,claimId,input)));
    });
  // CP64: manual Finance attestation, never a verified collection receipt.
  // Runtime defaults OFF. A finance role cannot be added through these APIs.
  app.get('/api/platform/manual-finance-capability',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
    return reply.headers(noCache).send(await safe(()=>dealer.financeCapability(request)));
  });
  app.get('/api/platform/manual-finance-queue',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.financeQueue(request,cursor,limit)));
  });
  app.get('/api/platform/manual-finance-attestations',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.financeAttestations(request,cursor,limit)));
  });
  app.post('/api/platform/manual-subscription-claims/:claimId/finance-attest',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
      const {claimId}=manualFinanceParams.parse(request.params);
      const input=manualFinanceInput.parse(request.body);
      return reply.headers(noCache).code(201).send(
        await safe(()=>dealer.financeAttest(request,claimId,input)));
    });
  // CP65: source-derived, Finance-only immutable allocation CANDIDATES.
  // No paid receipt, merchant renewal, commission or payout endpoint here.
  app.get('/api/platform/manual-subscription-allocation-candidates',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.allocationCandidates(request,cursor,limit)));
  });
  app.post('/api/platform/manual-subscription-allocation-candidates',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const input=manualAllocationInput.parse(request.body);
    return reply.headers(noCache).code(201).send(
      await safe(()=>dealer.createAllocationCandidate(request,input)));
  });
  // COM-02: settings-only, existing Dealer admin authority. Not receipt or money posting.
  // Before migration admission, the absent functions return unavailable, never fall back to a rate.
  async function configuredCommissionAdmin<T>(request:import('fastify').FastifyRequest,
    fn:(tx:ControlTx,identity:{actorId:string;tokenHash:string})=>Promise<T>):Promise<T>{
    if(flags.adminEnabled!==true)closed();
    const actor=await requirePlatformAdmin(request);
    const evidence=dealerAuthorityForRequest(request,actor.id);
    try{return await controlTx(evidence,tx=>fn(tx,evidence));}
    catch(error){
      const code=(error as {code?:string})?.code;
      if(code==='42883'||code==='42P01')throw new HttpError(503,'DEALER_NOT_AVAILABLE','কমিশন সেটিংস এখনো চালু নেই');
      if(code==='42501')throw new HttpError(403,'FORBIDDEN','এই সেটিংসের অনুমতি নেই');
      if(code==='22023')throw new HttpError(400,'INVALID_COMMISSION_POLICY','কমিশন নীতিমালা বা কার্যকর তারিখ সঠিক নয়');
      if(code==='40001')throw new HttpError(409,'CONFLICT','সেটিংস পরিবর্তিত হয়েছে। পুনরায় লোড করুন');
      const message=(error as Error)?.message;
      if(typeof message==='string'&&/^(AMBIGUOUS_COMMISSION_POLICY|COMMISSION_EXCEEDS_ELIGIBLE_BASE|INVALID_COMMISSION_.*)$/.test(message))
        throw new HttpError(400,'INVALID_COMMISSION_POLICY','কমিশন নীতিমালা বা পরিমাণ সঠিক নয়');
      throw error;
    }
  }
  app.get('/api/platform/dealer-commission-settings',{preHandler:adminGate},async(request,reply)=>
    reply.headers(noCache).send(await safe(()=>configuredCommissionAdmin(request,(tx,identity)=>readConfiguredCommissionSettings(tx,identity,Date.now())))));
  app.post('/api/platform/dealer-commission-settings',{preHandler:adminGate},async(request,reply)=>{
    const input=configuredCommissionPublishInput.parse(request.body);
    return reply.headers(noCache).send(await safe(()=>configuredCommissionAdmin(request,(tx,identity)=>publishConfiguredCommissionSettings(tx,identity,input))));
  });
  app.post('/api/platform/dealer-commission-settings/preview',{preHandler:adminGate},async(request,reply)=>{
    const input=configuredCommissionPreviewInput.parse(request.body);
    return reply.headers(noCache).send(await safe(()=>configuredCommissionAdmin(request,(tx,identity)=>previewStoredCommissionSettings(tx,identity,input))));
  });
  // CP66: Finance-only gross 50% eligibility PREVIEW. Never a payable.
  app.get('/api/platform/dealer-commission-eligibility-previews',{preHandler:adminGate},async(request,reply)=>{
    if(flags.commissionEligibilityPreviewEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(
      await safe(()=>dealer.commissionEligibilityPreviews(request,cursor,limit)));
  });
  app.post('/api/platform/dealer-commission-eligibility-previews',{preHandler:adminGate},async(request,reply)=>{
    if(flags.commissionEligibilityPreviewEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const input=commissionPreviewInput.parse(request.body);
    return reply.headers(noCache).code(201).send(
      await safe(()=>dealer.createCommissionEligibilityPreview(request,input)));
  });
  // CP79: bounded Finance-only blockers. No payable, processor settlement, or money writer.
  app.get('/api/platform/dealer-commission-release-audit',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.commissionReleaseAuditEnabled!==true)closed();
      const {cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(
        await safe(()=>dealer.commissionReleaseAudit(request,cursor,limit)));
    });
  // CP73: Finance-only read of owner-reviewed INTERNAL net SaaS sources.
  // No PSP verification, earned commission or payout. Never reads merchant POS.
  app.get('/api/platform/dealer-net-commission-readiness',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.netCommissionReadinessEnabled!==true||
        flags.commissionEligibilityPreviewEnabled!==true||
        flags.ownerApprovedEntitlementEnabled!==true||
        flags.manualSaasRefundEnabled!==true||
        flags.ownerCertifiedReceiptEnabled!==true||
        flags.manualClearingCandidateEnabled!==true||
        flags.manualAllocationEnabled!==true||
        flags.manualFinanceEnabled!==true||
        flags.manualEvidenceEnabled!==true)closed();
      const {cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(
        await safe(()=>dealer.netCommissionReadiness(request,cursor,limit)));
    });
  // CP67: registered receiving accounts and independent clearing CANDIDATES.
  // No verified SaaS collection receipt or commission posting routes.
  app.get('/api/platform/manual-saas-receiving-accounts',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    return reply.headers(noCache).send(await safe(()=>dealer.approvedReceivingAccounts(request)));
  });
  app.get('/api/platform/manual-saas-clearing-candidates',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.clearingCandidates(request,cursor,limit)));
  });
  app.post('/api/platform/manual-saas-clearing-candidates',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const input=manualClearingInput.parse(request.body);
    return reply.headers(noCache).code(201).send(
      await safe(()=>dealer.createClearingCandidate(request,input)));
  });
  // CP68: separate DB-owner-certified external statement is mandatory before
  // posting an internal manual SaaS collection receipt. Never POS sale/commission.
  app.get('/api/platform/saas-provider-certificates',{preHandler:adminGate},async(request,reply)=>{
    if(flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.ownerCertifiedSources(request,cursor,limit)));
  });
  app.get('/api/platform/saas-manual-collection-receipts',{preHandler:adminGate},async(request,reply)=>{
    if(flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(await safe(()=>dealer.postedManualReceipts(request,cursor,limit)));
  });
  app.post('/api/platform/saas-manual-collection-receipts',{preHandler:adminGate},async(request,reply)=>{
    if(flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const input=manualSaasReceiptInput.parse(request.body);
    return reply.headers(noCache).code(201).send(await safe(()=>dealer.postManualReceipt(request,input)));
  });
  // CP69: owner-reviewed refund/chargeback certificate is mandatory.
  // These are SaaS collection compensations, not merchant POS refund routes.
  app.get('/api/platform/saas-refund-certificates',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualSaasRefundEnabled!==true||
      flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(
      await safe(()=>dealer.certifiedSaasRefundSources(request,cursor,limit)));
  });
  app.get('/api/platform/saas-manual-refunds',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualSaasRefundEnabled!==true||
      flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(
      await safe(()=>dealer.postedSaasRefunds(request,cursor,limit)));
  });
  app.get('/api/platform/saas-net-reconciliation',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualSaasRefundEnabled!==true||
      flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(
      await safe(()=>dealer.reconciledSaasReceipts(request,cursor,limit)));
  });
  app.post('/api/platform/saas-manual-refunds',{preHandler:adminGate},async(request,reply)=>{
    if(flags.manualSaasRefundEnabled!==true||
      flags.ownerCertifiedReceiptEnabled!==true||flags.manualClearingCandidateEnabled!==true||
      flags.manualAllocationEnabled!==true||flags.manualFinanceEnabled!==true||
      flags.manualEvidenceEnabled!==true)closed();
    const input=manualSaasRefundInput.parse(request.body);
    return reply.headers(noCache).code(201).send(
      await safe(()=>dealer.postCertifiedSaasRefund(request,input)));
  });
  // CP70: owner-approved price and full unrefunded certified SaaS collection.
  // This is explicit entitlement activation, not Dealer commission/payment API.
  app.get('/api/platform/saas-entitlement-charge-certificates',{preHandler:adminGate},async(request,reply)=>{
    if(flags.ownerApprovedEntitlementEnabled!==true||
      flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
      flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
      flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(
      await safe(()=>dealer.ownerApprovedEntitlementCharges(request,cursor,limit)));
  });
  app.get('/api/platform/saas-entitlements',{preHandler:adminGate},async(request,reply)=>{
    if(flags.ownerApprovedEntitlementEnabled!==true||
      flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
      flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
      flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
    const {cursor,limit}=listQuery.parse(request.query);
    return reply.headers(noCache).send(
      await safe(()=>dealer.postedSaasEntitlements(request,cursor,limit)));
  });
  app.post('/api/platform/saas-entitlements',{preHandler:adminGate},async(request,reply)=>{
    if(flags.ownerApprovedEntitlementEnabled!==true||
      flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
      flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
      flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
    const input=saasEntitlementInput.parse(request.body);
    return reply.headers(noCache).code(201).send(
      await safe(()=>dealer.activateOwnerApprovedEntitlement(request,input)));
  });
  // CP74: unresolved SaaS refund case INTAKE (no policy disposition).
  // No merchant suspension, reversal, dealer earning or payout routes.
  app.get('/api/platform/saas-refund-review-case-sources',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.refundReviewCaseIntakeEnabled!==true||
         flags.ownerApprovedEntitlementEnabled!==true||
         flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
      const {cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(
        await safe(()=>dealer.saasRefundReviewCaseSources(request,cursor,limit)));
    });
  app.post('/api/platform/saas-refund-review-cases',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.refundReviewCaseIntakeEnabled!==true||
         flags.ownerApprovedEntitlementEnabled!==true||
         flags.manualSaasRefundEnabled!==true||flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
      const input=saasRefundReviewCaseInput.parse(request.body);
      return reply.headers(noCache).code(201).send(
        await safe(()=>dealer.openSaasRefundReviewCase(request,input)));
    });
  // CP75 requests externally authenticated settlement evidence only.
  // Never sets "verified", dealer earned commission or payout.
  app.get('/api/platform/saas-settlement-proof-request-sources',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
      const {cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(
        await safe(()=>dealer.settlementProofRequestSources(request,cursor,limit)));
    });
  app.post('/api/platform/saas-settlement-proof-requests',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||flags.manualEvidenceEnabled!==true)closed();
      const input=saasSettlementProofRequestInput.parse(request.body);
      return reply.headers(noCache).code(201).send(
        await safe(()=>dealer.requestSettlementExternalProof(request,input)));
    });
  // CP76: private custody evidence metadata, NEVER provider-authenticated
  // settlement, Dealer earnings, Shop subscription changes or payouts.
  app.get('/api/platform/saas-settlement-evidence-review',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)closed();
      const {cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(
        await safe(()=>dealer.settlementEvidenceQueue(request,cursor,limit)));
    });
  app.post('/api/platform/saas-settlement-evidence-submissions',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)closed();
      const input=saasSettlementEvidenceInput.parse(request.body);
      return reply.headers(noCache).code(201).send(
        await safe(()=>dealer.submitSettlementEvidence(request,input)));
    });
  // CP77 independent evidence triage (HOLD, REJECT, REVOKE only).
  // Strictly no ACCEPT/VERIFY or earning/payout status route.
  app.get('/api/platform/saas-evidence-independent-review',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.evidenceIndependentReviewEnabled!==true||
         flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)closed();
      const {cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(
        await safe(()=>dealer.evidenceIndependentReviewQueue(request,cursor,limit)));
    });
  app.post('/api/platform/saas-evidence-independent-reviews',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.evidenceIndependentReviewEnabled!==true||
         flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)closed();
      const input=saasEvidenceIndependentReviewInput.parse(request.body);
      return reply.headers(noCache).code(201).send(
        await safe(()=>dealer.reviewSettlementEvidence(request,input)));
    });
  // CP78 risk-only GET. There is intentionally NO provider VERIFIED or
  // settlement, earned commission, payable, or payout POST endpoint.
  app.get('/api/platform/saas-provider-auth-risk-readiness',{preHandler:adminGate},
    async(request,reply)=>{
      if(flags.providerAuthRiskReadinessEnabled!==true||
         flags.evidenceIndependentReviewEnabled!==true||
         flags.settlementEvidenceIntakeEnabled!==true||
         flags.settlementProofRequestEnabled!==true||
         flags.ownerCertifiedReceiptEnabled!==true||
         flags.manualClearingCandidateEnabled!==true||
         flags.manualAllocationEnabled!==true||
         flags.manualFinanceEnabled!==true||
         flags.manualEvidenceEnabled!==true)closed();
      const {cursor,limit}=listQuery.parse(request.query);
      return reply.headers(noCache).send(
        await safe(()=>dealer.providerAuthenticationRiskReadiness(request,cursor,limit)));
    });
  // Payout approval route is intentionally not registered.
}
