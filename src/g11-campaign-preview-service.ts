/**
 * G11-M2: server-side, read-only COUNT preview while independent verified
 * customer opt-in/channel proof is not installed. This never loads contacts,
 * and NEVER authorizes a recipient, message, budget spend or activation.
 *
 * Uses the canonical RI-03 SQL, so repeat/top/one-time/zero-purchase cohorts
 * cannot diverge into a second segmentation engine. The same REPEATABLE READ
 * READ ONLY tenant transaction checks OWNER and catalog product authority.
 */
import {scopedTx} from './db.js';
import {CUSTOMER_INTELLIGENCE_SQL} from './customer-intelligence-service.js';
import type {G11CampaignDraftReview} from '../shared/g11-campaign-draft.js';
import type {CampaignDraftPreview} from '../shared/g11-campaign-preview.js';

const COUNT=/^(0|[1-9][0-9]*)$/;
const MAX=9_007_199_254_740_991n;
export class G11PreviewError extends Error {
  constructor(readonly statusCode:number,readonly code:string,message=code) {
    super(message);this.name='G11PreviewError';
  }
}
function checkedCount(value:unknown,code:string):string {
  const raw=String(value);
  if(!COUNT.test(raw)||BigInt(raw)>MAX)
    throw new G11PreviewError(409,code,'বিশ্বস্ত গ্রাহক সংখ্যা যাচাই করা যাচ্ছে না');
  return raw;
}

/** PII-free zero-eligibility projection; never claim RI-07 verification happened. */
export function g11SuppressedAudiencePreview(
  draft:G11CampaignDraftReview,raw:Record<string,unknown>
):CampaignDraftPreview {
  const total=checkedCount(raw.total,'G11_AUDIENCE_COUNT_INVALID');
  for(const field of ['unlinked_invoices','unlinked_refunds','invalid_posted_credits']){
    if(checkedCount(raw[field],'G11_AUDIENCE_COVERAGE_INVALID')!=='0')
      throw new G11PreviewError(409,'G11_AUDIENCE_INCOMPLETE',
        'অসম্পূর্ণ বা অসংগত ক্রয় তথ্য থেকে প্রচারের অডিয়েন্স অনুমান করা যাবে না');
  }
  if(!Array.isArray(raw.customers))
    throw new G11PreviewError(409,'G11_AUDIENCE_INTEGRITY',
      'গ্রাহক বিশ্লেষণের উৎস যাচাই করা যায়নি');
  // Verify the hidden 1-row projection shape; never surface row contents.
  if(raw.customers.length>1|| (BigInt(total)>0n && raw.customers.length!==1) ||
    (total==='0'&&raw.customers.length!==0))
    throw new G11PreviewError(409,'G11_AUDIENCE_INTEGRITY',
      'গ্রাহক বিশ্লেষণের গণনা মেলেনি');
  return {
    previewOnly:true,sendingEnabled:false,activationAllowed:false,
    source:'RI03_ONLY_NO_VERIFIED_CONSENT',
    selectedCount:total,eligibleCount:'0',suppressedCount:total,
    estimatedCostMinor:'0',budgetMinor:draft.budgetMinor,
    budgetExceeded:false,killSwitchEngaged:true,
    deliveredCount:null,actualProviderCostMinor:null,attributedConversionCount:null
  };
}

/**
 * A00 will wire this behind the current Fastify auth/CSRF hook.
 * Even if owner-recorded consent exists in 054, verified customer self-service
 * remains deliberately OFF; therefore this projection never queries phone,
 * email or marketing_consent_events and returns 0 proven deliverable contacts.
 */
export async function getG11ServerCampaignPreview(
  shopId:string,ownerUserId:string,draft:G11CampaignDraftReview
):Promise<CampaignDraftPreview>{
  if(draft.shopId!==shopId||draft.previewOnly!==true||
    draft.sendingEnabled!==false||draft.approvalStatus!=='NOT_REQUESTED')
    throw new G11PreviewError(403,'G11_PREVIEW_SCOPE_DENIED');
  if(draft.kind==='BIRTHDAY')
    throw new G11PreviewError(409,'G11_BIRTHDAY_EVIDENCE_UNAVAILABLE',
      'যাচাইকৃত জন্মতারিখ ছাড়া জন্মদিনভিত্তিক গ্রাহক নির্বাচন করা যাবে না');
  return scopedTx(shopId,async tx=>{
    const owner=await tx.query<{role:string}>(`
      SELECT role FROM memberships
      WHERE shop_id=$1 AND user_id=$2 AND role='OWNER'
        AND active=true AND invite_revoked_at IS NULL LIMIT 1
    `,[shopId,ownerUserId]);
    if(owner.rows[0]?.role!=='OWNER')
      throw new G11PreviewError(403,'G11_OWNER_REQUIRED',
        'এই দোকানে মালিকের সক্রিয় অনুমতি প্রয়োজন');

    if(draft.productId!==null){
      const product=await tx.query<{id:string}>(`
        SELECT id FROM catalog_products
        WHERE shop_id=$1 AND id=$2 AND active=true LIMIT 1
      `,[shopId,draft.productId]);
      if(product.rowCount!==1)
        throw new G11PreviewError(422,'G11_PRODUCT_NOT_AVAILABLE',
          'নির্বাচিত পণ্য এই দোকানে সক্রিয় নেই');
    }
    const cohort=await tx.query<Record<string,unknown>>(
      CUSTOMER_INTELLIGENCE_SQL,[shopId,draft.windowDays,draft.segment,1,0]);
    if(cohort.rowCount!==1)
      throw new G11PreviewError(503,'G11_RI03_NOT_READY',
        'গ্রাহক বিশ্লেষণের নির্ভরযোগ্য উৎস পাওয়া যায়নি');
    return g11SuppressedAudiencePreview(draft,cohort.rows[0]);
  },{isolation:'REPEATABLE READ',readOnly:true});
}
