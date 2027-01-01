import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import {registerCommerceShopCapabilityRoutes} from './commerce-shop-capability-routes.js';
import {registerInventoryPilotAvailabilityRoute} from './retail/inventory-pilot-authorization.js';
import {shopCommerceCapabilityEnabled} from './commerce-shop-capability-authority.js';
import {readOriginalPackInvoiceGroupsTx} from './commerce/serial-pack-sales.js';
import {readOriginalInvoiceSerialsTx} from './commerce/serial-invoice-history.js';
import {readOriginalInvoiceBatchesTx} from './pharmacy/invoice-batch-history.js';
import Fastify, { type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import helmet from '@fastify/helmet';
import {isIP} from 'node:net';
import {resolve} from 'node:path';
import { z, ZodError } from 'zod';
import {businessFocusSchema} from '../shared/business-focus-contract.js';
import { randomUUID, createHash } from 'node:crypto';
import { pool, scopedTx } from './db.js';
import {resolveBillRecoveryEvidence} from './bill-recovery-policy.js';
import {authControlClient,revokeAuthenticatedSession} from './auth-control-db.js';
import {subscriptionPlanPublish,subscriptionPlanSet} from './subscription-plan-settings-schema.js';
import {readSubscriptionPlanSettings,publishSubscriptionPlanSettings} from './subscription-plan-settings-repository.js';
import {shopPlanQuery,shopPlanRequestInput} from './merchant-subscription-plan-schema.js';
import {submitMerchantPlanRequest,listMerchantPlanRequests} from './merchant-subscription-plan-repository.js';
import {lifecycleShopParams} from './owner-subscription-lifecycle-schema.js';
import {readOwnerSubscriptionLifecycle} from './owner-subscription-lifecycle-repository.js';
import {platformUnpaidPlanQuery} from './platform-unpaid-plan-schema.js';
import {readPlatformUnpaidPlanRequests} from './platform-unpaid-plan-repository.js';
import {renewalEvidenceQuery} from './renewal-evidence-schema.js';
import {readRenewalEvidence} from './renewal-evidence-repository.js';
import {manualPlanLinkInput,manualPlanLinkQuery} from './manual-plan-receipt-binding-schema.js';
import {bindManualReceiptToPlan,listManualReceiptPlanLinks} from './manual-plan-receipt-binding-repository.js';
import {g15ShopParams,g15OfflineDraftPublish} from './g15-shop-setting-schema.js';
import {readG15Setting,writeG15Setting,g15DeploymentReady} from './g15-shop-setting-repository.js';
import {registerRestaurantSettingRoutes} from './restaurant-setting-routes.js';
import {registerRestaurantFinanceActivationRoutes} from './restaurant-finance-activation-routes.js';
import {registerRestaurantFloorRoutes} from './restaurant-floor-routes.js';
import {registerRestaurantTicketRoutes} from './restaurant-ticket-routes.js';
import {prepareRestaurantBillLinkTx,finishRestaurantBillLinkTx} from './restaurant-bill-link.js';
import {assertRestaurantRecipeSaleSafeTx} from './restaurant-recipe-sale-guard.js';
import {attestG16PreparedRestaurantMenuTx} from './restaurant-g16-prepared-checkout.js';
import {hasPreparedRestaurantFoodSourceTx} from './restaurant-prepared-financial-guard.js';
import {registerHrEmployeeRoutes} from './hr/employee-routes.js';
import {registerHrAttendanceRoutes} from './hr/attendance-routes.js';
import {registerHrLeaveRoutes} from './hr/leave-routes.js';
import {registerHrRosterRoutes} from './hr/roster-routes.js';
import {registerHrEntitlementRoutes} from './hr/entitlement-routes.js';
import {registerHrPayrollRoutes} from './hr/payroll-routes.js';
import {registerAssetRoutes} from './assets/asset-routes.js';
import {registerCrmLeadRoutes} from './crm/lead-routes.js';
import {registerCrmLeadActivityRoutes} from './crm/lead-activity-routes.js';
import {registerBudgetRoutes} from './budget/budget-routes.js';
import { config } from './config.js';
import {registerDocumentAIRoutes} from './document-ai-routes.js';
import {registerOfflineSyncRoutes} from './offline/offline-sync-routes.js';
import { passwordHash, passwordMatches, createSession, actorFromRequest, shopActor, activeSubscription, sessionTokenHash, cookieName, type ShopActor } from './auth.js';
import { calculateLines, type BillLine } from './money.js';
import {resolveSellingUnitCheckoutLinesTx,resolveSellingUnitBarcodeTx} from './selling-unit-checkout.js';
import {issueIdentityToken,useIdentityToken,hashIdentityToken} from './identity.js';
import {sendIdentityMail} from './mail.js';
import { makeCsv } from './csv.js';
import {reverseInvoiceStock,StockError,MAX_PIECES} from './stock.js';
import {allocateCanonicalInvoiceSerials,serialPostingEnabled} from './electronics-serial-canonical.js';
import {SerialIntegrityError} from './electronics-serial-domain.js';
import {quantityToBaseUnits,type UnitCode} from '../shared/quantity-units.js';
import {normalizeRetailScan,validatedManufacturerBarcodes,type ManufacturerBarcode} from '../shared/barcode-standards.js';
import {replaceManufacturerBarcodes} from './barcode-alias-repository.js';
import {registerOrderDeliveryRoutes} from './order-delivery-routes.js';
import {enqueueSaleConfirmation} from './pos-transactional-sms.js';
import {registerPosTransactionalSmsRoutes} from './pos-transactional-sms-routes.js';
import {withPosSmsAdminTx} from './pos-sms-write-db.js';
import {registerStorefrontRoutes} from './storefront-routes.js';
import {setProductStorefrontPublication} from './storefront-publication.js';
import {registerStorefrontCourierRoutes} from './storefront-courier-routes.js';
import {registerStorefrontDomainRoutes} from './storefront-custom-domains.js';
import {guardStorefrontHost,customHostAllowsMutation} from './storefront-host-guard.js';
import {recheckOrderActor} from './order-delivery-repository.js';
import {reserveTrackedOrderStock,handoverTrackedOrderStock,releaseUnpaidUndeliveredOrderStock,applyReservationAwareImmediateSale,assertPhysicalStockAdjustmentAllowed} from './order-stock-engine.js';
import {verifyGoogleIdToken,type GoogleIdentity} from './google-identity.js';
import {registerGoogleAuthRoutes,GoogleAuthError} from './google-routes.js';
import {registerExpenseRoutes} from './expense-routes.js';
import {registerCustomerRoutes} from './customer-routes.js';
import {registerHeldCartRoutes} from './commerce/held-cart-routes.js';
import {registerG12ExpiryRoutes} from './commerce/held-cart-expiry-route.js';
import {registerPhysicalPackRoutes} from './commerce/mus03-pack-routes.js';
import {registerMixedBundleRoutes} from './commerce/mus03-bundle-routes.js';
import {registerScaleRoutes} from './commerce/mus04-scale-routes.js';
import {registerPlatformMedicinePriceRoutes} from './pharmacy/platform-price-routes.js';
import {registerPharmacyBatchRoutes} from './pharmacy/batch-routes.js';
import {registerPharmacyReadinessRoutes} from './pharmacy/activation-readiness-routes.js';
import {validateScaleInvoiceLineTx} from './commerce/mus04-scale-scan.js';
import {expandMixedBundleCheckoutTx} from './commerce/mus03-bundle-expansion.js';
import {couponLinesFromCanonicalCheckout,CouponCanonicalMoneyError} from './commerce/mus-g11-coupon-canonical-lines.js';
import {registerMarketingConsentRoutes} from './marketing-consent-routes.js';
import {registerG11CampaignPreviewRoutes} from './g11-campaign-preview-routes.js';
import {registerG11CampaignDraftRoutes} from './g11-campaign-draft-routes.js';
import {registerG11MetaWebhookRoutes,isG11MetaCSRFExemptUrl} from './g11-meta-webhook-routes.js';
import {registerG11MarketingScheduleRoutes} from './g11-marketing-schedule-routes.js';
import {registerG11SmsWebhookRoutes,isG11SmsCSRFExemptUrl} from './g11-sms-webhook-routes.js';
import {registerG11CouponRoutes} from './g11-coupon-routes.js';
import {registerG11LoyaltyRoutes} from './g11-loyalty-routes.js';
import {assertLoyaltyPricingPrecedence,LoyaltyPolicyError} from '../shared/g11-loyalty-contract.js';
import {loyaltyPostingEnabled,loyaltySchemaPresent,readLoyaltyPolicyTx,readLoyaltyMembershipTx,
  quoteLoyaltyProductPricesTx,planLoyaltyRedemptionTx,recordLoyaltyCheckoutTx,compensateLoyaltyInvoiceTx,
  type LoyaltyPriceLine,type LoyaltyRedemption} from './g11-loyalty-repository.js';
import {createPgMarketingConsentRepository} from './marketing-consent-pg-repository.js';
import {MarketingConsentError} from '../shared/marketing-consent-contract.js';
import {registerCustomerIntelligenceRoutes} from './customer-intelligence-routes.js';
import {registerProductIntelligenceRoutes} from './retail/product-intelligence-routes.js';
import {registerCogsEvidenceRoutes} from './retail/cogs-evidence-routes.js';
import {registerWarrantyRoutes} from './warranty-routes.js';
import {registerElectronicsSerialRoutes} from './electronics-serial-routes.js';
import {registerShowroomEmiRoutes} from './showroom-emi-routes.js';
import {readEmiPlan} from './showroom-emi-repository.js';
import {registerCustomerInvoiceRoutes} from './customer-invoice-routes.js';
import {checkoutCustomer} from './customer-schema.js';
import {resolveCheckoutCustomer,CustomerError} from './customer-repository.js';
import {registerRetailCatalogRoutes} from './retail/catalog-routes.js';
import {registerGlobalPriceCenterRoutes} from './retail/global-price-center-routes.js';
import {registerRetailCatalogImportRoutes} from './retail/catalog-import-routes.js';
import {registerShopOnboardingRoutes} from './retail/onboarding-routes.js';
import {registerDealerRoutes} from './dealer/dealer-routes.js';
import {registerProductMediaRoutes} from './retail/media-routes.js';
import {registerRetailStockAlertsRoutes} from './retail/stock-alert-routes.js';
import {registerAuditRoutes} from './retail/audit-routes.js';
import {registerStaffLifecycleRoutes} from './retail/staff-lifecycle-routes.js';
import {registerTaxRoutes} from './retail/tax-routes.js';
import {registerRetailRefundRoutes} from './retail/refund-routes.js';
import {registerRetailAnalyticsRoutes} from './retail/analytics-routes.js';
import {registerSupplierPurchaseRoutes} from './retail/purchase-routes.js';
import {registerStockCycleRoutes} from './retail/stock-cycle-routes.js';
import {registerProductVariantRoutes} from './retail/product-variant-routes.js';
import {registerSmartScanRoutes,resolveSmartScanCode} from './retail/smart-scan-routes.js';
import {SMART_SCAN_CODE} from '../shared/smart-pack-contract.js';
import {registerCashShiftRoutes} from './retail/cash-shift-routes.js';
import {registerG13ReconciliationRoutes} from './retail/g13-reconciliation-routes.js';
import {registerGlChartRoutes} from './retail/gl-chart-routes.js';
import {registerGlOpeningCustodyRoutes} from './retail/gl-opening-custody-routes.js';
import {registerGlOwnerSourceRoutes} from './retail/gl-owner-source-routes.js';
import {registerG16BranchRoutes} from './branch/g16-routes.js';
import {assertG16OriginalStockFlowSupportedTx} from './branch/g16-stock-compatibility.js';
import {maybePostG16ImmediateSaleTx,stampG16OriginalPaymentTx,prepareG16ImmediateFinanceSourceTx} from './branch/g16-immediate-sale.js';
import {registerMedicineLookupRoutes} from './pharmacy/medicine-lookup-routes.js';
import {registerPharmacyPriceSuggestions} from './pharmacy/price-suggestion-routes.js';
import {attributePostedCashPayment} from './retail/cash-shift-repository.js';
import {TaxConfirmationSchema} from './retail/tax-schema.js';
import {calculateBillDiscount,DiscountError} from './bill-discount.js';
import {scopedG11CouponCheckoutTx} from './g11-coupon-checkout-db.js';
import {quoteG11CouponInCheckoutTx,recordG11CouponRedemptionTx} from './g11-coupon-pg-repository.js';
import {g11CouponLedgerPresent,g11CouponPostingEnabled,g11CouponAwareInvoiceTx,g11CompensateCouponInvoiceTx} from './g11-coupon-aware-financial-tx.js';
import {reportMinor} from './report-money.js';
import {recordedFlowFromSnapshot,splitRecordedExchangeMethods} from './report-cashflow.js';
import {financialEventsForExport} from './report-event-export.js';
import {HttpError} from './http-error.js';
export {HttpError} from './http-error.js';
import {TaxError,taxQaActivationAvailable,prepareTaxCheckout,persistInvoiceTaxSnapshot,readInvoiceTaxSnapshot,quoteTax,confirmTaxQuote} from './retail/tax-service.js';
import {PRINT_TEMPLATES,LEGACY_TEMPLATE_IDS,defaultPrinterForPaper,requiredTemplateForPaper,resolvedPreferences,resolvedTemplateForPaper,type PrintPaper} from '../shared/print-profile-contract.js';

const bad = (code: string, message: string, status=400): never => { throw new HttpError(status,code,message); };
const uuid = z.string().uuid();
const authInput = z.object({ email: z.email().max(254).transform(x=>x.trim().toLowerCase()), password: z.string().min(8).max(128) });
const signupInput = authInput.extend({ displayName: z.string().trim().min(2).max(80), shopName: z.string().trim().min(2).max(100), businessFocus: businessFocusSchema.optional() });
const staffInput = z.object({email:z.email().max(254).transform(x=>x.trim().toLowerCase()),displayName:z.string().trim().min(2).max(80)});
const tokenInput=z.object({token:z.string().min(30).max(128)});
const inviteAcceptInput=tokenInput.extend({password:z.string().min(10).max(128)});
const resetConfirmInput=inviteAcceptInput;
const emailInput=z.object({email:z.email().max(254).transform(x=>x.trim().toLowerCase())});
const billInput = z.object({
  customer:checkoutCustomer.nullable(),
  restaurantTicket:z.object({ticketId:uuid,expectedVersion:z.number().int().min(1).max(2147483647),confirmedPricing:z.literal(true)}).strict().optional(),
  // G16 ACTIVE only: explicit verified source SALEABLE location.
  sourceLocationId:uuid.optional(),
  lines: z.array(z.object({
    description: z.string().trim().min(1).max(200),
    quantity: z.string(),
    unitPriceMinor: z.number().int().nonnegative().safe().max(10_000_000_000),
    productId: z.string().uuid().optional(),
    sellingUnitId: z.string().uuid().optional(),
    sellingPriceMode: z.enum(['RETAIL','WHOLESALE']).optional(),
    bundleRecipeId:z.string().uuid().optional(),
    bundleRecipeVersion:z.string().regex(/^[1-9][0-9]{0,9}$/).optional(),
    bundleQuantity:z.string().regex(/^[1-9][0-9]{0,5}$/).optional(),
    scaleBarcode:z.string().regex(/^[0-9]{13}$/).optional(),
    serialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
    physicalPackIds:z.array(uuid).min(1).max(500).optional(),
    // Owner opt-in: atomically remember a free-text sale as an untracked catalog item.
    saveToCatalog: z.boolean().optional()
  })).min(1).max(50),
  payments: z.array(z.object({
    method: z.enum(['CASH','MANUAL_MOBILE','MANUAL_BANK']),
    amountMinor: z.number().int().safe().nonnegative()
  })).min(1).max(3),
  taxConfirmation:TaxConfirmationSchema.optional(),
  discount:z.discriminatedUnion('mode',[
    z.object({mode:z.literal('FIXED'),amountMinor:z.number().int().nonnegative().safe()}),
    z.object({mode:z.literal('PERCENT'),rateBps:z.number().int().min(0).max(10000)})
  ]).optional(),
  // Optional; no changed behavior for old billing clients. Coupon posting
  // requires the isolated 065 ledger and dedicated financial writer.
  couponCode:z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{3,31}$/).optional(),
  loyaltyPricingMode:z.enum(['TIER','WHOLESALE','POINTS']).optional(),
  loyaltyRedeemPoints:z.string().regex(/^[1-9][0-9]{0,11}$/).optional(),
  referralCode:z.string().regex(/^[A-Z2-9]{10,18}$/).optional()
});
const paperInput=z.enum(['POS58','POS80','A5','A4','LETTER']);
const templateInput=z.enum([...LEGACY_TEMPLATE_IDS,...PRINT_TEMPLATES.map(t=>t.id)]);
const catalogInput=z.object({
  name:z.string().trim().min(1).max(160),
  sku:z.string().trim().max(48).default(''),
  unitPriceMinor:z.number().int().safe().min(0).max(10_000_000_000),
  // Optional owner-only purchasing cost; omitted on existing callers preserves it.
  costPriceMinor:z.number().int().safe().min(0).max(10_000_000_000).nullable().optional(),
  // Existing clients can omit categoryId; explicit null clears assignment.
  categoryId:z.string().uuid().nullable().optional(),
  active:z.boolean().default(true),
  trackStock:z.boolean().optional(),
  storefrontPublished:z.boolean().optional(),
  initialStockPieces:z.number().int().min(0).max(MAX_PIECES).optional(),
  unitCode:z.enum(['PCS','KG','G','L','ML','M','CM']).optional(),
  initialStockQuantity:z.string().trim().min(1).max(20).optional(),
  manufacturerBarcodes:z.array(z.string().trim().min(8).max(17)).max(5).optional()
});
function parseManufacturerAliases(input:readonly string[]|undefined):ManufacturerBarcode[]|undefined{
  if(input===undefined)return undefined;
  try{return validatedManufacturerBarcodes(input);}
  catch(error){return bad('INVALID_MANUFACTURER_BARCODE',(error as Error).message,422);}
}
const stockInput=z.object({kind:z.enum(['IN','OUT','CORRECTION']),quantity:z.union([z.number().int().min(0).max(MAX_PIECES),z.string().trim().min(1).max(20)]),reason:z.string().trim().min(3).max(300)});
function validatedStockQuantity(quantity:string,unit:UnitCode):number{
  try{return quantityToBaseUnits(quantity,unit);}
  catch{return bad('INVALID_STOCK_QUANTITY','পরিমাণটি পণ্যের ইউনিট বা স্টকের নির্ভুলতার সঙ্গে মেলেনি',422);}
}
const labelPreferencesInput=z.object({
  widthMm:z.number().min(20).max(150),heightMm:z.number().min(15).max(150),
  gapMm:z.number().min(0).max(15),marginMm:z.number().min(0).max(12),
  columns:z.number().int().min(1).max(8),pageFormat:z.enum(['ROLL','A4','A5']),
  kind:z.enum(['CODE128','QR','EAN8','EAN13','UPCA']).default('CODE128'),
  dpi:z.union([z.literal(203),z.literal(300)]).default(203),
  showTitle:z.boolean().default(true),showPrice:z.boolean().default(true),showSku:z.boolean().default(false)
}).refine(x=>x.pageFormat!=='ROLL'||x.columns===1,{message:'রোল লেবেলে এক কলাম হতে হবে'})
  .refine(x=>x.pageFormat==='ROLL'||x.columns*x.widthMm+(x.columns-1)*x.gapMm<=(x.pageFormat==='A4'?200:138),
    {message:'লেবেলগুলো নির্বাচিত শিটে ফিট হচ্ছে না'});
const profileInput=z.object({
  name:z.string().trim().min(2).max(100),
  address:z.string().trim().max(260),
  phone:z.string().trim().max(45),
  footer:z.string().trim().max(160),
  logoDataUrl:z.string().max(185000).nullable(),
  defaultPaper:paperInput,
  defaultTemplate:templateInput.optional(),
  printerType:z.enum(['THERMAL','PAGE']).optional(),
  templatePreferences:z.object({
    POS58:templateInput.optional(),POS80:templateInput.optional(),
    A5:templateInput.optional(),A4:templateInput.optional(),LETTER:templateInput.optional()
  }).strict().optional()
});
function safeRasterLogo(value:string|null){
  if(!value)return null;
  const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match)throw new HttpError(422,'BAD_LOGO','শুধু PNG, JPEG বা WebP লোগো ব্যবহার করুন');
  const bytes=Buffer.from(match[2],'base64');
  if(bytes.length<16||bytes.length>130000)bad('BAD_LOGO','লোগো ১৩০ কিলোবাইটের মধ্যে রাখুন',422);
  const ext=match[1];
  const signature=ext==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
    ext==='jpeg'?bytes.subarray(0,3).equals(Buffer.from([255,216,255])):
    bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP';
  if(!signature)bad('BAD_LOGO','লোগোর ফাইল সঠিক নয়',422);
  return value;
}
const voidInput = z.object({ reason: z.string().trim().min(4).max(300) });
const extendInput = z.object({days:z.number().int().min(1).max(365),reason:z.string().trim().min(8).max(300)});
const settingsInput = z.object({trialDays:z.number().int().min(1).max(90),
  billingContactEmail:z.email().max(254).transform(x=>x.trim().toLowerCase()),
  reason:z.string().trim().min(8).max(300)});
const policyInput=z.object({mode:z.enum(['FIXED','ONGOING']),disabled:z.boolean(),
  reason:z.string().trim().min(8).max(300)});
const idParams = z.object({ shopId: uuid });
const billParams = idParams.extend({ billId: uuid });

async function requireActor(request: FastifyRequest) {
  const actor = await actorFromRequest(request);
  if (!actor) return bad('NOT_AUTHENTICATED','লগইন করুন',401);
  return actor;
}
async function requirePlatformAdmin(request: FastifyRequest) {
  const actor=await requireActor(request);
  const permit=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
  if(!permit.rowCount) bad('FORBIDDEN','প্ল্যাটফর্ম অ্যাডমিনের অনুমতি নেই',403);
  return actor;
}
async function requireShop(request: FastifyRequest, shopId: string, ownerOnly=false): Promise<ShopActor> {
  const actor = await requireActor(request);
  const member = await shopActor(request, shopId);
  if (!member || (ownerOnly && member.role !== 'OWNER')) return bad('FORBIDDEN','এই তথ্য দেখার অনুমতি নেই',403);
  return member;
}
function requireActive(member: ShopActor) {
  if (!activeSubscription(member)) bad('SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে',403);
}
function shopToday(): { from: Date; until: Date; date: string } {
  const date = new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
  const from = new Date(date+'T00:00:00+06:00');
  return { date, from, until: new Date(from.getTime()+86400_000) };
}
function dateWindow(from: string, to: string) {
  for(const d of [from,to]){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d))bad('INVALID_DATE','সঠিক তারিখ দিন',422);
    const parsed=new Date(d+'T00:00:00+06:00');
    if(Number.isNaN(parsed.getTime())||
      new Date(parsed.getTime()+6*3600_000).toISOString().slice(0,10)!==d)
      bad('INVALID_DATE','সঠিক তারিখ দিন',422);
  }
  const begin = new Date(from+'T00:00:00+06:00');
  const end = new Date(to+'T00:00:00+06:00');
  if (begin > end || end.getTime()-begin.getTime()>366*86400_000) bad('INVALID_RANGE','তারিখের পরিসর সঠিক নয়',422);
  return {begin, endExclusive:new Date(end.getTime()+86400_000)};
}
const formatInvoice = (r: Record<string,unknown>) => ({
  id: r.id, number: String(r.invoice_no).padStart(6,'0'),
  status: r.status, totalMinor: Number(r.total_minor), paidMinor: Number(r.paid_minor),
  cashierId: r.cashier_user_id, cashierName:r.cashier_name??null, issuedAt: r.created_at,
  voidReason: r.void_reason ?? undefined,
  customerId:r.customer_id??null,customerName:r.customer_name??null,customerPhone:r.customer_phone??null,
  customerAddress:r.customer_address??null
});
async function loadBill(member: ShopActor, billId: string, historicalReceipt=false) {
  return scopedTx(member.shopId, async tx => {
    const {from,until} = shopToday();
    const invoice = await tx.query(
      member.role === 'OWNER'
        ? 'SELECT i.*,u.display_name AS cashier_name FROM invoices i LEFT JOIN users u ON u.id=i.cashier_user_id WHERE i.shop_id=$1 AND i.id=$2'
        : 'SELECT i.*,u.display_name AS cashier_name FROM invoices i LEFT JOIN users u ON u.id=i.cashier_user_id WHERE i.shop_id=$1 AND i.id=$2 AND i.cashier_user_id=$3 AND ($4::boolean OR (i.created_at >= $5 AND i.created_at < $6))',
      member.role==='OWNER'?[member.shopId,billId]:[member.shopId,billId,member.id,historicalReceipt,from,until]
    );
    if (!invoice.rowCount) return null;
    const issuedAt=new Date(invoice.rows[0].created_at).getTime();
    const sameDhakaDay=issuedAt>=from.getTime() && issuedAt<until.getTime();
    const lines = await tx.query(`SELECT id,description,quantity::text AS quantity,unit_price_minor,total_minor,unit_code,
      to_jsonb(invoice_lines)->>'selling_unit_id' AS selling_unit_id,
      to_jsonb(invoice_lines)->>'selling_unit_code' AS selling_unit_code,
      to_jsonb(invoice_lines)->>'selling_quantity' AS selling_quantity,
      to_jsonb(invoice_lines)->>'selling_unit_price_minor' AS selling_unit_price_minor,
      to_jsonb(invoice_lines)->>'selling_factor' AS selling_factor,
      to_jsonb(invoice_lines)->>'selling_unit_version' AS selling_unit_version,
      to_jsonb(invoice_lines)->>'selling_price_tier' AS selling_price_tier,
      to_jsonb(invoice_lines)->>'base_stock_units' AS base_stock_units,
      to_jsonb(invoice_lines)->>'bundle_group_id' AS bundle_group_id,
      to_jsonb(invoice_lines)->>'bundle_component_index' AS bundle_component_index,
      to_jsonb(invoice_lines)->>'bundle_unit_id' AS bundle_unit_id,
      to_jsonb(invoice_lines)->>'bundle_base_factor' AS bundle_base_factor,
      to_jsonb(invoice_lines)->>'bundle_base_units' AS bundle_base_units,
      to_jsonb(invoice_lines)->>'scale_barcode_hash' AS scale_barcode_hash,
      to_jsonb(invoice_lines)->>'scale_format_prefix' AS scale_format_prefix,
      to_jsonb(invoice_lines)->>'scale_plu' AS scale_plu,
      to_jsonb(invoice_lines)->>'scale_base_units' AS scale_base_units
      FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no`,[member.shopId,billId]);
    const packGroups=await readOriginalPackInvoiceGroupsTx(tx,member.shopId,billId);
    const serialHistory=await readOriginalInvoiceSerialsTx(tx,member.shopId,billId);
    const batchHistory=await readOriginalInvoiceBatchesTx(tx,member.shopId,billId);
    const bundleReady=await tx.query<{ready:boolean}>(
      "SELECT to_regclass('public.bundle_invoice_groups') IS NOT NULL AS ready");
    const bundleRows=bundleReady.rows[0]?.ready?await tx.query<{
      id:string;name:string;snapshot_json:{components:Array<{componentIndex:number;sellingUnitCode:string}>}
    }>(
      `SELECT g.id,r.name,g.snapshot_json FROM bundle_invoice_groups g
       JOIN product_bundle_recipes r ON r.shop_id=g.shop_id
         AND r.id=g.recipe_id AND r.version=g.recipe_version
       WHERE g.shop_id=$1 AND g.invoice_id=$2`,[member.shopId,billId]):null;
    const bundled=new Map((bundleRows?.rows??[]).map(x=>[x.id,x]));
    const payments = await tx.query('SELECT method, amount_minor FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[member.shopId,billId]);
    // Same receipt snapshot, shop-scoped FORCE RLS: reveal only the coupon
    // attached to THIS authorized invoice, never any other customer/offer.
    // Before 065 exists, do not even touch the candidate tables.
    const couponEvidence=g11CouponLedgerPresent()?await tx.query(`
      SELECT r.code_snapshot AS code,r.discount_minor::text AS discount_minor,
        r.recorded_at,COALESCE(SUM(v.credited_minor),0)::text AS credited_minor
      FROM g11_coupon_redemptions r
      LEFT JOIN g11_coupon_reversals v ON v.shop_id=r.shop_id
        AND v.redemption_id=r.id
      WHERE r.shop_id=$1 AND r.invoice_id=$2
      GROUP BY r.code_snapshot,r.discount_minor,r.recorded_at`,
      [member.shopId,billId]):null;
    const couponRow=couponEvidence?.rows[0]??null;
    const coupon=couponRow?{
      code:String(couponRow.code),
      appliedMinor:reportMinor(couponRow.discount_minor),
      creditedMinor:reportMinor(couponRow.credited_minor),
      remainingMinor:reportMinor(
        BigInt(couponRow.discount_minor)-BigInt(couponRow.credited_minor)),
      recordedAt:couponRow.recorded_at
    }:null;
    const taxSnapshot=taxQaActivationAvailable()?await readInvoiceTaxSnapshot(tx,member.shopId,billId):null;
    const branding=await tx.query('SELECT name,receipt_address,receipt_phone,receipt_footer,receipt_logo_data_url,default_paper,default_template,default_printer_type,paper_template_preferences,cashier_refunds_enabled FROM shops WHERE id=$1',[member.shopId]);
    // All immutable refund rows belong to the same receipt snapshot. Migration
    // 027 permits multiple partial refund records for a single invoice.
    const refund=await tx.query(
      'SELECT id,amount_minor,method,reason,reference,recorded_at FROM refund_records WHERE shop_id=$1 AND invoice_id=$2 ORDER BY recorded_at,id',
      [member.shopId,billId]);
    const credit=await tx.query(`
      SELECT credit_minor::text,recorded_at,NULL::text AS reason FROM invoice_order_returns
        WHERE shop_id=$1 AND invoice_id=$2
      UNION ALL
      SELECT credit_minor::text,recorded_at,reason FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2
      ORDER BY recorded_at`,[member.shopId,billId]);
    // Invoice balances use both exchange-credit legs. Receipt cashflow must
    // expose ONLY physical/manual methods as collections or refunds.
    const refunds=refund.rows.filter(r=>r.method!=='EXCHANGE_CREDIT').map(r=>({
      id:r.id,amountMinor:reportMinor(r.amount_minor),method:r.method,reason:r.reason,
      reference:r.reference,recordedAt:r.recorded_at,recordedOnly:true as const
    }));
    const refundMinor=reportMinor(refund.rows.reduce((sum,r)=>sum+BigInt(r.amount_minor),0n));
    const refundRealMinor=reportMinor(refund.rows.filter(r=>r.method!=='EXCHANGE_CREDIT')
      .reduce((sum,r)=>sum+BigInt(r.amount_minor),0n));
    const exchangeReleasedMinor=reportMinor(BigInt(refundMinor)-BigInt(refundRealMinor));
    const exchangeAppliedMinor=reportMinor(payments.rows.filter(r=>r.method==='EXCHANGE_CREDIT')
      .reduce((sum,r)=>sum+BigInt(r.amount_minor),0n));
    const actualCollectedMinor=reportMinor(payments.rows.filter(r=>r.method!=='EXCHANGE_CREDIT')
      .reduce((sum,r)=>sum+BigInt(r.amount_minor),0n));
    const creditMinor=reportMinor(credit.rows.reduce((sum,r)=>sum+BigInt(r.credit_minor),0n));
    const total=BigInt(reportMinor(invoice.rows[0].total_minor));
    const collected=payments.rows.reduce((sum,r)=>sum+BigInt(r.amount_minor),0n);
    const adjusted=total-BigInt(creditMinor),netReceived=collected-BigInt(refundMinor);
    const due=invoice.rows[0].status==='POSTED'?adjusted-netReceived:0n;
    if(adjusted<0n||netReceived<0n||due<0n)
      bad('RECEIPT_FINANCIAL_INTEGRITY','রসিদের বকেয়া হিসাব যাচাই করা যায়নি',409);
    const profile=branding.rows[0];
    const paper=(profile?.default_paper??'POS80') as PrintPaper;
    const preferences=resolvedPreferences(profile?.paper_template_preferences,profile?.default_template);
    return {
      ...formatInvoice(invoice.rows[0]),
      trackedOrder:invoice.rows[0].tracked_order===true,
      deliveryStage:invoice.rows[0].delivery_stage??null,
      storeName: profile?.name??member.shopName,
      storeAddress:profile?.receipt_address??'',storePhone:profile?.receipt_phone??'',
      storeLogoDataUrl:profile?.receipt_logo_data_url??null,footer:profile?.receipt_footer??'ধন্যবাদ, আবার আসবেন।',
      defaultPaper:paper,defaultTemplate:profile?.default_template??'classic',
      printerType:defaultPrinterForPaper(paper),templatePreferences:preferences,
      lines: lines.rows.map(x=>{
        const group=bundled.get(x.bundle_group_id??'');
        const component=group?.snapshot_json?.components?.find(c=>
          c.componentIndex===Number(x.bundle_component_index));
        return {description:group?group.name+' / '+x.description:x.description,
          ...(packGroups.has(x.id)?{sealedPackGroups:packGroups.get(x.id)}:{}),
          ...(serialHistory.has(x.id)?{originalSerials:serialHistory.get(x.id)}:{}),
          ...(batchHistory.has(x.id)?{originalBatches:batchHistory.get(x.id)}:{}),
          bundleGroupId:x.bundle_group_id??null,
          bundleComponentIndex:x.bundle_component_index==null?null:Number(x.bundle_component_index),
          quantity:x.quantity,unitCode:x.unit_code,
          sellingUnitId:x.selling_unit_id??x.bundle_unit_id??null,
          sellingUnitCode:x.selling_unit_code??component?.sellingUnitCode??null,
          sellingFactor:x.selling_factor??x.bundle_base_factor??null,
          sellingUnitVersion:x.selling_unit_version?Number(x.selling_unit_version):null,
          sellingPriceTier:x.selling_price_tier??null,priceMode:x.selling_price_tier??null,
          sellingQuantity:x.selling_quantity??(group?x.quantity:null),
          sellingUnitPriceMinor:x.selling_unit_price_minor??(group?String(x.unit_price_minor):null),
          baseStockUnits:x.base_stock_units??x.bundle_base_units??x.scale_base_units??null,
          scaleVerified:Boolean(x.scale_barcode_hash),
          scaleFormatPrefix:x.scale_format_prefix??null,
          scalePlu:x.scale_plu??null,
          scaleBaseUnits:x.scale_base_units??null,
          unitPriceMinor:Number(x.unit_price_minor),lineTotalMinor:Number(x.total_minor)};
      }),
      payments: payments.rows.filter(x=>x.method!=='EXCHANGE_CREDIT')
        .map(x=>({method:x.method,amountMinor:reportMinor(x.amount_minor)})),
      actualCollectedMinor,internalCreditAppliedMinor:exchangeAppliedMinor,
      internalCreditReleasedMinor:exchangeReleasedMinor,
      balanceRefundAllocatedMinor:refundMinor,
      discountMinor:Number(invoice.rows[0].discount_minor),
      coupon,
      discountMode:invoice.rows[0].discount_mode,
      discountRateBps:Number(invoice.rows[0].discount_rate_bps),
      refundAllowed:invoice.rows[0].status==='POSTED' && !invoice.rows[0].tracked_order && (member.role==='OWNER'||(sameDhakaDay && Boolean(profile?.cashier_refunds_enabled))),
      // Preserve the historical single-refund shape; never misrepresent the
      // first of several partial refunds as the total.
      refund:refunds.length===1?refunds[0]:null,refunds,
      refundRecordedMinor:refundRealMinor,creditAdjustedMinor:creditMinor,
      adjustedTotalMinor:reportMinor(adjusted),netReceivedMinor:reportMinor(netReceived),
      dueMinor:reportMinor(due),
      creditEvents:credit.rows.map(r=>({amountMinor:reportMinor(r.credit_minor),
        recordedAt:r.recorded_at,reason:r.reason??null,nonCash:true as const})),
      ...(taxSnapshot?{subtotalMinor:taxSnapshot.subtotalMinor,taxMinor:taxSnapshot.taxMinor,taxRateBps:taxSnapshot.rateBps}:{})
    };
  },{isolation:'REPEATABLE READ',readOnly:true});
}

export async function buildApp(options?:{googleVerifier?:(assertion:string,audience:string)=>Promise<GoogleIdentity>}) {
  const app = Fastify({ logger: {level:'error'}, bodyLimit: 256 * 1024 }); // bounded raster logo uploads
  await app.register(cookie);
  await app.register(helmet,{
    contentSecurityPolicy:{directives:{
      defaultSrc:["'self'"],scriptSrc:["'self'",'https://accounts.google.com/gsi/client'],
      styleSrc:["'self'","'unsafe-inline'",'https://fonts.googleapis.com','https://accounts.google.com/gsi/style'],
      fontSrc:["'self'",'https://fonts.gstatic.com','data:'],
      imgSrc:["'self'",'data:','https://*.googleusercontent.com'],connectSrc:["'self'",'https://accounts.google.com/gsi/'],frameSrc:["'self'",'https://accounts.google.com/'],
      objectSrc:["'none'"],frameAncestors:["'none'"],baseUri:["'self'"],formAction:["'self'"]
    }},
    crossOriginEmbedderPolicy:false,crossOriginOpenerPolicy:{policy:'same-origin-allow-popups'}
  });
  // Cloudflare Tunnel is the only public ingress; otherwise key on direct socket IP.
  await app.register(rateLimit,{global:false,keyGenerator(request){
    const cf=request.headers['cf-connecting-ip'];
    if(config.trustCloudflareTunnel&&typeof cf==='string'&&isIP(cf))return cf;
    return request.ip;
  }});
  app.addHook('onRequest', async (request,reply) => {
    const custom=await guardStorefrontHost(request,reply);
    if(reply.sent)return;
    if (['POST','PUT','PATCH','DELETE'].includes(request.method) &&
        !(request.method==='POST'&&(isG11MetaCSRFExemptUrl(request.url)||
          isG11SmsCSRFExemptUrl(request.url)))) {
      const origin = request.headers.origin;
      const allowedCustom=Boolean(custom.customOrigin&&origin===custom.customOrigin&&
        customHostAllowsMutation(request.url,request.method,custom.slug));
      if (origin && origin !== config.appOrigin&&!allowedCustom)
        bad('INVALID_ORIGIN','অবৈধ অনুরোধ',403);
      // Browser clients must provide a non-simple header, preventing cross-origin form CSRF.
      if (request.headers['x-ozzyl-client'] !== '1') bad('CSRF_CHECK_FAILED','অনুরোধ যাচাই করা যায়নি',403);
    }
  });
  app.setErrorHandler((error,request,reply)=>{
    if (error && typeof error==='object' && 'code' in error &&
        error.code==='DB_COMMIT_OUTCOME_UNKNOWN') {
      // A lost PostgreSQL COMMIT acknowledgement does not prove rollback.
      // Never encourage a new key; only exact original request recovery is safe.
      request.log.error({err:error},'Database COMMIT outcome unresolved');
      return reply.header('Cache-Control','no-store').code(409).send({
        code:'DB_COMMIT_OUTCOME_UNKNOWN',
        message:'লেনদেনটি সম্পন্ন হয়েছে কি না নিশ্চিত নয়। আগের অনুরোধের অবস্থা যাচাই করুন; নতুন করে জমা দেবেন না।'
      });
    }
    if (error instanceof ZodError) return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    if (error instanceof LoyaltyPolicyError)
      return reply.code(409).send({code:error.code,message:'লয়্যালটি ব্যালেন্স, সদস্যপদ বা অফারের শর্ত পূরণ হয়নি'});
    // G11 ledger guards fail closed at COMMIT, including concurrent redeem,
    // claim replay and refund compensation. Return a safe client conflict;
    // do not leak PostgreSQL detail or recast unrelated DB failures.
    if(error&&typeof error==='object'&&
       (error as {code?:string}).code==='23514'&&
       /^G11_/.test((error as Error).message))
      return reply.code(409).send({code:'G11_LOYALTY_LEDGER_CONFLICT',
        message:'গ্রাহক পুরস্কার বা ছাড়ের লেনদেন যাচাই হয়নি'});
    if(error&&typeof error==='object'&&
       (error as {code?:string}).code==='23505'&&
       /^g11_/.test(String((error as {constraint?:string}).constraint??'')))
      return reply.code(409).send({code:'G11_LOYALTY_DUPLICATE',
        message:'এই গ্রাহক পুরস্কার বা রেফারেল দাবি আগে নথিভুক্ত হয়েছে'});
    // PostgreSQL pharmacy custody is the last same-transaction authority for
    // every bill writer. Convert only its known fail-closed violations to safe
    // client-facing errors; never hide an unrelated SQL failure as validation.
    if(error&&typeof error==='object'&&(error as {code?:string}).code==='23514'&&
       /^PHARMACY_(?:G16_)?[A-Z_]+$/.test(String((error as Error).message))){
      const blocked=String((error as Error).message);
      const forbidden=blocked==='PHARMACY_REGULATORY_APPROVAL_MISSING'||
        blocked==='PHARMACY_DISPENSER_NOT_AUTHORIZED'||
        blocked==='PHARMACY_ACTIVATION_NOT_APPROVED';
      return reply.code(forbidden?403:409).send({
        code:blocked,
        message:forbidden?'Pharmacy বিক্রি বা dispensing-এর অনুমোদন নেই':
          blocked==='PHARMACY_BATCH_MRP_EXCEEDED'?'নির্বাচিত ব্যাচের গায়ে লেখা MRP-এর বেশি দাম। মূল্য কমান বা আলাদা লাইনে বিক্রি করুন।':
           'ওষুধের মূল ব্যাচ, মেয়াদ অথবা স্টকের নিরাপত্তা যাচাই হয়নি'
      });
    }
    if(error&&typeof error==='object'&&(error as {code?:string}).code==='23505'&&
       /^pharmacy_(batches|batch_events)_/.test(
         String((error as {constraint?:string}).constraint??'')))
      return reply.code(409).send({code:'PHARMACY_BATCH_DUPLICATE_EVIDENCE',
        message:'একই batch receipt বা stock movement আগে নথিভুক্ত হয়েছে'});
    if(error&&typeof error==='object'&&
       (error as {code?:string}).code==='23514'&&
       /^SERIAL_/.test((error as Error).message))
      return reply.code(409).send({code:'SERIAL_STOCK_CONFLICT',
        message:'Serial / IMEI এবং মূল স্টক হিসাব মিলছে না'});
    if(error&&typeof error==='object'&&
       (error as {code?:string}).code==='23505'&&
       /^(electronics_serial|warranty_claim_serial)/.test(String((error as {constraint?:string}).constraint??'')))
      return reply.code(409).send({code:'SERIAL_DUPLICATE',
        message:'এই serial / IMEI আগে নথিভুক্ত হয়েছে'});
    if (error instanceof HttpError || error instanceof StockError || error instanceof SerialIntegrityError || error instanceof GoogleAuthError || error instanceof TaxError || error instanceof CustomerError) return reply.code(error.statusCode).send({code:error.code,message:error.message});
    if (error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number' && error.statusCode < 500) return reply.code(error.statusCode).send({code:'INVALID_REQUEST',message:'অনুরোধ সঠিক নয়'});
    request.log.error({err:error},'Request failed');
    return reply.code(500).send({code:'INTERNAL_ERROR',message:'সার্ভারে সমস্যা হয়েছে'});
  });
  app.get('/api/health', async ()=>({ok:true,service:'ozzyl-billing',mode:config.production?'public-saas':'local-qa'}));
  app.get('/api/public-config', async ()=>{
    const r=await pool.query('SELECT trial_days,billing_contact_email,google_client_id FROM platform_settings WHERE singleton_id=1');
    return {signupAvailable:config.signupEnabled,trialDays:r.rows[0].trial_days,billingContactEmail:r.rows[0].billing_contact_email,
      googleClientId:r.rows[0].google_client_id};
  });
  await registerGoogleAuthRoutes(app,options?.googleVerifier??verifyGoogleIdToken);
  await registerRetailCatalogRoutes(app);
  registerGlobalPriceCenterRoutes(app); // PRC-01: default catalog retail prices only; no Pharmacy writer.
  await registerRestaurantFloorRoutes(app);
  await registerRestaurantTicketRoutes(app);
  await registerHrEmployeeRoutes(app);
  await registerHrAttendanceRoutes(app);
  await registerHrLeaveRoutes(app);
  registerHrRosterRoutes(app);
  registerHrEntitlementRoutes(app);
  registerHrPayrollRoutes(app);
  await registerAssetRoutes(app);
  await registerCrmLeadRoutes(app);
  await registerCrmLeadActivityRoutes(app);
  await registerBudgetRoutes(app);
  await registerPhysicalPackRoutes(app);
  await registerMixedBundleRoutes(app);
  await registerScaleRoutes(app);
  await registerPharmacyBatchRoutes(app);
  registerPharmacyReadinessRoutes(app); // Owner-only diagnostics, even when dispensing OFF.
  await registerRetailCatalogImportRoutes(app);
  registerShopOnboardingRoutes(app);
  await registerProductMediaRoutes(app);
  registerRetailStockAlertsRoutes(app);
  await registerAuditRoutes(app);
  registerStaffLifecycleRoutes(app);
  await registerTaxRoutes(app);
  registerRetailRefundRoutes(app);
  registerRetailAnalyticsRoutes(app);
  registerSupplierPurchaseRoutes(app);
  // Authenticated per-shop pilot availability is always safe to read; every
  // module endpoint additionally requires its explicit scoped allowlist.
  registerInventoryPilotAvailabilityRoute(app);
  // G07/G08 are dormant until A00 approves and applies their separate schemas.
  if(process.env.ENABLE_G07_CYCLE_COUNT==='true')registerStockCycleRoutes(app);
  if(process.env.ENABLE_G08_PRODUCT_VARIANTS==='true')registerProductVariantRoutes(app);
  // Candidate schema required; feature is OFF until A00 signs off migration and PG role gates.
  if(process.env.OZZYL_SMART_PACK_ENABLED==='true')registerSmartScanRoutes(app);
  registerCashShiftRoutes(app);
  // Preserve Wave-2's G13 evidence reader, fail-closed until A00 certifies its schema and app role.
  if(process.env.OZZYL_G13_EVIDENCE_ENABLED==='1')registerG13ReconciliationRoutes(app);
  // G17 configuration only: cryptographic OWNER proof and no ledger posting.
  registerGlChartRoutes(app);
  registerGlOpeningCustodyRoutes(app);
  registerGlOwnerSourceRoutes(app);
  // G16's unnumbered schema and dedicated executor remain A00-owned.
  // This flag only mounts routes; it never promotes shop inventory authority.
  if(process.env.OZZYL_G16_RUNTIME_ENABLED==='true')registerG16BranchRoutes(app);
  registerMedicineLookupRoutes(app); // Reference lookup only; Pharmacy dispensing remains OFF.
  registerPharmacyPriceSuggestions(app); // Owner-linked original GRN observations; no price writer.
  registerCustomerRoutes(app,{requireShop,requireActive});
  // Read-only status works while schema is not installed; writes need a
  // dedicated restricted credential, owner authorization and 101 applied.
  registerCommerceShopCapabilityRoutes(app);
  // A00-only optional registration: never enables transport or a gateway.
  // Dedicated SMS administration credential is independently verified per tx.
  if(process.env.OZZYL_POS_SMS_ADMIN_API_ENABLED==='true')
    registerPosTransactionalSmsRoutes(app,{
      scopedTx,ownerWriteTx:withPosSmsAdminTx,
      authorize:async(req,shopId)=>{
        const actor=await requireShop(req,shopId,true);
        requireActive(actor);
        return {id:actor.id,role:actor.role};
      }
    });
  // A00 release gates: both modules default OFF until full migration/RLS
  // certification on the target server. Never silently activate finance.
  if(commerceDeploymentEnabled('INSTALLMENTS','server',process.env))
    registerShowroomEmiRoutes(app,{requireShop,requireActive});
  if(commerceDeploymentEnabled('DIGITAL_INVOICE','server',process.env))
    registerCustomerInvoiceRoutes(app,{
      scopedTx,appOrigin:config.appOrigin,
      authorize:async(request,shopId)=>{
        const member=await requireShop(request,shopId);
        requireActive(member);
        return member;
      },
      schedule:async(tx,shopId,invoiceId)=>{
        const plans=await tx.query(
          "SELECT id FROM showroom_emi_plans WHERE shop_id=$1 AND invoice_id=$2 AND status='ACTIVE' ORDER BY created_at DESC LIMIT 1",
          [shopId,invoiceId]);
        if(!plans.rowCount)return [];
        const detail=await readEmiPlan(tx,shopId,plans.rows[0].id);
        return detail.installments.map(item=>({
          number:item.installmentNo,dueOn:item.dueOn,amountMinor:item.dueMinor,
          paidMinor:item.paidMinor,remainingMinor:item.remainingMinor,status:item.status
        }));
      }
    });
  // A00-controlled rollout: route is inaccessible until numbered G12 migration,
  // FORCE RLS and app-role grants have been certified. No financial writer here.
  if(process.env.OZZYL_G12_HOLD_ENABLED==='true'){
    registerHeldCartRoutes(app,{requireShop,requireActive,
      enableG15ReconnectProducts:g15DeploymentReady(),
      isG15ShopEnabled:async(request,shopId)=>{
        const actor=await requireShop(request,shopId,false);
        const client=await authControlClient();
        try{
          const setting=await readG15Setting(client,{shopId,actorId:actor.id,
            tokenHash:sessionTokenHash(request.cookies[cookieName]??'')});
          return setting.enabled&&setting.deploymentReady;
        }finally{client.release();}
      },
      runShopTx:(shopId,fn)=>scopedTx(shopId,fn)});
    // Explicit Owner-only, bounded PII retention; no cron or global sweep.
    registerG12ExpiryRoutes(app,{requireShop,
      runShopTx:(shopId,fn)=>scopedTx(shopId,fn)});
  }
  registerMarketingConsentRoutes(app,{
    repository:createPgMarketingConsentRepository(),
    currentPrincipal:async request=>{
      const shopId=(request.params as {shopId:string}).shopId;
      const actor=await actorFromRequest(request);
      if(!actor)return null;
      const member=await shopActor(request,shopId);
      if(!member||member.role!=='OWNER')
        throw new MarketingConsentError(403,'OWNER_ONLY','শুধু দোকানের মালিক সম্মতি নথিভুক্ত করতে পারবেন');
      const token=request.cookies[cookieName];
      if(!token)return null;
      return {kind:'OWNER',shopId,userId:actor.id,
        sessionTokenHash:sessionTokenHash(token)};
    },
    assertMutationCsrf:async request=>{
      // The application-wide onRequest hook is authoritative; recheck locally
      // so a standalone route registration never downgrades mutation CSRF.
      if(request.headers['x-ozzyl-client']!=='1'||
        (request.headers.origin&&request.headers.origin!==config.appOrigin))
        throw new MarketingConsentError(403,'CSRF_CHECK_FAILED','অনুরোধ যাচাই করা যায়নি');
    }
  });
  // G11-M2: read-only Owner draft count preview; never sends or persists a campaign.
  registerG11CampaignPreviewRoutes(app);
  // Optional Owner draft persistence fails closed until A00 registers its schema/writer.
  registerG11CampaignDraftRoutes(app);
  registerG11MarketingScheduleRoutes(app);
  await registerG11MetaWebhookRoutes(app);
  await registerG11SmsWebhookRoutes(app);
  registerG11CouponRoutes(app);
  registerG11LoyaltyRoutes(app,{requireShop,requireActive});
  registerCustomerIntelligenceRoutes(app);
  registerProductIntelligenceRoutes(app);
  registerCogsEvidenceRoutes(app);
  await registerWarrantyRoutes(app);
  registerElectronicsSerialRoutes(app);
  // Dealer CP81/82 runtime remains deliberately default-OFF until separately approved.
  // Dedicated control-plane switch only: public intake, portal and money flows remain disabled.
  registerDealerRoutes(app,{adminEnabled:config.dealerPlatformEnabled&&!!config.dealerDatabaseUrl,
    portalEnabled:config.dealerPlatformEnabled&&!!config.dealerDatabaseUrl,
    // This exposes only blocked internal-source preflight, never earned funds.
    commissionReleaseAuditEnabled:process.env.DEALER_COMMISSION_AUDIT_ENABLED==='true'&&
      config.dealerPlatformEnabled&&!!config.dealerDatabaseUrl,
    publicEnabled:config.dealerPublicApplicationEnabled,
    applicationEnabled:config.dealerPublicApplicationEnabled,
    privacyLegalApproved:config.dealerPublicPrivacyApproved,
    abuseControlsVerified:config.dealerPublicAbuseApproved,
    approvedPrivacyVersion:config.dealerPublicPrivacyVersion??undefined,
    applicationRetentionDays:config.dealerPublicRetentionDays});
  app.get('/api/ready', async (_request,reply)=>{
    try {
      const schema=await pool.query("SELECT to_regclass('public.invoices') IS NOT NULL AS invoices, to_regclass('public.users') IS NOT NULL AS users, to_regclass('public.customers') IS NOT NULL AS customers");
      if(!schema.rows[0]?.invoices||!schema.rows[0]?.users||!schema.rows[0]?.customers)return reply.code(503).send({ok:false});
      return {ok:true};
    }
    catch {return reply.code(503).send({ok:false});}
  });

  app.post('/api/auth/register', {config:{rateLimit:{max:6,timeWindow:'1 hour'}}}, async (request,reply)=>{
    if (!config.signupEnabled) bad('SIGNUP_NOT_READY','নতুন দোকান নিবন্ধন এখন বন্ধ',403);
    const x=signupInput.parse(request.body);
    const password=await passwordHash(x.password);
    const client=await authControlClient();
    let userId='';
    let shopId='';
    let verificationToken='';
    try {
      await client.query('BEGIN');
      const u=await client.query('INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id',[x.email,x.displayName,password]);
      userId=u.rows[0].id;
      const slug='shop-'+randomUUID().replaceAll('-','').slice(0,18);
      const policy=await client.query('SELECT trial_days FROM platform_settings WHERE singleton_id=1');
      const trialDays=Number(policy.rows[0].trial_days);
      const s=await client.query("INSERT INTO shops(slug,name,owner_user_id,active_until,trial_days_granted,business_focus) VALUES($1,$2,$3,now()+$4::int * interval '1 day',$4,$5) RETURNING id",[slug,x.shopName,userId,trialDays,x.businessFocus??'GENERAL']);
      shopId=s.rows[0].id;
      await client.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",[shopId,userId]);
      verificationToken=await issueIdentityToken(client,userId,'VERIFY_EMAIL',shopId);
      await client.query('COMMIT');
    } catch(e) {
      await client.query('ROLLBACK');
      if ((e as {code?:string}).code==='23505') bad('ALREADY_REGISTERED','এই ইমেইল ইতিমধ্যে ব্যবহৃত হয়েছে',409);
      throw e;
    } finally { client.release(); }
    try{await sendIdentityMail(x.email,verificationToken,'verify');}
    catch{ return bad('MAIL_UNAVAILABLE','ভেরিফিকেশন মেইল পাঠানো যায়নি; পরে পুনরায় পাঠাতে পারবেন',503); }
    return reply.code(201).send({shopId,userId,requiresVerification:true});
  });
  app.post('/api/auth/login', {config:{rateLimit:{max:8,timeWindow:'1 minute'}}}, async (request,reply)=>{
    const x=authInput.parse(request.body);
    const user=await pool.query('SELECT id,password_hash,email_verified_at FROM users WHERE email=$1',[x.email]);
    const valid=!!user.rowCount && !!user.rows[0].email_verified_at && user.rows[0].password_hash.startsWith('$argon2') && await passwordMatches(user.rows[0].password_hash,x.password);
    if (!valid) bad('LOGIN_FAILED','ইমেইল অথবা পাসওয়ার্ড সঠিক নয়',401);
    await createSession(user.rows[0].id,reply);
    return {ok:true};
  });
  app.post('/api/auth/verify-email',{config:{rateLimit:{max:20,timeWindow:'1 hour'}}},async(request,reply)=>{
    const {token}=tokenInput.parse(request.body);
    const client=await authControlClient();
    let userId='';
    try{
      await client.query('BEGIN');
      const consumed=await useIdentityToken(client,token,'VERIFY_EMAIL');
      if(!consumed)throw new HttpError(422,'INVALID_TOKEN','লিংকটি অবৈধ বা মেয়াদ শেষ হয়েছে');
      userId=consumed.userId;
      await client.query('UPDATE users SET email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1',[userId]);
      await client.query("UPDATE identity_tokens SET used_at=now() WHERE user_id=$1 AND purpose='VERIFY_EMAIL' AND used_at IS NULL",[userId]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
    finally{client.release();}
    await createSession(userId,reply);
    return {ok:true};
  });
  app.post('/api/auth/resend-verification',{config:{rateLimit:{max:4,timeWindow:'1 hour'}}},async(request)=>{
    const {email}=emailInput.parse(request.body);
    const row=await pool.query("SELECT id,password_hash FROM users WHERE email=$1 AND email_verified_at IS NULL",[email]);
    if(row.rowCount && (row.rows[0].password_hash.startsWith('$argon2')||row.rows[0].password_hash==='!GOOGLE_ONLY!')){
      const recent=await pool.query(
        "SELECT 1 FROM identity_tokens WHERE user_id=$1 AND purpose='VERIFY_EMAIL' AND created_at>now()-interval '90 seconds' LIMIT 1",[row.rows[0].id]
      );
      if(!recent.rowCount){
        const client=await authControlClient();let token='';
        try{
          await client.query('BEGIN');
          token=await issueIdentityToken(client,row.rows[0].id,'VERIFY_EMAIL');
          await client.query('COMMIT');
        }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
        finally{client.release();}
        try{await sendIdentityMail(email,token,'verify');}catch{/* Generic response; retain token for safe retry. */}
      }
    }
    return {ok:true,message:'অ্যাকাউন্ট থাকলে যাচাইয়ের ইমেইল পাঠানো হবে'};
  });
  app.post('/api/auth/password-reset/request',{config:{rateLimit:{max:5,timeWindow:'1 hour'}}},async(request)=>{
    const {email}=emailInput.parse(request.body);
    const found=await pool.query('SELECT id FROM users WHERE email=$1 AND email_verified_at IS NOT NULL',[email]);
    if(found.rowCount){
      const old=await pool.query(
        "SELECT 1 FROM identity_tokens WHERE user_id=$1 AND purpose='PASSWORD_RESET' AND created_at>now()-interval '90 seconds' LIMIT 1",
        [found.rows[0].id]
      );
      if(!old.rowCount){
        const client=await authControlClient();let token='';
        try{
          await client.query('BEGIN');
          token=await issueIdentityToken(client,found.rows[0].id,'PASSWORD_RESET');
          await client.query('COMMIT');
        }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
        finally{client.release();}
        try{await sendIdentityMail(email,token,'reset');}catch{/* Do not disclose existence. */}
      }
    }
    return {ok:true,message:'ইমেইলটি নিবন্ধিত থাকলে নির্দেশনা পাঠানো হবে'};
  });
  app.post('/api/auth/password-reset/confirm',{config:{rateLimit:{max:12,timeWindow:'1 hour'}}},async(request)=>{
    const {token,password}=resetConfirmInput.parse(request.body);
    const passwordDigest=await passwordHash(password);
    const client=await authControlClient();
    try{
      await client.query('BEGIN');
      const consumed=await useIdentityToken(client,token,'PASSWORD_RESET');
      if(!consumed)throw new HttpError(422,'INVALID_TOKEN','লিংকটি অবৈধ বা মেয়াদ শেষ হয়েছে');
      const affected=await client.query('UPDATE users SET password_hash=$2 WHERE id=$1 AND email_verified_at IS NOT NULL RETURNING id',[consumed.userId,passwordDigest]);
      if(!affected.rowCount)bad('INVALID_TOKEN','লিংকটি অবৈধ',422);
      await client.query('DELETE FROM sessions WHERE user_id=$1',[consumed.userId]);
      await client.query("UPDATE identity_tokens SET used_at=now() WHERE user_id=$1 AND purpose='PASSWORD_RESET' AND used_at IS NULL",[consumed.userId]);
      await client.query('COMMIT');
      return {ok:true};
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
    finally{client.release();}
  });
  app.post('/api/auth/invitation/accept',{config:{rateLimit:{max:12,timeWindow:'1 hour'}}},async(request,reply)=>{
    const {token,password}=inviteAcceptInput.parse(request.body);
    const passwordDigest=await passwordHash(password);
    const client=await authControlClient();
    let userId='';
    try{
      await client.query('BEGIN');
      // Lock membership before token to match owner cancellation and resend lock order.
      const preview=await client.query(
        "SELECT user_id,shop_id FROM identity_tokens WHERE token_hash=$1 AND purpose='STAFF_INVITE'",
        [hashIdentityToken(token)]
      );
      if(!preview.rowCount||!preview.rows[0].shop_id)throw new HttpError(422,'INVALID_TOKEN','আমন্ত্রণটি অবৈধ');
      const membershipLock=await client.query(
        'SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND role=$3 AND active=false AND invite_revoked_at IS NULL FOR UPDATE',
        [preview.rows[0].shop_id,preview.rows[0].user_id,'CASHIER']
      );
      if(!membershipLock.rowCount)throw new HttpError(422,'INVALID_TOKEN','আমন্ত্রণটি বাতিল হয়েছে');
      const consumed=await useIdentityToken(client,token,'STAFF_INVITE');
      if(!consumed?.shopId)throw new HttpError(422,'INVALID_TOKEN','আমন্ত্রণটি অবৈধ বা মেয়াদ শেষ হয়েছে');
      userId=consumed.userId;
      const active=await client.query(
        "UPDATE users SET password_hash=$2,email_verified_at=COALESCE(email_verified_at,now()) WHERE id=$1 AND password_hash='!INVITED!' AND email_verified_at IS NULL RETURNING id",
        [userId,passwordDigest]
      );
      if(!active.rowCount)bad('INVALID_TOKEN','এই আমন্ত্রণটি আর কার্যকর নেই',422);
      const membership=await client.query(
        "UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2 AND role='CASHIER' AND active=false AND invite_revoked_at IS NULL RETURNING user_id",
        [consumed.shopId,userId]
      );
      if(!membership.rowCount)bad('INVALID_TOKEN','এই দোকানের আমন্ত্রণটি আর কার্যকর নেই',422);
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
    finally{client.release();}
    await createSession(userId,reply);
    return {ok:true};
  });
  app.post('/api/auth/logout', async (request,reply)=>{
    const token=request.cookies[cookieName];
    if (token) await revokeAuthenticatedSession(sessionTokenHash(token));
    reply.clearCookie(cookieName,{path:'/'});
    return {ok:true};
  });
  app.get('/api/me', async (request)=>{
    const actor=await requireActor(request);
    const r=await pool.query("SELECT m.shop_id, m.role, s.name, s.active_until,s.created_at,s.trial_days_granted,s.subscription_mode,s.subscription_kind,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.user_id=$1 AND m.active=true AND m.invite_revoked_at IS NULL ORDER BY s.created_at",[actor.id]);
    const platform=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
    const identity=await pool.query("SELECT (password_hash LIKE '$argon2%') AS has_password, EXISTS(SELECT 1 FROM google_identities WHERE user_id=$1) AS google_connected FROM users WHERE id=$1",[actor.id]);
    return {user:{...actor,hasPassword:identity.rows[0].has_password,googleConnected:identity.rows[0].google_connected},shops:r.rows.map(x=>({id:x.shop_id,name:x.name,role:x.role,activeUntil:x.active_until,
      createdAt:x.created_at,trialDaysGranted:x.trial_days_granted,subscriptionMode:x.subscription_mode,
      subscriptionKind:x.subscription_kind,subscriptionDisabledAt:x.subscription_disabled_at})),isPlatformAdmin:!!platform.rowCount};
  });
  app.get('/api/public/subscription-plans',async(_request,reply)=>{
    // Only current effective Owner-published rows. Never expose future policy,
    // private audit, draft amounts, verified payments or merchant entitlements.
    const r=await pool.query(
      'SELECT version::text,effective_from_ms::text,plans FROM public.platform_public_active_subscription_plans()');
    reply.header('cache-control','no-store');
    if(!r.rowCount)return {status:'UNCONFIGURED' as const,version:null,plans:[],
      paymentVerified:false as const,autoRenewalEnabled:false as const};
    const row=r.rows[0];
    const version=Number(row.version),from=Number(row.effective_from_ms);
    if(!Number.isSafeInteger(version)||version<1||!Number.isSafeInteger(from)||
      from>Date.now())throw new Error('INVALID_PUBLISHED_PLAN_POLICY');
    const plans=subscriptionPlanSet.parse(row.plans);
    if(plans.some(p=>p.enabled!==true))throw new Error('DISABLED_PLAN_LEAK');
    return {status:'PUBLISHED' as const,version,effectiveFromMs:from,plans,
      paymentVerified:false as const,autoRenewalEnabled:false as const};
  });
  // Immutable operator-sourced association. This does not post a payment,
  // extend subscription, verify PSP authenticity or accrue Dealer commission.
  app.get('/api/platform/subscription-manual-receipt-links',async(request,reply)=>{
    const actor=await requirePlatformAdmin(request);
    const options=manualPlanLinkQuery.parse(request.query);
    const hash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      return reply.header('cache-control','no-store').send(
        await listManualReceiptPlanLinks(client,{actorId:actor.id,tokenHash:hash},
          options.beforeId,options.limit));
    }catch(error){
      if((error as{code?:string})?.code==='42501')
        throw new HttpError(403,'PLAN_BINDING_FINANCE_REQUIRED','Finance অনুমতি নেই');
      if((error as{code?:string})?.code==='22023')
        throw new HttpError(422,'PLAN_BINDING_PAGE_INVALID','পৃষ্ঠার সীমা অবৈধ');
      throw error;
    }finally{client.release();}
  });
  app.post('/api/platform/subscription-manual-receipt-links',{
    config:{rateLimit:{max:10,timeWindow:'1 hour'}}
  },async(request,reply)=>{
    const actor=await requirePlatformAdmin(request);
    if(process.env.COM01_MANUAL_SOURCE_BINDING_ENABLED!=='true')
      throw new HttpError(503,'MANUAL_SOURCE_BINDING_NOT_ENABLED',
        'Original receipt binding এখন অনুমোদিত হয়নি');
    const input=manualPlanLinkInput.parse(request.body);
    const hash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      const link=await bindManualReceiptToPlan(client,{actorId:actor.id,tokenHash:hash},input);
      return reply.header('cache-control','no-store').code(200).send(link);
    }catch(error){
      const code=(error as{code?:string})?.code;
      if(code==='42501')throw new HttpError(403,'PLAN_BINDING_FINANCE_REQUIRED','Finance অনুমতি নেই');
      if(code==='23505')throw new HttpError(409,'PLAN_BINDING_CONFLICT',
        'এই Request বা Receipt ইতিমধ্যে অন্যভাবে যুক্ত');
      if(code==='23514')throw new HttpError(409,'PLAN_BINDING_ORIGINAL_SOURCE_MISMATCH',
        'Original owner-reviewed Receipt/Price/Term/Refund মিলছে না');
      if(code==='22023')throw new HttpError(422,'PLAN_BINDING_INVALID','Binding তথ্য অবৈধ');
      throw error;
    }finally{client.release();}
  });
  // COM01 Finance-only comparison of *candidate* internal receipts to unpaid
  // requests; never an authoritative link, paid charge, renewal or commission.
  app.get('/api/platform/subscription-renewal-evidence',async(request,reply)=>{
    const actor=await requirePlatformAdmin(request);
    const input=renewalEvidenceQuery.parse(request.query);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      return reply.header('cache-control','no-store').send(
        await readRenewalEvidence(client,{actorId:actor.id,tokenHash},input,input.limit));
    }catch(error){
      const code=(error as {code?:string})?.code;
      if(code==='42501')throw new HttpError(403,'RENEWAL_FINANCE_REQUIRED',
        'এই প্রমাণ তুলনা দেখতে স্বাধীন Finance অনুমতি প্রয়োজন');
      if(code==='22023')throw new HttpError(422,'RENEWAL_PAGE_INVALID',
        'Renewal evidence page অবৈধ');
      throw error;
    }finally{client.release();}
  });
  // Platform read-only quote review. Never infer verified collection or activation.
  app.get('/api/platform/subscription-plan-requests',async(request,reply)=>{
    const actor=await requirePlatformAdmin(request);
    const options=platformUnpaidPlanQuery.parse(request.query);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      const result=await readPlatformUnpaidPlanRequests(client,{actorId:actor.id,tokenHash},options,options.limit);
      return reply.header('cache-control','no-store').send(result);
    }catch(error){
      if((error as {code?:string})?.code==='42501')
        throw new HttpError(403,'SUBSCRIPTION_PLAN_ADMIN_REQUIRED','এই তালিকা দেখার অনুমতি নেই');
      if((error as {code?:string})?.code==='22023')
        throw new HttpError(422,'SUBSCRIPTION_PLAN_PAGE_INVALID','অনুরোধ পৃষ্ঠার সীমা অবৈধ');
      throw error;
    }finally{client.release();}
  });
  // COM01: authenticated owner lifecycle read, not a money/renewal writer.
  app.get('/api/shops/:shopId/subscription-lifecycle',async(request,reply)=>{
    const {shopId}=lifecycleShopParams.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      return reply.header('cache-control','no-store').send(
        await readOwnerSubscriptionLifecycle(client,{shopId,actorId:actor.id,tokenHash}));
    }catch(error){
      if((error as{code?:string})?.code==='42501')
        throw new HttpError(403,'SUBSCRIPTION_LIFECYCLE_OWNER_REQUIRED',
          'Subscription lifecycle দেখার অনুমতি নেই');
      throw error;
    }finally{client.release();}
  });
  // COM01: immutable shop-owner plan choice, explicitly UNPAID and not a renewal.
  app.get('/api/shops/:shopId/subscription-plan-requests',async(request,reply)=>{
    const {shopId}=shopPlanQuery.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      return reply.header('cache-control','no-store').send(
        await listMerchantPlanRequests(client,{shopId,actorId:actor.id,tokenHash}));
    }catch(error){
      if((error as {code?:string})?.code==='42501')
        throw new HttpError(403,'SUBSCRIPTION_PLAN_OWNER_REQUIRED','শুধু যাচাইকৃত দোকান মালিক এই তথ্য দেখতে পারবেন');
      throw error;
    }finally{client.release();}
  });
  app.post('/api/shops/:shopId/subscription-plan-requests',{
    config:{rateLimit:{max:12,timeWindow:'1 hour'}}
  },async(request,reply)=>{
    const {shopId}=shopPlanQuery.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    const input=shopPlanRequestInput.parse(request.body);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      return reply.header('cache-control','no-store').code(201).send(
        await submitMerchantPlanRequest(client,{shopId,actorId:actor.id,tokenHash},input));
    }catch(error){
      const code=(error as {code?:string})?.code;
      if(code==='42501')throw new HttpError(403,'SUBSCRIPTION_PLAN_OWNER_REQUIRED','এই দোকানের অনুমতি নেই');
      if(code==='23505'||code==='40001')throw new HttpError(409,'SUBSCRIPTION_PLAN_REQUEST_CONFLICT','মূল্যতালিকা বদলেছে বা একই অনুরোধে ভিন্ন তথ্য');
      if(code==='22023')throw new HttpError(422,'SUBSCRIPTION_PLAN_SELECTION_INVALID','নির্বাচিত প্যাকেজ বা মেয়াদ বর্তমানে পাওয়া যাচ্ছে না');
      throw error;
    }finally{client.release();}
  });
  // OFF-01: Owner opt-in for nonfinancial, local-only G15 drafts.
  // No sale/receipt/payment/stock authority. Always double-check live session.
  app.get('/api/shops/:shopId/g15-offline-draft-setting',async(request,reply)=>{
    const {shopId}=g15ShopParams.parse(request.params);
    const actor=await requireShop(request,shopId,false);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      return reply.header('cache-control','no-store').send(
        await readG15Setting(client,{shopId,actorId:actor.id,tokenHash}));
    }catch(error){
      if((error as{code?:string})?.code==='42501')
        throw new HttpError(403,'G15_ACCESS_DENIED','Offline Draft-এর অনুমতি নেই');
      throw error;
    }finally{client.release();}
  });
  app.post('/api/shops/:shopId/g15-offline-draft-setting',{
    config:{rateLimit:{max:12,timeWindow:'1 hour'}}
  },async(request,reply)=>{
    const {shopId}=g15ShopParams.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    requireActive(actor);
    if(!g15DeploymentReady())
      throw new HttpError(503,'G15_NOT_AVAILABLE','Offline Draft এখন চালু নেই');
    const input=g15OfflineDraftPublish.parse(request.body);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      return reply.header('cache-control','no-store').send(
        await writeG15Setting(client,{shopId,actorId:actor.id,tokenHash},input));
    }catch(error){
      const code=(error as{code?:string})?.code;
      if(code==='42501')
        throw new HttpError(403,'G15_OWNER_REQUIRED','শুধু যাচাইকৃত Owner চালু বা বন্ধ করতে পারেন');
      if(code==='23505'||code==='40001')
        throw new HttpError(409,'G15_SETTING_CONFLICT','একই Request বদলেছে অথবা সেটিংস পরিবর্তিত হয়েছে');
      if(code==='22023')
        throw new HttpError(422,'G15_SETTING_INVALID','Offline Draft Setting অবৈধ');
      throw error;
    }finally{client.release();}
  });
  registerPlatformMedicinePriceRoutes(app,requirePlatformAdmin);
  // REST-01a: Owner opt-in for Restaurant/Cafe module scaffold (default OFF). No posting/KOT/stock/payment authority.
  registerRestaurantSettingRoutes(app,{requireShop,requireActive,sessionTokenHash,cookieName,authControlClient});
  registerRestaurantFinanceActivationRoutes(app,{requireShop,requireActive,sessionTokenHash,cookieName,authControlClient});

  // COM-01: settings-only subscription catalog, never a payment, entitlement or access writer.
  app.get('/api/platform/subscription-plan-settings',async(request,reply)=>{
    const actor=await requirePlatformAdmin(request);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const client=await authControlClient();
    try{
      const result=await readSubscriptionPlanSettings(client,{actorId:actor.id,tokenHash},Date.now());
      return reply.header('cache-control','no-store').send(result);
    }finally{client.release();}
  });
  app.post('/api/platform/subscription-plan-settings',async(request,reply)=>{
    const actor=await requirePlatformAdmin(request);
    const tokenHash=sessionTokenHash(request.cookies[cookieName]??'');
    const input=subscriptionPlanPublish.parse(request.body);
    const client=await authControlClient();
    try{
      const result=await publishSubscriptionPlanSettings(client,{actorId:actor.id,tokenHash},input);
      return reply.header('cache-control','no-store').send(result);
    }catch(error){
      const code=(error as {code?:string})?.code;
      if(code==='40001'||code==='23505')
        throw new HttpError(409,'SUBSCRIPTION_PLAN_CONFLICT','নীতিমালা বদলেছে বা একই Request ID পুনর্ব্যবহার হয়েছে');
      if(code==='22023')throw new HttpError(422,'SUBSCRIPTION_PLAN_INVALID','পরিকল্পনার হার, মেয়াদ বা কার্যকর সময় অবৈধ');
      if(code==='42501')throw new HttpError(403,'FORBIDDEN','এই Settings-এর অনুমতি নেই');
      throw error;
    }finally{client.release();}
  });
  // Platform control plane: subscription metadata only. Payment is never auto-charged.
  app.get('/api/platform/settings',async(request)=>{
    await requirePlatformAdmin(request);
    const r=await pool.query('SELECT trial_days,billing_contact_email,updated_at FROM platform_settings WHERE singleton_id=1');
    return {trialDays:r.rows[0].trial_days,billingContactEmail:r.rows[0].billing_contact_email,updatedAt:r.rows[0].updated_at};
  });
  app.put('/api/platform/settings',async(request)=>{
    const actor=await requirePlatformAdmin(request);
    const input=settingsInput.parse(request.body);
    const requestKey=request.headers['idempotency-key'];
    if(typeof requestKey!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(requestKey))bad('IDEMPOTENCY_REQUIRED','নিরাপদ রিকোয়েস্ট আইডি নেই',422);
    const hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const client=await authControlClient();
    try{
      await client.query('BEGIN');
      const old=await client.query('SELECT trial_days,billing_contact_email FROM platform_settings WHERE singleton_id=1 FOR UPDATE');
      const prev=await client.query('SELECT request_hash,new_trial_days,new_contact FROM platform_settings_audit WHERE request_key=$1',[requestKey]);
      if(prev.rowCount){
        if(prev.rows[0].request_hash!==hash)bad('IDEMPOTENCY_MISMATCH','এই আইডিতে ভিন্ন সেটিংস',409);
        await client.query('COMMIT');
        return {trialDays:prev.rows[0].new_trial_days,billingContactEmail:prev.rows[0].new_contact,replayed:true};
      }
      await client.query('UPDATE platform_settings SET trial_days=$1,billing_contact_email=$2,updated_at=now(),updated_by=$3 WHERE singleton_id=1',
        [input.trialDays,input.billingContactEmail,actor.id]);
      await client.query('INSERT INTO platform_settings_audit(actor_user_id,request_key,request_hash,old_trial_days,new_trial_days,old_contact,new_contact,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [actor.id,requestKey,hash,old.rows[0].trial_days,input.trialDays,old.rows[0].billing_contact_email,input.billingContactEmail,input.reason]);
      await client.query('COMMIT');
      return {trialDays:input.trialDays,billingContactEmail:input.billingContactEmail,replayed:false};
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
    finally{client.release();}
  });
  app.post('/api/platform/shops/:shopId/subscription/policy',async(request)=>{
    const actor=await requirePlatformAdmin(request);
    const {shopId}=idParams.parse(request.params);
    const input=policyInput.parse(request.body);
    const requestKey=request.headers['idempotency-key'];
    if(typeof requestKey!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(requestKey))bad('IDEMPOTENCY_REQUIRED','নিরাপদ রিকোয়েস্ট আইডি নেই',422);
    const hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const client=await authControlClient();
    try{
      await client.query('BEGIN');
      const target=await client.query('SELECT subscription_mode,subscription_disabled_at FROM shops WHERE id=$1 FOR UPDATE',[shopId]);
      if(!target.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
      const prev=await client.query('SELECT request_hash,new_mode,new_disabled FROM platform_policy_audit WHERE shop_id=$1 AND request_key=$2',[shopId,requestKey]);
      if(prev.rowCount){
        if(prev.rows[0].request_hash!==hash)bad('IDEMPOTENCY_MISMATCH','একই আইডিতে ভিন্ন পরিবর্তন',409);
        await client.query('COMMIT');
        return {shopId,mode:prev.rows[0].new_mode,disabled:prev.rows[0].new_disabled,replayed:true};
      }
      const prior=target.rows[0],wasDisabled=!!prior.subscription_disabled_at;
      await client.query("UPDATE shops SET subscription_mode=$2,subscription_disabled_at=CASE WHEN $3::boolean THEN now() ELSE NULL END,subscription_kind=CASE WHEN $2='ONGOING' THEN 'MANAGED' ELSE subscription_kind END WHERE id=$1",
        [shopId,input.mode,input.disabled]);
      await client.query('INSERT INTO platform_policy_audit(shop_id,actor_user_id,request_key,request_hash,old_mode,new_mode,old_disabled,new_disabled,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [shopId,actor.id,requestKey,hash,prior.subscription_mode,input.mode,wasDisabled,input.disabled,input.reason]);
      await client.query('COMMIT');
      return {shopId,mode:input.mode,disabled:input.disabled,replayed:false};
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
    finally{client.release();}
  });
  const shopStatusSql="CASE WHEN s.subscription_disabled_at IS NOT NULL THEN 'DISABLED' WHEN s.subscription_mode='ONGOING' THEN 'ONGOING' WHEN s.active_until<=now() THEN 'EXPIRED' WHEN s.active_until<=now()+interval '7 days' THEN 'EXPIRING' WHEN s.subscription_kind='TRIAL' THEN 'TRIAL' ELSE 'ACTIVE' END";
  // Subscription control-plane analytics: shop metadata only (no merchant bills).
  app.get('/api/platform/overview',async(request)=>{
    await requirePlatformAdmin(request);
    const r=await pool.query(
      "SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE subscription_disabled_at IS NULL AND (subscription_mode='ONGOING' OR active_until>now()))::int AS active,"+
      "COUNT(*) FILTER(WHERE subscription_disabled_at IS NULL AND subscription_mode='FIXED' AND active_until>now() AND active_until<=now()+interval '7 days')::int AS expiring,"+
      "COUNT(*) FILTER(WHERE subscription_disabled_at IS NULL AND subscription_mode='FIXED' AND active_until<=now())::int AS expired,"+
      "COUNT(*) FILTER(WHERE subscription_disabled_at IS NULL AND subscription_mode='ONGOING')::int AS ongoing,"+
      "COUNT(*) FILTER(WHERE subscription_disabled_at IS NOT NULL)::int AS disabled,"+
      "COUNT(*) FILTER(WHERE subscription_kind='TRIAL' AND subscription_disabled_at IS NULL AND subscription_mode='FIXED' AND active_until>now())::int AS trial,"+
      "COUNT(*) FILTER(WHERE created_at>=now()-interval '30 days')::int AS new_last_30_days FROM shops"
    );
    const x=r.rows[0];
    return {total:x.total,active:x.active,expiringSoon:x.expiring,
      expired:x.expired,ongoing:x.ongoing,disabled:x.disabled,trial:x.trial,newLast30Days:x.new_last_30_days};
  });
  const platformListInput=z.object({
    search:z.string().trim().max(100).default(''),
    status:z.enum(['ALL','TRIAL','ACTIVE','EXPIRING','EXPIRED','ONGOING','DISABLED']).default('ALL'),
    page:z.coerce.number().int().min(1).max(100000).default(1),
    limit:z.coerce.number().int().min(1).max(100).default(100),
    cursor:z.string().regex(/^[A-Za-z0-9_-]{10,400}$/).optional()
  });
  const platformCursorSchema=z.object({
    createdAt:z.string().datetime({offset:true}),id:z.string().uuid()
  }).strict();
  app.get('/api/platform/shops',async(request)=>{
    await requirePlatformAdmin(request);
    const query=platformListInput.parse(request.query);
    const where="FROM shops s JOIN users u ON u.id=s.owner_user_id WHERE ($1::text='' OR s.name ILIKE '%'||$1||'%' OR s.slug ILIKE '%'||$1||'%' OR u.email ILIKE '%'||$1||'%') AND ($2::text='ALL' OR ("+shopStatusSql+")=$2)";
    const count=await pool.query('SELECT COUNT(*)::int AS total '+where,[query.search,query.status]);
    const total=count.rows[0].total as number;
    const offset=(query.page-1)*query.limit;
    let cursor:{createdAt:string;id:string}|undefined;
    if(query.cursor){
      try{
        const decoded=Buffer.from(query.cursor,'base64url').toString('utf8');
        cursor=platformCursorSchema.parse(JSON.parse(decoded));
        if(!Number.isFinite(new Date(cursor.createdAt).getTime()))throw Error('Invalid timestamp');
      }catch{bad('INVALID_CURSOR','পৃষ্ঠার কার্সর অবৈধ; নতুন করে তালিকা খুলুন',422);}
    }
    const result=await pool.query(
      'SELECT s.id,s.slug,s.name,s.active_until,s.created_at,s.trial_days_granted,s.subscription_mode,s.subscription_kind,s.subscription_disabled_at,u.email AS owner_email,u.last_login_at,('+shopStatusSql+') AS status '+where+
        (cursor?' AND (s.created_at,s.id)<($4::timestamptz,$5::uuid)':'')+
        ' ORDER BY s.created_at DESC,s.id DESC LIMIT $3'+(cursor?'':' OFFSET $4'),
      cursor?[query.search,query.status,query.limit+1,cursor.createdAt,cursor.id]:
        [query.search,query.status,query.limit+1,offset]
    );
    const pageRows=result.rows.slice(0,query.limit);
    const hasNext=result.rows.length>query.limit;
    const last=pageRows.at(-1);
    const nextCursor=last&&hasNext?Buffer.from(JSON.stringify({
      createdAt:new Date(last.created_at).toISOString(),id:last.id
    })).toString('base64url'):null;
    return {shops:pageRows.map(x=>({
        id:x.id,slug:x.slug,name:x.name,ownerEmail:x.owner_email,activeUntil:x.active_until,
        createdAt:x.created_at,trialDaysGranted:x.trial_days_granted,subscriptionMode:x.subscription_mode,
        subscriptionKind:x.subscription_kind,subscriptionDisabledAt:x.subscription_disabled_at,
        lastLoginAt:x.last_login_at,status:x.status
    })),total,page:query.page,limit:query.limit,pages:Math.max(1,Math.ceil(total/query.limit)),
      hasNext,truncated:hasNext,nextCursor};
  });
  app.get('/api/platform/shops/:shopId/subscription/history',async(request)=>{
    await requirePlatformAdmin(request);
    const {shopId}=idParams.parse(request.params);
    const result=await pool.query(
      'SELECT a.id,a.old_until,a.new_until,a.days_added,a.reason,a.created_at,u.display_name AS actor_name FROM platform_subscription_audit a JOIN users u ON u.id=a.actor_user_id WHERE a.shop_id=$1 ORDER BY a.created_at DESC LIMIT 100',
      [shopId]
    );
    const policies=await pool.query(
      'SELECT p.id,p.old_mode,p.new_mode,p.old_disabled,p.new_disabled,p.reason,p.created_at,u.display_name AS actor_name FROM platform_policy_audit p JOIN users u ON u.id=p.actor_user_id WHERE p.shop_id=$1 ORDER BY p.created_at DESC LIMIT 100',[shopId]);
    return {events:result.rows,policyEvents:policies.rows};
  });
  app.post('/api/platform/shops/:shopId/subscription/extend',async(request)=>{
    const actor=await requirePlatformAdmin(request);
    const {shopId}=idParams.parse(request.params);
    const {days,reason}=extendInput.parse(request.body);
    const requestKey=request.headers['idempotency-key'];
    if(typeof requestKey!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(requestKey))bad('IDEMPOTENCY_REQUIRED','নিরাপদ রিকোয়েস্ট আইডি নেই',422);
    const hash=createHash('sha256').update(JSON.stringify({days,reason})).digest('hex');
    const client=await authControlClient();
    try{
      await client.query('BEGIN');
      // Row lock serializes renewals and replay within the same shop.
      const target=await client.query('SELECT active_until FROM shops WHERE id=$1 FOR UPDATE',[shopId]);
      if(!target.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
      const previous=await client.query(
        'SELECT request_hash,new_until FROM platform_subscription_audit WHERE shop_id=$1 AND request_key=$2',
        [shopId,requestKey]
      );
      if(previous.rowCount){
        if(previous.rows[0].request_hash!==hash)bad('IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডিতে ভিন্ন পরিবর্তন',409);
        await client.query('COMMIT');
        return {shopId,activeUntil:previous.rows[0].new_until,replayed:true};
      }
      const oldUntil=new Date(target.rows[0].active_until);
      const now=Date.now();
      const base=Math.max(oldUntil.getTime(),now);
      const newUntil=new Date(base+days*86400_000);
      await client.query("UPDATE shops SET active_until=$2,subscription_kind='MANAGED' WHERE id=$1",[shopId,newUntil]);
      await client.query(
        'INSERT INTO platform_subscription_audit(shop_id,actor_user_id,request_key,request_hash,old_until,new_until,days_added,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [shopId,actor.id,requestKey,hash,oldUntil,newUntil,days,reason]
      );
      await client.query('COMMIT');
      return {shopId,activeUntil:newUntil,replayed:false};
    }catch(error){
      await client.query('ROLLBACK').catch(()=>undefined);
      throw error;
    }finally{client.release();}
  });
  app.post('/api/shops/:shopId/staff', {config:{rateLimit:{max:15,timeWindow:'1 hour'}}}, async (request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    requireActive(actor);
    const input=staffInput.parse(request.body);
    const client=await authControlClient();
    let invitedId='';
    let token='';
    try {
      await client.query('BEGIN');
      // New users only in this pilot; no owner-specified/stored staff passwords.
      const newUser=await client.query("INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,'!INVITED!') RETURNING id",[input.email,input.displayName]);
      invitedId=newUser.rows[0].id;
      await client.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',false)",[shopId,invitedId]);
      token=await issueIdentityToken(client,invitedId,'STAFF_INVITE',shopId);
      await client.query('COMMIT');
    } catch(e) {
      await client.query('ROLLBACK');
      if ((e as {code?:string}).code==='23505') bad('ALREADY_REGISTERED','এই ইমেইল ইতিমধ্যে ব্যবহৃত হয়েছে; বিদ্যমান অ্যাকাউন্টের আমন্ত্রণ পরের সংস্করণে যোগ হবে',409);
      throw e;
    } finally {client.release();}
    try{await sendIdentityMail(input.email,token,'invite',actor.shopName);}
    catch{return bad('MAIL_UNAVAILABLE','আমন্ত্রণ পাঠানো যায়নি; SMTP পরীক্ষা করুন',503);}
    return reply.code(201).send({id:invitedId,email:input.email,pendingInvitation:true});
  });
  app.get('/api/shops/:shopId/staff', async (request)=>{
    const {shopId}=idParams.parse(request.params);
    await requireShop(request,shopId,true);
    const r=await pool.query('SELECT u.id,u.display_name,u.email,u.email_verified_at,m.role,m.active FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.shop_id=$1 ORDER BY u.created_at',[shopId]);
    return {staff:r.rows};
  });
  app.post('/api/shops/:shopId/staff/:userId/resend-invitation',
    {config:{rateLimit:{max:5,timeWindow:'1 hour'}}},
    async(request)=>{
      const p=idParams.extend({userId:uuid}).parse(request.params);
      const actor=await requireShop(request,p.shopId,true);
      requireActive(actor);
      const candidate=await pool.query(
        "SELECT u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.shop_id=$1 AND m.user_id=$2 AND m.role='CASHIER' AND m.active=false AND m.invite_revoked_at IS NULL AND u.email_verified_at IS NULL AND u.password_hash='!INVITED!'",
        [p.shopId,p.userId]
      );
      if(!candidate.rowCount)bad('INVITATION_NOT_PENDING','এই আমন্ত্রণটি আর Pending নেই',409);
      const recent=await pool.query(
        "SELECT 1 FROM identity_tokens WHERE user_id=$1 AND shop_id=$2 AND purpose='STAFF_INVITE' AND created_at>now()-interval '60 seconds' LIMIT 1",
        [p.userId,p.shopId]
      );
      if(recent.rowCount)bad('RETRY_TOO_SOON','এক মিনিট পরে আমন্ত্রণ আবার পাঠান',429);
      const client=await authControlClient();let token='';
      try{
        await client.query('BEGIN');
        const locked=await client.query(
          'SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND active=false AND invite_revoked_at IS NULL FOR UPDATE',
          [p.shopId,p.userId]
        );
        if(!locked.rowCount)bad('INVITATION_NOT_PENDING','এই আমন্ত্রণটি বাতিল হয়েছে',409);
        // Every new invite supersedes any earlier outstanding token.
        await client.query(
          "UPDATE identity_tokens SET used_at=now() WHERE user_id=$1 AND shop_id=$2 AND purpose='STAFF_INVITE' AND used_at IS NULL",
          [p.userId,p.shopId]
        );
        token=await issueIdentityToken(client,p.userId,'STAFF_INVITE',p.shopId);
        await client.query('COMMIT');
      }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
      finally{client.release();}
      try{await sendIdentityMail(candidate.rows[0].email,token,'invite',actor.shopName);}
      catch{return bad('MAIL_UNAVAILABLE','আমন্ত্রণ পাঠানো যায়নি; SMTP পরীক্ষা করুন',503);}
      return {ok:true};
    });
  app.post('/api/shops/:shopId/staff/:userId/disable', async (request)=>{
    const p=idParams.extend({userId:uuid}).parse(request.params);
    const actor=await requireShop(request,p.shopId,true);
    if (p.userId===actor.id) bad('CANNOT_DISABLE_OWNER','নিজেকে বন্ধ করা যাবে না',409);
    const client=await authControlClient();
    try{
      await client.query('BEGIN');
      const disabled=await client.query(
        "UPDATE memberships SET active=false,invite_revoked_at=now() WHERE shop_id=$1 AND user_id=$2 AND role='CASHIER' RETURNING user_id",
        [p.shopId,p.userId]
      );
      if(!disabled.rowCount)bad('NOT_FOUND','কর্মচারী পাওয়া যায়নি',404);
      // A revoked pending invitation must never reactivate a disabled cashier.
      await client.query(
        "UPDATE identity_tokens SET used_at=now() WHERE shop_id=$1 AND user_id=$2 AND purpose='STAFF_INVITE' AND used_at IS NULL",
        [p.shopId,p.userId]
      );
      await client.query('COMMIT');
      return {ok:true};
    }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
    finally{client.release();}
  });
  // Saved products may independently enable or disable per-piece stock tracking.
  app.get('/api/shops/:shopId/products',async request=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId);
    const {search,limit,offset,status,summary}=z.object({
      search:z.string().trim().max(100).default(''),
      limit:z.coerce.number().int().min(1).max(500).default(200),
      offset:z.coerce.number().int().min(0).max(100000).default(0),
      status:z.enum(['all','active','inactive']).default('all'),
      summary:z.enum(['0','1']).default('0')
    }).parse(request.query);
    return scopedTx(shopId,async tx=>{
      const owner=actor.role==='OWNER';
      const pageSize=Math.min(limit,owner?500:200);
      // Cashier access stays ACTIVE-only and at most 200 items per request.
      const productStatus=owner?status:'active';
      const scope=" FROM catalog_products WHERE shop_id=$1 AND ($2::text='' OR name ILIKE '%'||$2||'%' OR sku ILIKE '%'||$2||'%' OR barcode_code ILIKE '%'||$2||'%' OR EXISTS (SELECT 1 FROM product_barcode_aliases b WHERE b.shop_id=catalog_products.shop_id AND b.product_id=catalog_products.id AND b.code ILIKE '%'||$2||'%'))"+
        " AND ($3::text='all' OR ($3::text='active' AND active=true) OR ($3::text='inactive' AND active=false))";
      const result=await tx.query(
        "SELECT id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces,barcode_code,category_id,unit_code"+(owner?',cost_price_minor,storefront_published':'')+
          scope+" ORDER BY active DESC,name ASC,id ASC LIMIT $4 OFFSET $5",
        [shopId,search,productStatus,pageSize+1,offset]
      );
      const rows=result.rows.slice(0,pageSize);
      const barcodeRows=rows.length?await tx.query(
        'SELECT product_id,code FROM product_barcode_aliases WHERE shop_id=$1 AND product_id=ANY($2::uuid[]) ORDER BY code',
        [shopId,rows.map(x=>x.id)]
      ):{rows:[]};
      const barcodeByProduct=new Map<string,string[]>();
      for(const b of barcodeRows.rows){
        const codes=barcodeByProduct.get(String(b.product_id))??[];
        codes.push(String(b.code));barcodeByProduct.set(String(b.product_id),codes);
      }
      const hasMore=result.rows.length>pageSize;
      let totals:{totalCount:number;activeCount:number;trackedCount:number;matchingCount:number}|undefined;
      if(owner&&summary==='1'){
        const [overview,matching]=await Promise.all([
          tx.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE active=true)::int AS active,count(*) FILTER(WHERE track_stock=true)::int AS tracked FROM catalog_products WHERE shop_id=$1",[shopId]),
          tx.query("SELECT count(*)::int AS count"+scope,[shopId,search,productStatus])
        ]);
        totals={totalCount:Number(overview.rows[0].total),activeCount:Number(overview.rows[0].active),
          trackedCount:Number(overview.rows[0].tracked),matchingCount:Number(matching.rows[0].count)};
      }
      return {products:rows.map(x=>({id:x.id,name:x.name,sku:x.sku??'',unitPriceMinor:Number(x.unit_price_minor),active:x.active,trackStock:x.track_stock,stockOnHand:Number(x.stock_on_hand),reservedPieces:Number(x.reserved_pieces),availablePieces:Number(x.stock_on_hand)-Number(x.reserved_pieces),barcodeCode:x.barcode_code,manufacturerBarcodes:barcodeByProduct.get(x.id)??[],unitCode:x.unit_code,categoryId:x.category_id??null,
          ...(owner?{costPriceMinor:x.cost_price_minor===null?null:Number(x.cost_price_minor),storefrontPublished:x.storefront_published}:{})})),
        hasMore,nextOffset:hasMore?offset+pageSize:null,...(totals??{})};
    });
  });
  app.post('/api/shops/:shopId/products',async(request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    const owner=await requireShop(request,shopId,true);
    requireActive(owner);
    const input=catalogInput.parse(request.body);
    const aliases=parseManufacturerAliases(input.manufacturerBarcodes);
    try{
      if(input.initialStockPieces!==undefined&&input.initialStockQuantity!==undefined)bad('STOCK_UNIT_AMBIGUOUS','প্রাথমিক স্টক একবারই দিন',422);
      const unit:UnitCode=input.unitCode??'PCS';
      if(unit!=='PCS'&&input.initialStockPieces!==undefined)bad('USE_MEASURED_STOCK','ওজন/পরিমাণভিত্তিক স্টকে নির্দিষ্ট ইউনিট ব্যবহার করুন',422);
      const initial=validatedStockQuantity(input.initialStockQuantity??String(input.initialStockPieces??0),unit);
      if(initial>0&&!input.trackStock)bad('TRACKING_REQUIRED','প্রাথমিক স্টক দিতে স্টক ট্র্যাকিং চালু করুন',422);
      const created=await scopedTx(shopId,async tx=>{
        if(input.categoryId){
          const category=await tx.query('SELECT 1 FROM catalog_categories WHERE shop_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE',[shopId,input.categoryId]);
          if(!category.rowCount)bad('CATEGORY_NOT_AVAILABLE','এই দোকানের সক্রিয় ক্যাটাগরি পাওয়া যায়নি',422);
        }
        const saved=await tx.query(
          "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,cost_price_minor,category_id,unit_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,barcode_code",
          [shopId,input.name,input.sku||null,input.unitPriceMinor,input.active,input.trackStock??false,initial,input.costPriceMinor??null,input.categoryId??null,unit]
        );
        const id=saved.rows[0].id;
        await setProductStorefrontPublication(tx,shopId,owner.id,id,input.storefrontPublished);
        if(aliases?.length)await replaceManufacturerBarcodes(tx,shopId,id,aliases,owner.id);
        if(input.costPriceMinor!==undefined&&input.costPriceMinor!==null)await tx.query(
          "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'RETAIL_PRODUCT_COST_CHANGED',$3,$4::jsonb)",
          [shopId,owner.id,id,JSON.stringify({from:null,to:input.costPriceMinor})]
        );
        if(initial>0)await tx.query(
          "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',$4,0,$4,$5)",
          [shopId,id,owner.id,initial,'প্রাথমিক স্টক গণনা']
        );
        return saved;
      });
      return reply.code(201).send({id:created.rows[0].id,barcodeCode:created.rows[0].barcode_code});
    }catch(e){
      if((e as {code?:string}).code==='23505'){
        if((e as {constraint?:string}).constraint==='catalog_products_shop_sku_normalized_key')
          bad('SKU_EXISTS','এই দোকানে একই SKU আগে থেকে রয়েছে',409);
        if((e as {constraint?:string}).constraint==='product_barcode_aliases_pkey')
          bad('BARCODE_EXISTS','এই দোকানে বারকোডটি অন্য পণ্যে ব্যবহৃত হচ্ছে',409);
        bad('PRODUCT_EXISTS','এই নামের পণ্য আগেই সেভ করা আছে',409);
      }
      throw e;
    }
  });
  app.patch('/api/shops/:shopId/products/:productId',async request=>{
    const {shopId,productId}=idParams.extend({productId:uuid}).parse(request.params);
    const owner=await requireShop(request,shopId,true);
    requireActive(owner);
    const input=catalogInput.parse(request.body);
    const aliases=parseManufacturerAliases(input.manufacturerBarcodes);
    try{
      if(input.initialStockPieces!==undefined||input.initialStockQuantity!==undefined)bad('USE_STOCK_ADJUSTMENT','স্টক পরিবর্তনের জন্য স্টক ইন/সমন্বয় ব্যবহার করুন',422);
      const updated=await scopedTx(shopId,async tx=>{
        const previous=await tx.query('SELECT track_stock,stock_on_hand,reserved_pieces,cost_price_minor,category_id,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,productId]);
        if(!previous.rowCount)bad('PRODUCT_NOT_FOUND','পণ্যটি পাওয়া যায়নি',404);
        if(input.unitCode&&input.unitCode!==previous.rows[0].unit_code)bad('STOCK_UNIT_LOCKED','পণ্যের স্টক ইতিহাস থাকায় ইউনিট পরিবর্তন করা যাবে না; নতুন পণ্য তৈরি করুন',409);
        if(input.trackStock!==undefined&&input.trackStock!==previous.rows[0].track_stock){
          const pending=await tx.query("SELECT 1 FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id WHERE l.shop_id=$1 AND l.product_id=$2 AND i.tracked_order=true AND i.status='POSTED' AND l.requires_delivery AND l.delivered_quantity<l.quantity LIMIT 1",[shopId,productId]);
          if(pending.rowCount||Number(previous.rows[0].reserved_pieces)>0)bad('PENDING_ORDER_STOCK_TRACKING','এই পণ্যের ডেলিভারি বাকি আছে; আগে ডেলিভারি/বাতিল সম্পন্ন করুন',409);
        }
        if(input.trackStock!==undefined&&input.trackStock!==previous.rows[0].track_stock)await tx.query(
          "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOCK_TRACKING_CHANGED',$3,$4)",
          [shopId,owner.id,productId,JSON.stringify({from:previous.rows[0].track_stock,to:input.trackStock})]
        );
        if(input.categoryId!==undefined&&input.categoryId!==previous.rows[0].category_id){
          if(input.categoryId){
            const category=await tx.query('SELECT 1 FROM catalog_categories WHERE shop_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE',[shopId,input.categoryId]);
            if(!category.rowCount)bad('CATEGORY_NOT_AVAILABLE','এই দোকানের সক্রিয় ক্যাটাগরি পাওয়া যায়নি',422);
          }
          await tx.query(
            "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'RETAIL_PRODUCT_CATEGORY_CHANGED',$3,$4::jsonb)",
            [shopId,owner.id,productId,JSON.stringify({from:previous.rows[0].category_id,to:input.categoryId})]
          );
        }
        if(input.costPriceMinor!==undefined && (previous.rows[0].cost_price_minor===null?null:Number(previous.rows[0].cost_price_minor))!==input.costPriceMinor)
          await tx.query(
            "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'RETAIL_PRODUCT_COST_CHANGED',$3,$4::jsonb)",
            [shopId,owner.id,productId,JSON.stringify({from:previous.rows[0].cost_price_minor===null?null:Number(previous.rows[0].cost_price_minor),to:input.costPriceMinor})]
          );
        const saved=await tx.query(
          "UPDATE catalog_products SET name=$3,sku=$4,unit_price_minor=$5,active=$6,track_stock=COALESCE($7,track_stock),cost_price_minor=CASE WHEN $8::boolean THEN $9::bigint ELSE cost_price_minor END,category_id=CASE WHEN $10::boolean THEN $11::uuid ELSE category_id END,updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING id",
          [shopId,productId,input.name,input.sku||null,input.unitPriceMinor,input.active,input.trackStock??null,input.costPriceMinor!==undefined,input.costPriceMinor??null,input.categoryId!==undefined,input.categoryId??null]
        );
        if(input.storefrontPublished!==undefined)await setProductStorefrontPublication(tx,shopId,owner.id,productId,input.storefrontPublished);
        if(aliases)await replaceManufacturerBarcodes(tx,shopId,productId,aliases,owner.id);
        return saved;
      });
      if(!updated.rowCount)bad('PRODUCT_NOT_FOUND','পণ্যটি পাওয়া যায়নি',404);
      return {ok:true};
    }catch(e){
      if((e as {code?:string}).code==='23505'){
        if((e as {constraint?:string}).constraint==='catalog_products_shop_sku_normalized_key')
          bad('SKU_EXISTS','এই দোকানে একই SKU আগে থেকে রয়েছে',409);
        if((e as {constraint?:string}).constraint==='product_barcode_aliases_pkey')
          bad('BARCODE_EXISTS','এই দোকানে বারকোডটি অন্য পণ্যে ব্যবহৃত হচ্ছে',409);
        bad('PRODUCT_EXISTS','এই নামের পণ্য আগেই সেভ করা আছে',409);
      }
      if((e as {code?:string}).code==='23514'&&process.env.ENABLE_G08_PRODUCT_VARIANTS==='true')
        bad('VARIANT_IDENTITY_LOCKED','Variant-এর নাম/SKU অথবা Parent grouping পরিবর্তন করা যাবে না',409);
      throw e;
    }
  });
  // MUS-02A opt-in scan contract. Legacy /products/scan never silently treats a box as a piece.
  app.get('/api/shops/:shopId/selling-units/scan/:code',async request=>{
    const {shopId,code}=idParams.extend({code:z.string().trim().min(1).max(128)}).parse(request.params);
    await requireShop(request,shopId);
    return scopedTx(shopId,async tx=>{
      const match=await resolveSellingUnitBarcodeTx(tx,shopId,code);
      if(!match)bad('SELLING_UNIT_BARCODE_NOT_FOUND','এই দোকানে বিক্রয় ইউনিটের বারকোড পাওয়া যায়নি',404);
      return match;
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  // A00 MUS quote is presentation-only; every POST independently rechecks locked authority.
  app.get('/api/shops/:shopId/selling-units/quote',async request=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId);
    requireActive(actor);
    const q=z.object({productId:z.string().uuid(),unitId:z.string().uuid(),
      quantity:z.string().regex(/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/),
      priceMode:z.enum(['RETAIL','WHOLESALE']).default('RETAIL')}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      const source=await tx.query<{name:string;retail_price_minor:string;wholesale_price_minor:string|null}>(
        `SELECT p.name,u.retail_price_minor::text,u.wholesale_price_minor::text
         FROM product_selling_units u JOIN catalog_products p
           ON p.shop_id=u.shop_id AND p.id=u.product_id
         WHERE u.shop_id=$1 AND u.product_id=$2 AND u.id=$3
           AND u.active AND p.active`,[shopId,q.productId,q.unitId]);
      if(!source.rowCount)bad('SELLING_UNIT_UNAVAILABLE','নির্বাচিত বিক্রয় ইউনিট পাওয়া যায়নি',404);
      const row=source.rows[0];
      const requested=q.priceMode==='WHOLESALE'?row.wholesale_price_minor:row.retail_price_minor;
      if(requested===null)bad('WHOLESALE_UNAVAILABLE','এই ইউনিটে পাইকারি মূল্য নেই',422);
      const priced=await resolveSellingUnitCheckoutLinesTx(tx,shopId,actor.id,[{
        description:row.name,quantity:q.quantity,unitPriceMinor:Number(requested),
        productId:q.productId,sellingUnitId:q.unitId,sellingPriceMode:q.priceMode
      }]);
      const snapshot=priced[0].sellingSnapshot;
      if(!snapshot)bad('SELLING_UNIT_QUOTE_INVALID','ইউনিটের মূল্য নির্ধারণ করা যায়নি',409);
      return {...snapshot,productId:q.productId,priceMode:snapshot!.sellingPriceTier,
        lineTotalMinor:String(calculateLines(priced).totalMinor)};
    });
  });
  // Internal Code128 or verified manufacturer GTIN lookup; never cross a shop.
  app.get('/api/shops/:shopId/products/scan/:code',async request=>{
    const {shopId,code:rawCode}=idParams.extend({code:z.string().min(7).max(20)}).parse(request.params);
    const actor=await requireShop(request,shopId);
    const code=normalizeRetailScan(rawCode);
    if(code===null)return bad('INVALID_BARCODE','বারকোডের সংখ্যা বা চেক ডিজিট সঠিক নয়',422);
    if(SMART_SCAN_CODE.test(code)){
      if(process.env.OZZYL_SMART_PACK_ENABLED!=='true')bad('PRODUCT_NOT_FOUND','এই দোকানে কোডটি পাওয়া যায়নি',404);
      return resolveSmartScanCode(shopId,code,actor.id);
    }
    if(process.env.ENABLE_MUS04_SCALE==='true'&&/^[0-9]{13}$/.test(code)){
      const scaleReserved=await scopedTx(shopId,async tx=>tx.query(
        `SELECT 1 FROM shop_scale_barcode_formats
         WHERE shop_id=$1 AND left($2,length(prefix))=prefix LIMIT 1`,
        [shopId,code]));
      if(scaleReserved.rowCount)
        bad('SCALE_BARCODE_REQUIRES_SCALE_SCAN',
          'Scale barcode-কে সাধারণ পণ্যের barcode হিসেবে বিক্রি করা যাবে না',409);
    }
    const result=await scopedTx(shopId,async tx=>tx.query(
      'SELECT p.id,p.name,p.sku,p.unit_price_minor,p.active,p.track_stock,p.stock_on_hand,p.reserved_pieces,p.barcode_code,p.unit_code FROM catalog_products p LEFT JOIN product_barcode_aliases b ON b.shop_id=p.shop_id AND b.product_id=p.id AND b.gtin14=$2 WHERE p.shop_id=$1 AND (p.barcode_code=$2 OR b.gtin14=$2) AND p.active=true LIMIT 1',
      [shopId,code]
    ));
    if(!result.rowCount)bad('PRODUCT_NOT_FOUND','এই দোকানে বারকোডটি পাওয়া যায়নি',404);
    const x=result.rows[0];
    return {matchedCode:code,product:{id:x.id,name:x.name,sku:x.sku??'',unitPriceMinor:Number(x.unit_price_minor),
      active:x.active,trackStock:x.track_stock,stockOnHand:Number(x.stock_on_hand),reservedPieces:Number(x.reserved_pieces),availablePieces:Number(x.stock_on_hand)-Number(x.reserved_pieces),barcodeCode:x.barcode_code,unitCode:x.unit_code}};
  });
  app.get('/api/shops/:shopId/products/:productId/stock-history',async request=>{
    const {shopId,productId}=idParams.extend({productId:uuid}).parse(request.params);
    await requireShop(request,shopId,true);
    return scopedTx(shopId,async tx=>{
      const found=await tx.query('SELECT 1 FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopId,productId]);
      if(!found.rowCount)bad('PRODUCT_NOT_FOUND','পণ্যটি পাওয়া যায়নি',404);
      const movements=await tx.query(
        'SELECT id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,created_at FROM stock_movements WHERE shop_id=$1 AND product_id=$2 ORDER BY created_at DESC,id DESC LIMIT 200',
        [shopId,productId]
      );
      return {movements:movements.rows.map(x=>({
        id:x.id,kind:x.kind,deltaPieces:Number(x.delta_pieces),beforePieces:Number(x.before_pieces),
        afterPieces:Number(x.after_pieces),reason:x.reason,invoiceLineId:x.invoice_line_id,createdAt:x.created_at
      }))};
    });
  });
  app.post('/api/shops/:shopId/products/:productId/stock',async request=>{
    const {shopId,productId}=idParams.extend({productId:uuid}).parse(request.params);
    const owner=await requireShop(request,shopId,true);
    requireActive(owner);
    const input=stockInput.parse(request.body);
    if(input.kind!=='CORRECTION' && String(input.quantity)==='0')bad('INVALID_STOCK','যোগ বা বিয়োগের পরিমাণ শূন্য হতে পারে না',422);
    const requestKey=request.headers['idempotency-key'];
    if(typeof requestKey!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(requestKey))bad('IDEMPOTENCY_REQUIRED','স্টক পরিবর্তনের নিরাপদ রিকোয়েস্ট আইডি নেই',422);
    const key=requestKey as string;
    const action='stock_adjust_'+owner.id+'_'+productId;
    const hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return scopedTx(shopId,async tx=>{
      const membership=await tx.query(
        "SELECT m.active,m.role,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE",
        [shopId,owner.id]
      );
      if(!membership.rowCount||!membership.rows[0].active||membership.rows[0].role!=='OWNER')
        bad('FORBIDDEN','স্টক পরিবর্তনের অনুমতি নেই',403);
      if(membership.rows[0].subscription_disabled_at || (membership.rows[0].subscription_mode!=='ONGOING'&&membership.rows[0].active_until<=new Date()))
        bad('SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ হয়েছে',403);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shopId,action,key]);
      if(idem.rows[0].request_hash!==hash)bad('IDEMPOTENCY_MISMATCH','একই অনুরোধ আইডিতে ভিন্ন স্টক সমন্বয়',409);
      // Authority can switch to G16 ACTIVE after an earlier idempotent legacy adjustment.
      // Recheck before even replaying that old response; the SQL trigger is the final fence.
      await assertG16OriginalStockFlowSupportedTx(tx,shopId,'MANUAL_STOCK_ADJUSTMENT');
      if(idem.rows[0].response_json)return {...idem.rows[0].response_json,replayed:true};
      const r=await tx.query('SELECT track_stock,unit_code,stock_on_hand::text AS stock_on_hand,reserved_pieces::text AS reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,productId]);
      if(!r.rowCount)bad('PRODUCT_NOT_FOUND','পণ্যটি পাওয়া যায়নি',404);
      if(!r.rows[0].track_stock)bad('TRACKING_DISABLED','প্রথমে এই পণ্যে স্টক ট্র্যাকিং চালু করুন',409);
      const before=Number(r.rows[0].stock_on_hand);
      const quantity=validatedStockQuantity(String(input.quantity),r.rows[0].unit_code as UnitCode);
      if(input.kind!=='CORRECTION'&&quantity===0)bad('INVALID_STOCK','যোগ বা বিয়োগের পরিমাণ শূন্য হতে পারে না',422);
      const after=input.kind==='IN'?before+quantity:input.kind==='OUT'?before-quantity:quantity;
      if(after<0)throw new StockError('INSUFFICIENT_STOCK','পর্যাপ্ত স্টক নেই');
      if(after>MAX_PIECES)throw new StockError('STOCK_OVERFLOW','সর্বোচ্চ স্টক সীমা অতিক্রম করেছে');
      if(after===before)bad('STOCK_UNCHANGED','স্টকে কোনো পরিবর্তন হয়নি',422);
      await assertPhysicalStockAdjustmentAllowed(tx,shopId,productId,after);
      await tx.query('UPDATE catalog_products SET stock_on_hand=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shopId,productId,after]);
      await tx.query(
        'INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [shopId,productId,owner.id,input.kind,after-before,before,after,input.reason]
      );
      const output={ok:true,stockOnHand:after};
      await tx.query('UPDATE idempotency_keys SET response_json=$1 WHERE shop_id=$2 AND action=$3 AND idem_key=$4',[JSON.stringify(output),shopId,action,key]);
      return {...output,replayed:false};
    });
  });
  app.get('/api/shops/:shopId/label-settings',async request=>{
    const {shopId}=idParams.parse(request.params);
    await requireShop(request,shopId,true);
    const row=await pool.query(
      'SELECT label_width_mm,label_height_mm,label_gap_mm,label_margin_mm,label_columns,label_page_format,label_extra_preferences FROM shops WHERE id=$1',[shopId]
    );
    if(!row.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
    const x=row.rows[0];
    const extra=x.label_extra_preferences??{};
    return {widthMm:Number(x.label_width_mm),heightMm:Number(x.label_height_mm),gapMm:Number(x.label_gap_mm),
      marginMm:Number(x.label_margin_mm),columns:x.label_columns,pageFormat:x.label_page_format,
      kind:['CODE128','QR','EAN8','EAN13','UPCA'].includes(extra.kind)?extra.kind:'CODE128',dpi:extra.dpi===300?300:203,
      showTitle:typeof extra.showTitle==='boolean'?extra.showTitle:true,
      showPrice:typeof extra.showPrice==='boolean'?extra.showPrice:true,
      showSku:typeof extra.showSku==='boolean'?extra.showSku:false};
  });
  app.put('/api/shops/:shopId/label-settings',async request=>{
    const {shopId}=idParams.parse(request.params);
    const owner=await requireShop(request,shopId,true);
    requireActive(owner);
    const x=labelPreferencesInput.parse(request.body);
    await scopedTx(shopId,async tx=>{
      const membership=await tx.query(
        "SELECT m.active,m.role,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE",
        [shopId,owner.id]
      );
      if(!membership.rowCount||!membership.rows[0].active||membership.rows[0].role!=='OWNER')
        bad('FORBIDDEN','দোকানের মালিকের অনুমতি নেই',403);
      if(membership.rows[0].subscription_disabled_at || (membership.rows[0].subscription_mode!=='ONGOING'&&membership.rows[0].active_until<=new Date()))
        bad('SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ হয়েছে',403);
      const result=await tx.query(
        'UPDATE shops SET label_width_mm=$2,label_height_mm=$3,label_gap_mm=$4,label_margin_mm=$5,label_columns=$6,label_page_format=$7,label_extra_preferences=$8 WHERE id=$1 RETURNING id',
        [shopId,x.widthMm,x.heightMm,x.gapMm,x.marginMm,x.columns,x.pageFormat,
          JSON.stringify({kind:x.kind,dpi:x.dpi,showTitle:x.showTitle,showPrice:x.showPrice,showSku:x.showSku})]
      );
      if(!result.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'LABEL_PREFERENCES_CHANGED',$3)",
        [shopId,owner.id,JSON.stringify(x)]
      );
    });
    return {ok:true};
  });
  app.get('/api/shops/:shopId/receipt-settings',async request=>{
    const {shopId}=idParams.parse(request.params);
    await requireShop(request,shopId);
    const row=await pool.query(
      'SELECT name,receipt_address,receipt_phone,receipt_footer,receipt_logo_data_url,default_paper,default_template,default_printer_type,paper_template_preferences FROM shops WHERE id=$1',[shopId]
    );
    if(!row.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
    const x=row.rows[0];
    const paper=x.default_paper as PrintPaper;
    return {name:x.name,address:x.receipt_address,phone:x.receipt_phone,
      footer:x.receipt_footer,logoDataUrl:x.receipt_logo_data_url??null,defaultPaper:paper,defaultTemplate:x.default_template??'classic',
      printerType:defaultPrinterForPaper(paper),templatePreferences:resolvedPreferences(x.paper_template_preferences,x.default_template)};
  });
  app.put('/api/shops/:shopId/receipt-settings',async request=>{
    const {shopId}=idParams.parse(request.params);
    const owner=await requireShop(request,shopId,true);
    requireActive(owner);
    const input=profileInput.parse(request.body);
    if(input.printerType&&input.printerType!==defaultPrinterForPaper(input.defaultPaper))
      bad('INCOMPATIBLE_PRINTER','নির্বাচিত প্রিন্টারে এই কাগজ ব্যবহার করা যায় না',422);
    const logo=safeRasterLogo(input.logoDataUrl);
    const requestedPreferences:Partial<Record<PrintPaper,string>>={};
    for(const [paper,template] of Object.entries(input.templatePreferences??{})){
      if(template){
        try{requestedPreferences[paper as PrintPaper]=requiredTemplateForPaper(paper as PrintPaper,template);}
        catch{bad('INCOMPATIBLE_TEMPLATE','কাগজের মাপের সঙ্গে ইনভয়েস ডিজাইনটি মেলে না',422);}
      }
    }
    let requestedTemplate:ReturnType<typeof requiredTemplateForPaper>|undefined;
    if(input.defaultTemplate){
      try{requestedTemplate=requiredTemplateForPaper(input.defaultPaper,input.defaultTemplate);}
      catch{bad('INCOMPATIBLE_TEMPLATE','কাগজের মাপের সঙ্গে ইনভয়েস ডিজাইনটি মেলে না',422);}
    }
    await scopedTx(shopId,async tx=>{
      const membership=await tx.query('SELECT active,role FROM memberships WHERE shop_id=$1 AND user_id=$2 FOR SHARE',[shopId,owner.id]);
      if(!membership.rowCount||!membership.rows[0].active||membership.rows[0].role!=='OWNER')
        bad('FORBIDDEN','দোকানের মালিকের অনুমতি নেই',403);
      const prior=await tx.query('SELECT default_template,paper_template_preferences FROM shops WHERE id=$1 FOR UPDATE',[shopId]);
      if(!prior.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
      const preferences=resolvedPreferences(prior.rows[0].paper_template_preferences,prior.rows[0].default_template);
      for(const [paper,template] of Object.entries(requestedPreferences))
        preferences[paper as PrintPaper]=template as NonNullable<typeof preferences[PrintPaper]>;
      const chosen=requestedTemplate??preferences[input.defaultPaper]??resolvedTemplateForPaper(input.defaultPaper,prior.rows[0].default_template);
      // Legacy clients may still round-trip their old six IDs.
      const storedTemplate=input.defaultTemplate??chosen;
      preferences[input.defaultPaper]=chosen;
      await tx.query(
        'UPDATE shops SET name=$2,receipt_address=$3,receipt_phone=$4,receipt_footer=$5,receipt_logo_data_url=$6,default_paper=$7,default_template=$8,default_printer_type=$9,paper_template_preferences=$10::jsonb WHERE id=$1',
        [shopId,input.name,input.address,input.phone,input.footer,logo,input.defaultPaper,storedTemplate,defaultPrinterForPaper(input.defaultPaper),JSON.stringify(preferences)]
      );
      await tx.query("INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'PRINT_PROFILE_CHANGED',$3::jsonb)",
        [shopId,owner.id,JSON.stringify({paper:input.defaultPaper,template:chosen,printerType:defaultPrinterForPaper(input.defaultPaper)})]);
    });
    return {ok:true};
  });
  app.get('/api/shops/:shopId/walk-in-policy',async request=>{
    const {shopId}=idParams.parse(request.params);
    await requireShop(request,shopId);
    return scopedTx(shopId,async tx=>{
      const row=await tx.query('SELECT walk_in_full_paid_enabled FROM shops WHERE id=$1',[shopId]);
      if(!row.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
      return {enabled:row.rows[0].walk_in_full_paid_enabled===true};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.put('/api/shops/:shopId/walk-in-policy',async request=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    requireActive(actor);
    const data=z.strictObject({enabled:z.boolean()}).parse(request.body);
    return scopedTx(shopId,async tx=>{
      const member=await tx.query(`SELECT m.active,m.role,m.invite_revoked_at,
        s.active_until,s.subscription_mode,s.subscription_disabled_at
        FROM memberships m JOIN shops s ON s.id=m.shop_id
        WHERE m.shop_id=$1 AND m.user_id=$2 FOR UPDATE OF s FOR SHARE OF m`,
        [shopId,actor.id]);
      const m=member.rows[0];
      if(!m||!m.active||m.role!=='OWNER'||m.invite_revoked_at)
        bad('FORBIDDEN','শুধু দোকানের মালিক এই অনুমতি পরিবর্তন করতে পারবেন',403);
      if(m.subscription_disabled_at||
        (m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
        bad('SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে',403);
      const current=await tx.query('SELECT walk_in_full_paid_enabled AS enabled FROM shops WHERE id=$1',[shopId]);
      if(current.rows[0].enabled!==data.enabled){
        await tx.query('UPDATE shops SET walk_in_full_paid_enabled=$2 WHERE id=$1',[shopId,data.enabled]);
        await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,detail)
          VALUES($1,$2,'RETAIL_WALKIN_POLICY_CHANGED',$3::jsonb)`,
          [shopId,actor.id,JSON.stringify({before:current.rows[0].enabled,after:data.enabled})]);
      }
      return {enabled:data.enabled};
    });
  });

  app.post('/api/shops/:shopId/bills', async (request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId);
    requireActive(actor);
    const body=billInput.parse(request.body);
    const loyaltySelected=Boolean(body.loyaltyPricingMode||body.loyaltyRedeemPoints||body.referralCode);
    if(loyaltySelected&&!loyaltyPostingEnabled())
      bad('LOYALTY_NOT_ACTIVATED','লয়্যালটি পোস্টিং এখনো চালু হয়নি',409);
    try{
      assertLoyaltyPricingPrecedence({
        pricingMode:body.loyaltyPricingMode??'STANDARD',
        couponCode:body.couponCode,manualDiscount:body.discount!==undefined,
        pointsToRedeem:body.loyaltyRedeemPoints
      });
    }catch(error){
      if(error instanceof LoyaltyPolicyError)
        bad(error.code,'একই বিলে কুপন, পয়েন্ট, সদস্য মূল্য ও দর-কষাকষির ছাড় একসঙ্গে প্রযোজ্য নয়',422);
      throw error;
    }
    if((body.loyaltyPricingMode||body.referralCode)&&body.customer===null)
      bad('LOYALTY_CUSTOMER_REQUIRED','লয়্যালটির জন্য গ্রাহক নির্বাচন করুন',422);
    if(body.referralCode&&body.couponCode)
      bad('LOYALTY_COUPON_REFERRAL_EXCLUSIVE','রেফারেল ও কুপন একই বিলে দেওয়া যাবে না',422);
    if(body.loyaltyPricingMode==='POINTS'&&!body.loyaltyRedeemPoints)
      bad('LOYALTY_POINTS_REQUIRED','কত পয়েন্ট ব্যবহার করবেন নির্ধারণ করুন',422);
    if(body.loyaltyRedeemPoints&&body.loyaltyPricingMode!=='POINTS')
      bad('LOYALTY_POINTS_MODE_REQUIRED','পয়েন্ট রিডিম মোড নির্বাচন করুন',422);
    const bundleRequested=body.lines.some(line=>line.bundleRecipeId!==undefined);
    // Bundle components and money are expanded and repriced inside the
    // original checkout transaction. An ordinary manual discount or points
    // redemption applies to that verified total, not the browser placeholder.
    // Tier/wholesale unit price overrides still require a distinct approved
    // component-level pricing contract and must remain fail-closed.
    if(bundleRequested&&(body.loyaltyPricingMode==='TIER'||body.loyaltyPricingMode==='WHOLESALE'))
      bad('BUNDLE_MEMBER_UNIT_PRICE_CONFLICT','Bundle-এর সঙ্গে সদস্য/পাইকারি ইউনিট মূল্য একসঙ্গে নয়',422);
    if(body.restaurantTicket&&(body.discount||body.couponCode||body.loyaltyPricingMode||body.loyaltyRedeemPoints||body.referralCode))
      bad('RESTAURANT_BILL_DISCOUNT_UNSUPPORTED','Restaurant টিকিটের সঙ্গে discount/loyalty/coupon এখনো অনুমোদিত নয়',422);
    const saveRequested=body.lines.some(line=>line.saveToCatalog===true);
    if(body.lines.some(l=>l.sellingUnitId&&(l.saveToCatalog||!l.productId)))
      bad('SELLING_UNIT_PRODUCT_REQUIRED','বিক্রয় ইউনিটের জন্য ক্যাটালগ পণ্য প্রয়োজন',422);
    if(body.lines.some(l=>l.sellingUnitId)&&
      (body.loyaltyPricingMode==='TIER'||body.loyaltyPricingMode==='WHOLESALE'))
      bad('SELLING_UNIT_LOYALTY_CONFLICT','সদস্য/পাইকারি মূল্য ও ইউনিট মূল্য একসঙ্গে নয়',422);
    if(saveRequested&&actor.role!=='OWNER')
      bad('CATALOG_SAVE_OWNER_ONLY','শুধু দোকানের মালিক বিলের সঙ্গে নতুন পণ্য সেভ করতে পারবেন',403);
    if(body.lines.some(line=>line.saveToCatalog&&(line.productId||line.description.length>160)))
      bad('INVALID_CATALOG_SAVE','সেভ করতে ১৬০ অক্ষরের মধ্যে নতুন পণ্যের নাম দিন',422);
    let computed=calculateLines(body.lines as BillLine[]);
    let discount=calculateBillDiscount(computed.totalMinor,body.discount);
    if(body.couponCode){
      if(!g11CouponPostingEnabled())
        bad('G11_COUPON_POSTING_DISABLED','কুপন বিলিং এখনো চালু হয়নি',409);
      if(body.discount)bad('G11_COUPON_CANNOT_STACK','ম্যানুয়াল ডিসকাউন্টের সঙ্গে কুপন একসঙ্গে ব্যবহার করা যাবে না',422);
      if(body.customer===null)bad('G11_COUPON_REQUIRES_CUSTOMER','কুপন ব্যবহারের জন্য গ্রাহক নির্বাচন করুন',422);
    }
    const paymentsTotal=body.payments.reduce((s,p)=>s+BigInt(p.amountMinor),0n);
    const key=request.headers['idempotency-key'];
    if (typeof key!=='string' || !/^[A-Za-z0-9_-]{16,100}$/.test(key)) bad('IDEMPOTENCY_REQUIRED','বিলের নিরাপদ রিকোয়েস্ট আইডি নেই',422);
    const action='post_bill_'+actor.id;
    const hash=createHash('sha256').update(JSON.stringify({lines:computed.lines.map((line,i)=>({...line,productId:body.lines[i].productId??null,sellingUnitId:body.lines[i].sellingUnitId??null,sellingPriceMode:body.lines[i].sellingPriceMode??null,
         bundleRecipeId:body.lines[i].bundleRecipeId??null,
         bundleRecipeVersion:body.lines[i].bundleRecipeVersion??null,
         bundleQuantity:body.lines[i].bundleQuantity??null,
         scaleBarcode:body.lines[i].scaleBarcode??null,
         serialNumbers:body.lines[i].serialNumbers??[],...(body.lines[i].physicalPackIds?{physicalPackIds:[...body.lines[i].physicalPackIds].sort()}:{}),saveToCatalog:body.lines[i].saveToCatalog===true})),payments:body.payments,discount:body.discount??null,taxConfirmation:body.taxConfirmation,customer:body.customer,
      ...(body.couponCode?{couponCode:body.couponCode}:{}),
      sourceLocationId:body.sourceLocationId??null,
      ...(body.restaurantTicket?{restaurantTicket:body.restaurantTicket}:{}),
      ...(loyaltySelected?{loyaltyPricingMode:body.loyaltyPricingMode??null,
        loyaltyRedeemPoints:body.loyaltyRedeemPoints??null,referralCode:body.referralCode??null}:{})})).digest('hex');
    const couponPostingTx=body.couponCode?scopedG11CouponCheckoutTx:scopedTx;
    const result=await couponPostingTx(shopId,async tx=>{
      // Revalidate membership and subscription while holding shop row lock.
      const lock=await tx.query('SELECT active_until,subscription_mode,subscription_disabled_at,walk_in_full_paid_enabled FROM shops WHERE id=$1 FOR SHARE',[shopId]);
      const member=await tx.query('SELECT active,role FROM memberships WHERE shop_id=$1 AND user_id=$2 AND invite_revoked_at IS NULL FOR SHARE',[shopId,actor.id]);
      if (!member.rowCount || !member.rows[0].active) bad('FORBIDDEN','অনুমতি বাতিল হয়েছে',403);
      if(saveRequested&&member.rows[0].role!=='OWNER')
        bad('CATALOG_SAVE_OWNER_ONLY','বিলের সঙ্গে পণ্য সেভ করার মালিকের অনুমতি বাতিল হয়েছে',403);
      if (!lock.rowCount || lock.rows[0].subscription_disabled_at ||
        (lock.rows[0].subscription_mode!=='ONGOING'&&lock.rows[0].active_until<=new Date()))
        bad('SUBSCRIPTION_EXPIRED','মেয়াদ শেষ হয়েছে',403);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shopId,action,key]);
      if (idem.rows[0].request_hash!==hash) bad('IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডিতে ভিন্ন বিল পাঠানো হয়েছে',409);
      if (idem.rows[0].response_json) return {...idem.rows[0].response_json,replayed:true};
      const restaurantActor=body.restaurantTicket?{
        id:actor.id,shopId,role:actor.role,sessionHash:request.cookies[cookieName]?sessionTokenHash(request.cookies[cookieName]!):''}:null;
      const restaurantLinked=body.restaurantTicket&&restaurantActor
        ?await prepareRestaurantBillLinkTx(tx,restaurantActor,body.restaurantTicket,body.lines):null;
      // Resolve selected unit pricing under this SAME authorized posting transaction.
      // The browser's price is only a stale-quote check, never the charged authority.
      const expansion=await expandMixedBundleCheckoutTx(tx,actor,body.lines);
      const effectiveLines=expansion.lines;
      // This original checkout is the only financial authority. Block any
      // published Restaurant recipe item here, including sales submitted
      // without Restaurant Ticket linkage (no bypass via ordinary POS).
      const restaurantRecipePrepared=await assertRestaurantRecipeSaleSafeTx(
        tx,shopId,effectiveLines.map(l=>l.productId),restaurantLinked?.ticketId);
      const scaleVerified=await Promise.all(effectiveLines.map(line=>
        validateScaleInvoiceLineTx(tx,shopId,line)));
      const pricedLines=await resolveSellingUnitCheckoutLinesTx(tx,shopId,actor.id,effectiveLines);
      computed=calculateLines(pricedLines);
      discount=calculateBillDiscount(computed.totalMinor,body.discount);
      // Standard checkout preserves its existing transaction and pricing.
      // Coupon checkout resolves a real active customer before locking its
      // offer, then calculates the ONLY server-authoritative discount.
      if(body.customer===null&&!lock.rows[0].walk_in_full_paid_enabled)
        bad('WALKIN_DISABLED','এই দোকানে নাম ছাড়া Walk-in বিল অনুমোদিত নয়',403);
      if(serialPostingEnabled()){
        const ids=[...new Set(body.lines.flatMap(line=>line.productId?[line.productId]:[]))].sort();
        if(ids.length){
          const scoped=await tx.query('SELECT id FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[])',
            [shopId,ids]);
          if(scoped.rowCount!==ids.length)
            bad('PRODUCT_NOT_FOUND_IN_SHOP','পণ্যটি এই দোকানের ক্যাটালগে নেই',422);
        }
      }
      const customer=body.customer===null?null:await resolveCheckoutCustomer(tx,shopId,body.customer);
      let finalDiscount=discount;
      let loyaltyRedemption:LoyaltyRedemption|null=null;
      let loyaltyPrices:LoyaltyPriceLine[]=[];
      const loyaltyPolicy=customer&&loyaltyPostingEnabled()&&!body.couponCode
        ?await readLoyaltyPolicyTx(tx,shopId):null;
      const loyaltyMember=customer&&loyaltyPolicy?.enabled
        ?await readLoyaltyMembershipTx(tx,shopId,customer.id):null;
      if(loyaltySelected&&(!loyaltyPolicy?.enabled||!loyaltyMember))
        bad('LOYALTY_MEMBERSHIP_REQUIRED','এই গ্রাহকের সক্রিয় লয়্যালটি সদস্যপদ নেই',409);
      if((body.loyaltyPricingMode==='TIER'||body.loyaltyPricingMode==='WHOLESALE')&&customer){
        if(body.lines.some(line=>!line.productId||line.saveToCatalog))
          bad('LOYALTY_PRODUCT_REQUIRED','সদস্য মূল্যের জন্য ক্যাটালগের পণ্য বেছে নিন',422);
        const ids=[...new Set(body.lines.map(line=>line.productId!))];
        loyaltyPrices=await quoteLoyaltyProductPricesTx(
          tx,shopId,customer.id,body.loyaltyPricingMode,ids);
        for(const line of body.lines){
          const price=loyaltyPrices.find(x=>x.productId===line.productId);
          if(!price||BigInt(price.appliedUnitPriceMinor)!==BigInt(line.unitPriceMinor))
            bad('LOYALTY_PRICE_STALE','সদস্য মূল্য বদলেছে; নতুন মূল্য নিয়ে আবার বিল দিন',409);
        }
      }
      if(body.loyaltyPricingMode==='POINTS'&&customer){
        loyaltyRedemption=await planLoyaltyRedemptionTx(
          tx,{shopId,userId:actor.id,role:actor.role},customer.id,
          body.loyaltyRedeemPoints!,String(computed.totalMinor));
        const amount=Number(loyaltyRedemption.discountMinor);
        if(!Number.isSafeInteger(amount))
          bad('LOYALTY_AMOUNT_UNSAFE','পয়েন্টের ছাড় নিরাপদ সীমায় নেই',422);
        finalDiscount={
          subtotalMinor:computed.totalMinor,discountMinor:amount,
          netSubtotalMinor:computed.totalMinor-amount,
          discountMode:'FIXED' as const,discountRateBps:0
        };
      }
      let couponClaim:{offerId:string;discountMinor:string}|null=null;
      if(body.couponCode){
        if(customer===null)throw new HttpError(422,'G11_COUPON_REQUIRES_CUSTOMER','গ্রাহকের পরিচয় নেই');
        // Scoped coupon lines are server-expanded and server-priced: never use
        // browser bundle placeholders or old cart amounts as eligibility facts.
        let couponTargetLines;
        try{
          couponTargetLines=couponLinesFromCanonicalCheckout(effectiveLines,computed.lines,computed.totalMinor);
        }catch(error){
          if(error instanceof CouponCanonicalMoneyError)
            bad(error.code,'বিলের লাইনের পরিমাণ ও কুপন হিসাব মিলছে না',409);
          throw error;
        }
        const quote=await quoteG11CouponInCheckoutTx(tx,{
          userId:actor.id,shopId,role:actor.role
        },{
          customerId:customer.id,code:body.couponCode,
          authoritativeSubtotalMinor:String(computed.totalMinor),
          authoritativeEligibleSubtotalMinor:String(computed.totalMinor),
          // Resolve targeting from the already calculated canonical bill lines.
          // The coupon repository locks and validates category/product identity
          // inside this transaction; the browser never supplies eligible money.
          authoritativeLines:couponTargetLines,
          existingManualDiscountMinor:'0'
        });
        if(!quote.quote.eligible)
          bad('G11_COUPON_'+quote.quote.reason,'এই কুপনটি বর্তমান বিলে প্রযোজ্য নয়',409);
        const applied=Number(quote.quote.discountMinor);
        finalDiscount={
          subtotalMinor:computed.totalMinor,discountMinor:applied,
          netSubtotalMinor:computed.totalMinor-applied,
          discountMode:'FIXED' as const,discountRateBps:0
        };
        couponClaim={offerId:quote.offer.id,discountMinor:quote.quote.discountMinor};
      }
      // Tax is forcibly unavailable in production. QA uses the current locked
      // shop policy and explicit server-issued confirmation before any invoice write.
      const taxQuote=taxQaActivationAvailable()
        ?await prepareTaxCheckout(tx,shopId,finalDiscount.netSubtotalMinor,body.taxConfirmation)
        :quoteTax(finalDiscount.netSubtotalMinor,{enabled:false,rateBps:0,version:'0'});
      if(!taxQaActivationAvailable())confirmTaxQuote(taxQuote,body.taxConfirmation);
      if(paymentsTotal!==BigInt(taxQuote.totalMinor))bad('PAYMENT_MISMATCH','বিলের মোট ও পরিশোধের পরিমাণ সমান নয়',422);
      const g16Source=await prepareG16ImmediateFinanceSourceTx(tx,shopId,actor,
        request.cookies[cookieName]?sessionTokenHash(request.cookies[cookieName]!):null,
        body.sourceLocationId);
      const seq=await tx.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1) ON CONFLICT(shop_id) DO UPDATE SET last_number=invoice_sequences.last_number+1 RETURNING last_number',[shopId]);
      const no=seq.rows[0].last_number;
      const invoiceValues=[shopId,no,actor.id,taxQuote.totalMinor,finalDiscount.discountMinor,finalDiscount.discountMode,finalDiscount.discountRateBps,customer?.id??null,customer?.name??null,customer?.phone??null,customer?.address??null];
      const inv=await tx.query(g16Source
        ?'INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,discount_minor,discount_mode,discount_rate_bps,customer_id,customer_name,customer_phone,customer_address,issue_branch_id) VALUES($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,created_at'
        :'INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,discount_minor,discount_mode,discount_rate_bps,customer_id,customer_name,customer_phone,customer_address) VALUES($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,created_at',
        g16Source?[...invoiceValues,g16Source.branchId]:invoiceValues);
      const billId=inv.rows[0].id;
      for(const bundle of expansion.groups){
        await tx.query(
          `INSERT INTO bundle_invoice_groups
            (id,shop_id,invoice_id,recipe_id,recipe_version,bundle_quantity,
             bundle_unit_price_minor,bundle_total_minor,snapshot_json)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
          [bundle.groupId,shopId,billId,bundle.snapshot.recipeId,
           bundle.snapshot.recipeVersion,bundle.snapshot.bundleQuantity,
           bundle.snapshot.unitPriceMinor,bundle.snapshot.totalMinor,
           JSON.stringify(bundle.snapshot)]);
      }
      const stockLines=[];
      for (const [i,line] of computed.lines.entries()) {
        const snapshot=pricedLines[i].sellingSnapshot;
        const bundle=effectiveLines[i].bundleAuthority;
        const saved=snapshot?await tx.query(
          `INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,
            product_id,unit_code,selling_unit_id,selling_unit_code,selling_quantity,selling_factor,
            selling_unit_price_minor,selling_price_tier,selling_unit_version,base_stock_units)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,
             (SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),$9,$10,$11,$12,$13,$14,$15,$16)
           RETURNING id`,
          [shopId,billId,i+1,line.description,line.quantity,line.unitPriceMinor,line.lineTotalMinor,
           effectiveLines[i].productId,snapshot.sellingUnitId,snapshot.sellingUnitCode,snapshot.sellingQuantity,
           snapshot.sellingFactor,snapshot.sellingUnitPriceMinor,snapshot!.sellingPriceTier,
           snapshot.sellingUnitVersion,snapshot.baseStockUnits]
        ):bundle?await tx.query(
          `INSERT INTO invoice_lines(
            shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,
            product_id,unit_code,bundle_group_id,bundle_component_index,bundle_unit_id,
            bundle_base_factor,bundle_base_units)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,
             (SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),
             $9,$10,$11,$12,$13) RETURNING id`,
          [shopId,billId,i+1,line.description,line.quantity,line.unitPriceMinor,line.lineTotalMinor,
           effectiveLines[i].productId,bundle.groupId,bundle.componentIndex,bundle.sellingUnitId,
           bundle.baseFactor,bundle.baseUnits]
        ):scaleVerified[i]?await tx.query(
          `INSERT INTO invoice_lines(
             shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,
             product_id,unit_code,scale_barcode_hash,scale_format_prefix,scale_plu,scale_base_units)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,
              (SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),
              $9,$10,$11,$12) RETURNING id`,
          [shopId,billId,i+1,line.description,line.quantity,line.unitPriceMinor,line.lineTotalMinor,
           effectiveLines[i].productId,scaleVerified[i]!.barcodeHash,
           scaleVerified[i]!.formatPrefix,scaleVerified[i]!.plu,scaleVerified[i]!.baseUnits]
        ):await tx.query(
          'INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,unit_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,COALESCE((SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),\'PCS\')) RETURNING id',
          [shopId,billId,i+1,line.description,line.quantity,line.unitPriceMinor,line.lineTotalMinor,effectiveLines[i].productId??null]
        );
        stockLines.push({invoiceLineId:saved.rows[0].id,productId:effectiveLines[i].productId,
          description:line.description,quantity:line.quantity,
          sellingFactor:snapshot?.sellingFactor??bundle?.baseFactor,sellingUnitId:snapshot?.sellingUnitId,serialNumbers:effectiveLines[i].serialNumbers,physicalPackIds:effectiveLines[i].physicalPackIds});
      }
      if(loyaltyPrices.length&&customer){
        for(const [index,line] of body.lines.entries()){
          const price=loyaltyPrices.find(x=>x.productId===line.productId)!;
          await tx.query(`INSERT INTO g11_invoice_price_snapshots(
            shop_id,invoice_id,line_no,customer_id,product_id,pricing_mode,customer_tier,
            customer_group,list_unit_price_minor,applied_unit_price_minor)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[
              shopId,billId,index+1,customer.id,price.productId,
              price.pricingMode,price.tier,price.customerGroup,
              price.listUnitPriceMinor,price.appliedUnitPriceMinor]);
        }
      }
      // Only an original, fully prepared and GL-backed Restaurant Ticket can
      // bypass the PCS invoice-line stock writer for untracked Menu Products.
      // Its raw ingredients were already consumed at Kitchen PREPARED; do not
      // fabricate Menu Product SALE or debit those ingredients a second time.
      const checkoutSessionHash=request.cookies[cookieName]
        ?sessionTokenHash(request.cookies[cookieName]!):null;
      const g16Context=restaurantRecipePrepared&&restaurantLinked
        ?await attestG16PreparedRestaurantMenuTx(tx,shopId,actor,checkoutSessionHash,
          billId,body.sourceLocationId,g16Source,restaurantLinked.ticketId,stockLines)
        :await maybePostG16ImmediateSaleTx(tx,shopId,actor,checkoutSessionHash,
          billId,body.sourceLocationId,stockLines);
      if(!g16Context)
        await applyReservationAwareImmediateSale(tx,shopId,actor.id,stockLines);
      await allocateCanonicalInvoiceSerials(tx,shopId,actor.id,stockLines,false,new Date(inv.rows[0].created_at),g16Context);
      // Catalog inserts share the posted invoice transaction: either both commit or neither.
      // An unlisted item never deducts stock; newly remembered products start untracked at zero.
      // Concurrent same-name saves use the existing unique (shop_id,lower(name)) index.
      let catalogSavedCount=0;
      for(const [i,line] of computed.lines.entries()){
        if(!effectiveLines[i].saveToCatalog)continue;
        const inserted=await tx.query<{id:string}>(
          'INSERT INTO catalog_products(shop_id,name,unit_price_minor,active,track_stock,stock_on_hand) VALUES($1,$2,$3,true,false,0) ON CONFLICT DO NOTHING RETURNING id',
          [shopId,line.description,line.unitPriceMinor]
        );
        if(!inserted.rowCount){
          const prior=await tx.query('SELECT id,active FROM catalog_products WHERE shop_id=$1 AND lower(name)=lower($2)',[shopId,line.description]);
          if(!prior.rowCount||!prior.rows[0].active)
            bad('CATALOG_SAVE_CONFLICT','পণ্যটি বন্ধ বা অন্যভাবে সংরক্ষিত; সেভ অপশন বাদ দিয়ে বিল করুন',409);
          continue; // Reuse the existing active catalog item; never overwrite its selling price.
        }
        catalogSavedCount++;
        await tx.query(
          "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'BILL_CATALOG_PRODUCT_SAVED',$3,$4::jsonb)",
          [shopId,actor.id,inserted.rows[0].id,JSON.stringify({invoiceId:billId,lineNo:i+1})]
        );
      }
      if(taxQuote.enabled)await persistInvoiceTaxSnapshot(tx,shopId,billId,taxQuote);
      for (const payment of body.payments) {
        const paymentValues=[shopId,billId,payment.method,payment.amountMinor];
        const saved=await tx.query(
          g16Source
            ?'INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,received_at,received_on) VALUES($1,$2,$3,$4,$5,$6,transaction_timestamp(),(transaction_timestamp() AT TIME ZONE \'Asia/Dhaka\')::date) RETURNING id'
            :'INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,$3,$4) RETURNING id',
          g16Source?[...paymentValues,g16Source.branchId,actor.id]:paymentValues);
        await stampG16OriginalPaymentTx(tx,shopId,saved.rows[0].id,g16Context);
        if(payment.method==='CASH'&&payment.amountMinor>0)
          await attributePostedCashPayment(tx,shopId,actor.id,saved.rows[0].id,payment.amountMinor,'CASH_SALE');
      }
      await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id) VALUES($1,$2,'BILL_POSTED',$3)",[shopId,actor.id,billId]);
      if(couponClaim&&body.couponCode&&customer){
        await recordG11CouponRedemptionTx(tx,{
          userId:actor.id,shopId,role:actor.role
        },{
          shopId,customerId:customer.id,code:body.couponCode,idempotencyKey:key as string
        },couponClaim.offerId,billId,couponClaim.discountMinor);
      }
      // No second bill/payment transaction: points and referral evidence commit
      // with the original invoice+stock+payment+idempotency or all roll back.
      let loyaltyEvidence:{pointsEarned:string;pointsRedeemed:string;referralRewarded:boolean}|null=null;
      if(customer&&loyaltyMember&&loyaltyPolicy?.enabled&&!body.couponCode){
        loyaltyEvidence=await recordLoyaltyCheckoutTx(tx,{
          shopId,userId:actor.id,role:actor.role
        },{
          invoiceId:billId,customerId:customer.id,netPaidMinor:String(taxQuote.totalMinor),
          redemption:loyaltyRedemption,referralCode:body.referralCode
        });
      }
      // Transactional SMS is a separately reviewed, disabled-by-default outbox.
      // This enqueue shares the original invoice/payment/stock transaction.
      if(await shopCommerceCapabilityEnabled(tx,shopId,'TRANSACTIONAL_SMS'))
        await enqueueSaleConfirmation(tx,shopId,billId);
      if(restaurantLinked&&restaurantActor)
        await finishRestaurantBillLinkTx(tx,restaurantActor,restaurantLinked,billId);
      const output={id:billId,number:String(no).padStart(6,'0'),status:'POSTED',totalMinor:taxQuote.totalMinor,paidMinor:taxQuote.totalMinor,issuedAt:inv.rows[0].created_at,catalogSavedCount,
        ...(loyaltyEvidence?{loyalty:loyaltyEvidence}:{})};
      await tx.query('UPDATE idempotency_keys SET response_json=$1 WHERE shop_id=$2 AND action=$3 AND idem_key=$4',[JSON.stringify(output),shopId,action,key]);
      return output;
    });
    return reply.code(result.replayed?200:201).send(result);
  });
  // A13: read-only, actor- and shop-scoped receipt check after lost HTTP
  // acknowledgement. NOT_OBSERVED is intentionally not called ROLLED_BACK.
  // A retry is permitted only with the original key AND exact original body.
  app.get('/api/shops/:shopId/bills/request-status/:requestKey',{
    config:{rateLimit:{max:30,timeWindow:'1 minute'}}
  },async(request,reply)=>{
    const {shopId,requestKey}=z.object({
      shopId:uuid,
      requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)
    }).parse(request.params);
    const actor=await requireShop(request,shopId);
    requireActive(actor);
    const evidence=await scopedTx(shopId,async tx=>{
      const member=await tx.query(
        'SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND active=true AND invite_revoked_at IS NULL',
        [shopId,actor.id]);
      if(!member.rowCount)bad('FORBIDDEN','অনুমতি বাতিল হয়েছে',403);
      const proof=await tx.query(
        'SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
        [shopId,'post_bill_'+actor.id,requestKey]);
      const ledger=proof.rows[0]??null;
      let bill=null;
      if(ledger?.response_json && typeof ledger.response_json==='object' &&
         typeof ledger.response_json.id==='string') {
        const rows=await tx.query(
          'SELECT id,status FROM invoices WHERE shop_id=$1 AND id=$2 AND cashier_user_id=$3',
          [shopId,ledger.response_json.id,actor.id]);
        bill=rows.rows[0]??null;
      }
      return resolveBillRecoveryEvidence(ledger,bill);
    },{isolation:'REPEATABLE READ',readOnly:true});
    return reply.header('Cache-Control','no-store').send(evidence);
  });
  app.get('/api/shops/:shopId/bills/:billId',async(request)=>{
    const p=billParams.parse(request.params);
    const actor=await requireShop(request,p.shopId);
    const result=await loadBill(actor,p.billId);
    if(!result) bad('NOT_FOUND','বিল পাওয়া যায়নি',404);
    return result;
  });
  // Own historical receipts are read-only; the generic detail route and refund writer retain their original day policy.
  app.get('/api/shops/:shopId/bills/:billId/receipt',async(request,reply)=>{
    reply.header('cache-control','private, no-store');
    const p=billParams.parse(request.params);
    const actor=await requireShop(request,p.shopId);
    const result=await loadBill(actor,p.billId,true);
    if(!result) bad('NOT_FOUND','বিল পাওয়া যায়নি',404);
    return result;
  });
  app.get('/api/shops/:shopId/my/today',async(request)=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId);
    const {from,until,date}=shopToday();
    return scopedTx(shopId,async tx=>{
      const r=await tx.query(
        "SELECT id,invoice_no,status,total_minor,paid_minor,created_at FROM invoices WHERE shop_id=$1 AND cashier_user_id=$2 AND created_at >= $3 AND created_at < $4 ORDER BY created_at DESC LIMIT 150",
        [shopId,actor.id,from,until]
      );
      const totals=await tx.query(
        "SELECT COUNT(*) FILTER(WHERE status='POSTED')::int AS count,COALESCE(SUM(total_minor) FILTER(WHERE status='POSTED'),0)::bigint AS total FROM invoices WHERE shop_id=$1 AND cashier_user_id=$2 AND created_at >= $3 AND created_at < $4",
        [shopId,actor.id,from,until]
      );
      return {date,count:totals.rows[0].count,totalMinor:reportMinor(totals.rows[0].total),bills:r.rows.map(formatInvoice)};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  // Own-bill history stays scoped to the authenticated cashier.
  // Shop-wide finance totals remain restricted to owner-only /reports.
  app.get('/api/shops/:shopId/my/bills',async(request)=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId);
    const {from,to,q}=z.object({
      from:z.string(),to:z.string(),q:z.string().trim().regex(/^\d{1,18}$/).optional()
    }).parse(request.query);
    const range=dateWindow(from,to);
    return scopedTx(shopId,async tx=>{
      const result=await tx.query(
        "SELECT id,invoice_no,status,total_minor,paid_minor,created_at FROM invoices WHERE shop_id=$1 AND cashier_user_id=$2 AND created_at >= $3 AND created_at < $4 AND ($5::text IS NULL OR lpad(invoice_no::text,greatest(length(invoice_no::text),6),'0') LIKE '%' || $5::text || '%') ORDER BY created_at DESC,id DESC LIMIT 151",
        [shopId,actor.id,range.begin,range.endExclusive,q??null]
      );
      const truncated=result.rows.length>150;
      return {from,to,truncated,bills:result.rows.slice(0,150).map(formatInvoice)};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/reports',async(request)=>{
    const {shopId}=idParams.parse(request.params);
    await requireShop(request,shopId,true);
    const {from,to}=z.object({from:z.string(),to:z.string()}).parse(request.query);
    const range=dateWindow(from,to);
    return scopedTx(shopId,async tx=>{
      const list=await tx.query(
        "SELECT i.*,u.display_name AS cashier_name FROM invoices i JOIN users u ON u.id=i.cashier_user_id WHERE i.shop_id=$1 AND i.created_at >= $2 AND i.created_at < $3 ORDER BY i.created_at DESC LIMIT 500",
        [shopId,range.begin,range.endExclusive]
      );
      const totals=await tx.query(
        "SELECT COUNT(*) FILTER(WHERE status='POSTED')::int AS count,COALESCE(SUM(total_minor) FILTER(WHERE status='POSTED'),0)::bigint AS total,COUNT(*) FILTER(WHERE status='VOIDED')::int AS void_count,COUNT(*) FILTER(WHERE status='REFUNDED')::int AS refund_count,COALESCE(SUM(total_minor) FILTER(WHERE status='REFUNDED'),0)::bigint AS refund_minor,COALESCE(SUM(total_minor::numeric) FILTER(WHERE status IN ('POSTED','REFUNDED')),0)::text AS gross_issued_minor FROM invoices WHERE shop_id=$1 AND created_at >= $2 AND created_at < $3",
        [shopId,range.begin,range.endExclusive]
      );
      const byCashier=await tx.query(
        "SELECT i.cashier_user_id,u.display_name,COUNT(*) FILTER(WHERE i.status='POSTED')::int AS count,COALESCE(SUM(i.total_minor) FILTER(WHERE i.status='POSTED'),0)::bigint AS total FROM invoices i JOIN users u ON u.id=i.cashier_user_id WHERE i.shop_id=$1 AND i.created_at >= $2 AND i.created_at < $3 GROUP BY i.cashier_user_id,u.display_name ORDER BY total DESC",
        [shopId,range.begin,range.endExclusive]
      );
      const byPayment=await tx.query(
        "SELECT p.method,COALESCE(SUM(p.amount_minor),0)::bigint AS total FROM invoice_payments p JOIN invoices i ON i.id=p.invoice_id AND i.shop_id=p.shop_id WHERE p.shop_id=$1 AND COALESCE(p.received_on,(i.created_at AT TIME ZONE 'Asia/Dhaka')::date) >= ($2::timestamptz AT TIME ZONE 'Asia/Dhaka')::date AND COALESCE(p.received_on,(i.created_at AT TIME ZONE 'Asia/Dhaka')::date) < ($3::timestamptz AT TIME ZONE 'Asia/Dhaka')::date GROUP BY p.method",
        [shopId,range.begin,range.endExclusive]
      );
      const refundEvents=await tx.query(
        "SELECT COUNT(*) FILTER(WHERE method<>'EXCHANGE_CREDIT')::int AS count,COALESCE(SUM(amount_minor) FILTER(WHERE method<>'EXCHANGE_CREDIT'),0)::bigint AS total FROM refund_records WHERE shop_id=$1 AND recorded_at >= $2 AND recorded_at < $3",
        [shopId,range.begin,range.endExclusive]
      );
      const byRefundMethod=await tx.query(
        "SELECT method,COALESCE(SUM(amount_minor),0)::bigint AS total FROM refund_records WHERE shop_id=$1 AND recorded_at >= $2 AND recorded_at < $3 GROUP BY method ORDER BY method",
        [shopId,range.begin,range.endExclusive]
      );
      const creditEvents=await tx.query(
        "SELECT (COALESCE((SELECT SUM(credit_minor::numeric) FROM invoice_order_returns WHERE shop_id=$1 AND recorded_at >= $2 AND recorded_at < $3),0)+COALESCE((SELECT SUM(credit_minor::numeric) FROM invoice_order_partial_returns WHERE shop_id=$1 AND recorded_at >= $2 AND recorded_at < $3),0))::text AS total",
        [shopId,range.begin,range.endExclusive]
      );
      // Current outstanding is all-time POSTED receivable, not a period cashflow.
      // Additive returns/credits are projection-only and never rewrite posted rows.
      const outstanding=await tx.query(`
        SELECT COALESCE(SUM(i.total_minor::numeric-i.paid_minor::numeric
          -COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_returns r
            WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)
          -COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_partial_returns r
            WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)
          +COALESCE((SELECT SUM(r.amount_minor::numeric) FROM refund_records r
            WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)),0)::text AS due
        FROM invoices i WHERE i.shop_id=$1 AND i.status='POSTED'`,[shopId]);
      // Server-side daily totals include ALL posted invoices, not just the first 500 displayed.
      // Group by the same Bangladesh-local calendar day used for dateWindow.
      const byDay=await tx.query(
        "SELECT to_char((created_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS day,COUNT(*)::int AS count,COALESCE(SUM(total_minor),0)::bigint AS total FROM invoices WHERE shop_id=$1 AND status='POSTED' AND created_at >= $2 AND created_at < $3 GROUP BY 1 ORDER BY 1 ASC",
        [shopId,range.begin,range.endExclusive]
      );
      // Keep original invoice paid/due (including exchange offsets) intact; only
      // actual money-flow fields exclude the paired noncash EXCHANGE_CREDIT legs.
      const splitPayments=splitRecordedExchangeMethods(byPayment.rows.map(x=>({method:x.method,totalMinor:reportMinor(x.total)})));
      const splitRefunds=splitRecordedExchangeMethods(byRefundMethod.rows.map(x=>({method:x.method,totalMinor:reportMinor(x.total)})));
      const paymentMethods=splitPayments.actual,refundMethods=splitRefunds.actual;
      const collectedMinor=reportMinor(paymentMethods.reduce((sum,row)=>sum+BigInt(row.totalMinor),0n));
      const refundRecordedMinor=reportMinor(refundEvents.rows[0].total);
      const outstandingMinor=reportMinor(outstanding.rows[0].due);
      if(outstandingMinor<0)bad('REPORT_DUE_INTEGRITY','বকেয়া হিসাব যাচাই করা যায়নি',409);
      return {
        from,to,count:totals.rows[0].count,totalMinor:reportMinor(totals.rows[0].total),
        grossIssuedMinor:reportMinor(totals.rows[0].gross_issued_minor),
        outstandingMinor,creditAdjustedMinor:reportMinor(creditEvents.rows[0].total),
        voidCount:totals.rows[0].void_count,
        // These two legacy fields count REFUNDED invoices by their original issuance date.
        refundCount:totals.rows[0].refund_count,refundedMinor:reportMinor(totals.rows[0].refund_minor),
        // Separate cash-flow evidence from issue-date sales; refunds are recorded-only,
        // never assumed to have moved money at the bank or mobile provider.
        collectedMinor,
        refundRecordedCount:refundEvents.rows[0].count,refundRecordedMinor,
        refundRecordedOnly:true,byRefundMethod:refundMethods,
        // The additive field is derived from the existing query results to
        // avoid a second DB read, extra latency or a different report snapshot.
        recordedFlow:recordedFlowFromSnapshot(collectedMinor,refundRecordedMinor,paymentMethods,refundMethods,
          splitPayments.internalMinor,splitRefunds.internalMinor),
        internalCreditAppliedMinor:splitPayments.internalMinor,
        internalCreditReleasedMinor:splitRefunds.internalMinor,
        byCashier:byCashier.rows.map(x=>({cashierId:x.cashier_user_id,name:x.display_name,count:x.count,totalMinor:reportMinor(x.total)})),
        byPayment:paymentMethods,
        byDay:byDay.rows.map(x=>({date:x.day,count:x.count,totalMinor:reportMinor(x.total)})),
        bills:list.rows.map(x=>({...formatInvoice(x),cashierName:x.cashier_name})),
        truncated:list.rowCount===500
      };
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  // Event-date export complements (does not change) the existing issue-date sales CSV.
  // Collection, refund, paid expense and non-cash credit stay distinct.
  app.get('/api/shops/:shopId/reports/events.csv',async(request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    const member=await requireShop(request,shopId,true);
    const {from,to}=z.object({from:z.string(),to:z.string()}).parse(request.query);
    dateWindow(from,to);
    const events=await scopedTx(shopId,async tx=>{
      const allowed=await tx.query(
        "SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND role='OWNER' AND active=true AND invite_revoked_at IS NULL",
        [shopId,member.id]);
      if(!allowed.rowCount)bad('FORBIDDEN','শুধু মালিক রিপোর্ট দেখতে পারবেন',403);
      await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[request.cookies[cookieName]??'']);
      return financialEventsForExport(tx,shopId,from,to);
    },{isolation:'REPEATABLE READ',readOnly:true});
    if(events.length>10000)bad('EXPORT_TOO_LARGE','১০,০০০ ইভেন্টের বেশি; তারিখ সীমিত করুন',422);
    const csv=makeCsv([
      ['Event Date (Asia/Dhaka)','Event Type','Event ID','Invoice Number','Customer / Expense',
       'Method','Collected (poisha)','Refund Recorded (poisha)','Expense Paid (poisha)',
       'Noncash Credit Adjustment (poisha)','Recorded At (UTC)','External Provider Reversal',
        'Signed Internal Exchange Allocation (poisha)','Payroll Recorded Outflow Adjustment (signed poisha)','Payroll Expense Accrual Adjustment (signed poisha)'],
      ...events.map(e=>[e.event_day,e.kind,e.source_id,e.invoice_no??'',e.description??'',
        e.method??'',e.collection_minor,e.refund_minor,e.expense_minor,e.credit_minor,
        new Date(e.recorded_at).toISOString(),e.kind==='REFUND_RECORDED'?'NOT_EXECUTED_BY_APP':'NOT_APPLICABLE',
        e.internal_allocation_minor,e.payroll_cash_minor??'0',e.payroll_expense_adjustment_minor??'0'])
    ]);
    return reply.header('content-type','text/csv; charset=utf-8')
      .header('content-disposition','attachment; filename="ozzyl-financial-events-'+from+'-to-'+to+'.csv"')
      .header('cache-control','private, no-store').send(csv);
  });
  app.get('/api/shops/:shopId/reports/export.csv', async (request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    const member=await requireShop(request,shopId,true);
    const {from,to}=z.object({from:z.string(),to:z.string()}).parse(request.query);
    const range=dateWindow(from,to);
    // Issue-date invoice snapshots and payment/refund-date movements MUST come
    // from one PostgreSQL snapshot. A D2 refund is present even if issued on D1.
    const {invoices,movements}=await scopedTx(shopId,async tx=>{
      const allowed=await tx.query(
        "SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND role='OWNER' AND active=true AND invite_revoked_at IS NULL",
        [shopId,member.id]);
      if(!allowed.rowCount)bad('FORBIDDEN','শুধু মালিক রিপোর্ট দেখতে পারবেন',403);
      const invoices=await tx.query(
        "SELECT i.invoice_no,i.status,i.created_at,i.total_minor,i.paid_minor,u.display_name AS cashier_name,r.amount_minor AS recorded_refund_minor,r.method AS recorded_refund_method,r.recorded_at AS recorded_refund_at,p.actual_collection_minor,c.return_credit_minor FROM invoices i JOIN users u ON u.id=i.cashier_user_id LEFT JOIN LATERAL (SELECT COALESCE(SUM(rr.amount_minor::numeric),0)::text AS amount_minor,(ARRAY_AGG(rr.method ORDER BY rr.recorded_at DESC,rr.id DESC))[1] AS method,MAX(rr.recorded_at) AS recorded_at FROM refund_records rr WHERE rr.shop_id=i.shop_id AND rr.invoice_id=i.id AND rr.method<>'EXCHANGE_CREDIT') r ON true LEFT JOIN LATERAL (SELECT COALESCE(SUM(ip.amount_minor::numeric),0)::text AS actual_collection_minor FROM invoice_payments ip WHERE ip.shop_id=i.shop_id AND ip.invoice_id=i.id AND ip.method<>'EXCHANGE_CREDIT') p ON true LEFT JOIN LATERAL (SELECT (COALESCE((SELECT SUM(cr.credit_minor::numeric) FROM invoice_order_returns cr WHERE cr.shop_id=i.shop_id AND cr.invoice_id=i.id),0)+COALESCE((SELECT SUM(pr.credit_minor::numeric) FROM invoice_order_partial_returns pr WHERE pr.shop_id=i.shop_id AND pr.invoice_id=i.id),0))::text AS return_credit_minor) c ON true WHERE i.shop_id=$1 AND i.created_at >= $2 AND i.created_at < $3 ORDER BY i.created_at DESC,i.invoice_no DESC LIMIT 10001",
        [shopId,range.begin,range.endExclusive]);
      const movements=await financialEventsForExport(tx,shopId,from,to,false);
      return {invoices:invoices.rows,movements};
    },{isolation:'REPEATABLE READ',readOnly:true});
    if(invoices.length+movements.length>10000)
      bad('EXPORT_TOO_LARGE','১০,০০০ বিল ও ইভেন্টের বেশি; তারিখ সীমিত করুন',422);
    const csv=makeCsv([
      // Original ten columns are retained for existing importers. Snapshot
      // fields on ISSUED_INVOICE rows are LIFETIME figures, not period cashflow.
      // Sum only the dedicated event columns for payment/refund-date totals.
      ['Invoice Number','Issued at (UTC)','Cashier','Status','Billed BDT (poisha)',
        'Collected BDT (poisha; invoice lifetime)','Refunded BDT (poisha; invoice lifetime)','Net Sales BDT (poisha)',
        'Refund recorded at (UTC)','Recorded refund method (not automatic reversal)',
        'Row Type','Event Date (Asia/Dhaka)','Collection Event (poisha)',
        'Refund Recorded Event (poisha)','Noncash Credit Adjustment (poisha)',
        'Event Method','Event ID','Signed Internal Exchange Allocation (poisha)'],
      ...invoices.map(x=>[
        String(x.invoice_no).padStart(6,'0'),new Date(x.created_at).toISOString(),x.cashier_name,x.status,
        x.total_minor,x.actual_collection_minor,x.recorded_refund_minor??0,
        x.status==='POSTED'?(BigInt(x.total_minor)-BigInt(x.return_credit_minor)).toString():'0',
        x.recorded_refund_at?new Date(x.recorded_refund_at).toISOString():'',x.recorded_refund_method??'',
        'ISSUED_INVOICE','','','','','','',''
      ]),
      ...movements.map(e=>[
        e.invoice_no?String(e.invoice_no).padStart(6,'0'):'','','','',
        '','','','',e.kind==='REFUND_RECORDED'?new Date(e.recorded_at).toISOString():'',
        e.kind==='REFUND_RECORDED'?(e.method??''):'',
        e.kind,e.event_day,e.collection_minor,e.refund_minor,e.credit_minor,e.method??'',e.source_id,
        e.internal_allocation_minor
      ])
    ]);
    return reply.header('content-type','text/csv; charset=utf-8')
      .header('content-disposition','attachment; filename="ozzyl-bills-'+from+'-to-'+to+'.csv"')
      .header('cache-control','private, no-store')
      .send(csv);
  });
  app.post('/api/shops/:shopId/bills/:billId/void',async(request)=>{
    const {shopId,billId}=billParams.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    requireActive(actor);
    const {reason}=voidInput.parse(request.body);
    return g11CouponAwareInvoiceTx(shopId,billId,async tx=>{
      const inv=await tx.query('SELECT status,tracked_order FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,billId]);
      // Revalidate against current membership/subscription *after* waiting on
      // the invoice lock; FOR SHARE holds this authorization until commit.
      await recheckOrderActor(tx,actor,true,true);
      if(!inv.rowCount) bad('NOT_FOUND','বিল পাওয়া যায়নি',404);
      if(inv.rows[0].tracked_order)bad('TRACKED_ORDER_CANCELLATION_REQUIRED','অগ্রিম/ডেলিভারিযুক্ত অর্ডারের জন্য নির্দিষ্ট বাতিল নিয়ম ব্যবহার করুন',409);
       if(inv.rows[0].status==='VOIDED') return {ok:true,alreadyVoided:true};
      if(inv.rows[0].status==='REFUNDED')bad('INVOICE_REFUNDED','রিফান্ড হওয়া বিল বাতিল করা যাবে না',409);
      if(inv.rows[0].status!=='POSTED')bad('INVALID_INVOICE_STATUS','বিলের অবস্থা সঠিক নয়',409);
      // Cooked raw-ingredient OUT is not reversible by invoice-line VOID.
      // Require a separately certified food-cost/refund source instead of
      // silently converting already prepared food back to raw inventory.
      if(await hasPreparedRestaurantFoodSourceTx(tx,shopId,billId))
        bad('RESTAURANT_PREPARED_VOID_REQUIRES_NONRESTOCK_SOURCE',
          'রান্না হওয়া খাবারের Bill সরাসরি Void করা যাবে না; verified Refund Accounting প্রয়োজন',409);
      if(serialPostingEnabled()){
        const serials=await tx.query(`SELECT 1 FROM electronics_serial_units u
          JOIN invoice_lines l ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
          WHERE u.shop_id=$1 AND l.invoice_id=$2 LIMIT 1`,[shopId,billId]);
        if(serials.rowCount)bad('SERIAL_VOID_REQUIRES_RETURN',
          'বিক্রিত serial ফেরত নিয়ে inspection ও canonical refund করতে হবে',409);
      }
      await reverseInvoiceStock(tx,shopId,actor.id,billId);
      await tx.query("UPDATE invoices SET status='VOIDED',voided_at=now(),voided_by=$3,void_reason=$4 WHERE shop_id=$1 AND id=$2",[shopId,billId,actor.id,reason]);
      const event=await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'BILL_VOIDED',$3,$4) RETURNING id",
        [shopId,actor.id,billId,JSON.stringify({reason})]);
      await g11CompensateCouponInvoiceTx(tx,actor,billId,event.rows[0].id,'VOID');
      await compensateLoyaltyInvoiceTx(tx,{shopId,userId:actor.id,role:actor.role},billId);
      return {ok:true,alreadyVoided:false};
    });
  });
  // Expense Management V1: owner-only, shop-scoped Fastify routes.
  registerOrderDeliveryRoutes(app,{requireShop,requireActive,stock:{reserveTrackedOrderStock,handoverTrackedOrderStock,releaseUnpaidUndeliveredOrderStock}});
  registerStorefrontRoutes(app,{requireShop,requireActive,stock:{reserveTrackedOrderStock,handoverTrackedOrderStock,releaseUnpaidUndeliveredOrderStock}});
  registerStorefrontCourierRoutes(app,{requireShop,requireActive});
  registerStorefrontDomainRoutes(app,{requireShop,requireActive});
  registerExpenseRoutes(app,{requireShop,requireActive});
  registerDocumentAIRoutes(app,{requireShop,requireActive});
  registerOfflineSyncRoutes(app,{requireShop,requireActive});
  // In a shop pilot the compiled React app and API share one HTTPS origin.
  if(config.production || process.env.SERVE_WEB==='true'){
    await app.register(fastifyStatic,{root:resolve(process.cwd(),'dist/web'),prefix:'/'});
    app.setNotFoundHandler((request,reply)=>{
      if(request.method==='GET' && !request.url.startsWith('/api/') && !request.url.split('?')[0].includes('.')){
        if(/^\/invoice\/[0-9a-f-]{36}\/?(?:\?.*)?$/.test(request.url))
          return reply.header('Cache-Control','private, no-store, max-age=0')
            .header('Referrer-Policy','no-referrer')
            .header('X-Robots-Tag','noindex, nofollow, noarchive')
            .type('text/html').sendFile('index.html');
        return reply.header('cache-control','no-store').type('text/html').sendFile('index.html');
      }
      return reply.code(404).send({code:'NOT_FOUND'});
    });
  }
  return app;
}

