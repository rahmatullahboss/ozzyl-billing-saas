/**
 * A05 synthetic-only QA page. Served ONLY from isolated Vite root:
 * npx vite tests/dealer-a05-fixture --host 127.0.0.1 --port 5187
 * No production sessions, remote API or actual merchant/dealer records.
 * This fixture is NOT imported by web/main.tsx or any production route.
 */
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {DealerAdminDashboard} from '../../web/platform-dealers/DealerAdminDashboard.js';
import {PlatformOnlyApp} from '../../web/PlatformOnlyApp.js';
import {dealerRouteKind} from '../../web/dealer-route-contract.js';
import {DealerPublicEntry} from '../../web/DealerPublicEntry.js';
import {DealerLogin} from '../../web/dealer-portal/DealerDashboard.js';
import {DealerPortalEntry} from '../../web/dealer-portal/DealerPortalEntry.js';
import '../../web/platform.css';

const dealerId='11111111-1111-4111-8111-111111111111';
const applicationId='22222222-2222-4222-8222-222222222222';
const userId='33333333-3333-4333-8333-333333333333';
const territoryId='88888888-8888-4888-8888-888888888888';
const grantId='99999999-9999-4999-8999-999999999999';
const claimId='77777777-7777-4777-8777-777777777777';
const reviewId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
let claimRow:Record<string,unknown>|null=null;
let reviewRow:Record<string,unknown>|null=null;
let financeRow:Record<string,unknown>|null=null;
let allocationRow:Record<string,unknown>|null=null;
let commissionPreviewRow:Record<string,unknown>|null=null;
let clearingRow:Record<string,unknown>|null=null;
let providerCertificateRow:Record<string,unknown>|null=null;
let manualReceiptRow:Record<string,unknown>|null=null;
let refundCertificateRow:Record<string,unknown>|null=null;
let postedRefundRow:Record<string,unknown>|null=null;
let entitlementPriceRow:Record<string,unknown>|null=null;
let entitlementActivationRow:Record<string,unknown>|null=null;
let entitlementRefunded=false;
let refundReviewCaseRow:Record<string,unknown>|null=null;
let settlementProofRow:Record<string,unknown>|null=null;
let evidenceSubmissions:Array<Record<string,unknown>>=[];
let independentReviewActions:Array<Record<string,unknown>>=[];
let entitlementPagination=false;
const secondEntitlementPrice={
  id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef',
  receipt_id:'ffffffff-ffff-4fff-8fff-ffffffffffff',
  shop_id:'99999999-9999-4999-8999-999999999999',
  price_minor:'23456',subscription_from:'2026-12-01',
  subscription_to:'2027-01-01',approved_at:'2026-11-09T14:19:00Z'
};
let grantCreated=false;
let principal:'A'|'B'|'C'='A';
let nextPost503=false;
let nextGet403=false;
let delayContracts=false;
let dealerStatus:'PENDING'|'ACTIVE'|'SUSPENDED'='PENDING';
const requests:string[]=[];
const requestBodies:Array<Record<string,unknown>>=[];
const feeByPrincipal={A:'10001',B:'20002',C:'30003'};
const legalByPrincipal={A:'SYNTHETIC-DEALER-A',B:'SYNTHETIC-DEALER-B',C:'SYNTHETIC-DEALER-C'};
declare global {interface Window {__a05Requests:string[];__a05Bodies:Array<Record<string,unknown>>}}

window.__a05Requests=requests;
window.__a05Bodies=requestBodies;
const json=(status:number,value:unknown)=>new Response(JSON.stringify(value),
  {status,headers:{'content-type':'application/json'}});
window.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
  const route=new URL(String(input),location.origin);
  if(route.pathname==='/api/dealer/me'){
    requests.push(route.pathname);
    return json(503,{code:'DEALER_NOT_AVAILABLE',message:'SYNTHETIC QA: portal remains OFF'});
  }
  if(!route.pathname.startsWith('/api/platform/'))throw Error('Fixture refuses external fetch');
  if(route.pathname==='/api/platform/dealer-capabilities'){
    requests.push(route.pathname);
    return json(200,{adminReady:false,writesReady:false,privateContractsReady:false});
  }
  const isPost=init?.method==='POST';
  if(!isPost&&nextGet403){nextGet403=false;return json(403,{code:'FORBIDDEN',message:'rejected'});}
  if(isPost){
    const body=JSON.parse(String(init?.body??'{}')) as Record<string,unknown> & {
      requestKey:string;reason:string;userId?:string;territoryId?:string;version?:number
    };
    requests.push(body.requestKey);
    requestBodies.push(body);
    if(nextPost503){nextPost503=false;return json(503,{code:'RETRY_LATER',message:'unknown'});}
    if(route.pathname==='/api/platform/saas-evidence-independent-reviews'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      const evidence=evidenceSubmissions.find(x=>x.id===body.submissionId);
      if(!evidence)return json(409,{code:'EVIDENCE_NOT_FOUND'});
      const existing=independentReviewActions.filter(x=>x.submission_id===body.submissionId);
      if(existing.some(x=>x.action==='REJECT_EVIDENCE'||x.action==='REVOKE_EVIDENCE')||
         existing.some(x=>x.action==='HOLD_FOR_PROVIDER_AUTHENTICATION')&&
          body.action==='HOLD_FOR_PROVIDER_AUTHENTICATION')
        return json(409,{code:'EVIDENCE_REVIEW_ALREADY_CLOSED'});
      if(!['HOLD_FOR_PROVIDER_AUTHENTICATION','REJECT_EVIDENCE','REVOKE_EVIDENCE'].includes(
        String(body.action)))return json(422,{code:'INVALID_ACTION'});
      const item={
        id:'77777777-7777-4777-8777-'+
          (independentReviewActions.length+1).toString(16).padStart(12,'0'),
        submission_id:body.submissionId,action:body.action,
        reviewed_at:'2026-11-09T13:00:00Z'
      };
      independentReviewActions.push(item);
      return json(201,{
        reviewId:item.id,submissionId:body.submissionId,
        proofRequestId:evidence.proof_request_id,receiptId:evidence.receipt_id,
        shopId:evidence.shop_id,status:body.action,
        evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED',
        providerApiVerified:false,independentProofAccepted:false,
        dealerCommissionPosted:false,payoutAuthorized:false,
        merchantAccessChanged:false
      });
    }
    if(route.pathname==='/api/platform/saas-settlement-evidence-submissions'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(!settlementProofRow||!entitlementPriceRow||
        body.proofRequestId!==settlementProofRow.id)
        return json(409,{code:'PROOF_REQUEST_REQUIRED'});
      if(evidenceSubmissions.some(x=>x.evidence_sha256===body.evidenceSha256))
        return json(409,{code:'EVIDENCE_ALREADY_SUBMITTED'});
      const item={
        id:'eeeeeeee-eeee-4eee-8eee-'+(evidenceSubmissions.length+1).toString(16).padStart(12,'e'),
        proof_request_id:body.proofRequestId,receipt_id:entitlementPriceRow.receipt_id,
        shop_id:entitlementPriceRow.shop_id,evidence_sha256:body.evidenceSha256,
        all_metadata_matches:body.observedAmountMinor===entitlementPriceRow.price_minor&&
          body.observedPaymentChannel==='BANK_TRANSFER'&&
          body.observedExternalReference==='CP75_QA_PAY_01'&&
          body.observedSettledAt==='2026-11-09T12:00:00.000Z'
      };
      evidenceSubmissions.push(item);
      return json(201,{
        submissionId:item.id,proofRequestId:body.proofRequestId,
        receiptId:entitlementPriceRow.receipt_id,shopId:entitlementPriceRow.shop_id,
        status:'EVIDENCE_SUBMITTED_UNVERIFIED',
        amountMatches:body.observedAmountMinor===entitlementPriceRow.price_minor,
        channelMatches:body.observedPaymentChannel==='BANK_TRANSFER',
        referenceMatches:body.observedExternalReference==='CP75_QA_PAY_01',
        settledAtMatches:body.observedSettledAt==='2026-11-09T12:00:00.000Z',
        evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED',
        providerApiVerified:false,independentProofAccepted:false,
        dealerCommissionPosted:false,payoutAuthorized:false
      });
    }
    if(route.pathname==='/api/platform/saas-settlement-proof-requests'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(settlementProofRow)return json(409,{code:'PROOF_REQUEST_EXISTS'});
      if(!entitlementPriceRow||body.receiptId!==entitlementPriceRow.receipt_id)
        return json(409,{code:'NO_POSTED_SOURCE'});
      settlementProofRow={
        id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeba',
        receipt_id:body.receiptId,
        shop_id:entitlementPriceRow.shop_id,
        original_received_minor:entitlementPriceRow.price_minor,
        request_status:'AWAITING_EXTERNAL_PROOF'
      };
      return json(201,{
        requestId:settlementProofRow.id,receiptId:body.receiptId,
        shopId:entitlementPriceRow.shop_id,
        receivedMinor:entitlementPriceRow.price_minor,
        status:'AWAITING_EXTERNAL_PROOF',
        providerApiVerified:false,independentProofAccepted:false,
        dealerCommissionPosted:false,payoutAuthorized:false
      });
    }
    if(route.pathname==='/api/platform/saas-refund-review-cases'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(refundReviewCaseRow)return json(409,{code:'CASE_ALREADY_OPEN'});
      if(!entitlementRefunded||!entitlementActivationRow||!entitlementPriceRow||
        body.refundId!=='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbfe')
        return json(409,{code:'NO_POSTED_REFUND'});
      refundReviewCaseRow={
        id:'dddddddd-dddd-4ddd-8ddd-dddddddddaaa',
        refund_id:body.refundId,activation_id:entitlementActivationRow.id,
        receipt_id:entitlementPriceRow.receipt_id,shop_id:entitlementPriceRow.shop_id,
        source_refund_minor:'8000',case_status:'AWAITING_POLICY'
      };
      return json(201,{
        caseId:refundReviewCaseRow.id,refundId:body.refundId,
        receiptId:entitlementPriceRow.receipt_id,
        activationId:entitlementActivationRow.id,
        shopId:entitlementPriceRow.shop_id,refundMinor:'8000',
        status:'AWAITING_POLICY',decisionAvailable:false,
        providerApiVerified:false,refundDecisionApproved:false,
        merchantAccessChanged:false,dealerCommissionPosted:false,
        payoutAuthorized:false
      });
    }
    if(route.pathname==='/api/platform/saas-entitlements'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(entitlementActivationRow)return json(409,{code:'ENTITLEMENT_ALREADY_ACTIVATED'});
      if(!entitlementPriceRow||body.receiptId!==entitlementPriceRow.receipt_id||
        body.priceCertificateId!==entitlementPriceRow.id)
        return json(409,{code:'APPROVED_PRICE_REQUIRED'});
      entitlementActivationRow={
        id:'cccccccc-cccc-4ccc-8ccc-ccccccccccce',
        receipt_id:entitlementPriceRow.receipt_id,
        price_certificate_id:entitlementPriceRow.id,
        shop_id:entitlementPriceRow.shop_id,
        paid_price_minor:entitlementPriceRow.price_minor,
        subscription_from:entitlementPriceRow.subscription_from,
        subscription_to:entitlementPriceRow.subscription_to,
        old_until:'2026-11-19T12:00:00Z',
        new_until:'2026-11-30T18:00:00Z',
        refunded_minor:'0',
        review_status:'UNREFUNDED',
        created_at:'2026-11-09T14:20:00Z'
      };
      return json(201,{
        activationId:entitlementActivationRow.id,receiptId:entitlementPriceRow.receipt_id,
        priceCertificateId:entitlementPriceRow.id,shopId:entitlementPriceRow.shop_id,
        paidPriceMinor:entitlementPriceRow.price_minor,
        oldUntil:entitlementActivationRow.old_until,
        newUntil:entitlementActivationRow.new_until,
        subscriptionFrom:entitlementPriceRow.subscription_from,
        subscriptionTo:entitlementPriceRow.subscription_to,
        status:'OWNER_APPROVED_SAAS_ENTITLEMENT',
        subscriptionExtended:true,externalProviderApiVerified:false,
        dealerCommissionPosted:false,payoutAuthorized:false
      });
    }
    if(route.pathname==='/api/platform/saas-manual-refunds'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(postedRefundRow)return json(409,{code:'REFUND_ALREADY_POSTED'});
      if(!refundCertificateRow||body.certificateId!==refundCertificateRow.id||
        body.receiptId!==refundCertificateRow.receipt_id)
        return json(409,{code:'OWNER_REFUND_SOURCE_REQUIRED'});
      postedRefundRow={
        id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbe',
        certificate_id:refundCertificateRow.id,
        receipt_id:refundCertificateRow.receipt_id,
        shop_id:refundCertificateRow.shop_id,
        payment_channel:refundCertificateRow.payment_channel,
        refund_reference:refundCertificateRow.refund_reference,
        refund_kind:refundCertificateRow.refund_kind,
        refund_minor:refundCertificateRow.refund_minor,
        verified_refunded_at:refundCertificateRow.verified_refunded_at,
        created_at:'2026-11-09T14:11:00Z'
      };
      return json(201,{
        refundId:postedRefundRow.id,certificateId:refundCertificateRow.id,
        receiptId:refundCertificateRow.receipt_id,shopId:refundCertificateRow.shop_id,
        refundKind:refundCertificateRow.refund_kind,
        refundMinor:refundCertificateRow.refund_minor,
        originalReceivedMinor:'12345',totalRefundedMinor:'8000',
        netCollectedMinor:'4345',status:'INTERNAL_MANUAL_SAAS_REFUND',
        collectionAdjusted:true,externalProviderApiVerified:false,
        subscriptionChanged:false,commissionPosted:false,payoutAuthorized:false
      });
    }
    if(route.pathname==='/api/platform/saas-manual-collection-receipts'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(manualReceiptRow)return json(409,{code:'RECEIPT_ALREADY_POSTED'});
      if(!providerCertificateRow||
        body.certificateId!==providerCertificateRow.id||
        body.clearingCandidateId!==providerCertificateRow.clearing_candidate_id)
        return json(409,{code:'OWNER_SOURCE_REQUIRED'});
      manualReceiptRow={
        id:'99999999-9999-4999-8999-999999999998',
        certificate_id:providerCertificateRow.id,
        clearing_candidate_id:providerCertificateRow.clearing_candidate_id,
        shop_id:providerCertificateRow.shop_id,
        payment_channel:providerCertificateRow.payment_channel,
        external_reference:providerCertificateRow.external_reference,
        received_minor:providerCertificateRow.received_minor,
        verified_settled_at:providerCertificateRow.verified_settled_at,
        subscription_from:'2026-11-01',subscription_to:'2026-12-01',
        created_at:'2026-11-09T13:10:00Z'
      };
      return json(201,{
        receiptId:manualReceiptRow.id,certificateId:providerCertificateRow.id,
        clearingCandidateId:providerCertificateRow.clearing_candidate_id,
        shopId:providerCertificateRow.shop_id,receivedMinor:providerCertificateRow.received_minor,
        status:'INTERNAL_MANUAL_SAAS_RECEIPT',
        collectionPosted:true,externalProviderApiVerified:false,
        subscriptionExtended:false,commissionPosted:false,payoutAuthorized:false
      });
    }
    if(route.pathname==='/api/platform/manual-saas-clearing-candidates'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(clearingRow)return json(409,{code:'CLEARING_DUPLICATE'});
      if(!allocationRow||body.allocationCandidateId!==allocationRow.id||
        body.receivingAccountId!=='66666666-6666-4666-8666-666666666666'||
        !/^[a-f0-9]{64}$/.test(String(body.statementSha256)))
        return json(409,{code:'CLEARING_SOURCE_UNAVAILABLE'});
      clearingRow={
        id:'77777777-7777-4777-8777-777777777777',
        allocation_candidate_id:allocationRow.id,shop_id:allocationRow.shop_id,
        receiving_account_id:body.receivingAccountId,
        payment_channel:allocationRow.payment_channel,
        external_reference:allocationRow.external_reference,
        gross_minor:allocationRow.amount_minor,
        observed_settled_at:body.observedSettledAt,
        created_at:'2026-11-09T13:01:00Z'
      };
      return json(201,{candidateId:clearingRow.id,
        allocationCandidateId:allocationRow.id,shopId:allocationRow.shop_id,
        grossMinor:allocationRow.amount_minor,status:'MANUAL_CLEARING_CANDIDATE',
        collectionPosted:false,externalProviderVerified:false,
        earningPosted:false,payoutAuthorized:false});
    }
    if(route.pathname==='/api/platform/dealer-commission-eligibility-previews'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(commissionPreviewRow)return json(409,{code:'PREVIEW_EXISTS'});
      if(!allocationRow||body.allocationCandidateId!==allocationRow.id)
        return json(409,{code:'NO_ELIGIBLE_ATTRIBUTION'});
      commissionPreviewRow={
        id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        allocation_candidate_id:allocationRow.id,shop_id:allocationRow.shop_id,
        dealer_id:dealerId,contract_id:'44444444-4444-4444-8444-444444444444',
        candidate_gross_minor:allocationRow.amount_minor,
        gross_half_floor_minor:'6172',fractional_paisa_bps:5000,
         commission_rate_bps:5000,commission_floor_minor:'6172',commission_fractional_bps:5000,
        created_at:'2026-11-09T12:00:00Z'
      };
      return json(201,{
        previewId:commissionPreviewRow.id,allocationCandidateId:allocationRow.id,
        shopId:allocationRow.shop_id,dealerId, candidateGrossMinor:allocationRow.amount_minor,
        grossHalfFloorMinor:'6172',fractionalPaisaBps:5000,
         commissionRateBps:5000,commissionFloorMinor:'6172',commissionFractionalBps:5000,
        status:'ELIGIBILITY_PREVIEW',collectionVerified:false,earningPosted:false,
        payoutAuthorized:false
      });
    }
    if(route.pathname==='/api/platform/manual-subscription-allocation-candidates'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(allocationRow)return json(409,{code:'DUPLICATE_ALLOCATION'});
      if(!financeRow||!claimRow||!reviewRow||
        body.financeAttestationId!==financeRow.id)return json(409,{code:'ATTESTATION_NOT_READY'});
      allocationRow={
        id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        finance_attestation_id:financeRow.id,shop_id:claimRow.shop_id,
        payment_channel:claimRow.payment_channel,
        external_reference:claimRow.external_reference,
        amount_minor:claimRow.amount_minor,
        subscription_from:claimRow.subscription_from,
        subscription_to:claimRow.subscription_to,
        created_at:'2026-11-09T10:01:00Z'
      };
      return json(201,{
        allocationId:allocationRow.id,financeAttestationId:financeRow.id,
        shopId:claimRow.shop_id,amountMinor:claimRow.amount_minor,
        status:'ALLOCATION_CANDIDATE',collectionVerified:false,
        commissionPosted:false,subscriptionExtended:false
      });
    }
    if(route.pathname==='/api/platform/manual-subscription-claims/'+claimId+'/finance-attest'){
      if(principal!=='C')return json(403,{code:'FINANCE_PERMISSION_REQUIRED'});
      if(financeRow)return json(409,{code:'CONFLICT'});
      if(!claimRow||claimRow.status!=='EVIDENCE_CHECKED'||!reviewRow||
        body.settlementReference!==claimRow.external_reference||
        body.grossReceivedMinor!==claimRow.amount_minor||
        body.statementSha256!==reviewRow.reviewed_statement_sha256)
        return json(409,{code:'FINANCE_MISMATCH'});
      financeRow={
        id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',claim_id:claimId,
        shop_id:claimRow.shop_id,settlement_reference:body.settlementReference,
        gross_received_minor:body.grossReceivedMinor,
        statement_checked_at:body.statementCheckedAt,created_at:'2026-11-09T08:03:00Z'
      };
      return json(201,{claimId,attestationId:financeRow.id,
        status:'MANUAL_STATEMENT_ATTESTED',collectionVerified:false,commissionPosted:false});
    }
    if(route.pathname==='/api/platform/manual-subscription-claims'){
      if(claimRow)return json(409,{code:'CONFLICT'});
      claimRow={
        id:claimId,shop_id:String(body.shopId),payment_channel:String(body.paymentChannel),
        external_reference:String(body.externalReference),amount_minor:String(body.amountMinor),
        paid_at:String(body.paidAt),subscription_from:String(body.subscriptionFrom),
        subscription_to:String(body.subscriptionTo),statement_sha256:String(body.statementSha256),
        created_by:userId,created_at:'2026-11-09T07:00:00Z',status:'PENDING',
        reviewer_id:null,reviewed_at:null
      };
      return json(201,{claimId,status:'PENDING',collectionVerified:false,commissionPosted:false});
    }
    if(route.pathname==='/api/platform/manual-subscription-claims/'+claimId+'/review'){
      if(principal!=='B')return json(403,{code:'SEPARATION_REQUIRED'});
      if(reviewRow)return json(409,{code:'CONFLICT'});
      if(!claimRow||String(body.confirmedExternalReference)!==claimRow.external_reference||
         String(body.confirmedAmountMinor)!==claimRow.amount_minor)return json(409,{code:'EVIDENCE_MISMATCH'});
      reviewRow={decision:body.decision,reviewed_statement_sha256:body.reviewedStatementSha256,
        reviewer_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        reviewed_at:'2026-11-09T07:05:00Z'};
      claimRow={...claimRow,status:body.decision,
        reviewer_id:reviewRow.reviewer_id,reviewed_at:reviewRow.reviewed_at};
      return json(201,{claimId,reviewId,status:body.decision,
        collectionVerified:false,commissionPosted:false});
    }
    if(route.pathname==='/api/platform/dealers')return json(201,{dealerId,status:'PENDING'});
    if(route.pathname==='/api/platform/dealers/'+dealerId+'/contracts')
      return json(201,{contractId:'44444444-4444-4444-8444-444444444444',
        dealerId,version:body.version,status:'DRAFT'});
    if(route.pathname==='/api/platform/dealers/'+dealerId+'/territory-grants'){
      grantCreated=true;return json(201,{grantId,dealerId,territoryId:body.territoryId});
    }
    if(route.pathname.endsWith('/approve')){dealerStatus='ACTIVE';return json(200,{dealerId,status:'ACTIVE',userId});}
    if(route.pathname.endsWith('/suspend')){dealerStatus='SUSPENDED';return json(200,{dealerId,status:'SUSPENDED'});}
    if(route.pathname.endsWith('/decision'))return json(200,{
      applicationId,status:'APPROVED'
    });
    return json(404,{code:'NOT_FOUND',message:'not implemented'});
  }
  if(route.pathname==='/api/platform/manual-finance-capability')return json(200,{
    eligible:principal==='C',attestationOnly:true,
    collectionVerified:false,commissionPosted:false
  });
  if(route.pathname==='/api/platform/manual-finance-queue')return json(200,{
    items:(principal==='C'&&claimRow?.status==='EVIDENCE_CHECKED'&&!financeRow&&reviewRow)?[{
      id:claimId,shop_id:claimRow.shop_id,payment_channel:claimRow.payment_channel,
      external_reference:claimRow.external_reference,amount_minor:claimRow.amount_minor,
      reviewed_statement_sha256:reviewRow.reviewed_statement_sha256,
      evidence_reviewed_at:reviewRow.reviewed_at
    }]:[],hasNext:false,nextCursor:null,
    collectionVerified:false,commissionPosted:false
  });
  if(route.pathname==='/api/platform/dealer-commission-eligibility-previews')return json(200,{
    items:principal==='C'&&commissionPreviewRow?[commissionPreviewRow]:[],
    hasNext:false,nextCursor:null,
    collectionVerified:false,earningPosted:false,payoutAuthorized:false
  });
  if(route.pathname==='/api/platform/dealer-net-commission-readiness'){
    const visible=principal==='C'&&entitlementPriceRow!==null;
    const row=visible?{
      receiptId:String(entitlementPriceRow!.receipt_id),
      allocationCandidateId:'77777777-7777-4777-8777-777777777777',
      activationId:entitlementActivationRow?String(entitlementActivationRow.id):null,
      shopId:String(entitlementPriceRow!.shop_id),
      previewId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      dealerId:'55555555-5555-4555-8555-555555555555',
      grossMinor:'12345',refundedMinor:entitlementRefunded?'8000':'0',
      netMinor:entitlementRefunded?'4345':'12345',
      provisionalHalfFloorMinor:entitlementRefunded?'2172':'6172',
      fractionalPaisaBps:5000,
      commissionRateBps:5000,
      provisionalCommissionFloorMinor:entitlementRefunded?'2172':'6172',
      commissionFractionalBps:5000,
      settledAt:'2026-11-09T12:00:00.000Z',
      attributionAtSettlementMatches:true,
      refundReviewRequired:entitlementRefunded,
      sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY',
      externalProviderApiVerified:false,earningPosted:false,payoutAuthorized:false
    }:null;
    return json(200,{
      items:row?[row]:[],hasNext:false,nextCursor:null,
      sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY',
      externalProviderApiVerified:false,earningPosted:false,payoutAuthorized:false,
      roundingPolicyApproved:false,refundDecisionApproved:false
    });
  }
  if(route.pathname==='/api/platform/saas-provider-auth-risk-readiness'){
    const adapter=(channel:'BANK_TRANSFER'|'BKASH_MERCHANT')=>({
      channel,adapterStatus:'NOT_CONFIGURED',
      externalAuthStatus:'EXTERNAL_AUTH_NOT_PERFORMED',
      officialProviderCredentialBound:false,
      cryptographicProviderResponseValidated:false,
      independentProofAccepted:false,dealerEarningPosted:false,payoutAuthorized:false
    });
    const rows=principal==='C'?evidenceSubmissions.map(evidence=>{
      const last=independentReviewActions.filter(x=>x.submission_id===evidence.id).at(-1);
      const reviewed=last?String(last.action):'PENDING_REVIEW';
      const matches=evidence.all_metadata_matches===true;
      const reused=evidenceSubmissions.some(other=>
        other.proof_request_id!==evidence.proof_request_id&&
        other.evidence_sha256===evidence.evidence_sha256);
      const risk=reviewed==='REVOKE_EVIDENCE'?'REVOKED_EVIDENCE':
        reviewed==='REJECT_EVIDENCE'?'REJECTED_EVIDENCE':
        reused?'FINGERPRINT_REUSED_ACROSS_REQUESTS':
        !matches?'CLAIM_METADATA_MISMATCH':
        reviewed==='PENDING_REVIEW'?'PENDING_INDEPENDENT_REVIEW':
        'HELD_AWAITING_PROVIDER_AUTH';
      return {
        submission_id:evidence.id,proof_request_id:evidence.proof_request_id,
        receipt_id:evidence.receipt_id,shop_id:evidence.shop_id,
        submitted_at:'2026-11-09T12:00:00Z',
        review_status:reviewed,last_reviewed_at:last?last.reviewed_at:null,
        amount_matches:matches,channel_matches:matches,
        reference_matches:matches,settled_at_matches:matches,
        fingerprint_reused_across_requests:reused,
        awaiting_more_than_seven_days:false,risk_status:risk,
        provider_adapter_status:'NOT_CONFIGURED',
        external_auth_status:'EXTERNAL_AUTH_NOT_PERFORMED',
        provider_api_verified:false,independently_accepted:false,
        dealer_earning_posted:false,payout_authorized:false
      };
    }):[];
    return json(200,{
      items:rows,hasNext:false,nextCursor:null,
      sourceStatus:'OWNER_REVIEWED_AND_UNVERIFIED_METADATA_ONLY',
      bankAdapter:adapter('BANK_TRANSFER'),
      bkashMerchantAdapter:adapter('BKASH_MERCHANT'),
      externalProviderAuthenticated:false,independentProofAccepted:false,
      dealerCommissionPosted:false,payoutAuthorized:false
    });
  }
  if(route.pathname==='/api/platform/saas-evidence-independent-review'){
    const sources=principal==='C'?evidenceSubmissions.map(evidence=>{
      const matches=evidence.all_metadata_matches===true;
      const last=independentReviewActions.filter(x=>x.submission_id===evidence.id).at(-1);
      return {
        submission_id:evidence.id,proof_request_id:evidence.proof_request_id,
        receipt_id:evidence.receipt_id,shop_id:evidence.shop_id,
        submitted_at:'2026-11-09T12:00:00Z',
        source_status:'EVIDENCE_SUBMITTED_UNVERIFIED',
        amount_matches:matches,channel_matches:matches,
        reference_matches:matches,settled_at_matches:matches,
        review_status:last?last.action:'PENDING_REVIEW',
        last_reviewed_at:last?last.reviewed_at:null
      };
    }):[];
    return json(200,{
      items:sources,hasNext:false,nextCursor:null,
      evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED',
      providerApiVerified:false,independentProofAccepted:false,
      dealerCommissionPosted:false,payoutAuthorized:false,
      merchantAccessChanged:false
    });
  }
  if(route.pathname==='/api/platform/saas-settlement-evidence-review'){
    const visible=principal==='C'&&settlementProofRow&&entitlementPriceRow;
    const item=visible?{
      request_id:settlementProofRow!.id,
      receipt_id:entitlementPriceRow!.receipt_id,
      shop_id:entitlementPriceRow!.shop_id,
      original_received_minor:entitlementPriceRow!.price_minor,
      request_status:'AWAITING_EXTERNAL_PROOF',
      requested_at:'2026-11-09T14:18:00Z',
      submission_count:evidenceSubmissions.length,
      metadata_matches_count:evidenceSubmissions.filter(item=>
        item.all_metadata_matches===true).length
    }:null;
    return json(200,{
      items:item?[item]:[],hasNext:false,nextCursor:null,
      evidenceStatus:'METADATA_ONLY_NOT_PROVIDER_VERIFIED',
      providerApiVerified:false,independentProofAccepted:false,
      dealerCommissionPosted:false,payoutAuthorized:false
    });
  }
  if(route.pathname==='/api/platform/saas-settlement-proof-request-sources'){
    const visible=principal==='C'&&entitlementPriceRow;
    const item=visible?{
      receipt_id:entitlementPriceRow!.receipt_id,
      shop_id:entitlementPriceRow!.shop_id,
      received_minor:entitlementPriceRow!.price_minor,
      request_id:settlementProofRow?.id??null,
      request_status:settlementProofRow?'AWAITING_EXTERNAL_PROOF':null,
      created_at:'2026-11-09T14:18:00Z'
    }:null;
    return json(200,{
      items:item?[item]:[],hasNext:false,nextCursor:null,
      sourceStatus:'OWNER_REVIEWED_INTERNAL_SOURCE_ONLY',
      providerApiVerified:false,independentProofAccepted:false,
      dealerCommissionPosted:false,payoutAuthorized:false
    });
  }
  if(route.pathname==='/api/platform/saas-refund-review-case-sources'){
    const available=principal==='C'&&entitlementRefunded&&entitlementActivationRow&&entitlementPriceRow;
    const item=available?{
      refund_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbfe',
      receipt_id:entitlementPriceRow!.receipt_id,
      activation_id:entitlementActivationRow!.id,
      shop_id:entitlementPriceRow!.shop_id,refund_minor:'8000',
      case_id:refundReviewCaseRow?.id??null,
      case_status:refundReviewCaseRow?'AWAITING_POLICY':null,
      created_at:'2026-11-09T14:21:00Z'
    }:null;
    return json(200,{
      items:item?[item]:[],hasNext:false,nextCursor:null,
      sourceStatus:'OWNER_REVIEWED_REFUND_STATEMENT_ONLY',
      providerApiVerified:false,refundDecisionApproved:false,
      merchantAccessChanged:false,dealerCommissionPosted:false,payoutAuthorized:false
    });
  }
  if(route.pathname==='/api/platform/saas-entitlement-charge-certificates'){
    const cursor=route.searchParams.get('cursor');
    const visible=principal==='C'&&entitlementPriceRow;
    const page=entitlementPagination&&visible
      ?(cursor===String(entitlementPriceRow!.id)
        ?{items:[secondEntitlementPrice],hasNext:false,nextCursor:null}
        :{items:[entitlementPriceRow!],hasNext:true,
          nextCursor:String(entitlementPriceRow!.id)})
      :{items:visible?[entitlementPriceRow!]:[],hasNext:false,nextCursor:null};
    return json(200,{...page,ownerApprovedPriceOnly:true,
      externalProviderApiVerified:false});
  }
  if(route.pathname==='/api/platform/saas-entitlements'){
    const cursor=route.searchParams.get('cursor');
    const visible=principal==='C'&&entitlementActivationRow;
    const first=visible?{
      ...entitlementActivationRow!,
      refunded_minor:entitlementRefunded?'8000':'0',
      review_status:entitlementRefunded?'REFUND_REVIEW_REQUIRED':'UNREFUNDED'
    }:null;
    const second=first?{...first,
      id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaf',
      receipt_id:secondEntitlementPrice.receipt_id,
      price_certificate_id:secondEntitlementPrice.id,
      paid_price_minor:'23456',refunded_minor:'0',review_status:'UNREFUNDED',
      subscription_from:'2026-12-01',subscription_to:'2027-01-01',
      old_until:'2026-12-31T12:00:00Z',new_until:'2026-12-31T18:00:00Z'
    }:null;
    const page=entitlementPagination&&first
      ?(cursor===String(entitlementActivationRow!.id)
        ?{items:[second!],hasNext:false,nextCursor:null}
        :{items:[first],hasNext:true,nextCursor:String(entitlementActivationRow!.id)})
      :{items:first?[first]:[],hasNext:false,nextCursor:null};
    return json(200,{...page,externalProviderApiVerified:false,
      dealerCommissionPosted:false,payoutAuthorized:false,
      refundPolicyRequiresSeparateApproval:true});
  }
  if(route.pathname==='/api/platform/saas-refund-certificates')return json(200,{
    items:principal==='C'&&refundCertificateRow?[refundCertificateRow]:[],
    hasNext:false,nextCursor:null,ownerCertifiedSourceOnly:true,
    externalProviderApiVerified:false
  });
  if(route.pathname==='/api/platform/saas-manual-refunds')return json(200,{
    items:principal==='C'&&postedRefundRow?[postedRefundRow]:[],
    hasNext:false,nextCursor:null,collectionAdjusted:true,
    externalProviderApiVerified:false,subscriptionChanged:false,
    commissionPosted:false,payoutAuthorized:false
  });
  if(route.pathname==='/api/platform/saas-net-reconciliation')return json(200,{
    items:principal==='C'&&refundCertificateRow?[{
      receipt_id:refundCertificateRow.receipt_id,
      shop_id:refundCertificateRow.shop_id,
      payment_channel:refundCertificateRow.payment_channel,
      external_reference:'CP68CERT00001',
      received_minor:'12345',
      refunded_minor:postedRefundRow?'8000':'0',
      net_minor:postedRefundRow?'4345':'12345',
      refund_events:postedRefundRow?1:0,
      verified_settled_at:'2026-11-09T12:30:00Z',
      created_at:'2026-11-09T13:10:00Z'
    }]:[],
    hasNext:false,nextCursor:null,externalProviderApiVerified:false,
    subscriptionChanged:false,commissionPosted:false,payoutAuthorized:false
  });
  if(route.pathname==='/api/platform/saas-provider-certificates')return json(200,{
    items:principal==='C'&&providerCertificateRow?[providerCertificateRow]:[],
    hasNext:false,nextCursor:null,ownerCertifiedSourceOnly:true,
    externalProviderApiVerified:false
  });
  if(route.pathname==='/api/platform/saas-manual-collection-receipts')return json(200,{
    items:principal==='C'&&manualReceiptRow?[manualReceiptRow]:[],
    hasNext:false,nextCursor:null,collectionPosted:true,
    externalProviderApiVerified:false,subscriptionExtended:false,
    commissionPosted:false,payoutAuthorized:false
  });
  if(route.pathname==='/api/platform/manual-saas-receiving-accounts')return json(200,{
    items:principal==='C'?[{
      id:'66666666-6666-4666-8666-666666666666',
      payment_channel:'BKASH_MERCHANT',masked_label:'Synthetic bKash ***2026'
    }]:[],
    sourceApprovedOnly:true,collectionPosted:false
  });
  if(route.pathname==='/api/platform/manual-saas-clearing-candidates')return json(200,{
    items:principal==='C'&&clearingRow?[clearingRow]:[],
    hasNext:false,nextCursor:null,collectionPosted:false,
    externalProviderVerified:false,earningPosted:false,payoutAuthorized:false
  });
  if(route.pathname==='/api/platform/manual-subscription-allocation-candidates')return json(200,{
    items:principal==='C'&&allocationRow?[allocationRow]:[],
    hasNext:false,nextCursor:null,collectionVerified:false,
    commissionPosted:false,subscriptionExtended:false
  });
  if(route.pathname==='/api/platform/manual-finance-attestations')return json(200,{
    items:principal==='C'&&financeRow?[financeRow]:[],
    hasNext:false,nextCursor:null,collectionVerified:false,commissionPosted:false
  });
  if(route.pathname==='/api/platform/manual-subscription-claims')return json(200,{
    items:claimRow?[claimRow]:[],hasNext:false,nextCursor:null,
    collectionVerified:false,commissionPosted:false
  });
  if(route.pathname==='/api/platform/dealer-territories')return json(200,{
    territories:[{id:territoryId,code:'QA-SYNTHETIC-1',display_name:'Synthetic District'}],
    hasNext:false,nextCursor:null
  });
  if(route.pathname==='/api/platform/dealers/'+dealerId+'/territory-grants')return json(200,{
    grants:grantCreated?[{id:grantId,territory_id:territoryId,
      code:'QA-SYNTHETIC-1',display_name:'Synthetic District',
      contract_id:'44444444-4444-4444-8444-444444444444',
      effective_from:'2026-11-10T00:00:00Z',effective_to:'2026-11-30T00:00:00Z',
      exclusive:true,status:'ACTIVE'}]:[],hasNext:false,nextCursor:null
  });
  if(route.pathname==='/api/platform/dealer-analytics')return json(200,{
    active_dealers:1,attributed_shops:2,submitted_leads:3,
    activePaidShops:null,eligibleCollectionMinor:null,commissionMinor:null,collectionVerified:false
  });
  if(route.pathname==='/api/platform/dealers')return json(200,{
    dealers:[{id:dealerId,display_name:'Synthetic '+principal,status:dealerStatus,
      created_at:'2026-11-08T00:00:00Z'}],hasNext:false,nextCursor:null
  });
  if(route.pathname==='/api/platform/dealers/'+dealerId)return json(200,{
    id:dealerId,display_name:'Synthetic '+principal,legal_name:legalByPrincipal[principal],
    phone:'01710000000',email:'synthetic@example.invalid',status:dealerStatus,
    created_at:'2026-11-08T00:00:00Z'
  });
  if(route.pathname==='/api/platform/dealers/'+dealerId+'/contracts'){
    const requestedPrincipal=principal;
    if(delayContracts){delayContracts=false;await new Promise(resolve=>setTimeout(resolve,120));}
    return json(200,{contracts:[{id:'44444444-4444-4444-8444-444444444444',
      version:1,status:dealerStatus==='ACTIVE'?'SIGNED':'DRAFT',term_start:'2026-11-08T00:00:00Z',
      term_end:'2027-11-08T00:00:00Z',terms_hash:'a'.repeat(64),
      fee_quote_minor:feeByPrincipal[requestedPrincipal],commission_bps:5000,
      created_at:'2026-11-08T00:00:00Z'}],
      hasNext:false,nextCursor:null
    });
  }
  if(route.pathname==='/api/platform/dealer-applications')return json(200,{
    applications:[{id:applicationId,name:'Synthetic Applicant',phone:'01710000000',
      preferred_area:'Synthetic District',business_name:null,email:null,
      privacy_version:'dealer-inquiry-v1-2026-11-07',marketing_consent:false,status:'PENDING',
      created_at:'2026-11-08T00:00:00Z',purge_after:'2027-11-08T00:00:00Z'}],
    hasNext:false,nextCursor:null
  });
  return json(404,{code:'NOT_FOUND',message:'fixture endpoint missing'});
};

function Fixture(){
  const [scope,setScope]=useState('qa-session-a-revision01');
  const [authorized,setAuthorized]=useState(true);
  const [writes,setWrites]=useState(true);
  const [privateContracts,setPrivateContracts]=useState(true);
  return <>
    <header style={{padding:'10px 16px',background:'#183c48',color:'white'}}>
      A05 SYNTHETIC QA ONLY — no production credentials or actual dealer data
    </header>
    <nav aria-label="QA fixture controls" style={{display:'flex',gap:8,flexWrap:'wrap',padding:16}}>
      <button onClick={()=>{setAuthorized(false);}}>QA Authorization OFF</button>
      <button onClick={()=>{setAuthorized(true);setScope('qa-session-'+principal.toLowerCase()+'-revision02');}}>
        QA Authorization ON (new revision)</button>
      <button onClick={async()=>{
        const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4,5,6]);
        const digest=await crypto.subtle.digest('SHA-256',png);
        const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
        claimRow={id:claimId,shop_id:'99999999-9999-4999-8999-999999999999',
          payment_channel:'BKASH_MERCHANT',external_reference:'CP64FINANCE001',
          amount_minor:'12345',paid_at:'2026-11-09T07:00:00Z',
          subscription_from:'2026-11-01',subscription_to:'2026-12-01',
          statement_sha256:hash,created_by:userId,created_at:'2026-11-09T07:01:00Z',
          status:'EVIDENCE_CHECKED',reviewer_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          reviewed_at:'2026-11-09T07:05:00Z'};
        reviewRow={decision:'EVIDENCE_CHECKED',reviewed_statement_sha256:hash,
          reviewer_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          reviewed_at:'2026-11-09T07:05:00Z'};
        financeRow=null;
        principal='C';setScope('qa-session-finance-c-'+String(Date.now()));
      }}>QA Seed reviewed claim + Finance principal</button>
      <button onClick={()=>{
        claimRow={
          id:claimId,shop_id:'99999999-9999-4999-8999-999999999999',
          payment_channel:'BKASH_MERCHANT',external_reference:'CP65FINANCE001',
          amount_minor:'12345',paid_at:'2026-11-09T07:00:00Z',
          subscription_from:'2026-11-01',subscription_to:'2026-12-01',
          statement_sha256:'e'.repeat(64),created_by:userId,
          created_at:'2026-11-09T07:01:00Z',status:'EVIDENCE_CHECKED',
          reviewer_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          reviewed_at:'2026-11-09T07:05:00Z'
        };
        reviewRow={decision:'EVIDENCE_CHECKED',
          reviewed_statement_sha256:'f'.repeat(64),
          reviewer_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          reviewed_at:'2026-11-09T07:05:00Z'};
        financeRow={
          id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',claim_id:claimId,
          shop_id:claimRow.shop_id,settlement_reference:claimRow.external_reference,
          gross_received_minor:claimRow.amount_minor,
          statement_checked_at:'2026-11-09T08:00:00Z',
          created_at:'2026-11-09T08:03:00Z'
        };
        allocationRow=null;principal='C';
        setScope('qa-finance-allocation-'+String(Date.now()));
      }}>QA Seed Finance-attested allocation source</button>
      <button onClick={()=>{
        allocationRow={
          id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          finance_attestation_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          shop_id:'99999999-9999-4999-8999-999999999999',
          payment_channel:'BKASH_MERCHANT',external_reference:'CP66PREVIEW001',
          amount_minor:'12345',subscription_from:'2026-11-01',
          subscription_to:'2026-12-01',created_at:'2026-11-09T11:00:00Z'
        };
        commissionPreviewRow=null;principal='C';
        setScope('qa-commission-preview-'+String(Date.now()));
      }}>QA Seed commission eligibility source</button>
      <button onClick={()=>{
        allocationRow={
          id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          finance_attestation_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          shop_id:'99999999-9999-4999-8999-999999999999',
          payment_channel:'BKASH_MERCHANT',
          external_reference:'CP67CLEARING001',
          amount_minor:'12345',subscription_from:'2026-11-01',
          subscription_to:'2026-12-01',created_at:'2026-11-09T12:00:00Z'
        };
        clearingRow=null;principal='C';
        setScope('qa-clearing-source-'+String(Date.now()));
      }}>QA Seed independent clearing source</button>
      <button onClick={()=>{
        providerCertificateRow={
          id:'88888888-8888-4888-8888-888888888888',
          clearing_candidate_id:'77777777-7777-4777-8777-777777777777',
          shop_id:'99999999-9999-4999-8999-999999999999',
          payment_channel:'BKASH_MERCHANT',external_reference:'CP68CERT00001',
          received_minor:'12345',verified_settled_at:'2026-11-09T12:30:00Z',
          certified_at:'2026-11-09T13:00:00Z',
          receiving_account_label:'Synthetic bKash ***2026'
        };
        manualReceiptRow=null;principal='C';
        setScope('qa-owner-certified-receipt-'+String(Date.now()));
      }}>QA Seed independently owner-certified settlement</button>
      <button onClick={()=>{
        refundCertificateRow={
          id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaae',
          receipt_id:'99999999-9999-4999-8999-999999999998',
          shop_id:'99999999-9999-4999-8999-999999999999',
          payment_channel:'BKASH_MERCHANT',
          refund_reference:'CP69REFUND0001',refund_kind:'REFUND',
          refund_minor:'8000',original_received_minor:'12345',
          receiving_account_label:'Synthetic bKash ***2026',
          verified_refunded_at:'2026-11-09T14:00:00Z',
          certified_at:'2026-11-09T14:05:00Z'
        };
        postedRefundRow=null;principal='C';
        setScope('qa-manual-refund-'+String(Date.now()));
      }}>QA Seed owner-certified SaaS refund</button>
      <button onClick={()=>{
        entitlementPriceRow={
          id:'dddddddd-dddd-4ddd-8ddd-ddddddddddee',
          receipt_id:'99999999-9999-4999-8999-999999999998',
          shop_id:'99999999-9999-4999-8999-999999999999',
          price_minor:'12345',subscription_from:'2026-11-01',
          subscription_to:'2026-12-01',approved_at:'2026-11-09T14:18:00Z'
        };
        entitlementActivationRow=null;entitlementRefunded=false;entitlementPagination=false;
        settlementProofRow=null;evidenceSubmissions=[];independentReviewActions=[];principal='C';
        setScope('qa-owner-priced-entitlement-'+String(Date.now()));
      }}>QA Seed owner-approved SaaS price</button>
      <button onClick={()=>{
        entitlementPriceRow={
          id:'dddddddd-dddd-4ddd-8ddd-ddddddddddee',
          receipt_id:'99999999-9999-4999-8999-999999999998',
          shop_id:'99999999-9999-4999-8999-999999999999',
          price_minor:'12345',subscription_from:'2026-11-01',
          subscription_to:'2026-12-01',approved_at:'2026-11-09T14:18:00Z'
        };
        entitlementActivationRow={
          id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaae',
          receipt_id:entitlementPriceRow.receipt_id,
          price_certificate_id:entitlementPriceRow.id,
          shop_id:entitlementPriceRow.shop_id,
          paid_price_minor:'12345',subscription_from:'2026-11-01',
          subscription_to:'2026-12-01',
          old_until:'2026-11-19T12:00:00Z',
          new_until:'2026-11-30T18:00:00Z',
          created_at:'2026-11-09T15:00:00Z'
        };
        entitlementRefunded=false;entitlementPagination=true;settlementProofRow=null;principal='C';
        setScope('qa-paginated-entitlement-'+String(Date.now()));
      }}>QA Seed 2-page subscription entitlement</button>
      <button onClick={()=>{
        entitlementRefunded=true;setScope('qa-entitlement-after-refund-'+String(Date.now()));
      }}>QA Simulate refund after subscription activation</button>
      <button onClick={()=>{
        entitlementRefunded=true;
      }}>QA Post refund without session switch</button>
      <button onClick={()=>{principal='B';setScope('qa-session-b-revision'+String(Date.now()));}}>
        QA Switch principal</button>
      <button onClick={()=>setPrivateContracts(v=>!v)}>QA Toggle private grant</button>
      <button onClick={()=>setWrites(v=>!v)}>QA Toggle write grant</button>
      <button onClick={()=>{dealerStatus='ACTIVE';setScope('qa-session-active-'+String(Date.now()));}}>QA Dealer active + signed</button>
      <button onClick={()=>{nextPost503=true;}}>QA Next POST 503</button>
      <button onClick={()=>{nextGet403=true;}}>QA Next GET 403</button>
      <button onClick={()=>{delayContracts=true;}}>QA Delay next contract GET</button>
    </nav>
    <main style={{padding:'12px',maxWidth:1300,margin:'auto'}}>
      <DealerAdminDashboard authorized={authorized} sessionScope={scope}
        enableWrites={writes} allowPrivateContracts={privateContracts}/>
    </main>
  </>;
}
const cp82Route=dealerRouteKind(location.pathname);
createRoot(document.getElementById('root')!).render(
  location.pathname==='/platform/dealers'
    ?<PlatformOnlyApp name="CP81 Synthetic Admin" sessionScope="cp81-synthetic-session-a-20261110"
       onLogout={()=>{throw Error('Synthetic fixture cannot log out a real session');}}/>
    :cp82Route==='public'?<DealerPublicEntry pathname={location.pathname}/>
    :cp82Route==='login'?<DealerLogin/>
    :cp82Route==='portal'?<DealerPortalEntry
       sessionUserId={location.search==='?qa=merchant'?userId:null}
       sessionScope="cp82-synthetic-session-a-20261110"/>
    :<Fixture/>
);
