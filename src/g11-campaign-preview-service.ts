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
import {g11RecipientIsVerified} from './g11-durable-schedule.js';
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
    const baseline=g11SuppressedAudiencePreview(draft,cohort.rows[0]);
    // Production defaults to zero deliverable recipients. Do not confuse
    // historical contacts/Owner checkbox with independently verified opt-in.
    if(process.env.G11_PREVIEW_VERIFIED_ENABLED!=='YES'||
       !process.env.G11_CONTACT_HMAC_KEY||
       process.env.G11_CONTACT_HMAC_KEY.length<32||
       draft.channel==='EMAIL'||BigInt(baseline.selectedCount)>100n)
      return baseline;
    const tables=await tx.query<{ready:boolean}>(`
      SELECT to_regclass('public.g11_marketing_provider_accounts') IS NOT NULL
        AND to_regclass('public.g11_marketing_verified_channel_events') IS NOT NULL
        AS ready
    `);
    if(tables.rows[0]?.ready!==true)return baseline;
    const provider=await tx.query<{provider_account_id:string}>(`
      SELECT provider_account_id FROM g11_marketing_provider_accounts
      WHERE shop_id=$1 AND channel=$2 AND active=true AND approved_at IS NOT NULL
      ORDER BY approved_at DESC LIMIT 1
    `,[shopId,draft.channel]);
    const accountId=provider.rows[0]?.provider_account_id;
    if(!accountId)return baseline;
    const cohortFull=await tx.query<Record<string,unknown>>(
      CUSTOMER_INTELLIGENCE_SQL,[shopId,draft.windowDays,draft.segment,100,0]);
    const entire=cohortFull.rows[0];
    if(!entire||String(entire.total)!==baseline.selectedCount||
       !Array.isArray(entire.customers)||
       BigInt(entire.customers.length)!==BigInt(baseline.selectedCount))
      return baseline;
    let eligible=0n;
    for(const candidate of entire.customers as Record<string,unknown>[]){
      if(candidate.active!==true||typeof candidate.id!=='string')continue;
      const customer=await tx.query<{phone:string;active:boolean}>(`
        SELECT phone,active FROM customers WHERE shop_id=$1 AND id=$2
      `,[shopId,candidate.id]);
      if(customer.rows[0]?.active&&await g11RecipientIsVerified(tx,shopId,
        candidate.id,draft.channel,draft.purpose,accountId,customer.rows[0].phone))
        eligible++;
    }
    const selected=BigInt(baseline.selectedCount);
    const estimate=eligible*BigInt(draft.estimatedUnitCostMinor);
    if(estimate>9_007_199_254_740_991n)
      throw new G11PreviewError(409,'G11_PREVIEW_COST_OVERFLOW');
    return {...baseline,source:'RI03_AND_RI07',
      eligibleCount:eligible.toString(),suppressedCount:(selected-eligible).toString(),
      estimatedCostMinor:estimate.toString(),
      budgetExceeded:estimate>BigInt(draft.budgetMinor)};
  },{isolation:'REPEATABLE READ',readOnly:true});
}
