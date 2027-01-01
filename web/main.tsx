import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {installNativeApiBridge,prepareNativeLaunchRoute} from './native-api-bridge.js';
import {nativeReportExportAvailable,shareNativeReportCsv} from './native-report-export.js';
import {createRoot} from 'react-dom/client';
import {Plus, Receipt, Users, BarChart3, LogOut, Wallet, Printer, Trash2, Shield, ChevronRight, CalendarDays, ShoppingBag, X, RefreshCw, Package, Settings2, LayoutDashboard} from 'lucide-react';
import {calculateLines,takaToMinor,formatBDT} from '../src/money.js';
import {defaultCartQuantity,quantityToBaseUnits,baseUnitsToQuantity,type UnitCode} from '../shared/quantity-units.js';
import {calculateBillDiscount,parseDiscountPercent,type BillDiscount} from '../src/bill-discount.js';
import './brand-tokens.css';
import './style.css';
import './staff.css';
import './platform.css';
import {PlatformSubscriptionDashboard} from './PlatformSubscriptionDashboard.js';
import {PlatformOnlyApp} from './PlatformOnlyApp.js';
import {dealerRouteKind} from './dealer-route-contract.js';
const DealerPublicEntry=React.lazy(async()=>({default:(await import('./DealerPublicEntry.js')).DealerPublicEntry}));
const DealerLogin=React.lazy(async()=>({default:(await import('./dealer-portal/DealerDashboard.js')).DealerLogin}));
const DealerPortalEntry=React.lazy(async()=>({default:(await import('./dealer-portal/DealerPortalEntry.js')).DealerPortalEntry}));
import {SubscriptionNotice,subscriptionCanBill,type SubscribedShop} from './SubscriptionNotice.js';
import {SecureAuth} from './SecureAuth.js';
import type {SecurityUser} from './AccountSecurity.js';
import {AccountSettings} from './AccountSettings.js';
import {OfflineStatusPill} from './offline/OfflineStatusPill.js';
import {DesktopUpdateButton} from './offline/DesktopUpdateButton.js';
import {LandingPage} from './LandingPage.js';
import type {ShopProduct,PrintPaper,ReceiptTemplate} from './StoreTools.js';
import type {ReorderPurchasePrefill} from '../shared/reorder-purchase-handoff.js';
const ProductCatalog=React.lazy(async()=>({default:(await import('./StoreTools.js')).ProductCatalog}));
const PublicStorefront=React.lazy(async()=>({default:(await import('./PublicStorefront.js')).PublicStorefront}));
const OnlineStoreSettings=React.lazy(async()=>({default:(await import('./OnlineStoreSettings.js')).OnlineStoreSettings}));
const MedicineMasterLookup=React.lazy(async()=>({default:(await import('./pharmacy/MedicineMasterLookup.js')).MedicineMasterLookup}));
const ProductIntelligencePanel=React.lazy(async()=>({default:(await import('./retail/ProductIntelligencePanel.js')).ProductIntelligencePanel}));
const COGSCoveragePanel=React.lazy(async()=>({default:(await import('./retail/COGSCoveragePanel.js')).COGSCoveragePanel}));
const VerifiedGrossMarginPanel=React.lazy(async()=>({default:(await import('./retail/VerifiedGrossMarginPanel.js')).VerifiedGrossMarginPanel}));
const BrandingSettings=React.lazy(async()=>({default:(await import('./StoreTools.js')).BrandingSettings}));
import {CategoriesPanel} from './retail/CategoriesPanel.js';
import {StockAlertsPanel} from './retail/StockAlertsPanel.js';
import {hasRoomForOne,scannedLinesFitCart,stockLimitError} from './retail/pos-stock-guard.js';
import {AuditViewer} from './retail/AuditViewer.js';
import {StaffRestoreAction,StaffReactivationAcceptance} from './retail/StaffRestoreAction.js';
import {TaxSettings} from './retail/TaxSettings.js';
import {RefundDialog,type RefundView} from './retail/RefundDialog.js';
import {PharmacyInvoiceHistory} from './retail/PharmacyInvoiceHistory.js';
import {RetailPaymentCorrection} from './retail/RetailPaymentCorrection.js';
import {ThemeToggle} from './retail/ThemeToggle.js';
import {RouteLoadingIndicator} from './retail/LoadingStates.js';
import {InvoicePaper} from './InvoiceTemplates.js';
const InstantPrintWorkspace=React.lazy(async()=>({default:(await import('./InstantPrintWorkspace.js')).InstantPrintWorkspace}));
// Public guest documents remain outside canonical POS posting and receipt routes.
const GuestInvoiceMaker=React.lazy(async()=>({default:(await import('./GuestInvoiceMaker.js')).GuestInvoiceMaker}));
import {resolvedPreferences,resolvedTemplateForPaper,templatesForPaper,type PrinterType,type TemplatePreferences} from '../shared/print-profile-contract.js';
import './print-profile.css';
import {BluetoothPrinterControls} from './BluetoothPrinterControls.js';
import {useThermalReceiptRaster} from './useThermalReceiptRaster.js';
import type {PrinterConnection} from './bluetooth-printer.js';
import './receipt-enhancements.css';
import './invoice-templates.css';
import type {ReportVisualData} from './ReportInsights.js';
const ReportInsights=React.lazy(async()=>({default:(await import('./ReportInsights.js')).ReportInsights}));
const OwnerDashboard=React.lazy(async()=>({default:(await import('./SaaSDashboard.js')).OwnerDashboard}));
import {BillingWorkspace} from './BillingWorkspace.js';
import {buildBatchPriceDraftSplit} from './pharmacy-batch-draft-split.js';
import {stepSellingQuantity,type SellingUnitView} from './commerce/selling-unit-presentation.js';
import {createHeldCartClient,HeldCartClientError,type DurableCartDto} from './commerce/durable-held-cart-client.js';
import {HeldCartSessionCoordinator} from './commerce/durable-held-cart-session.js';
// G15 is separately gated for Web and bundled Capacitor, no automatic sync.
const G15_OFFLINE_ENABLED=import.meta.env.VITE_OZZYL_G15_OFFLINE_ENABLED==='true';
const G15ConnectedOfflinePanel=React.lazy(async()=>({default:(await import('./commerce/G15ConnectedOfflineGate.js')).G15ConnectedOfflineGate}));
import type {G11CheckoutQuote,G11CheckoutLine} from './G11CouponCheckoutField.js';
import {normalizeProductBarcode} from './retail/barcode-capture.js';
import {addSmartScanQuantity} from '../shared/smart-pack-contract.js';
import {SmartPackPicker,type SmartScanGroup} from './retail/SmartPackPicker.js';
import {checkNativeScanSelection,mergeNativeScanSelection} from './retail/native-scanner-cart.js';
import type {NativeSelection,ResolvedSelection} from './retail/native-scanner-cart.js';
import {appPath,appViewFromPath,canOpenAppView,type AppView} from './retail/app-location.js';
// Load less-used modules only when their view is opened; ordinary cashier checkout stays eager.
const ExpenseManagement=React.lazy(async()=>({default:(await import('./ExpenseManagement.js')).ExpenseManagement}));
const CustomerManagement=React.lazy(async()=>({default:(await import('./CustomerManagement.js')).CustomerManagement}));
const TrackedCheckout=React.lazy(async()=>({default:(await import('./TrackedCheckout.js')).TrackedCheckout}));
const G16CashierPickup=React.lazy(()=>import('./G16CashierPickup.js'));
const TrackedOrders=React.lazy(async()=>({default:(await import('./TrackedOrders.js')).TrackedOrders}));
const SupplierPurchases=React.lazy(async()=>({default:(await import('./retail/SupplierPurchases.js')).default}));
const CashShifts=React.lazy(async()=>({default:(await import('./retail/CashShifts.js')).default}));
const G16BranchWorkspace=React.lazy(async()=>({default:(await import('./retail/G16BranchWorkspace.js')).G16BranchWorkspace}));
const WarrantyManagement=React.lazy(async()=>({default:(await import('./WarrantyManagement.js')).WarrantyManagement}));
const OwnerReconciliation=React.lazy(async()=>({default:(await import('./retail/OwnerReconciliation.js')).default}));
const ShowroomEmiDashboard=React.lazy(async()=>({default:(await import('./ShowroomEmiDashboard.js')).ShowroomEmiDashboard}));
const PublicCustomerInvoice=React.lazy(async()=>({default:(await import('./PublicCustomerInvoice.js')).PublicCustomerInvoice}));
const SHOWROOM_EMI_UI_ENABLED=commerceDeploymentEnabled('INSTALLMENTS','web',import.meta.env);
import type {OrderPaymentMethod} from '../shared/order-delivery-contract.js';
import {emptyCustomer,fromCustomer,validCustomer,type CustomerDraft} from './customer-api.js';
import {MobileAppNavigation} from './MobileAppNavigation.js';
import {BusinessWorkspaceNavigation} from './retail/BusinessWorkspaceNavigation.js';
import {BusinessWorkspaceHome} from './retail/BusinessWorkspaceHome.js';
import {BusinessCheckoutStrip} from './retail/BusinessCheckoutStrip.js';
import {businessFocusSchema,type BusinessFocus} from '../shared/business-focus-contract.js';
import type {RestaurantBillHandoff} from './RestaurantTicketPanel.js';
const RestaurantWorkspace=React.lazy(async()=>({default:(await import('./RestaurantWorkspace.js')).RestaurantWorkspace}));
const PharmacyReadinessPanel=React.lazy(async()=>({default:(await import('./pharmacy/PharmacyReadinessPanel.js')).PharmacyReadinessPanel}));
const PharmacyBatchCustodyPanel=React.lazy(async()=>({default:(await import('./pharmacy/PharmacyBatchCustodyPanel.js')).PharmacyBatchCustodyPanel}));
import {LanguageProvider,useLanguage,type TranslationKey} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';
import './saas-refresh.css';
import './brand-theme.css';
import './brand-assets.css';
import './mobile-experience.css';
import './invoice-premium.css';
import './guest-invoice-entry.css';
import './invoice-studio-preview.css';
import './thermal-pos-polish.css';
import './account-settings.css';
import './discount-print.css';
import './retail-ux-polish.css';
import './billing-fullscreen.css';
import './billing-compact.css';
import './billing-speed.css';
import './billing-entry-grid.css';
import './language-layout.css';
import './retail/dark-workspaces.css';
import './retail/dark-operations.css';
import './retail/dark-overlays.css';
import './retail/dark-last-mile.css';
import './retail/spacing-detail-polish.css';
import './retail/dark-catalog-cash-spacing.css';
import './photo-thermal-receipts.css';
import './receipt-raster-parity.css';
import './admin-experience-v2.css';
import './admin-experience-v2-modules.css';

const viewLabels:Record<AppView,TranslationKey>={dashboard:'nav.dashboard',billing:'nav.billing',
  orders:'nav.orders','branch-pickup':'nav.branchPickup',today:'nav.todayMine','instant-print':'nav.instantPrint',shifts:'nav.shifts',reports:'nav.reports',
  expenses:'nav.expenses',purchases:'nav.purchases',customers:'nav.customers',
  staff:'nav.staff',catalog:'nav.catalog','online-store':'nav.onlineStore',warranty:'nav.warranty',emi:'nav.emi',stock:'nav.stock',branches:'nav.branches',audit:'nav.audit',
  branding:'nav.branding',settings:'nav.settings',restaurant:'nav.restaurant',platform:'nav.platform'};
type Shop=SubscribedShop & {id:string;role:'OWNER'|'CASHIER'};
type Session={user:SecurityUser;shops:Shop[];isPlatformAdmin:boolean};
type Bill={id:string;number:string;status:string;totalMinor:number;issuedAt:string;cashierName?:string;catalogSavedCount?:number};
function receiptPreviewAlt(receipt:{customerName?:string|null;customerPhone?:string|null;customerAddress?:string|null;discountMinor?:number;discountMode?:'NONE'|'FIXED'|'PERCENT';discountRateBps?:number;totalMinor:number},language:'bn'|'en'){
  const details=[
    receipt.customerName?`${language==='bn'?'গ্রাহক':'Customer'}: ${receipt.customerName}`:null,
    receipt.customerPhone?`${language==='bn'?'মোবাইল':'Mobile'}: ${receipt.customerPhone}`:null,
    receipt.customerAddress?`${language==='bn'?'ঠিকানা':'Address'}: ${receipt.customerAddress}`:null
  ].filter((value):value is string=>Boolean(value)).join('. ');
  const discount=receipt.discountMinor&&receipt.discountMinor>0
    ?`${language==='bn'?'ডিসকাউন্ট':'Discount'}: ${formatBDT(receipt.discountMinor)}${receipt.discountMode==='PERCENT'&&typeof receipt.discountRateBps==='number'?' ('+(receipt.discountRateBps/100).toFixed(2)+'%)':''}`
    :null;
  const total=`${language==='bn'?'সর্বমোট':'Total'} ${formatBDT(receipt.totalMinor)}`;
  return language==='bn'
    ?`প্রিন্টারে যা যাবে তার হুবহু প্রিভিউ${details?'. '+details:''}${discount?'. '+discount:''}. ${total}`
    :`Exact Bluetooth receipt bitmap preview${details?'. '+details:''}${discount?'. '+discount:''}. ${total}`;
}
type ReceiptData=Bill&{trackedOrder?:boolean;deliveryStage?:string|null;customerId?:string|null;customerName?:string|null;customerPhone?:string|null;customerAddress?:string|null;discountMinor?:number;discountMode?:'NONE'|'FIXED'|'PERCENT';discountRateBps?:number;coupon?:{code:string;appliedMinor:number;creditedMinor:number;remainingMinor:number;recordedAt:string}|null;subtotalMinor?:number;taxMinor?:number;taxRateBps?:number;refundAllowed?:boolean;refund?:{amountMinor:number;method:string;reason:string;reference:string|null;recordedAt:string;recordedOnly:true}|null;refunds?:Array<{id:string;amountMinor:number;method:string;reason:string;reference:string|null;recordedAt:string;recordedOnly:true}>;creditEvents?:Array<{amountMinor:number;recordedAt:string;reason:string|null;nonCash:true}>;refundRecordedMinor?:number;creditAdjustedMinor?:number;adjustedTotalMinor?:number;netReceivedMinor?:number;dueMinor?:number;storeName:string;storeAddress:string;storePhone:string;storeLogoDataUrl:string|null;footer:string;defaultPaper:PrintPaper;defaultTemplate?:ReceiptTemplate;printerType?:PrinterType;templatePreferences?:TemplatePreferences;lines:{description:string;quantity:string;unitPriceMinor:number;lineTotalMinor:number;unitCode?:UnitCode;originalBatches?:import('../shared/pharmacy-invoice-print.js').OriginalInvoiceBatch[]}[];payments:{method:string;amountMinor:number}[]};
type Today={date:string;count:number;totalMinor:number;bills:Bill[]};
type MyBillHistory={from:string;to:string;truncated:boolean;bills:Bill[]};
type Report=ReportVisualData&{bills:Bill[];truncated:boolean};
type Row={id:string;description:string;quantity:string;price:string;productId?:string;
  saveToCatalog?:boolean;sellingUnitId?:string;sellingUnitRevision?:number;
  sellingUnitQuoteVerified?:boolean;priceTier?:'RETAIL'|'WHOLESALE';
  bundleRecipeId?:string;bundleRecipeVersion?:string;bundleQuantity?:string;
  bundleQuoteVerified?:boolean;scaleBarcode?:string;scaleQuoteVerified?:boolean;serialNumbers?:string[];physicalPackIds?:string[]};
type HeldSale={id:string;shopId:string;createdAt:string;rows:Row[];customer:CustomerDraft;
  discountMode:'NONE'|'FIXED'|'PERCENT';discountValue:string;method:string};
// MUS remains opt-in until authenticated PG checkout, cross-tenant and device release gates pass.
const musEnabled=import.meta.env.VITE_ENABLE_MUS01_SELLING_UNITS==='true';
const bundleEnabled=import.meta.env.VITE_ENABLE_MUS03_MIXED_BUNDLES==='true';
const scaleEnabled=import.meta.env.VITE_ENABLE_MUS04_SCALE==='true';
type BundleSummary={id:string;version:number;name:string;unit_price_minor:string;component_count:number;active:boolean};
const day=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
const dayOffset=(n:number)=>new Date(Date.now()+21600000-n*86400000).toISOString().slice(0,10);
const mkRow=():Row=>({id:crypto.randomUUID(),description:'',quantity:'1',price:'',saveToCatalog:true});
const dateText=(v:string,language:'bn'|'en')=>new Date(v).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
const methodName=(v:string)=>v==='CASH'?'নগদ':v==='MANUAL_MOBILE'?'মোবাইল ব্যাংকিং':'ব্যাংক';
const paperLabels:Record<PrintPaper,string>={POS80:'POS / থার্মাল ৮০ মিমি',POS58:'POS / থার্মাল ৫৮ মিমি',
  A5:'A5 (১৪৮ × ২১০ মিমি)',A4:'A4 (২১০ × ২৯৭ মিমি)',LETTER:'Letter (৮.৫ × ১১ ইঞ্চি)'};
async function api<T>(url:string,opts:RequestInit={}):Promise<T>{
  const res=await fetch('/api'+url,{...opts,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1',...(opts.headers||{})}});
  const data=await res.json().catch(()=>({message:'সার্ভার পাওয়া যায়নি'}));
  if(!res.ok)throw Object.assign(new Error(data.message||'অনুরোধ ব্যর্থ'),{code:data.code||''});
  return data as T;
}
const post=<T,>(url:string,body:unknown,headers?:Record<string,string>)=>api<T>(url,{method:'POST',body:JSON.stringify(body),headers});

function App(){
  const {t,language}=useLanguage();
  const [session,setSession]=useState<Session|null>(null),[loading,setLoading]=useState(true);
  // A non-secret UI cache revision. Server-authenticated capabilities,
  // never this token, determine Dealer/Admin authority.
  const [platformScope,setPlatformScope]=useState(()=>crypto.randomUUID());
  const [view,setViewState]=useState<AppView>('billing');
  const [reconciliationExpanded,setReconciliationExpanded]=useState(false);
  // A00-owned customer-to-EMI navigation; no invoice identifier in browser URL.
  const [emiFocus,setEmiFocus]=useState<{shopId:string;invoiceId:string}|null>(null);
  // Keep the canonical signed-in URL contract, including the new /app/shifts page.
  function setView(next:AppView){
    const activeShop=session?.shops.find(s=>s.id===shopId)??session?.shops[0];
    if(session&&!canOpenAppView(next,activeShop?.role??null,session.isPlatformAdmin))return;
    if(session&&window.location.pathname!==appPath(next)){
      window.history.pushState(null,'',appPath(next));
    }
    if(next!=='purchases')setPurchasePlan(null);
    setViewState(next);
  }
  const [shopId,setShopId]=useState('');
  const [catalogTab,setCatalogTab]=useState<'products'|'categories'|'medicines'|'insights'>('products');
  const [shopWorkspace,setShopWorkspace]=useState<{shopId:string;focus:BusinessFocus;version:number;ready:boolean}|null>(null);
  const [stockAdjustTarget,setStockAdjustTarget]=useState<string|null>(null);
  // Session-only Owner planning handoff: never post a PO or persist a supplier/price.
  const [purchasePlan,setPurchasePlan]=useState<ReorderPurchasePrefill|null>(null);
  const [taxEnabled,setTaxEnabled]=useState(false);
  const [rows,setRows]=useState<Row[]>([mkRow()]);
  const [restaurantSource,setRestaurantSource]=useState<{shopId:string;ticketId:string;expectedVersion:number}|null>(null);
  const [bundleRecipes,setBundleRecipes]=useState<BundleSummary[]>([]);
  const [bundleSelected,setBundleSelected]=useState('');
  const [bundleQuantity,setBundleQuantity]=useState('1');
  const [bundleLoading,setBundleLoading]=useState(false);
  const [heldSales,setHeldSales]=useState<HeldSale[]>([]);
  const [durableHeld,setDurableHeld]=useState<DurableCartDto[]>([]);
  // Server G12 is opt-in. Keep existing tab-only Hold if its route is not enabled.
  const [holdMode,setHoldMode]=useState<'CHECKING'|'LOCAL'|'REMOTE'|'ERROR'>('CHECKING');
  const heldClient=useRef(createHeldCartClient());
  const heldSession=useRef(new HeldCartSessionCoordinator(heldClient.current));
  const [resumedHeld,setResumedHeld]=useState<{shopId:string;id:string;revision:number}|null>(null);
  const [method,setMethod]=useState('CASH');
  const [discountMode,setDiscountMode]=useState<'NONE'|'FIXED'|'PERCENT'>('NONE');
  const [discountValue,setDiscountValue]=useState('');
  const [couponCode,setCouponCode]=useState('');
  const [couponQuote,setCouponQuote]=useState<G11CheckoutQuote|null>(null);
  const [loyaltyMode,setLoyaltyMode]=useState<'STANDARD'|'TIER'|'WHOLESALE'|'POINTS'>('STANDARD');
  const [loyaltyPoints,setLoyaltyPoints]=useState('');
  const [loyaltyPointDiscountMinor,setLoyaltyPointDiscountMinor]=useState<number|null>(null);
  const [loyaltyReferralCode,setLoyaltyReferralCode]=useState('');
  const [customer,setCustomer]=useState<CustomerDraft>(emptyCustomer);
  const [walkInAllowed,setWalkInAllowed]=useState(false);
  const [walkInPolicyLoading,setWalkInPolicyLoading]=useState(true);
  const [walkInPolicySaving,setWalkInPolicySaving]=useState(false);
  const [walkIn,setWalkIn]=useState(false);
  const [advancedOpen,setAdvancedOpen]=useState(false);
  const [receipt,setReceipt]=useState<ReceiptData|null>(null);
  const [committedBill,setCommittedBill]=useState<{id:string;number:string;shopId:string}|null>(null);
  const [refundOpen,setRefundOpen]=useState(false);
  const [products,setProducts]=useState<ShopProduct[]>([]);
  const [insightsRevision,setInsightsRevision]=useState(0);
  const [scanValue,setScanValue]=useState(''),[scanBusy,setScanBusy]=useState(false);
  const [smartScanGroup,setSmartScanGroup]=useState<(SmartScanGroup&{shopId:string})|null>(null);
  const [printPaper,setPrintPaper]=useState<PrintPaper>('POS80');
  const [printTemplate,setPrintTemplate]=useState<ReceiptTemplate>('pos80_classic');
  const thermalReceipt=useThermalReceiptRaster(receipt,printPaper,printTemplate,language);

  const [bluetoothPrinter,setBluetoothPrinter]=useState<PrinterConnection|null>(null);
  const [today,setToday]=useState<Today|null>(null);
  const [showMyHistory,setShowMyHistory]=useState(false);
  const [myHistory,setMyHistory]=useState<MyBillHistory|null>(null);
  const [historyFrom,setHistoryFrom]=useState(dayOffset(29));
  const [historyTo,setHistoryTo]=useState(day());
  const [historyNumber,setHistoryNumber]=useState('');
  const [historyLoading,setHistoryLoading]=useState(false);
  const [historyError,setHistoryError]=useState('');
  const historyRequest=useRef(0);
  const [report,setReport]=useState<Report|null>(null);
  const [reportLoading,setReportLoading]=useState(false);
  const reportRequest=useRef(0);
  const [from,setFrom]=useState(dayOffset(6)),[to,setTo]=useState(day());
  const [staff,setStaff]=useState<{id:string;display_name:string;email:string;email_verified_at:string|null;role:string;active:boolean}[]>([]);
  const [addStaff,setAddStaff]=useState(false);
  const [staffRefreshVersion,setStaffRefreshVersion]=useState(0);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const inFlight=useRef<{key:string;body:unknown}|null>(null);
  const unitQuoteNonce=useRef(new Map<string,number>());
  const bundleQuoteNonce=useRef(new Map<string,number>());
  const scanFlight=useRef(false);
  const pendingScans=useRef<string[]>([]);
  const shop=session?.shops.find(x=>x.id===shopId)??session?.shops[0];
  useEffect(()=>setRestaurantSource(null),[shop?.id,session?.user.id]);
  // G16 checkout shares one explicit, authorized source across POS and tracked orders.
  // Flag-OFF bundles do not query any new endpoints or alter legacy requests.
  const g16Ui=import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true';
  type G16LocationOption={id:string;branchId:string;branchName?:string;branchActive?:boolean;code:string;name:string;kind:string;active:boolean};
  type G16ShiftOption={id:string;branchId:string};
  const g16Scope=(session?.user.id??'')+':'+(shop?.id??'');
  const [g16Checkout,setG16Checkout]=useState<{scope:string;active:boolean;locations:G16LocationOption[];shift:G16ShiftOption|null;multiLocationOrderReady:boolean;crossBranchOrderReady:boolean;splitOrderReady:boolean;allRemoteIssueReady:boolean;reservationExpiryReady:boolean;reservationAutoExpiryReady:boolean}|null>(null);
  const [g16SourceLocation,setG16SourceLocation]=useState('');
  const [g16CheckoutError,setG16CheckoutError]=useState('');
  const [g16Refresh,setG16Refresh]=useState(0);
  useEffect(()=>{
    if(!g16Ui||!shop?.id||view!=='billing')return;
    let cancelled=false;
    const target=shop.id;
    setG16Checkout(null);setG16CheckoutError('');setG16SourceLocation('');
    void (async()=>{
      try{
        const current=await api<{g16Active?:boolean;shift:G16ShiftOption|null}>('/shops/'+target+'/cash-shifts/current');
        const available=current.g16Active===true
          ?await api<{locations:G16LocationOption[];multiLocationOrderReady?:boolean;crossBranchOrderReady?:boolean;splitOrderReady?:boolean;allRemoteIssueReady?:boolean;reservationExpiryReady?:boolean;reservationAutoExpiryReady?:boolean}>('/shops/'+target+'/inventory-locations')
          :{locations:[],multiLocationOrderReady:false,crossBranchOrderReady:false,splitOrderReady:false,allRemoteIssueReady:false,reservationExpiryReady:false,reservationAutoExpiryReady:false};
        const locations=available.locations.filter(l=>l.active&&l.branchActive!==false&&l.kind==='SALEABLE'&&!!l.branchId);
        if(!cancelled){
          if(current.g16Active===true)setRows(previous=>previous.map(row=>row.serialNumbers?.length||row.physicalPackIds?.length?{...row,serialNumbers:[],physicalPackIds:[]}:row));
          setG16Checkout({scope:g16Scope,active:current.g16Active===true,locations,
            shift:current.shift?.id&&current.shift?.branchId?current.shift:null,
            multiLocationOrderReady:available.multiLocationOrderReady===true,crossBranchOrderReady:available.crossBranchOrderReady===true,splitOrderReady:available.splitOrderReady===true,allRemoteIssueReady:available.allRemoteIssueReady===true,reservationExpiryReady:available.reservationExpiryReady===true,reservationAutoExpiryReady:available.reservationAutoExpiryReady===true});
        }
      }catch{
        if(!cancelled)setG16CheckoutError('G16 checkout source could not be verified.');
      }
    })();
    return()=>{cancelled=true;};
  },[g16Ui,g16Scope,view,g16Refresh]);
  const g16Current=g16Checkout?.scope===g16Scope?g16Checkout:null;
  const g16Location=g16Current?.active?g16Current.locations.find(l=>l.id===g16SourceLocation):undefined;
  const g16OrderSource=g16Location?{sourceLocationId:g16Location.id,branchId:g16Location.branchId,
    shift:g16Current?.shift??null,locations:g16Current?.multiLocationOrderReady?g16Current.locations.filter(l=>l.branchId===g16Location.branchId||g16Current.crossBranchOrderReady&&shop?.role==='OWNER'):[],crossBranchOrderReady:g16Current?.crossBranchOrderReady===true&&shop?.role==='OWNER',splitOrderReady:g16Current?.splitOrderReady===true&&shop?.role==='OWNER',allRemoteIssueReady:g16Current?.allRemoteIssueReady===true&&shop?.role==='OWNER',reservationExpiryReady:g16Current?.reservationExpiryReady===true,reservationAutoExpiryReady:g16Current?.reservationAutoExpiryReady===true}:undefined;
  const g16CheckoutReady=!g16Ui||!!g16Current&&(!g16Current.active||!!g16Location);
  // Guard pending native scanner API responses against shop/tenant switches.
  const activeScanShopId=useRef<string>('');
  activeScanShopId.current=shop?.id??'';
  // A box lookup belongs only to the shop in which it was scanned.
  useEffect(()=>{setSmartScanGroup(null);pendingScans.current.length=0;},[shop?.id]);
  const owner=shop?.role==='OWNER';
  const workspaceFocus=shopWorkspace&&shopWorkspace.shopId===shop?.id?shopWorkspace.focus:'GENERAL';
  const workspaceReady=Boolean(shopWorkspace&&shopWorkspace.shopId===shop?.id&&shopWorkspace.ready);
  // Business preference is presentation-only; it never grants rights.
  useEffect(()=>{
    const id=shop?.id,user=session?.user.id;
    setShopWorkspace(null);
    if(!id||!user)return;
    let cancelled=false,revision=0;
    const refresh=async()=>{
      const request=++revision;
      try{
        const response=await fetch('/api/shops/'+id+'/onboarding/workspace',{credentials:'same-origin',cache:'no-store'});
        if(!response.ok)throw Error('WORKSPACE_UNAVAILABLE');
        const value=await response.json() as {focus:unknown;version:unknown;presentationOnly?:boolean};
        const focus=businessFocusSchema.safeParse(value.focus);
        if(!focus.success||value.presentationOnly!==true||!Number.isInteger(value.version)||
          Number(value.version)<0||Number(value.version)>=2147483647)throw Error('WORKSPACE_UNTRUSTED');
        if(!cancelled&&request===revision)setShopWorkspace(previous=>
          previous?.shopId===id&&previous.version>Number(value.version)?previous:
          {shopId:id,focus:focus.data,version:Number(value.version),ready:true});
      }catch{if(!cancelled&&request===revision)setShopWorkspace(previous=>previous?.shopId===id?previous:null)}
    };
    const onFocus=()=>{void refresh()};
    void refresh();window.addEventListener('focus',onFocus);
    return()=>{cancelled=true;window.removeEventListener('focus',onFocus)};
  },[shop?.id,session?.user.id]);
  // Guard late two-device refreshes against an account or tenant switch.
  const holdScope=useRef('');
  holdScope.current=(session?.user.id??'')+':'+(shop?.id??'');
  async function refreshRemoteHolds(targetShop:string,scope=holdScope.current){
    try{
      const drafts=await heldClient.current.list(targetShop);
      if(holdScope.current!==scope)return;
      setDurableHeld(drafts);
      setHoldMode('REMOTE');
    }catch(error){
      if(holdScope.current!==scope)return;
      // Missing route means A00 has not activated the numbered Hold schema.
      if(error instanceof HeldCartClientError&&error.status===404){
        setDurableHeld([]);setHoldMode('LOCAL');
      }else{
        // Never silently turn an existing remote draft into a local-only one on timeout.
        setHoldMode(previous=>previous==='REMOTE'?'REMOTE':'ERROR');
      }
    }
  }
  useEffect(()=>{
    heldSession.current.bind(shop?.id??null,session?.user.id??null);
    setDurableHeld([]);setResumedHeld(null);
    setHoldMode('CHECKING');
    if(shop?.id)void refreshRemoteHolds(shop.id);
  },[shop?.id,session?.user.id]);
  useEffect(()=>{
    if(view!=='billing'||!shop?.id||holdMode==='LOCAL')return;
    const scope=holdScope.current;
    const refresh=()=>{if(holdScope.current===scope)void refreshRemoteHolds(shop.id,scope);};
    const timer=window.setInterval(refresh,20000);
    const visible=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('focus',visible);
    document.addEventListener('visibilitychange',visible);
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',visible);
      document.removeEventListener('visibilitychange',visible);};
  },[view,shop?.id,holdMode]);
  const total=useMemo(()=>{
    try{return calculateLines(rows.map(r=>({description:r.description,quantity:r.quantity,unitPriceMinor:takaToMinor(r.price)}))).totalMinor;}
    catch{return null;}
  },[rows]);
  const couponLines=useMemo<G11CheckoutLine[]>(()=>{
    try{return rows.map(r=>({
      description:r.description.trim(),quantity:r.quantity,
      unitPriceMinor:takaToMinor(r.price),
      ...(r.productId?{productId:r.productId}:{})
    }));}catch{return [];}
  },[rows]);
  const couponSignature=JSON.stringify({
    shopId:shop?.id??null,customerId:customer.id??null,
    couponLines,discountMode,discountValue,walkIn,taxEnabled
  });
  const activeCoupon=Boolean(couponCode&&couponQuote&&
    couponQuote.signature===couponSignature&&couponQuote.code===couponCode&&
    discountMode==='NONE'&&!walkIn&&!taxEnabled&&customer.id);
  const discount=useMemo(()=>{
    try{
      if(total===null)return {summary:null,error:''};
      const selected:BillDiscount|undefined=discountMode==='NONE'?undefined:discountMode==='FIXED'
        ?{mode:'FIXED',amountMinor:takaToMinor(discountValue||'0')}
        :{mode:'PERCENT',rateBps:parseDiscountPercent(discountValue||'0')};
      return {summary:calculateBillDiscount(total,selected),input:selected,error:''};
    }catch(e){return {summary:null,input:undefined,error:(e as Error).message};}
  },[total,discountMode,discountValue]);
  async function identify(){setCouponCode('');setCouponQuote(null);setPurchasePlan(null);try{const me=await api<Session>('/me');setPlatformScope(crypto.randomUUID());setSession(me);setShopId(me.shops[0]?.id||'');setViewState((()=>{
    const defaultView:AppView=me.isPlatformAdmin&&!me.shops.length?'platform':'billing';
    const requested=appViewFromPath(window.location.pathname);
    return requested&&canOpenAppView(requested,me.shops[0]?.role??null,me.isPlatformAdmin)
      ?requested:defaultView;
  })());setReceipt(null);setCommittedBill(null);setHeldSales([]);inFlight.current=null;setProducts([]);setStaff([]);setReport(null);setToday(null);setNotice('');setError('');}catch{setSession(null);setHeldSales([]);setRows([mkRow()]);setCustomer(emptyCustomer());setReceipt(null);setCommittedBill(null);inFlight.current=null;setProducts([]);setStaff([]);setReport(null);setToday(null);setNotice('');setViewState('billing');}finally{setLoading(false);}}
  useEffect(()=>{void identify();},[]);
  useEffect(()=>{
    if(!session)return;
    let alive=true;
    const refresh=async()=>{
      try{
        const updated=await api<Session>('/me');
        if(!alive)return;
        const formerShop=session.shops.find(x=>x.id===shopId);
        const updatedShop=updated.shops.find(x=>x.id===shopId);
        const authorityChanged=updated.user.id!==session.user.id||
          updated.isPlatformAdmin!==session.isPlatformAdmin||
          Boolean(updatedShop)!==Boolean(formerShop)||
          (Boolean(updatedShop&&formerShop)&&updatedShop?.role!==formerShop?.role);
        if(authorityChanged){
          // A revoked/new platform grant must never reuse private Dealer UI state.
          setPlatformScope(crypto.randomUUID());
          // Never carry a planning intent into another shop or downgraded actor.
          setPurchasePlan(null);
          // Never let an incoming account or downgraded role inherit private cashier drafts.
          setHeldSales([]);setRows([mkRow()]);setCustomer(emptyCustomer());
          setReceipt(null);setCommittedBill(null);setReport(null);setToday(null);setProducts([]);setStaff([]);setNotice('');
          const hadPendingBill=Boolean(inFlight.current);
          inFlight.current=null;
          setError(hadPendingBill?t('app.pendingPrior'):'');
          setViewState(updated.isPlatformAdmin&&!updated.shops.length?'platform':'billing');
          setShopId(updated.shops[0]?.id||'');
        }
        setSession(updated);
      }catch{
        if(alive){
          setHeldSales([]);setRows([mkRow()]);setCustomer(emptyCustomer());
          setReceipt(null);setCommittedBill(null);setProducts([]);setStaff([]);setReport(null);setToday(null);setNotice('');
          inFlight.current=null;setPlatformScope(crypto.randomUUID());setSession(null);
        }
      }
    };
    const timer=window.setInterval(()=>void refresh(),60000);
    const visible=()=>{if(document.visibilityState==='visible')void refresh();};
    document.addEventListener('visibilitychange',visible);
    return ()=>{alive=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[session?.user.id]);
  useEffect(()=>{
    if(!shop)return;
    let live=true;
    setWalkInAllowed(false);setWalkIn(false);setWalkInPolicyLoading(true);
    void api<{enabled:boolean}>('/shops/'+shop.id+'/walk-in-policy')
      .then(policy=>{if(live){setWalkInAllowed(policy.enabled);if(!policy.enabled)setWalkIn(false);}})
      .catch(()=>{if(live){setWalkInAllowed(false);setWalkIn(false);setError(t('app.failedWalkinSettings'));}})
      .finally(()=>{if(live)setWalkInPolicyLoading(false);});
    return()=>{live=false;};
  },[shop?.id]);
  async function updateWalkInAllowed(enabled:boolean){
    if(!shop||!owner||busy||inFlight.current||walkInPolicySaving||walkInPolicyLoading)return;
    const previousAllowed=walkInAllowed;
    const previousSelection=walkIn;
    // Give the owner immediate checkbox feedback while the shop-scoped API saves.
    setWalkInAllowed(enabled);
    if(!enabled)setWalkIn(false);
    setWalkInPolicySaving(true);
    try{
      const state=await api<{enabled:boolean}>('/shops/'+shop.id+'/walk-in-policy',{
        method:'PUT',body:JSON.stringify({enabled})
      });
      setWalkInAllowed(state.enabled);
      if(!state.enabled)setWalkIn(false);
      setNotice(state.enabled?t('app.walkinOn'):t('app.walkinOff'));
      setError('');
    }catch(e){
      setWalkInAllowed(previousAllowed);
      setWalkIn(previousSelection);
      setError((e as Error).message);
    }finally{setWalkInPolicySaving(false);}
  }
  useEffect(()=>{
    if(loading||!session)return;
    const activeShop=session.shops.find(s=>s.id===shopId)??session.shops[0];
    if(!activeShop&&!session.isPlatformAdmin)return;
    // /platform and /platform/dealers have their own authenticated shell.
    // Never rewrite them to /app/billing or /app/platform after /me refresh.
    if(session.isPlatformAdmin&&view==='platform'&&
       /^\/platform(?:\/(?:dealers|medicines))?\/?$/.test(window.location.pathname))return;
    const path=appPath(view);
    if(window.location.pathname!==path || window.location.search || window.location.hash){
      window.history.replaceState(null,'',path);
    }
  },[loading,session?.user.id,shopId,view]);
  useEffect(()=>{
    if(!session)return;
    const onBackForward=()=>{
      const target=appViewFromPath(window.location.pathname);
      const activeShop=session.shops.find(s=>s.id===shopId)??session.shops[0];
      if(target&&canOpenAppView(target,activeShop?.role??null,session.isPlatformAdmin)){
        // Browser back/forward has the same one-time planning-intent boundary
        // as menu navigation; a later forward must not reuse old PO hints.
        if(target!=='purchases')setPurchasePlan(null);
        setViewState(target);
      }else{
        window.history.replaceState(null,'',appPath(view));
      }
    };
    window.addEventListener('popstate',onBackForward);
    return ()=>window.removeEventListener('popstate',onBackForward);
  },[session?.user.id,session?.shops,session?.isPlatformAdmin,shopId,view]);

  useEffect(()=>{if(!shop)return;
    if(view==='today')api<Today>('/shops/'+shop.id+'/my/today').then(setToday).catch(e=>setError(e.message));
    if(view==='reports'&&owner)void refreshReport();
    if(view==='dashboard'&&owner)void refreshReport(dayOffset(6),day());
    if(view==='staff'&&owner)void refreshStaff();
    if(view==='billing'){
      void loadProducts();
      void api<{enabled:boolean}>('/shops/'+shop.id+'/tax-policy').then(policy=>setTaxEnabled(policy.enabled)).catch(()=>setTaxEnabled(false));
    }
  },[view,shop?.id]);
  async function loadProducts(){if(!shop)return;try{
    const result=await api<{products:ShopProduct[]}>('/shops/'+shop.id+'/products');
    if(activeScanShopId.current!==shop.id)return;
    setProducts(previous=>result.products.filter(p=>p.active).map(p=>({
      ...p,sellingUnits:previous.find(x=>x.id===p.id)?.sellingUnits,
      wholesaleAuthorized:shop.role==='OWNER'
    })));
  }catch(e){setError((e as Error).message);}}
  useEffect(()=>{
    historyRequest.current++;
    setMyHistory(null);
    setHistoryLoading(false);
    setHistoryError('');
    setShowMyHistory(false);
  },[shop?.id,session?.user.id]);
  async function refreshMyHistory(start=historyFrom,end=historyTo,number=historyNumber){
    if(!shop)return;
    const requestId=++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError('');
    setMyHistory(null);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end){
      setHistoryError(language==='bn'?'সঠিক তারিখ নির্বাচন করুন।':'Select a valid date range.');
      setHistoryLoading(false);
      return;
    }
    if(number && !/^\d{1,18}$/.test(number)){
      setHistoryError(language==='bn'?'বিল নম্বরে শুধু সংখ্যা লিখুন।':'Enter digits only for invoice number.');
      setHistoryLoading(false);
      return;
    }
    try{
      const query='?from='+encodeURIComponent(start)+'&to='+encodeURIComponent(end)+(number?'&q='+encodeURIComponent(number):'');
      const result=await api<MyBillHistory>('/shops/'+shop.id+'/my/bills'+query);
      if(requestId===historyRequest.current)setMyHistory(result);
    }catch(e){
      if(requestId===historyRequest.current)setHistoryError((e as Error).message);
    }finally{
      if(requestId===historyRequest.current)setHistoryLoading(false);
    }
  }
  function quickMyHistory(days:number){
    const start=dayOffset(days-1),end=day();
    setHistoryFrom(start);setHistoryTo(end);
    void refreshMyHistory(start,end);
  }
  async function refreshReport(start=from,end=to){
    if(!shop)return;
    const requestId=++reportRequest.current;
    setReportLoading(true);setReport(null);setError('');
    try{
      const result=await api<Report>('/shops/'+shop.id+'/reports?from='+encodeURIComponent(start)+'&to='+encodeURIComponent(end));
      if(requestId===reportRequest.current)setReport(result);
    }catch(e){if(requestId===reportRequest.current)setError((e as Error).message);}
    finally{if(requestId===reportRequest.current)setReportLoading(false);}
  }
  function quickReport(days:number){
    const start=dayOffset(days-1),end=day();
    setFrom(start);setTo(end);void refreshReport(start,end);
  }
  async function refreshStaff(){if(!shop)return;try{const r=await api<{staff:typeof staff}>('/shops/'+shop.id+'/staff');setStaff(r.staff);}catch(e){setError((e as Error).message);}}
  useEffect(()=>{
    let active=true;
    setBundleRecipes([]);setBundleSelected('');setBundleQuantity('1');
    if(!bundleEnabled||!shop?.id)return ()=>{active=false;};
    void api<{recipes:BundleSummary[]}>('/shops/'+shop.id+'/mixed-bundles')
      .then(result=>{if(active)setBundleRecipes(result.recipes.filter(r=>r.active));})
      .catch(e=>{if(active)setError('Bundle লোড হয়নি: '+(e as Error).message);});
    return ()=>{active=false;};
  },[shop?.id]);
  async function addBundleToCart(){
    if(!bundleEnabled||!shop||bundleLoading||inFlight.current||committedBill)return;
    if(!/^[1-9][0-9]{0,5}$/.test(bundleQuantity)){setError('Bundle পরিমাণ সঠিক নয়');return;}
    const selected=bundleRecipes.find(r=>r.id===bundleSelected&&r.active);
    if(!selected){setError('একটি সক্রিয় Bundle নির্বাচন করুন');return;}
    const targetShop=shop.id;
    setBundleLoading(true);setError('');
    try{
      const query=new URLSearchParams({bundleQuantity,version:String(selected.version)});
      const data=await api<{snapshot:{
        recipeId:string;recipeVersion:string;bundleQuantity:string;
        unitPriceMinor:string;totalMinor:string
      }}>('/shops/'+targetShop+'/mixed-bundles/'+selected.id+'/quote?'+query);
      if(activeScanShopId.current!==targetShop||inFlight.current||committedBill)return;
      const snap=data.snapshot;
      if(snap.recipeId!==selected.id||snap.recipeVersion!==String(selected.version)||
        snap.bundleQuantity!==bundleQuantity||!/^\d+$/.test(snap.unitPriceMinor))
        throw Error('Bundle-এর বর্তমান version ও দাম মিলেনি');
      const minor=Number(snap.unitPriceMinor);
      if(!Number.isSafeInteger(minor)||minor<0||minor>10_000_000_000)
        throw Error('Bundle-এর দাম সঠিক নয়');
      const line:Row={...mkRow(),description:selected.name,quantity:bundleQuantity,
        price:(minor/100).toFixed(2),saveToCatalog:false,
        bundleRecipeId:selected.id,bundleRecipeVersion:String(selected.version),
        bundleQuantity,bundleQuoteVerified:true};
      setRows(prev=>{
        const firstEmpty=prev.find(r=>!r.description.trim()&&!r.productId);
        return firstEmpty?prev.map(r=>r.id===firstEmpty.id?{...line,id:r.id}:r):
          [...prev,line];
      });
      setBundleQuantity('1');
    }catch(e){setError('Bundle stock/price যাচাই হয়নি: '+(e as Error).message);}
    finally{setBundleLoading(false);}
  }
  async function refreshBundleRow(row:Row,targetShop:string):Promise<void>{
    if(!bundleEnabled||!row.bundleRecipeId||!row.bundleRecipeVersion||!row.bundleQuantity)
      return;
    const nonce=(bundleQuoteNonce.current.get(row.id)??0)+1;
    bundleQuoteNonce.current.set(row.id,nonce);
    try{
      const query=new URLSearchParams({
        version:row.bundleRecipeVersion,bundleQuantity:row.bundleQuantity
      });
      const {snapshot}=await api<{snapshot:{
        recipeId:string;recipeVersion:string;bundleQuantity:string;
        unitPriceMinor:string;totalMinor:string
      }}>('/shops/'+targetShop+'/mixed-bundles/'+row.bundleRecipeId+'/quote?'+query);
      if(activeScanShopId.current!==targetShop||bundleQuoteNonce.current.get(row.id)!==nonce)return;
      if(snapshot.recipeId!==row.bundleRecipeId||
         snapshot.recipeVersion!==row.bundleRecipeVersion||
         snapshot.bundleQuantity!==row.bundleQuantity)
        throw Error('Bundle version/quantity mismatch');
      const minor=Number(snapshot.unitPriceMinor);
      if(!Number.isSafeInteger(minor)||minor<0||minor>10_000_000_000)
        throw Error('Bundle-এর দাম সঠিক নয়');
      setRows(previous=>previous.map(current=>current.id===row.id&&
        current.bundleRecipeId===snapshot.recipeId&&
        current.bundleRecipeVersion===snapshot.recipeVersion&&
        current.bundleQuantity===snapshot.bundleQuantity
        ?{...current,quantity:snapshot.bundleQuantity,price:(minor/100).toFixed(2),
          bundleQuoteVerified:true}:current));
    }catch(e){
      if(activeScanShopId.current===targetShop&&bundleQuoteNonce.current.get(row.id)===nonce)
        setError('Bundle-এর নতুন stock/price যাচাই হয়নি: '+(e as Error).message);
    }
  }
  useEffect(()=>{
    if(!bundleEnabled||!shop?.id)return;
    for(const row of rows){
      if(row.bundleRecipeId&&row.bundleQuoteVerified!==true&&row.price==='')
        void refreshBundleRow(row,shop.id);
    }
  },[rows,shop?.id]);
  async function refreshScaleRow(row:Row,targetShop:string){
    if(!scaleEnabled||!row.scaleBarcode)return;
    const nonce=(bundleQuoteNonce.current.get(row.id)??0)+1;
    bundleQuoteNonce.current.set(row.id,nonce);
    try{
      const data=await api<{
        product:ShopProduct;scale:{
          barcode:string;quantity:string;unitPriceMinor:number;baseUnits:string;unitCode:UnitCode
        }
      }>('/shops/'+targetShop+'/scale/scan/'+row.scaleBarcode);
      if(activeScanShopId.current!==targetShop||
         bundleQuoteNonce.current.get(row.id)!==nonce)return;
      if(data.product.id!==row.productId||data.scale.barcode!==row.scaleBarcode||
         data.scale.unitCode!==data.product.unitCode||
         quantityToBaseUnits(data.scale.quantity,data.scale.unitCode)!==Number(data.scale.baseUnits))
        throw Error('ওজন বা পণ্য বদলেছে; আবার স্ক্যান করুন');
      setRows(previous=>previous.map(current=>
        current.id===row.id&&current.scaleBarcode===row.scaleBarcode
          ?{...current,quantity:data.scale.quantity,
            price:(data.scale.unitPriceMinor/100).toFixed(2),
            scaleQuoteVerified:true}:current));
    }catch(e){
      if(activeScanShopId.current===targetShop&&bundleQuoteNonce.current.get(row.id)===nonce)
        setError('Scale barcode আবার স্ক্যান/যাচাই করুন: '+(e as Error).message);
    }
  }
  useEffect(()=>{
    if(!scaleEnabled||!shop?.id)return;
    for(const row of rows)
      if(row.scaleBarcode&&row.scaleQuoteVerified!==true&&row.price==='')
        void refreshScaleRow(row,shop.id);
  },[rows,shop?.id]);
  async function fetchSellingUnits(targetShop:string,productId:string):Promise<SellingUnitView[]>{
    if(!musEnabled)return [];
    const data=await api<{units:SellingUnitView[]}>(
      '/shops/'+targetShop+'/retail/products/'+productId+'/selling-units');
    if(activeScanShopId.current!==targetShop)throw Error('দোকান বদলে গেছে। আবার নির্বাচন করুন।');
    setProducts(prev=>prev.map(item=>item.id===productId
      ?{...item,sellingUnits:data.units,wholesaleAuthorized:shop?.id===targetShop&&shop.role==='OWNER'}
      :item));
    return data.units;
  }
  async function quoteSelectedUnit(row:Row,targetShop:string):Promise<void>{
    if(!musEnabled||!row.productId||!row.sellingUnitId)return;
    const nonce=(unitQuoteNonce.current.get(row.id)??0)+1;
    unitQuoteNonce.current.set(row.id,nonce);
    try{
      const query=new URLSearchParams({productId:row.productId,unitId:row.sellingUnitId,
        quantity:row.quantity,priceMode:row.priceTier??'RETAIL'});
      const snapshot=await api<{sellingUnitId:string;sellingUnitPriceMinor:string;
        sellingQuantity:string;sellingPriceTier:'RETAIL'|'WHOLESALE';sellingUnitVersion:number}>(
          '/shops/'+targetShop+'/selling-units/quote?'+query);
      if(activeScanShopId.current!==targetShop||unitQuoteNonce.current.get(row.id)!==nonce)return;
      const minor=Number(snapshot.sellingUnitPriceMinor);
      if(!Number.isSafeInteger(minor)||minor<0||minor>10_000_000_000)
        throw Error('সার্ভারের ইউনিট মূল্য সঠিক নয়');
      setRows(previous=>previous.map(current=>
        current.id===row.id&&current.productId===row.productId&&
        current.sellingUnitId===snapshot.sellingUnitId&&current.quantity===snapshot.sellingQuantity&&
        (current.priceTier??'RETAIL')===snapshot.sellingPriceTier
          ?{...current,price:(minor/100).toFixed(2),sellingUnitQuoteVerified:true}
          :current));
    }catch(error){
      if(activeScanShopId.current===targetShop&&unitQuoteNonce.current.get(row.id)===nonce)
        setError('ইউনিটের মূল্য যাচাই হয়নি: '+(error as Error).message);
    }
  }
  function chooseSellingUnit(rowId:string,unitId:string){
    if(!musEnabled||!shop||inFlight.current||committedBill)return;
    const current=rows.find(r=>r.id===rowId);
    if(!current?.productId)return;
    const selected={...current,sellingUnitId:unitId||undefined,serialNumbers:undefined,physicalPackIds:undefined,
      priceTier:'RETAIL' as const,price:'',sellingUnitQuoteVerified:false};
    unitQuoteNonce.current.set(rowId,(unitQuoteNonce.current.get(rowId)??0)+1);
    setRows(previous=>previous.map(r=>r.id===rowId?selected:r));
    // The rows effect starts exactly one authoritative quote for the new state.
  }
  function chooseSellingUnitTier(rowId:string,tier:'RETAIL'|'WHOLESALE'){
    if(!musEnabled||!shop||inFlight.current||committedBill)return;
    const current=rows.find(r=>r.id===rowId);
    if(!current?.sellingUnitId||!current.productId)return;
    const selected={...current,priceTier:tier,price:'',sellingUnitQuoteVerified:false};
    unitQuoteNonce.current.set(rowId,(unitQuoteNonce.current.get(rowId)??0)+1);
    setRows(previous=>previous.map(r=>r.id===rowId?selected:r));
    // The rows effect quotes the selected price mode once.
  }
  function update(id:string,key:keyof Row,value:string){
    if(inFlight.current||committedBill)return;
    const previous=rows.find(r=>r.id===id);
    if(previous?.sellingUnitId){
      unitQuoteNonce.current.set(id,(unitQuoteNonce.current.get(id)??0)+1);
      if(key==='price')return; // Server-authorized pack prices are not editable.
    }
    setRows(prev=>prev.map(r=>r.id===id?{
      ...r,[key]:value,
      ...(key==='description'?{productId:undefined,serialNumbers:[],physicalPackIds:[],sellingUnitId:undefined,
        sellingUnitQuoteVerified:false,priceTier:undefined}:{})
      ,...(key==='quantity'&&r.sellingUnitId?{sellingUnitQuoteVerified:false,price:''}:{})
    }:r));
    // A quantity edit invalidates the cached amount; the rows effect re-quotes it.
  }
  function reset(){
    if(inFlight.current&&!committedBill){setError(t('app.unsafeReset'));return;}
    setCouponCode('');setCouponQuote(null);
    setLoyaltyMode('STANDARD');setLoyaltyPoints('');
    setLoyaltyPointDiscountMinor(null);setLoyaltyReferralCode('');
    inFlight.current=null;setCommittedBill(null);setResumedHeld(null);setRestaurantSource(null);
    setRows([mkRow()]);setMethod('CASH');setDiscountMode('NONE');setDiscountValue('');
    setCustomer(emptyCustomer());setWalkIn(false);setReceipt(null);setError('');setNotice('');
  }
  function currentHeldEditor(){
    return {
      rows:rows.filter(r=>r.description.trim()||r.productId).map(r=>({
        id:r.id,description:r.description,quantity:r.quantity,price:r.price,
        ...(r.productId?{productId:r.productId}:{}),
        ...(r.sellingUnitId?{sellingUnitId:r.sellingUnitId,sellingPriceMode:r.priceTier??'RETAIL'}:{}),
        ...(r.bundleRecipeId?{bundleRecipeId:r.bundleRecipeId,
          bundleRecipeVersion:r.bundleRecipeVersion,bundleQuantity:r.bundleQuantity}:{}),
        ...(r.scaleBarcode?{scaleBarcode:r.scaleBarcode}:{})
      })),
      customer:{...(customer.id?{id:customer.id}:{}),name:customer.name,
        phone:customer.phone,address:customer.address},
      discountMode,discountValue:discountMode==='NONE'?'':(discountValue||'0'),
      method:method==='MANUAL_MOBILE'||method==='MANUAL_BANK'?method:'CASH'
    } as const;
  }
  async function holdCurrentSale(){
    if(!shop||busy||inFlight.current||committedBill)return;
    if(couponCode||loyaltyMode!=='STANDARD'||loyaltyReferralCode){setError('কুপন/লয়্যালটি/রেফারেলযুক্ত বিল Hold করা যাবে না; আগে অফার বাদ দিন।');return;}
    if(walkIn){setError(t('app.walkinNoHold'));return;}
    if(!rows.some(r=>r.description.trim())){setError(t('app.needItem'));return;}
    if(holdMode==='CHECKING'||holdMode==='ERROR'){
      setError('Hold সার্ভারের অবস্থা যাচাই করা যাচ্ছে না; অনুগ্রহ করে সংযোগ পরীক্ষা করুন।');return;
    }
    if(holdMode==='LOCAL'){
      if(heldSales.filter(x=>x.shopId===shop.id).length>=5){
        setError(t('app.holdLimit'));return;
      }
      setHeldSales(prev=>[...prev,{id:crypto.randomUUID(),shopId:shop.id,createdAt:new Date().toISOString(),
        rows:rows.map(r=>({...r})),customer:{...customer},discountMode,discountValue,method}]);
      setRows([mkRow()]);setCustomer(emptyCustomer());setDiscountMode('NONE');setDiscountValue('');setMethod('CASH');
      setError('');setNotice(t('app.holdSaved')+' — শুধু এই ডিভাইসে, সার্ভারে নয়।');
      return;
    }
    const editor=currentHeldEditor();
    const scope=holdScope.current;
    if(resumedHeld?.shopId===shop.id){
      setBusy(true);setError('');
      try{
        const draft=await heldClient.current.update(
          shop.id,resumedHeld.id,resumedHeld.revision,editor);
        if(holdScope.current!==scope)return;
        setDurableHeld(prev=>[draft,...prev.filter(x=>x.id!==draft.id)]);
        setResumedHeld(null);
        setRows([mkRow()]);setCustomer(emptyCustomer());setDiscountMode('NONE');setDiscountValue('');setMethod('CASH');
        setNotice('পরিবর্তিত Hold সার্ভারে সংরক্ষিত হয়েছে; অন্য ডিভাইস থেকে Refresh করুন।');
      }catch(e){
        if(holdScope.current!==scope)return;
        // Unknown network outcome: the server may have saved the CAS update.
        // Never send a new revision blindly; read back and compare first.
        try{
          const latest=await heldClient.current.get(shop.id,resumedHeld.id);
          if(holdScope.current!==scope)return;
          if(latest.revision===resumedHeld.revision+1&&
            JSON.stringify(latest.editor)===JSON.stringify(editor)){
            setDurableHeld(prev=>[latest,...prev.filter(x=>x.id!==latest.id)]);
            setResumedHeld(null);
            setRows([mkRow()]);setCustomer(emptyCustomer());setDiscountMode('NONE');setDiscountValue('');setMethod('CASH');
            setNotice('Hold আগের অনুরোধেই সার্ভারে সংরক্ষিত হয়েছিল।');
            return;
          }
        }catch{/* Reconciliation read failed: preserve editor, never claim saved. */}
        setError('Hold সেভ নিশ্চিত হয়নি বা অন্য ডিভাইসে বদলেছে। কার্ট অক্ষত আছে; নতুন করে যাচাই করুন।');
      }finally{setBusy(false);}
      return;
    }
    const pending=heldSession.current.snapshot();
    if(pending.stage==='CONFLICT'){
      setError('Hold ID সংঘর্ষ হয়েছে; অন্য ডিভাইসের তথ্য যাচাই ছাড়া নতুন Hold করা যাবে না।');return;
    }
    if(pending.stage==='UNSYNCED'&&JSON.stringify(pending.editor)!==JSON.stringify(editor)){
      setError('আগের Hold সংরক্ষণ নিশ্চিত হয়নি। একই কার্ট পুনরুদ্ধার করে আবার চেষ্টা করুন।');return;
    }
    setBusy(true);setError('');
    try{
      const outcome=pending.stage==='UNSYNCED'
        ?await heldSession.current.retryUnconfirmed()
        :await heldSession.current.startHold(crypto.randomUUID(),editor);
      if(holdScope.current!==scope||outcome.outcome==='SESSION_CHANGED')return;
      if(outcome.outcome!=='SAVED'){
        setError(outcome.outcome==='CONFLICT'
          ?'Hold ID সংঘর্ষ হয়েছে; কার্টের তথ্য যাচাই করুন।'
          :'নেটওয়ার্কে Hold সংরক্ষণের নিশ্চয়তা মেলেনি। একই কার্টে আবার Hold চাপলে একই ID দিয়ে পরীক্ষা হবে।');
        return;
      }
      heldSession.current.clearLocalView();
      setDurableHeld(prev=>[outcome.draft,...prev.filter(x=>x.id!==outcome.draft.id)]);
      setRows([mkRow()]);setCustomer(emptyCustomer());setDiscountMode('NONE');setDiscountValue('');setMethod('CASH');
      setNotice('Hold সার্ভারে সংরক্ষিত হয়েছে। অন্য ডিভাইস থেকে Refresh করে পাওয়া যাবে।');
    }catch(e){if(holdScope.current===scope)setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function resumeHeldSale(id:string){
    if(!shop||busy||inFlight.current||committedBill)return;
    const hasDraft=rows.some(r=>r.description.trim()||r.productId)||customer.name.trim()||customer.phone.trim()
      ||discountMode!=='NONE'||Boolean(discountValue.trim());
    if(hasDraft){setError(t('app.resumeBlock'));return;}
    if(holdMode!=='REMOTE'){
      const candidate=heldSales.find(x=>x.id===id&&x.shopId===shop.id);if(!candidate)return;
      const restored=candidate.rows.map(r=>({...r,id:crypto.randomUUID(),
        sellingUnitQuoteVerified:false,bundleQuoteVerified:false,scaleQuoteVerified:false,
        ...(r.sellingUnitId||r.bundleRecipeId||r.scaleBarcode?{price:''}:{})}));
      try{
        for(const productId of [...new Set(restored.filter(r=>r.sellingUnitId).map(r=>r.productId!))])
          await fetchSellingUnits(shop.id,productId);
      }catch(e){setError('ইউনিটের বর্তমান তথ্য পাওয়া যায়নি: '+(e as Error).message);return;}
      if(shop.id!==activeScanShopId.current)return;
      setRows(restored);
      setCustomer({...candidate.customer});setDiscountMode(candidate.discountMode);setDiscountValue(candidate.discountValue);setMethod(candidate.method);
      setHeldSales(prev=>prev.filter(x=>x.id!==id));
      setNotice(t('app.resumed'));setError('');void loadProducts();
      return;
    }
    const scope=holdScope.current;
    setBusy(true);setError('');
    try{
      // This API reads exactly the referenced product IDs under the same shop
      // scope. The paginated /products list could omit items beyond page 1.
      const {draft:candidate,products:checked,review}=
        await heldClient.current.restore(shop.id,id);
      if(holdScope.current!==scope)return;
      const conflicts=review.issues.filter(i=>![
        'CHECKOUT_SERVER_QUOTE_REQUIRED','CUSTOMER_RECHECK','MANUAL_LINE_REVIEW'
      ].includes(i.code));
      if(conflicts.length){
        setError('Hold-এর পণ্য, দাম বা স্টক বদলেছে ('+
          conflicts.map(x=>x.code).join(', ')+
          ')। মূল কার্ট অক্ষত রয়েছে; নতুন করে যাচাই করুন।');
        return;
      }
      setProducts(previous=>{
        const byId=new Map(previous.map(p=>[p.id,p]));
        for(const p of checked){
          byId.set(p.id,{
            id:p.id,name:p.name,sku:byId.get(p.id)?.sku??'',
            barcodeCode:byId.get(p.id)?.barcodeCode??'',
            unitPriceMinor:p.unitPriceMinor,active:p.active,trackStock:p.trackStock,
            unitCode:p.unitCode,stockOnHand:p.stockOnHand,
            reservedPieces:p.reservedPieces,availablePieces:p.availableBaseUnits
          });
        }
        return [...byId.values()].filter(x=>x.active);
      });
      const restored=candidate.editor.rows.map(r=>{
        const {sellingPriceMode,...body}=r;
        return {...body,saveToCatalog:false,
          ...(r.sellingUnitId?{price:'',priceTier:sellingPriceMode??'RETAIL' as const}:{}),
          ...(r.bundleRecipeId||r.scaleBarcode?{price:''}:{}),
          sellingUnitQuoteVerified:false,bundleQuoteVerified:false,scaleQuoteVerified:false};
      });
      // Recheck each unit list for this shop before revealing a resumed cart.
      // The original held price is presentation-only and never used for posting.
      for(const productId of [...new Set(restored.filter(r=>r.sellingUnitId).map(r=>r.productId!))])
        await fetchSellingUnits(shop.id,productId);
      if(holdScope.current!==scope||shop.id!==activeScanShopId.current)return;
      setRows(restored);
      setCustomer({...candidate.editor.customer});
      setDiscountMode(candidate.editor.discountMode);setDiscountValue(candidate.editor.discountValue);
      setMethod(candidate.editor.method);
      setResumedHeld({shopId:shop.id,id,revision:candidate.revision});
      setNotice('Hold পুনরুদ্ধার হয়েছে। Checkout-এ নতুন করে দাম, স্টক ও অনুমতি যাচাই হবে।');
    }catch(e){if(holdScope.current===scope)setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function discardHeldSale(id:string){
    if(!shop||busy||inFlight.current||committedBill)return;
    if(!window.confirm(t('app.deleteHoldConfirm')))return;
    if(holdMode!=='REMOTE'){
      setHeldSales(prev=>prev.filter(x=>!(x.id===id&&x.shopId===shop.id)));return;
    }
    const scope=holdScope.current;
    setBusy(true);setError('');
    try{
      const draft=await heldClient.current.get(shop.id,id);
      if(holdScope.current!==scope)return;
      await heldClient.current.discard(shop.id,id,draft.revision);
      if(holdScope.current!==scope)return;
      setDurableHeld(prev=>prev.filter(x=>x.id!==id));
      if(resumedHeld?.id===id)setResumedHeld(null);
      setNotice('Hold সার্ভার থেকে বাদ দেওয়া হয়েছে।');
    }catch(e){if(holdScope.current===scope){
      setError('Hold পরিবর্তিত হতে পারে; Refresh করে পুনরায় চেষ্টা করুন: '+(e as Error).message);
      void refreshRemoteHolds(shop.id,scope);
    }}
    finally{setBusy(false);}
  }
  function incrementProductQuantity(current:string,product:ShopProduct):string{
    const unit=product.unitCode??'PCS';
    return baseUnitsToQuantity(quantityToBaseUnits(current,unit)+quantityToBaseUnits(defaultCartQuantity(unit),unit),unit);
  }
  function chooseProduct(rowId:string,productId:string){
    if(inFlight.current||committedBill)return;
    unitQuoteNonce.current.set(rowId,(unitQuoteNonce.current.get(rowId)??0)+1);
    if(!productId){setRows(prev=>prev.map(r=>r.id===rowId?{...r,productId:undefined,serialNumbers:[],physicalPackIds:[],sellingUnitId:undefined,sellingUnitQuoteVerified:false,priceTier:undefined}:r));return;}
    const match=products.find(p=>p.id===productId);if(!match)return;
    setRows(prev=>prev.map(r=>r.id===rowId?{...r,productId:match.id,serialNumbers:[],physicalPackIds:[],description:match.name,quantity:defaultCartQuantity(match.unitCode??'PCS'),price:(match.unitPriceMinor/100).toFixed(2),sellingUnitId:undefined,sellingUnitQuoteVerified:false,priceTier:undefined}:r));
    if(musEnabled&&shop&&!match.sellingUnits)void fetchSellingUnits(shop.id,match.id).catch(e=>setError((e as Error).message));
  }
  function quickAddResolvedProduct(product:ShopProduct){
    if(inFlight.current||committedBill||!product.active)return;
    if(!hasRoomForOne(rows,product)){setError(stockLimitError(product));return;}
    setError('');
    if(musEnabled&&shop&&!product.sellingUnits)void fetchSellingUnits(shop.id,product.id).catch(e=>setError((e as Error).message));
    setRows(prev=>{
      // Recheck against latest cart state even when the item came from bounded server search.
      if(!hasRoomForOne(prev,product))return prev;
      const prior=prev.find(r=>r.productId===product.id&&!r.sellingUnitId&&!r.scaleBarcode&&!r.bundleRecipeId);
      if(prior)return prev.map(r=>r.id===prior.id?{...r,quantity:incrementProductQuantity(r.quantity,product)}:r);
      if(!scannedLinesFitCart(prev,1)){setError('এক বিলে সর্বোচ্চ ৫০টি লাইন');return prev;}
      const empty=prev.find(r=>!r.description.trim()&&!r.productId);
      const next={productId:product.id,description:product.name,quantity:defaultCartQuantity(product.unitCode??'PCS'),price:(product.unitPriceMinor/100).toFixed(2)};
      if(empty)return prev.map(r=>r.id===empty.id?{...r,...next}:r);
      return [...prev,{...mkRow(),...next}];
    });
  }
  function quickAddProduct(productId:string){
    const product=products.find(p=>p.id===productId);
    if(product)quickAddResolvedProduct(product);
  }
  async function resolveScaleScan(targetShop:string,code:string,steps=1):Promise<boolean>{
    if(!scaleEnabled||!/^[0-9]{13}$/.test(code))return false;
    let result:{product:ShopProduct;scale:{
      quantity:string;barcode:string;unitPriceMinor:number;baseUnits:string;unitCode:UnitCode
    }};
    try{
      result=await api<typeof result>('/shops/'+targetShop+'/scale/scan/'+code);
    }catch(error){
      if((error as {code?:string}).code==='SCALE_PREFIX_NOT_CONFIGURED')return false;
      throw error;
    }
    if(!Number.isSafeInteger(steps)||steps<1||steps>30)
      throw Error('স্ক্যানের সংখ্যা অবৈধ');
    if(activeScanShopId.current!==targetShop||inFlight.current||committedBill)
      throw Error('দোকান বা বিল বদলে গেছে। আবার স্ক্যান করুন।');
    const {product,scale}=result;
    if(scale.barcode!==code||scale.unitCode!==product.unitCode||
       !product.trackStock||!product.active||
       !Number.isSafeInteger(scale.unitPriceMinor))
      throw Error('Scale barcode-এর product/price evidence অসম্পূর্ণ');
    if(!scannedLinesFitCart(rows,steps))throw Error('এক বিলে সর্বোচ্চ ৫০টি লাইন');
    const base=quantityToBaseUnits(scale.quantity,scale.unitCode);
    if(base!==Number(scale.baseUnits))throw Error('Scale barcode-এর পরিমাণ মিলছে না');
    setProducts(prev=>prev.some(p=>p.id===product.id)?prev:[...prev,product]);
    setRows(current=>{
      if(activeScanShopId.current!==targetShop||inFlight.current||committedBill)return current;
      if(!scannedLinesFitCart(current,steps)){setError('বিলের লাইনের সীমা শেষ');return current;}
      const newLines:Array<Row>=Array.from({length:steps},()=>({
        ...mkRow(),productId:product.id,description:product.name,quantity:scale.quantity,
        price:(scale.unitPriceMinor/100).toFixed(2),saveToCatalog:false,
        scaleBarcode:code,scaleQuoteVerified:true
      }));
      const blank=current.find(r=>!r.description.trim()&&!r.productId);
      const result=blank?current.map(r=>r.id===blank.id?{...newLines.shift()!,id:r.id}:r):[...current];
      if(result.length+newLines.length>50){setError('বিলের লাইনের সীমা শেষ');return current;}
      return [...result,...newLines];
    });
    return true;
  }
  async function resolveUnitScan(targetShop:string,code:string,steps=1):Promise<boolean>{
    if(!Number.isSafeInteger(steps)||steps<1||steps>30)throw Error('স্ক্যানের সংখ্যা অবৈধ');
    if(!musEnabled)return false;
    let found:{product:ShopProduct;sellingUnit:{sellingUnitId:string}};
    try{
      found=await api<typeof found>('/shops/'+targetShop+'/selling-units/scan/'+encodeURIComponent(code));
    }catch(error){
      if((error as {code?:string}).code==='SELLING_UNIT_BARCODE_NOT_FOUND')return false;
      throw error; // Never reinterpret an ambiguous/inactive unit barcode as one piece.
    }
    if(activeScanShopId.current!==targetShop||inFlight.current||committedBill)
      throw Error('দোকান বা বিল বদলে গেছে। আবার স্ক্যান করুন।');
    const product=found.product,unitId=found.sellingUnit.sellingUnitId;
    const profiles=await fetchSellingUnits(targetShop,product.id);
    if(!profiles.some(p=>p.id===unitId&&p.active))throw Error('ইউনিটটি বন্ধ হয়েছে। আবার স্ক্যান করুন।');
    setProducts(prev=>prev.some(p=>p.id===product.id)?prev:[...prev,{...product,sellingUnits:profiles}]);
    setRows(previous=>{
      const prior=previous.find(r=>r.productId===product.id&&r.sellingUnitId===unitId&&!r.scaleBarcode&&
        (r.priceTier??'RETAIL')==='RETAIL');
      if(prior){
        let next:string|null=prior.quantity;
        for(let i=0;i<steps&&next!==null;i++)next=stepSellingQuantity(next,1);
        if(!next){setError('ইউনিটের পরিমাণ সীমা ছাড়িয়েছে');return previous;}
        return previous.map(r=>r.id===prior.id
          ?{...r,quantity:next,price:'',sellingUnitQuoteVerified:false}:r);
      }
      if(!scannedLinesFitCart(previous,1)){setError('বিলের লাইনের সীমা শেষ');return previous;}
      const newLine:Row={...mkRow(),productId:product.id,description:product.name,
        quantity:String(steps),price:'',sellingUnitId:unitId,priceTier:'RETAIL',
        sellingUnitQuoteVerified:false,saveToCatalog:false};
      const empty=previous.find(r=>!r.productId&&!r.description.trim());
      return empty?previous.map(r=>r.id===empty.id?{...newLine,id:r.id}:r):
        [...previous,newLine];
    });
    return true;
  }
  // Quote the newly scanned unit or edited quantity; the server authorizes again at POST.
  useEffect(()=>{
    if(!musEnabled||!shop?.id)return;
    for(const row of rows){
      if(row.sellingUnitId&&row.productId&&row.sellingUnitQuoteVerified!==true&&row.price==='')
        void quoteSelectedUnit(row,shop.id);
    }
  },[rows,shop?.id]);
  async function scanProduct(inputCode?:string){
    if(!shop||inFlight.current||committedBill||smartScanGroup)return;
    const raw=(inputCode??scanValue).trim();
    const code=musEnabled&&/^[A-Za-z0-9_-]{1,128}$/.test(raw)?raw:normalizeProductBarcode(raw);
    setScanValue('');
    if(!code){setError(t('app.invalidBarcode'));return;}
    if(pendingScans.current.length>=30){setError(t('app.scanQueueFull'));return;}
    pendingScans.current.push(code);
    // Do not drop rapid back-to-back HID scans while a preceding API call is active.
    if(scanFlight.current)return;
    scanFlight.current=true;setScanBusy(true);setError('');
    const shopId=shop.id;
    try{
      while(pendingScans.current.length){
        const nextCode=pendingScans.current.shift()!;
        try{
          if(await resolveUnitScan(shopId,nextCode))continue;
           if(await resolveScaleScan(shopId,nextCode))continue;
          const result=await api<{product?:ShopProduct;scanGroup?:SmartScanGroup}>('/shops/'+shopId+'/products/scan/'+encodeURIComponent(nextCode));
          if(result.scanGroup){
            // A container needs explicit product + quantity selection. Do not
            // allow queued scans to overwrite its modal or partially post a bill.
            pendingScans.current.length=0;
            if(activeScanShopId.current===shopId)setSmartScanGroup({...result.scanGroup,shopId});
            break;
          }
          const p=result.product;
          if(!p)throw Error('স্ক্যান করা পণ্য পাওয়া যায়নি');
          setRows(current=>{
            // Functional state applies each queued scan to the latest cart; never lose increments.
            if(!hasRoomForOne(current,p)){
              setError(stockLimitError(p));return current;
            }
            const prior=current.find(r=>r.productId===p.id&&!r.sellingUnitId&&!r.scaleBarcode&&!r.bundleRecipeId);
            if(prior)return current.map(r=>r.id===prior.id?{...r,quantity:incrementProductQuantity(r.quantity,p)}:r);
            if(!scannedLinesFitCart(current,1)){setError('এক বিলে সর্বোচ্চ ৫০টি লাইন');return current;}
            const empty=current.find(r=>!r.description.trim()&&!r.productId);
            if(empty)return current.map(r=>r.id===empty.id?{...r,productId:p.id,description:p.name,quantity:defaultCartQuantity(p.unitCode??'PCS'),price:(p.unitPriceMinor/100).toFixed(2)}:r);
            return [...current,{...mkRow(),productId:p.id,description:p.name,quantity:defaultCartQuantity(p.unitCode??'PCS'),price:(p.unitPriceMinor/100).toFixed(2)}];
          });
        }catch(e){setError((e as Error).message);}
      }
    }finally{scanFlight.current=false;setScanBusy(false);}
  }
  async function addNativeScannerBatch(raw:NativeSelection[]){
    if(!shop||busy||inFlight.current||committedBill||scanFlight.current)return;
    const shopId=shop.id;
    scanFlight.current=true;setScanBusy(true);setError('');
    try{
      const selections=checkNativeScanSelection(raw,musEnabled);
      if(!selections.length)return;
      // Resolve every barcode first. Calling the single-scan handlers here
      // used to mutate the cart before a later barcode could fail validation.
      const productsFromServer:ResolvedSelection[]=[];
      for(const selection of selections){
        let unitMatch:{product:ShopProduct;sellingUnit:{sellingUnitId:string}}|null=null;
        if(musEnabled){
          try{
            unitMatch=await api<{product:ShopProduct;sellingUnit:{sellingUnitId:string}}>(
              '/shops/'+shopId+'/selling-units/scan/'+encodeURIComponent(selection.barcode));
          }catch(error){
            if((error as {code?:string}).code!=='SELLING_UNIT_BARCODE_NOT_FOUND')throw error;
          }
        }
        if(unitMatch){
          if(selection.steps>30)throw Error('একই Unit barcode সর্বোচ্চ ৩০ বার স্ক্যান করুন');
          const {product,sellingUnit}=unitMatch;
          const profile=await api<{units:SellingUnitView[]}>(
            '/shops/'+shopId+'/retail/products/'+product.id+'/selling-units');
          const query=new URLSearchParams({productId:product.id,unitId:sellingUnit.sellingUnitId,
            quantity:String(selection.steps),priceMode:'RETAIL'});
          const quote=await api<NonNullable<ResolvedSelection['sellingUnitQuote']>>(
            '/shops/'+shopId+'/selling-units/quote?'+query);
          productsFromServer.push({selection,product:{...product,sellingUnits:profile.units},
            sellingUnitQuote:quote});
        }else{
          let scaleMatch:{product:ShopProduct;scale:NonNullable<ResolvedSelection['scaleQuote']>}|null=null;
          if(scaleEnabled&&/^[0-9]{13}$/.test(selection.barcode)){
            try{
              scaleMatch=await api<{product:ShopProduct;scale:NonNullable<ResolvedSelection['scaleQuote']>}>(
                '/shops/'+shopId+'/scale/scan/'+selection.barcode);
            }catch(error){
              if((error as {code?:string}).code!=='SCALE_PREFIX_NOT_CONFIGURED')throw error;
            }
          }
          if(scaleMatch){
            if(selection.steps>30)throw Error('একই Scale barcode সর্বোচ্চ ৩০ বার স্ক্যান করুন');
            productsFromServer.push({selection,product:scaleMatch.product,scaleQuote:scaleMatch.scale});
          }else{
            const result=await api<{product?:ShopProduct;scanGroup?:SmartScanGroup}>(
              '/shops/'+shopId+'/products/scan/'+encodeURIComponent(selection.barcode));
            if(result.scanGroup){
              if(selections.length!==1||selection.steps!==1)
                throw Error('বক্স/শেলফ কোড আলাদাভাবে স্ক্যান করে পণ্য ও পরিমাণ নির্বাচন করুন');
              if(activeScanShopId.current!==shopId||inFlight.current||committedBill)
                throw Error('দোকান বা বিল বদলে গেছে। আবার স্ক্যান করুন।');
              setSmartScanGroup({...result.scanGroup,shopId});
              return;
            }
            if(!result.product)throw Error('স্ক্যান করা পণ্য পাওয়া যায়নি');
            productsFromServer.push({selection,product:result.product});
          }
        }
        if(activeScanShopId.current!==shopId||inFlight.current||committedBill)
          throw Error('দোকান বা বিল বদলে গেছে। আবার স্ক্যান করুন।');
      }
      // Update the product lookup cache without touching physical/financial stock.
      setProducts(previous=>{
        const known=new Map(previous.map(product=>[product.id,product]));
        for(const item of productsFromServer)
          known.set(item.product.id,{...known.get(item.product.id),...item.product});
        return [...known.values()];
      });
      // ONE atomic React cart update: any invalid unit, scale or stock amount
      // rejects the entire batch; the server reauthorizes at invoice POST.
      setRows(previous=>{
        if(activeScanShopId.current!==shopId||inFlight.current||committedBill)return previous;
        try{
          const updated=mergeNativeScanSelection(previous,productsFromServer,()=>crypto.randomUUID());
          setNotice('স্ক্যান করা পণ্যগুলো বিলে যোগ হয়েছে। পরিমাণ ও মোট টাকা দেখে বিল কনফার্ম করুন।');
          return updated;
        }catch(e){setError((e as Error).message);return previous;}
      });
    }catch(e){
      if(activeScanShopId.current===shopId)setError((e as Error).message);
    }finally{
      scanFlight.current=false;setScanBusy(false);
    }
  }
  function prepareRestaurantCanonicalDraft(draft:RestaurantBillHandoff){
    if(!shop||busy||inFlight.current||committedBill||advancedOpen||smartScanGroup){
      setError('আগের বিল বা Pending Checkout আগে শেষ করুন।');return;
    }
    if(!draft.linkAvailable||draft.postingAllowed!==false||draft.kind!=='RESTAURANT_BILL_HANDOFF_DRAFT'||
      draft.ticket.status!=='BILL_REQUESTED'||!Number.isSafeInteger(draft.ticket.version)||
      draft.ticket.version<1||draft.cartLines.length<1||draft.cartLines.length>50){
      setError('Restaurant Ticket থেকে Canonical Bill তৈরির অনুমতি বা প্রস্তুতি নেই।');return;
    }
    try{
      const selected:Row[]=draft.cartLines.map(line=>{
        if(!line.description.trim()||!Number.isSafeInteger(line.qty)||line.qty<1||line.qty>100000||
          line.quantity!==String(line.qty))throw Error('INVALID_TICKET_LINE');
        const product=line.productId?products.find(p=>p.id===line.productId):undefined;
        if(line.productId&&!product)throw Error('RESTAURANT_CATALOG_RELOAD_REQUIRED');
        return {id:crypto.randomUUID(),description:line.description,quantity:line.quantity,
          price:product?(product.unitPriceMinor/100).toFixed(2):'',
          ...(line.productId?{productId:line.productId}:{}),
          saveToCatalog:false};
      });
      if(!window.confirm('Restaurant Ticket #'+draft.ticket.ticketNo+'-এর '+selected.length+
        'টি আইটেম Canonical Billing-এ আনবেন? চূড়ান্ত মূল্য ও Payment নিশ্চিত না করা পর্যন্ত কোনো বিল বা Stock পরিবর্তন হবে না।'))return;
      setRestaurantSource({shopId:shop.id,ticketId:draft.ticket.id,expectedVersion:draft.ticket.version});
      setRows(selected);setDiscountMode('NONE');setDiscountValue('');setCouponCode('');setCouponQuote(null);
      setLoyaltyMode('STANDARD');setLoyaltyPoints('');setLoyaltyReferralCode('');
      setLoyaltyPointDiscountMinor(null);setMethod('CASH');setReceipt(null);setCommittedBill(null);
      setError('');
      setNotice('Ticket #'+draft.ticket.ticketNo+' থেকে Billing Draft প্রস্তুত। Unlinked খাবারের মূল্য নিজে দিন; সব মূল্য, গ্রাহক ও Payment যাচাই করে Confirm করুন।');
      setView('billing');
    }catch{
      setError('টিকিটের Menu Product/পরিমাণ যাচাই করা যায়নি। পণ্য রিফ্রেশ করে আবার চেষ্টা করুন।');
    }
  }
  async function submit(){
    if(!shop||busy||committedBill||smartScanGroup)return;
    if(!inFlight.current&&!g16CheckoutReady){setError(language==='bn'?'অনুমোদিত বিক্রয় লোকেশন নির্বাচন করুন।':'Select a verified sale location.');return;}
    if(scanFlight.current){setError(t('app.waitScan'));return;}
    if(!subscriptionCanBill(shop)){setError(t('app.subscriptionBlocked'));return;}
    if(walkIn&&!walkInAllowed){setError(t('app.walkinUnauthorized'));return;}
    if(!walkIn&&!validCustomer(customer)){setError(t('app.customerRequired'));return;}
    if(rows.some(r=>r.sellingUnitId&&r.sellingUnitQuoteVerified!==true)){
      setError('নির্বাচিত ইউনিটের মূল্য সার্ভার থেকে যাচাই করা হয়নি');return;
    }
    if(rows.some(r=>r.scaleBarcode&&r.scaleQuoteVerified!==true)){
      setError('স্কেলের barcode-এর ওজন/দাম পুনরায় যাচাই করুন');return;
    }
    if(rows.some(r=>r.bundleRecipeId&&r.bundleQuoteVerified!==true)){
      setError('Bundle-এর বর্তমান দাম ও stock আবার যাচাই করুন');return;
    }
    if(rows.some(r=>r.bundleRecipeId)&&(couponCode||loyaltyMode!=='STANDARD'||loyaltyReferralCode||discountMode!=='NONE')){
      setError('Bundle-এর সঙ্গে Coupon, Loyalty বা manual discount এই মুহূর্তে অনুমোদিত নয়');return;
    }
    if(rows.some(r=>r.sellingUnitId)&&(couponCode||loyaltyMode!=='STANDARD'||loyaltyReferralCode)){
      setError('ইউনিট-ভিত্তিক বিলের সঙ্গে Coupon/Loyalty এখনো অনুমোদিত নয়');return;
    }
    if(restaurantSource){
      if(restaurantSource.shopId!==shop.id||discountMode!=='NONE'||couponCode||loyaltyMode!=='STANDARD'||loyaltyReferralCode||
        rows.some(row=>row.saveToCatalog!==false||Boolean(row.sellingUnitId||row.bundleRecipeId||row.scaleBarcode))) {
        setError('Restaurant Ticket-এর পণ্য ও মূল্য যাচাই করে শুধু সাধারণ Canonical Billing ব্যবহার করুন।');return;
      }
      if(!window.confirm('Restaurant Ticket-এর প্রতিটি পণ্য, পরিমাণ, মূল্য, গ্রাহক ও পুরো Payment যাচাই করেছেন? নিশ্চিত করলে কেবল একবার Canonical Bill পোস্ট হবে।'))return;
    }
    setBusy(true);setError('');
    try{
      if(!inFlight.current){
        const lines=rows.map(r=>({description:r.description.trim(),quantity:r.quantity,unitPriceMinor:takaToMinor(r.price),...(r.productId?{productId:r.productId,...(r.serialNumbers?.length?{serialNumbers:r.serialNumbers}:{}),...(r.physicalPackIds?.length?{physicalPackIds:r.physicalPackIds}:{})}:owner&&r.saveToCatalog!==false?{saveToCatalog:true}:{}),...(r.sellingUnitId?{sellingUnitId:r.sellingUnitId,sellingPriceMode:r.priceTier??'RETAIL'}:{}),
          ...(r.bundleRecipeId?{bundleRecipeId:r.bundleRecipeId,bundleRecipeVersion:r.bundleRecipeVersion,
            bundleQuantity:r.bundleQuantity}:{}),
          ...(r.scaleBarcode?{scaleBarcode:r.scaleBarcode}:{})}));
        const info=calculateLines(lines);
        if(info.totalMinor<=0)throw Error(t('app.zeroBill'));
        if(!discount.summary)throw Error(discount.error||t('app.discountInvalid'));
        const applied=calculateBillDiscount(info.totalMinor,discount.input);
        if(couponCode&&(!activeCoupon||!couponQuote||
            couponQuote.subtotalMinor!==info.totalMinor))
          throw Error('কুপন কোডটি বর্তমান বিলের জন্য আবার প্রয়োগ করুন।');
        const usingCoupon=couponCode&&activeCoupon&&couponQuote;
        if(loyaltyMode!=='STANDARD'&&(usingCoupon||discountMode!=='NONE'||taxEnabled))
          throw Error('লয়্যালটির সঙ্গে কুপন, ম্যানুয়াল ছাড় বা Tax-ON দেওয়া যাবে না।');
        if(loyaltyMode==='POINTS'&&(
          loyaltyPointDiscountMinor===null||loyaltyPointDiscountMinor<=0||
          loyaltyPointDiscountMinor>info.totalMinor))
          throw Error('পয়েন্টের ছাড় আবার যাচাই করুন।');
        if(loyaltyReferralCode&&(loyaltyMode!=='STANDARD'||usingCoupon))
          throw Error('রেফারেল কোডটি সাধারণ বিলের সঙ্গে দিতে হবে।');
        if(usingCoupon&&taxEnabled)throw Error('Tax-ON বিলে কুপন এখনো চালু নয়।');
        let payable=usingCoupon?
          info.totalMinor-couponQuote!.discountMinor:loyaltyMode==='POINTS'
            ?info.totalMinor-loyaltyPointDiscountMinor!:applied.netSubtotalMinor;
        let taxConfirmation:Record<string,unknown>|undefined;
        if(taxEnabled){
          const quote=await post<{enabled:boolean;policyVersion:string;subtotalMinor:number;taxMinor:number;rateBps:number;totalMinor:number}>('/shops/'+shop.id+'/tax/preview',{lines,...(discount.input?{discount:discount.input}:{})});
          if(quote.enabled){
            if(!window.confirm('করসহ মোট '+formatBDT(quote.totalMinor)+' (মূল্য '+formatBDT(quote.subtotalMinor)+' + কর '+formatBDT(quote.taxMinor)+')। এই পরিমাণে বিল করবেন?'))return;
            payable=quote.totalMinor;
            taxConfirmation={policyVersion:quote.policyVersion,subtotalMinor:quote.subtotalMinor,rateBps:quote.rateBps,taxMinor:quote.taxMinor,totalMinor:quote.totalMinor};
          }
        }
        inFlight.current={key:crypto.randomUUID(),body:{...(g16OrderSource?{sourceLocationId:g16OrderSource.sourceLocationId}:{}),...(restaurantSource?{restaurantTicket:{ticketId:restaurantSource.ticketId,expectedVersion:restaurantSource.expectedVersion,confirmedPricing:true}}:{}),customer:walkIn?null:{...customer,name:customer.name.trim(),phone:customer.phone.trim(),address:customer.address.trim()||null},lines,payments:[{method,amountMinor:payable}],
          ...(usingCoupon?{couponCode}:discount.input?{discount:discount.input}:{}),
          ...(loyaltyMode!=='STANDARD'?{loyaltyPricingMode:loyaltyMode,
            ...(loyaltyMode==='POINTS'?{loyaltyRedeemPoints:loyaltyPoints}:{})}:{}),
          ...(loyaltyReferralCode?{referralCode:loyaltyReferralCode}:{}),
          ...(taxConfirmation?{taxConfirmation}:{})}};
      }
      const bill=await post<Bill>('/shops/'+shop.id+'/bills',inFlight.current.body,{'idempotency-key':inFlight.current.key});
      // The server has acknowledged a committed invoice. Never replay POST to recover its receipt.
      inFlight.current=null;
      setRestaurantSource(null);
      setCommittedBill({id:bill.id,number:bill.number,shopId:shop.id});
      // Checkout is the sole financial writer. After acknowledged commit only,
      // best-effort CAS discard the resumed *non-financial* Hold.
      if(resumedHeld?.shopId===shop.id){
        const old=resumedHeld;setResumedHeld(null);
        void heldClient.current.discard(shop.id,old.id,old.revision)
          .then(()=>refreshRemoteHolds(shop.id))
          .catch(()=>setError('বিল সেভ হয়েছে, তবে পুরোনো Hold অন্য ডিভাইসে বদলেছে; তালিকা যাচাই করুন।'));
      }
      if(owner)void loadProducts(); // Newly saved free-text products appear in the next bill.
      setCustomer(emptyCustomer());setWalkIn(false);setLoyaltyMode('STANDARD');setLoyaltyPoints('');setLoyaltyPointDiscountMinor(null);setLoyaltyReferralCode('');
      setNotice(t('app.billTitle')+' #'+bill.number+' '+t('app.savedSafely')+
        (bill.catalogSavedCount?(' · '+bill.catalogSavedCount+(language==='bn'?'টি পণ্য পরের বিলের জন্য সেভ হয়েছে':' item(s) saved for future bills')):''));
      try{
        const printed=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+bill.id+'/receipt');
        openPrintPreview(printed);
      }catch{
        setError(t('app.billTitle')+' #'+bill.number+' '+t('app.receiptRetry'));
      }
    }catch(e){
      const code=(e as Error&{code?:string}).code;
      if(code==='TAX_QUOTE_STALE'||code==='TAX_CONFIRMATION_REQUIRED')inFlight.current=null;
      setError((e as Error).message+(code?.startsWith('TAX_')?t('app.taxRetry'):t('app.idempotentRetry')));
    }
    finally{setBusy(false);}
  }
  function openPrintPreview(printed:ReceiptData){
    const paper=printed.defaultPaper||'POS80';
    const preferences=resolvedPreferences(printed.templatePreferences,printed.defaultTemplate);
    setReceipt(printed);setPrintPaper(paper);
    setPrintTemplate(preferences[paper]??resolvedTemplateForPaper(paper,printed.defaultTemplate));
  }
  async function openBill(id:string){if(!shop)return;try{const printed=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+id+'/receipt');openPrintPreview(printed);}catch(e){setError((e as Error).message);}}
  async function retryCommittedReceipt(){
    if(!shop||!committedBill||committedBill.shopId!==shop.id||busy)return;
    setBusy(true);setError('');
    try{
      const printed=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+committedBill.id+'/receipt');
      openPrintPreview(printed);
      setNotice(t('app.billTitle')+' #'+committedBill.number+' '+t('app.receiptReopen'));
    }catch{
      setError(t('app.billTitle')+' #'+committedBill.number+' '+t('app.receiptUnavailable'));
    }finally{setBusy(false);}
  }
  async function resendStaffInvitation(userId:string){
    if(!shop||!owner)return;
    setError('');
    try{
      await post('/shops/'+shop.id+'/staff/'+userId+'/resend-invitation',{});
      setNotice(t('app.staffInvited'));
    }catch(e){setError((e as Error).message);}
  }
  async function disableStaff(userId:string,displayName:string){
    if(!shop||!owner||!window.confirm(displayName+(language==='bn'?'-এর ক্যাশিয়ার অ্যাক্সেস বন্ধ করবেন?':': disable cashier access?')))return;
    try{await post('/shops/'+shop.id+'/staff/'+userId+'/disable',{});setNotice(t('app.staffDisabled'));await refreshStaff();}
    catch(e){setError((e as Error).message);}
  }
  async function onRefundRecorded(record:RefundView){
    if(!shop)return;
    setRefundOpen(false);
    setNotice(t('app.refundStored'));
    try{
      const updated=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+record.invoiceId+'/receipt');
      setReceipt(updated);
      await loadProducts();
      if(view==='today')setToday(await api<Today>('/shops/'+shop.id+'/my/today'));
      if(owner)await refreshReport(view==='dashboard'?dayOffset(6):from,view==='dashboard'?day():to);
    }catch(e){setError((e as Error).message+t('app.refundReload'));}
  }
  async function voidBill(){if(!owner||!shop||!receipt)return;const reason=window.prompt(t('app.voidReason'));if(!reason)return;
    try{await post('/shops/'+shop.id+'/bills/'+receipt.id+'/void',{reason});setReceipt(null);setNotice(t('app.voidDone'));await refreshReport();}
    catch(e){setError((e as Error).message);}
  }
  // The free local editor must not depend on API availability. Identity links
  // are always handled by the existing auth flow instead of the guest editor.
  const guestHasAuthToken=/^#(?:signup$|(?:verify|invite|reset)=|reactivate=)/.test(window.location.hash);
  if(!guestHasAuthToken&&window.location.pathname.replace(/\/+$/,'')==='/invoice-maker')
    return <React.Suspense fallback={<main role="status">{language==='bn'?'ইনভয়েস লোড হচ্ছে…':'Loading Invoice Maker…'}</main>}><GuestInvoiceMaker/></React.Suspense>;
  if(loading)return <div className="loading">Ozzyl Billing · {t('common.loading')}</div>;
  const reactivationHash=window.location.hash.startsWith('#reactivate=')?window.location.hash.slice('#reactivate='.length):'';
  if(reactivationHash)return <StaffReactivationAcceptance token={decodeURIComponent(reactivationHash)} onAccepted={()=>{setSession(null);window.history.replaceState(null,'','/login');}}/>;
  // Identity-token auth takes precedence over public information pages.
  const authHash=/^#(?:signup$|(?:verify|invite|reset)=)/.test(window.location.hash);
  if(!session&&authHash)return <SecureAuth done={identify}/>;
  const pathname=window.location.pathname.replace(/\/+$/,'')||'/';
  const dealerRoute=dealerRouteKind(pathname);
  if(dealerRoute==='public')return <React.Suspense fallback={<main role="status">তথ্য পৃষ্ঠা লোড হচ্ছে…</main>}>
    <DealerPublicEntry pathname={pathname}/>
  </React.Suspense>;
  if(dealerRoute==='login')return <React.Suspense fallback={<main role="status">ডিলার প্রবেশ পৃষ্ঠা লোড হচ্ছে…</main>}>
    <DealerLogin/>
  </React.Suspense>;
  // Shop Owner/Cashier and Platform Admin are never implicit Dealer identities.
  // Only a live authenticated /api/dealer/me reply may render private records.
  if(dealerRoute==='portal')return <React.Suspense fallback={<main role="status">ডিলার পরিচয় যাচাই হচ্ছে…</main>}>
    <DealerPortalEntry key={(session?.user.id??'guest')+':'+platformScope}
      sessionUserId={session?.user.id??null} sessionScope={platformScope}/>
  </React.Suspense>;
  if(!session){
    const authPath=/^\/(login|signup)\/?$/.test(window.location.pathname) || /^\/app(?:\/|$)/.test(window.location.pathname);
    return authPath?<><SecureAuth done={identify}/><a className="guest-auth-route-entry" href="/invoice-maker">{language==='bn'?'লগইন ছাড়া ফ্রি Invoice Maker':'Free Invoice Maker without login'}</a></>:<LandingPage/>;
  }
  if(session.isPlatformAdmin&&(!shop||pathname==='/platform'||pathname==='/platform/dealers'||pathname==='/platform/medicines'))return <PlatformOnlyApp name={session.user.name} sessionScope={platformScope} hasShops={session.shops.length>0} onLogout={()=>{void post("/auth/logout",{}).then(()=>{setPlatformScope(crypto.randomUUID());window.history.replaceState(null,"","/login");setSession(null);}).catch(e=>setError((e as Error).message));}}/>;
  if(!shop)return <div className="empty">{language==='bn'?'দোকান পাওয়া যায়নি':'Shop not found'}</div>;
  return <>
  <div className={'app'+(view==='billing'?' mobile-billing-active billing-fullscreen':' oz-admin-v2')}>
    <aside className="sidebar">
      <div className="brand"><img className="ozzyl-wordmark" src="/branding/ozzyl-wordmark.svg" width="180" height="45" alt="Ozzyl Billing" /></div>
      <div className="store-label">{t('common.yourShop')}</div>
      <div className="store-switch"><ShoppingBag size={18}/><div><strong>{shop.name}</strong><small>{t(owner?'common.owner':'common.cashier')}</small></div></div>
      <BusinessWorkspaceNavigation key={shop.id+'|'+workspaceFocus} focus={workspaceFocus}
        view={view} shopName={shop.name} owner={!!owner} admin={session.isPlatformAdmin}
        onOpen={setView}
        onOpenMedicines={()=>{setCatalogTab('medicines');setView('catalog');}}/>
      <div className="sidebar-bottom"><span><Shield size={15}/>{view==='billing'?(owner?'OWNER ACCESS':'CASHIER ACCESS'):t(owner?'common.owner':'common.cashier')}</span><button onClick={()=>post('/auth/logout',{}).then(()=>{window.history.replaceState(null,'','/login');setSession(null);setReceipt(null);})}><LogOut size={18}/>{t('common.logout')}</button></div>
    </aside>
    <main className="content">
      <MobileAppNavigation view={view} owner={!!owner} admin={session.isPlatformAdmin} focus={workspaceFocus}
        shopName={shop.name} userName={session.user.name}
        onNavigate={next=>{if(next==='emi')setEmiFocus(null);setView(next);window.scrollTo({top:0,behavior:'instant'});}}
        onLogout={()=>{void post('/auth/logout',{}).then(()=>{window.history.replaceState(null,'','/login');setSession(null);setReceipt(null);}).catch(e=>setError((e as Error).message));}}/>
      <header className="topbar"><div className="location">{view==='billing'&&<button type="button" className="billing-back-button" onClick={()=>setView(owner?'dashboard':'today')}>{t(owner?'app.backDashboard':'app.backToday')}</button>}{t('common.shop')} <ChevronRight size={14}/> {t(viewLabels[view])}</div><DesktopUpdateButton lang={language==='en'?'en':'bn'} /><OfflineStatusPill key={'pill-'+shop.id} shopId={shop.id} lang={language==='en'?'en':'bn'} onOpenSettings={()=>setView('settings')}/><ThemeToggle compact/><LanguageSwitcher compact/>{view==='billing'&&<button type="button" className="billing-logout-button" onClick={()=>post('/auth/logout',{}).then(()=>{window.history.replaceState(null,'','/login');setSession(null);setReceipt(null);}).catch(e=>setError((e as Error).message))}><LogOut size={15}/>{t('common.logout')}</button>}<div className="profile"><span className="avatar">{session.user.name.slice(0,1)}</span><div><strong>{session.user.name}</strong><small>{t(owner?'common.owner':'common.cashier')}</small></div></div></header>
      <div className="page">
        <RouteLoadingIndicator loading={busy||scanBusy||reportLoading} label={t('app.validating')}/>
        {view==='billing'&&restaurantSource&&restaurantSource.shopId===shop.id&&<div className="panel" role="status" style={{marginBottom:12}}>
          <strong>Restaurant Ticket → Canonical Bill (Draft)</strong>
          <p>প্রতিটি মূল্য ও সম্পূর্ণ Payment নিশ্চিত করুন। অন্য Ticket বা Hold হিসেবে সংরক্ষণ করবেন না। Server একই Ticket থেকে দ্বিতীয় Invoice প্রত্যাখ্যান করবে।</p>
          <button type="button" className="secondary" disabled={busy||Boolean(inFlight.current)} onClick={reset}>Ticket Draft বাতিল করুন</button>
        </div>}
        {view==='billing'&&<BusinessCheckoutStrip focus={workspaceFocus} owner={!!owner} onOpen={(destination,tab)=>{if(tab)setCatalogTab(tab);setView(destination);}}/>}
        {view==='billing'&&!subscriptionCanBill(shop)&&<SubscriptionNotice shop={shop}/>}
        {error&&<div role="alert" className={'alert error'+(view==='billing'?' billing-inline-notice billing-inline-error':'')}>{error}<button onClick={()=>setError('')}>{t('common.close')}</button></div>}
        {notice&&<div className={'alert success'+(view==='billing'?' billing-inline-notice':'')} role="status">{notice}{view==='billing'&&<button type="button" aria-label={t('common.close')} onClick={()=>setNotice('')}>{t('common.close')}</button>}</div>}
        {committedBill&&committedBill.shopId===shop.id&&view==='billing'&&<div className="alert success billing-inline-notice billing-committed-notice" role="status">
          <strong>{t('app.billTitle')} #{committedBill.number} {t('app.saved')}.</strong>
          {!receipt&&<button type="button" className="secondary" disabled={busy} onClick={()=>{void retryCommittedReceipt();}}>{t('app.receiptOpen')}</button>}
          <button type="button" className="secondary" disabled={busy} onClick={reset}>{t('app.nextBill')}</button>
        </div>}
        {view==='dashboard'&&owner&&<BusinessWorkspaceHome focus={workspaceFocus} ready={!!workspaceReady} owner={!!owner} onOpen={(destination,tab)=>{if(tab)setCatalogTab(tab);setView(destination);}}/>}
        {view==='dashboard'&&owner&&<React.Suspense fallback={<p role="status">{t('app.loadingDashboard')}</p>}><OwnerDashboard shopId={shop.id} shopName={shop.name} subscription={shop} report={report} loading={reportLoading} openBilling={()=>setView('billing')} openReports={()=>setView('reports')} openExpenses={()=>setView('expenses')} openSettings={()=>setView('branding')} openProducts={()=>setView('catalog')} openStaff={()=>setView('staff')} openAccountSettings={()=>setView('settings')} openBill={openBill}/></React.Suspense>}
        {view==='billing'&&bundleEnabled&&<section className="panel" aria-label="Mixed Bundle Quick Add" style={{marginBottom:12}}>
          <strong>Mixed Bundle — দ্রুত বিল যোগ</strong>
          <div style={{display:'flex',flexWrap:'wrap',gap:8,marginTop:8,alignItems:'center'}}>
            <select aria-label="Mixed bundle" value={bundleSelected}
              onChange={event=>setBundleSelected(event.target.value)}>
              <option value="">Bundle নির্বাচন করুন</option>
              {bundleRecipes.filter(x=>x.active).map(recipe=>
                <option key={recipe.id} value={recipe.id}>{recipe.name} · ৳{(Number(recipe.unit_price_minor)/100).toFixed(2)}</option>)}
            </select>
            <label>Bundle সংখ্যা
              <input aria-label="Bundle quantity" inputMode="numeric" value={bundleQuantity}
                onChange={e=>setBundleQuantity(e.target.value)}/>
            </label>
            <button type="button" className="secondary" disabled={bundleLoading||!bundleSelected||busy||!!committedBill}
              onClick={()=>void addBundleToCart()}>
              {bundleLoading?'Stock যাচাই হচ্ছে…':'Bundle বিলে যোগ'}
            </button>
          </div>
          {bundleRecipes.length===0&&<small>Owner → Product Catalog → Mixed Bundle Manager থেকে Bundle তৈরি করুন।</small>}
        </section>}
        {view==='billing'&&g16Ui&&(!g16Current||g16Current.active)&&<section className="pos-card" aria-label="G16 checkout source">
          <label>{language==='bn'?'বিক্রয় লোকেশন':'Sale location'}
            <select aria-label="Sale location" disabled={!g16Current||busy||!!inFlight.current||!!committedBill||advancedOpen}
              value={g16Location?.id??''} onChange={e=>{
                setG16SourceLocation(e.target.value);
                setRows(previous=>previous.map(row=>row.serialNumbers?.length||row.physicalPackIds?.length?{...row,serialNumbers:[],physicalPackIds:[]}:row));
              }}>
              <option value="">{language==='bn'?'নির্বাচন করুন':'Select location'}</option>
              {g16Current?.locations.map(l=><option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
            </select>
          </label>
          <button type="button" className="secondary" disabled={busy||!!inFlight.current||!!committedBill||advancedOpen}
            onClick={()=>setG16Refresh(v=>v+1)}>{language==='bn'?'লোকেশন রিফ্রেশ':'Refresh source'}</button>
          {g16CheckoutError&&<p role="alert">{g16CheckoutError}</p>}
          {g16Current?.active&&!g16Current.shift&&<small>{language==='bn'?'কোনো খোলা ক্যাশ শিফট পাওয়া যায়নি।':'No open cash shift found.'}</small>}
        </section>}
        {view==='billing'&&<BillingWorkspace
          shopId={shop.id} sourceLocationId={g16OrderSource?.sourceLocationId} customer={customer} onChangeCustomer={setCustomer}
          walkInAllowed={walkInAllowed} walkIn={walkIn} onChangeWalkIn={setWalkIn}
          rows={rows} products={products} total={total} method={method} taxEnabled={taxEnabled}
          discountMode={discountMode} discountValue={discountValue}
          discountMinor={activeCoupon&&couponQuote?
            couponQuote.discountMinor:loyaltyMode==='POINTS'?
              loyaltyPointDiscountMinor??0:discount.summary?.discountMinor??0}
          netTotal={activeCoupon&&couponQuote&&total!==null?
            total-couponQuote.discountMinor:loyaltyMode==='POINTS'?
              loyaltyPointDiscountMinor!==null&&total!==null?
                total-loyaltyPointDiscountMinor:null:discount.summary?.netSubtotalMinor??null}
          discountError={discount.error} onDiscountMode={setDiscountMode} onDiscountValue={setDiscountValue}
          couponCode={couponCode} couponQuote={activeCoupon?couponQuote:null}
          couponSignature={couponSignature} couponLines={couponLines}
          couponCustomerId={customer.id??null}
          loyaltyMode={loyaltyMode} loyaltyPoints={loyaltyPoints}
          loyaltyReferralCode={loyaltyReferralCode}
          onLoyaltyMode={mode=>{
            if(mode!==loyaltyMode&&(loyaltyMode==='TIER'||loyaltyMode==='WHOLESALE')){
              setRows(previous=>previous.map(row=>{
                const product=products.find(x=>x.id===row.productId);
                return product?{...row,price:(product.unitPriceMinor/100).toFixed(2)}:row;
              }));
            }
            if(mode!=='STANDARD'){setCouponCode('');setCouponQuote(null);setDiscountMode('NONE');setDiscountValue('');setLoyaltyReferralCode('');}
            setLoyaltyMode(mode);setLoyaltyPointDiscountMinor(null);
          }}
          onLoyaltyPoints={setLoyaltyPoints}
          onLoyaltyPointDiscount={setLoyaltyPointDiscountMinor}
          onLoyaltyReferralCode={setLoyaltyReferralCode}
          onCouponCode={value=>{setCouponQuote(null);setCouponCode(value);
            if(value){
              setDiscountMode('NONE');setDiscountValue('');
              if(loyaltyMode==='TIER'||loyaltyMode==='WHOLESALE'){
                setRows(previous=>previous.map(row=>{
                  const product=products.find(x=>x.id===row.productId);
                  return product?{...row,price:(product.unitPriceMinor/100).toFixed(2)}:row;
                }));
              }
              setLoyaltyMode('STANDARD');setLoyaltyPoints('');
              setLoyaltyPointDiscountMinor(null);setLoyaltyReferralCode('');
            }}}
          onCouponQuote={setCouponQuote}
          scanValue={scanValue} scanBusy={scanBusy} busy={busy} locked={busy||!!inFlight.current||!!committedBill} postedBillNumber={committedBill?.number}
          heldCarts={(holdMode==='REMOTE'
            ?durableHeld.map(x=>({id:x.id,label:x.editor.customer.name.trim()||t('app.unnamedDraft'),
              itemCount:x.editor.rows.filter(r=>r.description.trim()).length,createdAt:x.createdAt}))
            :holdMode==='LOCAL'
              ?heldSales.filter(x=>x.shopId===shop.id).map(x=>({id:x.id,label:x.customer.name.trim()||t('app.unnamedDraft'),
                itemCount:x.rows.filter(r=>r.description.trim()).length,createdAt:x.createdAt}))
              :[])}
          onHold={()=>{if(restaurantSource){setError('Restaurant Ticket Draft Hold করা যাবে না। আগে Ticket Draft বাতিল করুন।');return;}void holdCurrentSale();}} onResumeHeld={id=>{if(restaurantSource){setError('Restaurant Ticket Draft চালু থাকলে অন্য Hold খোলা যাবে না।');return;}void resumeHeldSale(id);}} onDiscardHeld={discardHeldSale} subscriptionBlocked={!subscriptionCanBill(shop)}
          onApplyPharmacyBatchQuote={(rowId,quote)=>{
            if(!shop||activeScanShopId.current!==shop.id||!g16OrderSource||
               quote.locationId!==g16OrderSource.sourceLocationId||!g16CheckoutReady||
               busy||inFlight.current||committedBill||advancedOpen||
               discountMode!=='NONE'||Boolean(discountValue.trim())||taxEnabled||
               Boolean(couponCode)||loyaltyMode!=='STANDARD'||Boolean(loyaltyReferralCode)||
               Boolean(loyaltyPoints)){
              setError('Batch MRP split-এর জন্য discount, coupon, loyalty ও pending checkout বন্ধ রেখে বর্তমান লোকেশন যাচাই করুন।');
              return;
            }
            const target=rows.find(r=>r.id===rowId);
            if(!target||rows.some(r=>r.id!==rowId&&r.productId===target.productId)){
              setError('একই Medicine একাধিক লাইনে রয়েছে। আগে লাইন এক করুন, তারপর নতুন FEFO quote নিন।');
              return;
            }
            try{
              const split=buildBatchPriceDraftSplit({
                row:target,quote,locationId:g16OrderSource.sourceLocationId,
                cartLineCount:rows.length,newId:()=>crypto.randomUUID()
              });
              setRows(previous=>{
                const present=previous.find(r=>r.id===rowId);
                if(!present||present.productId!==target.productId||
                   present.quantity!==target.quantity||present.price!==target.price||
                   previous.length!==rows.length||previous.some(r=>r.id!==rowId&&r.productId===target.productId)){
                  setError('কার্ট পরিবর্তিত হয়েছে; নতুন FEFO quote নিন।');
                  return previous;
                }
                return previous.flatMap(r=>r.id===rowId?split:[r]);
              });
              setError('');
              setNotice('FEFO ব্যাচ অনুযায়ী মূল্য ও লাইনের সংখ্যা ড্রাফটে বসেছে। চূড়ান্ত বিলের আগে মোট টাকা যাচাই করুন।');
            }catch{
              setError('ব্যাচের মূল্য/পরিমাণ পরিবর্তিত হয়েছে বা যাচাই অসম্পূর্ণ। নতুন FEFO quote নিন।');
            }
          }}
          onChangeRow={update} onChooseProduct={chooseProduct}
          onChooseSellingUnit={musEnabled?chooseSellingUnit:undefined}
          onChooseUnitTier={musEnabled?chooseSellingUnitTier:undefined}
          onSerialNumbersChange={(rowId,serials,pack)=>{if(!inFlight.current&&!committedBill)setRows(prev=>prev.map(r=>r.id===rowId?{...r,serialNumbers:pack?[]:serials,physicalPackIds:pack?serials:[]}:r));}}
          canSaveCatalog={!!owner&&!restaurantSource}
          onToggleCatalogSave={(rowId,checked)=>setRows(prev=>prev.map(row=>row.id===rowId?{...row,saveToCatalog:checked}:row))}
          onAddRow={()=>{if(restaurantSource){setError('Restaurant Ticket Draft-এর নতুন লাইন যোগ করা যাবে না।');return;}setRows(current=>{
            if(current.length>=50){setError('এক বিলে সর্বোচ্চ ৫০টি লাইন');return current;}
            return [...current,mkRow()];
          });}}
          onRemoveRow={rowId=>{if(restaurantSource){setError('Ticket Draft-এর লাইন সরানো যাবে না।');return;}if(!inFlight.current)setRows(x=>x.filter(z=>z.id!==rowId));}}
          onQuickAdd={quickAddProduct} onQuickAddProduct={quickAddResolvedProduct} onChangeMethod={setMethod}
          onChangeScan={setScanValue} onScan={()=>{void scanProduct();}} onScanCode={code=>{void scanProduct(code);}} onScanBatch={items=>{void addNativeScannerBatch(items);}}
          onSubmit={()=>{void submit();}} onAdvanced={()=>{if(restaurantSource){setError('Restaurant Ticket-এর বিল শুধু মূল Canonical Checkout-এ Confirm করুন।');return;}if(!g16CheckoutReady){setError(language==='bn'?'অনুমোদিত বিক্রয় লোকেশন নির্বাচন করুন।':'Select a verified sale location.');return;}if(rows.some(r=>r.scaleBarcode&&r.scaleQuoteVerified!==true)){setError('স্কেলের barcode পুনরায় যাচাই হয়নি');return;}if(rows.some(r=>r.bundleRecipeId&&r.bundleQuoteVerified!==true)){setError('Bundle-এর বর্তমান দাম যাচাই করে আবার চেষ্টা করুন।');return;}if(rows.some(r=>r.sellingUnitId&&r.sellingUnitQuoteVerified!==true)){setError('ইউনিটের বর্তমান দাম যাচাই না হওয়া পর্যন্ত Credit/Delivery করা যাবে না।');return;}if(couponCode||loyaltyMode!=='STANDARD'||loyaltyReferralCode){setError('কুপন/লয়্যালটিসহ Credit/Delivery অর্ডার এখনো চালু নয়।');return;}if(walkIn){setError(t('app.walkinCreditError'));return;}if(!inFlight.current&&!committedBill&&discount.summary){setError('');setAdvancedOpen(true);}}} onReset={reset}
        />}
        {G15_OFFLINE_ENABLED&&view==='billing'&&
          <React.Suspense fallback={<p role="status">Offline draft module loading…</p>}>
            <G15ConnectedOfflinePanel
              key={session.user.id+':'+shop.id+':'+shop.role}
              identity={{shopId:shop.id,actorId:session.user.id}}
              role={shop.role} rows={rows} products={products}
              blocked={busy||!!inFlight.current||!!committedBill}/>
          </React.Suspense>}
        {view==='billing'&&smartScanGroup&&smartScanGroup.shopId===shop.id&&<SmartPackPicker group={smartScanGroup}
          onClose={()=>setSmartScanGroup(null)} onChoose={async(product,baseUnits)=>{
            // The printed box is a locator, never permission or a price cache.
            // Re-resolve the actual SKU and stock immediately before cart entry.
            if(activeScanShopId.current!==smartScanGroup.shopId||inFlight.current||committedBill)
              throw Error('দোকান বা বিল বদলে গেছে। আবার স্ক্যান করুন।');
            const fresh=await api<{scanGroup:SmartScanGroup}>(
              '/shops/'+smartScanGroup.shopId+'/products/scan/'+encodeURIComponent(smartScanGroup.code));
            if(activeScanShopId.current!==smartScanGroup.shopId||inFlight.current||committedBill)
              throw Error('দোকান বা বিল বদলে গেছে। আবার স্ক্যান করুন।');
            if(!fresh.scanGroup||fresh.scanGroup.id!==smartScanGroup.id)
              throw Error('বক্সের তথ্য বদলেছে। আবার স্ক্যান করুন।');
            const current=fresh.scanGroup.items.find(item=>item.product.id===product.id);
            if(!current)throw Error('পণ্যটি বক্সে নেই। আবার স্ক্যান করুন।');
            const next=addSmartScanQuantity(rows,current.product,baseUnits,()=>crypto.randomUUID());
            setRows(next);setSmartScanGroup(null);setError('');
            setNotice('পণ্য কার্টে যোগ হয়েছে; বিল কনফার্ম করার আগে মূল্য ও স্টক দেখুন।');
          }}/>}
        {view==='billing'&&holdMode==='LOCAL'&&<p className="tool-muted" role="status">Hold আপাতত শুধু এই ডিভাইসে থাকে; G12 সার্ভার মোড এখনো চালু হয়নি।</p>}
        {view==='billing'&&holdMode==='ERROR'&&<button type="button" className="secondary" onClick={()=>void refreshRemoteHolds(shop.id)}>Hold সার্ভার পুনরায় যাচাই</button>}
        {view==='instant-print'&&<React.Suspense fallback={<p role="status">{t('common.loading')}</p>}><InstantPrintWorkspace key={shop.id} shopId={shop.id} shopName={shop.name}/></React.Suspense>}
        {view==='today'&&<><div className="heading"><div><div className="eyebrow">{t('app.myActivity')}</div><h1>{showMyHistory?(language==='bn'?'আমার বিল হিস্ট্রি':'My bill history'):t('app.myActivity')}</h1><p>{t('app.myOnly')}</p></div><button className="secondary" onClick={()=>{if(showMyHistory)void refreshMyHistory();else api<Today>('/shops/'+shop.id+'/my/today').then(setToday).catch(e=>setError(e.message));}}>{t('common.refresh')}</button></div>
          <div className="insight-shortcuts" aria-label={language==='bn'?'বিলের সময় নির্বাচন':'Choose bill period'}>
            <button type="button" aria-pressed={!showMyHistory} onClick={()=>setShowMyHistory(false)}>{language==='bn'?'আজকের বিল':'Today'}</button>
            <button type="button" aria-pressed={showMyHistory} onClick={()=>{setShowMyHistory(true);void refreshMyHistory();}}>{language==='bn'?'পুরোনো বিল':'Previous bills'}</button>
            {owner&&<button type="button" onClick={()=>setView('reports')}>{language==='bn'?'দোকানের সব বিল':'All shop bills'}</button>}
          </div>
          {showMyHistory?<>
            <div className="filters" role="search">
              <label>{t('app.from')}<input aria-label={t('app.from')} type="date" value={historyFrom} onChange={e=>setHistoryFrom(e.target.value)}/></label>
              <label>{t('app.to')}<input aria-label={t('app.to')} type="date" value={historyTo} onChange={e=>setHistoryTo(e.target.value)}/></label>
              <label>{language==='bn'?'বিল নম্বর':'Invoice number'}<input aria-label={language==='bn'?'বিল নম্বর':'Invoice number'} inputMode="numeric" placeholder={language==='bn'?'শুধু সংখ্যা':'Digits only'} maxLength={18} value={historyNumber} onChange={e=>setHistoryNumber(e.target.value.trim())}/></label>
              <button className="primary" type="button" disabled={historyLoading} onClick={()=>void refreshMyHistory()}>{language==='bn'?'খুঁজুন':'Search'}</button>
            </div>
            <div className="insight-shortcuts">
              <button type="button" onClick={()=>quickMyHistory(7)}>{t('app.last7')}</button>
              <button type="button" onClick={()=>quickMyHistory(30)}>{t('app.last30')}</button>
              <button type="button" onClick={()=>quickMyHistory(90)}>{language==='bn'?'গত ৯০ দিন':'Last 90 days'}</button>
            </div>
            {historyError&&<p className="alert error" role="alert">{historyError}</p>}
            {historyLoading&&<p role="status">{t('common.loading')}</p>}
            {!historyLoading&&myHistory&&<><p className="tool-muted" role="status">{language==='bn'?'পাওয়া বিল: ':'Bills found: '}{myHistory.bills.length}</p><BillTable bills={myHistory.bills} open={openBill}/>{myHistory.truncated&&<p className="tool-muted">{language==='bn'?'প্রথম ১৫০টি বিল দেখানো হয়েছে। আরও বিলের জন্য তারিখ কমিয়ে খুঁজুন।':'Showing 150 bills. Narrow the date range to find older invoices.'}</p>}</>}
          </>:<><div className="metrics"><Stat title={t('app.myBills')} value={String(today?.count??'—')}/><Stat title={t('app.mySales')} value={today?formatBDT(today.totalMinor):'—'}/></div><BillTable bills={today?.bills||[]} open={openBill}/></>}
        </>}
        {view==='reports'&&owner&&<><div className="heading"><div><div className="eyebrow">{t('common.owner')}</div><h1>{t('app.shopReports')}</h1><p>{t('app.salesNotProfit')}</p></div></div>
          {import.meta.env.VITE_G13_RECONCILIATION_ENABLED==='1'&&<>
            <button type="button" className="secondary" aria-expanded={reconciliationExpanded}
              aria-controls="owner-reconciliation-section"
              onClick={()=>setReconciliationExpanded(x=>!x)}>
              {reconciliationExpanded
                ?(language==='bn'?'Reconciliation Review বন্ধ':'Close reconciliation review')
                :(language==='bn'?'ব্যাংক / মোবাইল Reconciliation Review':'Bank / mobile reconciliation review')}
            </button>
            {reconciliationExpanded&&<div id="owner-reconciliation-section">
              <React.Suspense fallback={<p role="status">{language==='bn'?'Reconciliation লোড হচ্ছে…':'Loading reconciliation…'}</p>}>
                <OwnerReconciliation key={shop.id} shopId={shop.id} active={subscriptionCanBill(shop)}/>
              </React.Suspense>
            </div>}
          </>}
          <div className="filters"><label>{t('app.from')}<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>{t('app.to')}<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button className="primary" disabled={reportLoading} onClick={()=>void refreshReport()}>{t('app.viewReports')}</button><button className="secondary" onClick={()=>{if(nativeReportExportAvailable())void shareNativeReportCsv(shop.id,"export",report?.from??from,report?.to??to).catch(e=>setError((e as Error).message));else window.location.href="/api/shops/"+shop.id+"/reports/export.csv?from="+encodeURIComponent(report?.from??from)+"&to="+encodeURIComponent(report?.to??to);}}>{t('app.exportBills')}</button><button className="secondary" onClick={()=>{if(nativeReportExportAvailable())void shareNativeReportCsv(shop.id,"events",report?.from??from,report?.to??to).catch(e=>setError((e as Error).message));else window.location.href="/api/shops/"+shop.id+"/reports/events.csv?from="+encodeURIComponent(report?.from??from)+"&to="+encodeURIComponent(report?.to??to);}}>{t('app.exportEvents')}</button></div>
          <div className="insight-shortcuts" aria-label={t('app.viewReports')}><button onClick={()=>quickReport(1)}>{t('app.today')}</button><button onClick={()=>quickReport(7)}>{t('app.last7')}</button><button onClick={()=>quickReport(30)}>{t('app.last30')}</button></div>
          {reportLoading&&<p className="insight-loading" role="status">{t('app.chartLoading')}</p>}
          {report&&<div className="metrics admin-report-summary" aria-label={t('app.reportSummary')}>
            <Stat title={t('app.gross')} value={formatBDT(report.grossIssuedMinor??0)}/>
            <Stat title={t('app.collected')} value={formatBDT(report.collectedMinor??0)}/>
            <Stat title={t('app.refundRecorded')} value={formatBDT(report.refundRecordedMinor??0)}/>
            <Stat title={t('app.creditAdjusted')} value={formatBDT(report.creditAdjustedMinor??0)}/>
            <Stat title={t('app.outstanding')} value={formatBDT(report.outstandingMinor??0)}/>
            <Stat title={t('app.refundCount')} value={String(report.refundRecordedCount??0)}/>
          </div>}
          {report&&<p className="tool-muted" role="status">নির্বাচিত সময়ের বিক্রি {formatBDT(report.totalMinor)} (বিল তৈরির তারিখে); টাকা আদায় {formatBDT(report.collectedMinor??0)} (আদায়ের তারিখে); রিফান্ডের রেকর্ড {formatBDT(report.refundRecordedMinor??0)} (রেকর্ড করার তারিখে)। {report.byRefundMethod?.map(p=>(p.method==='CASH'?'নগদ':p.method==='MANUAL_BANK'?'ব্যাংক':'মোবাইল')+' '+formatBDT(p.totalMinor)).join(' · ')}। রিফান্ড রেকর্ড করা মানেই ব্যাংক/মোবাইলে স্বয়ংক্রিয়ভাবে টাকা ফেরত নয়।</p>}
          <section className="admin-report-bills" aria-label={t('app.bills')}><h2 className="sectiontitle">{t('app.bills')}</h2><BillTable bills={report?.bills||[]} open={openBill}/>{report?.truncated&&<p>{t('app.first500')}</p>}</section>
          <details className="admin-report-charts" open><summary>{language==='bn'?'বিক্রয় ও আদায়ের বিশ্লেষণ':'Sales & collection analysis'}</summary>
            <React.Suspense fallback={<p role="status">{t('app.loadingReports')}</p>}><ReportInsights report={report} loading={reportLoading}/></React.Suspense>
          </details>
        </>}
        {view==='shifts'&&<React.Suspense fallback={<p role="status">{t('app.cashShiftLoading')}</p>}><CashShifts key={shop.id} shopId={shop.id} active={subscriptionCanBill(shop)} owner={!!owner}/></React.Suspense>}
        {view==='branches'&&import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true'&&<React.Suspense fallback={<p role="status">{t('common.loading')}</p>}><G16BranchWorkspace key={shop.id} shopId={shop.id} owner={!!owner} products={products} staff={staff}/></React.Suspense>}
        {view==='customers'&&<React.Suspense fallback={<p role="status">{t('app.loadingCustomers')}</p>}><CustomerManagement key={shop.id} shopId={shop.id} owner={!!owner} onStartBill={c=>{setRows([mkRow()]);setDiscountMode('NONE');setDiscountValue('');setCustomer(fromCustomer(c));setView('billing');}}
          onOpenEmi={SHOWROOM_EMI_UI_ENABLED&&owner?(invoiceId)=>{setEmiFocus({shopId:shop.id,invoiceId});setView('emi');}:undefined}/></React.Suspense>}
        {view==='branch-pickup'&&!owner&&import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true'&&<React.Suspense fallback={<p role="status">{t('common.loading')}</p>}><G16CashierPickup key={shop.id} shopId={shop.id} active={subscriptionCanBill(shop)}/></React.Suspense>}
        {view==='orders'&&owner&&<React.Suspense fallback={<p role="status">{t('app.loadingDues')}</p>}><TrackedOrders key={shop.id} shopId={shop.id} shopName={shop.name} active={subscriptionCanBill(shop)}/></React.Suspense>}
        {view==='expenses'&&owner&&<React.Suspense fallback={<p role="status">{t('app.loadingExpenses')}</p>}><ExpenseManagement key={shop.id} shopId={shop.id} active={subscriptionCanBill(shop)} shopName={shop.name}/></React.Suspense>}
        {view==='purchases'&&owner&&<React.Suspense fallback={<p role="status">{t('app.loadingPurchases')}</p>}><SupplierPurchases key={shop.id+':'+(purchasePlan?.productId??'normal')} shopId={shop.id} active={subscriptionCanBill(shop)} prefill={purchasePlan?.shopId===shop.id?purchasePlan:undefined}/></React.Suspense>}
        {view==='staff'&&owner&&<><div className="heading"><div><div className="eyebrow">TEAM</div><h1>{t('app.team')}</h1><p>{t('app.staffIntro')}</p></div><button className="primary" onClick={()=>setAddStaff(true)}><Plus size={16}/>{t('app.add')}</button></div>
          <StaffRestoreAction key={shop.id} shopId={shop.id} refreshKey={staffRefreshVersion} onChanged={()=>void refreshStaff()}/>
          {addStaff&&<AddStaff key={shop.id} shopId={shop.id} close={()=>setAddStaff(false)} done={()=>{setAddStaff(false);setStaffRefreshVersion(v=>v+1);void refreshStaff();}}/>}
        </>}
        {view==='restaurant'&&<React.Suspense fallback={<p role="status">{language==='bn'?'রেস্টুরেন্ট লোড হচ্ছে…':'Loading restaurant…'}</p>}><RestaurantWorkspace key={shop.id} shopId={shop.id} owner={!!owner} onOpenCatalog={()=>{setCatalogTab('products');setView('catalog');}} onOpenG16={()=>setView('branches')} g16UiAvailable={import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true'} onPrepareBill={prepareRestaurantCanonicalDraft}/></React.Suspense>}
        {view==='catalog'&&owner&&<><div className="heading"><div><div className="eyebrow">SAVED ITEMS</div><h1>{t('nav.catalog')}</h1><p>{t('app.catalogHelp')}</p></div></div>
          <div role="group" aria-label={t('app.catalogTabs')} className="catalog-workspace-tabs">
            <button type="button" className={catalogTab==='products'?'primary':'secondary'} aria-pressed={catalogTab==='products'} onClick={()=>setCatalogTab('products')}>{t('app.productStock')}</button>
            <button type="button" className={catalogTab==='categories'?'primary':'secondary'} aria-pressed={catalogTab==='categories'} onClick={()=>setCatalogTab('categories')}>{t('app.categoryCost')}</button>
            <button type="button" className={catalogTab==='medicines'?'primary':'secondary'} aria-pressed={catalogTab==='medicines'} onClick={()=>setCatalogTab('medicines')}>{language==='bn'?'ওষুধের ডাটাবেজ':'Medicine Master'}</button>
            <button type="button" className={catalogTab==='insights'?'primary':'secondary'} aria-pressed={catalogTab==='insights'} onClick={()=>setCatalogTab('insights')}>{language==='bn'?'পণ্য ও লাভের বিশ্লেষণ':'Product & margin insights'}</button>
          </div>
          {catalogTab==='products'?<><React.Suspense fallback={<p role="status">{t('app.catalogLoading')}</p>}><ProductCatalog key={shop.id} shopId={shop.id} onSaved={()=>{void loadProducts();setInsightsRevision(v=>v+1);}} stockAdjustProductId={stockAdjustTarget} onStockAdjustmentOpened={()=>setStockAdjustTarget(null)}/></React.Suspense></>:catalogTab==='insights'?<><React.Suspense fallback={<p role="status">{t('app.intelligenceLoading')}</p>}><ProductIntelligencePanel key={shop.id+'-'+insightsRevision} shopId={shop.id} onPlanPurchase={selection=>{if(selection.shopId!==shop.id)return;setPurchasePlan(selection);setView('purchases');}}/></React.Suspense><React.Suspense fallback={<p role="status">{t('app.cogsLoading')}</p>}><COGSCoveragePanel key={'cost-'+shop.id+'-'+insightsRevision} shopId={shop.id}/></React.Suspense><React.Suspense fallback={<p role="status">{t('app.marginLoading')}</p>}><VerifiedGrossMarginPanel key={'margin-'+shop.id+'-'+insightsRevision} shopId={shop.id}/></React.Suspense></>:catalogTab==='categories'?<CategoriesPanel key={shop.id} shopId={shop.id} isOwner={owner} onChanged={()=>void loadProducts()}/>:<React.Suspense fallback={<p role="status">{t('common.loading')}</p>}><>{workspaceFocus==='PHARMACY'&&<PharmacyReadinessPanel key={'ready-'+shop.id} shopId={shop.id} language={language}/>}<MedicineMasterLookup key={shop.id} shopId={shop.id}/></></React.Suspense>}</>}
        {view==='online-store'&&owner&&<React.Suspense fallback={<p role="status">লোড হচ্ছে...</p>}><OnlineStoreSettings key={shop.id} shopId={shop.id}/></React.Suspense>}
        {view==='stock'&&owner&&<><StockAlertsPanel key={shop.id} shopId={shop.id} onStockChange={()=>void loadProducts()} onOpenStockAdjustment={productId=>{setStockAdjustTarget(productId);setCatalogTab('products');setView('catalog');}}/>{workspaceFocus==='PHARMACY'&&<React.Suspense fallback={<p role="status">Batch/Expiry loading…</p>}><PharmacyBatchCustodyPanel key={shop.id} shopId={shop.id}/></React.Suspense>}</>}
        {view==='warranty'&&owner&&<React.Suspense fallback={<p role="status">{t('common.loading')}</p>}><WarrantyManagement key={shop.id} shopId={shop.id}/></React.Suspense>}
        {view==='emi'&&owner&&SHOWROOM_EMI_UI_ENABLED&&<React.Suspense fallback={<p role="status">{t('common.loading')}</p>}><ShowroomEmiDashboard key={shop.id} shopId={shop.id} shopName={shop.name} owner={true}
          active={subscriptionCanBill(shop)} focusInvoiceId={emiFocus?.shopId===shop.id?emiFocus.invoiceId:null}/></React.Suspense>}
        {view==='audit'&&owner&&<AuditViewer key={shop.id} shopId={shop.id}/>}
        {view==='branding'&&owner&&<><div className="heading"><div><div className="eyebrow">RECEIPT STUDIO</div><h1>{t('nav.branding')}</h1><p>{t('app.brandingHelp')}</p></div></div><React.Suspense fallback={<p role="status">{t('app.loadingBranding')}</p>}><BrandingSettings key={shop.id} shopId={shop.id} onSaved={profile=>{setSession(current=>current?{...current,shops:current.shops.map(s=>s.id===shop.id?{...s,name:profile.name}:s)}:current);setPrintPaper(profile.defaultPaper);setPrintTemplate(resolvedTemplateForPaper(profile.defaultPaper,profile.defaultTemplate));}}/></React.Suspense><TaxSettings key={shop.id} shopId={shop.id}/></>}
        {view==='settings'&&<AccountSettings key={shop.id} shop={shop} user={session.user} owner={!!owner}
          walkInAllowed={walkInAllowed} walkInPolicyBusy={walkInPolicyLoading||walkInPolicySaving||busy||!!inFlight.current}
          onChangeWalkInAllowed={enabled=>{void updateWalkInAllowed(enabled);}}
          onIdentityChanged={async()=>{setSession(await api<Session>('/me'));}} onOpenInvoiceDesign={()=>setView('branding')}
          onFocusSaved={(focus,version)=>{setShopWorkspace({shopId:shop.id,focus,version,ready:true});}}
          onOpenSetupTarget={target=>{
            if(!owner)return;
            if(target==='invoiceDesign'){setView('branding');return;}
            if(target==='medicines'){setCatalogTab('medicines');setView('catalog');return;}
            if(target==='restaurant'){setView('restaurant');return;}
            if(target==='products'){setCatalogTab('products');setView('catalog');return;}
            const destinations={stock:'stock',purchases:'purchases',warranty:'warranty',onlineStore:'online-store'} as const;
            setView(destinations[target]);
          }}/>}
        {view==='platform'&&session.isPlatformAdmin&&<PlatformSubscriptionDashboard/>}
      </div>
    </main>
  </div>
  {advancedOpen&&<React.Suspense fallback={<p role="status">{t('app.loadingCredit')}</p>}><TrackedCheckout shopId={shop.id} shopName={shop.name} rows={rows} products={products} totalMinor={discount.summary?.netSubtotalMinor??0}
    discount={discount.input} method={method as OrderPaymentMethod} g16Source={g16OrderSource} owner={!!owner} emiEnabled={SHOWROOM_EMI_UI_ENABLED&&!!owner} initialCustomer={customer} onClose={()=>setAdvancedOpen(false)}
    onSaved={()=>{setRows([mkRow()]);setCustomer(emptyCustomer());setDiscountMode('NONE');setDiscountValue('');setReceipt(null);setNotice(t('app.saveMemo'));void loadProducts();}}
    onViewOrders={()=>setView('orders')}/></React.Suspense>}
  {receipt&&<div className="modal-wrap" role="dialog" aria-label={t('app.receipt')}><div className="modal receipt-modal invoice-studio-modal"><div className="modalhead"><h2>{t('app.preview')}</h2><button className="icon-btn" onClick={()=>setReceipt(null)}><X/></button></div>
    {(printPaper==='POS58'||printPaper==='POS80')&&<label className="receipt-quick-template">{language==='bn'?'প্রিন্ট ডিজাইন নির্বাচন করুন':'Choose receipt template'}
      <select aria-label="Receipt print template" value={resolvedTemplateForPaper(printPaper,printTemplate)} onChange={e=>setPrintTemplate(resolvedTemplateForPaper(printPaper,e.target.value))}>
        {templatesForPaper(printPaper).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
    <div className="invoice-preview-info"><span>{t('app.paperConfigured')}: <strong>{(language==='en'?({'POS80':'POS / Thermal 80 mm','POS58':'POS / Thermal 58 mm','A5':'A5 (148 × 210 mm)','A4':'A4 (210 × 297 mm)','LETTER':'Letter (8.5 × 11 in)'} as Record<PrintPaper,string>)[printPaper]:paperLabels[printPaper])??printPaper}</strong></span><span>{t('app.designChanged')}: {t('nav.settings')} → {t('nav.branding')}</span></div>
    <div className="invoice-preview-layout"><div className={'receipt-preview format-'+printPaper}>{thermalReceipt.thermal
      ?thermalReceipt.src?<img className="thermal-raster-preview" src={thermalReceipt.src} alt={receiptPreviewAlt(receipt,language)}/>
      :<p role={thermalReceipt.error?'alert':'status'} className="thermal-preview-status">{thermalReceipt.error??(language==='bn'?'রসিদের প্রিন্ট ডিজাইন তৈরি হচ্ছে…':'Rendering the receipt preview…')}</p>
      :<ReceiptView bill={receipt} template={printTemplate} paper={printPaper}/>}</div></div>
    {owner&&<PharmacyInvoiceHistory key={receipt.id} shopId={shop.id} invoiceId={receipt.id} revision={receipt.status}/>}
    {owner&&receipt.status==='POSTED'&&<RetailPaymentCorrection key={'retail-correction-'+receipt.id} shopId={shop.id} invoiceId={receipt.id} language={language}/>}
    <BluetoothPrinterControls bill={receipt} paper={printPaper} template={printTemplate} connection={bluetoothPrinter} onChangeConnection={setBluetoothPrinter}
      canvas={thermalReceipt.canvas} previewReady={!thermalReceipt.thermal||thermalReceipt.ready}/>
    <div className="modal-actions"><button className="secondary" onClick={()=>setReceipt(null)}>{t('common.close')}</button>{owner&&receipt.status==='POSTED'&&<button className="danger-btn" onClick={voidBill}>{t('app.void')}</button>}{receipt.refundAllowed&&subscriptionCanBill(shop)&&<button className="danger-btn" onClick={()=>setRefundOpen(true)}>{t('app.recordRefund')}</button>}<button className="primary" disabled={thermalReceipt.thermal&&!thermalReceipt.ready} onClick={()=>window.print()}><Printer size={16}/>{t('app.print')}</button>{view==='billing'&&<button className="secondary" onClick={reset}>{t('app.nextBill')}</button>}</div></div></div>}
  {receipt&&<RefundDialog open={refundOpen} shopId={shop.id} invoiceId={receipt.id} invoiceNumber={receipt.number} status={receipt.status} totalMinor={receipt.totalMinor} role={owner?'OWNER':'CASHIER'} onClose={()=>setRefundOpen(false)} onRecorded={record=>{void onRefundRecorded(record);}}/>}

  <div className={'print-only print-'+printPaper}>{receipt&&(thermalReceipt.thermal
    ?thermalReceipt.src&&<img className="thermal-raster-paper" src={thermalReceipt.src} alt=""/>
    :<ReceiptView bill={receipt} template={printTemplate} paper={printPaper}/>)}</div>
  </>;
}
function Stat({title,value}:{title:string;value:string}){return <div className="stat"><div><span>{title}</span><strong>{value}</strong></div><div className="stat-icon"><Wallet size={23}/></div></div>;}
function BillTable({bills,open}:{bills:Bill[];open:(id:string)=>void}){const {t,language}=useLanguage();return <section className="panel tablepanel"><div className="table-scroll"><table><thead><tr><th>{t('app.billNo')}</th><th>{t('app.date')}</th><th>{t('bill.total')}</th><th>{t('app.status')}</th><th></th></tr></thead><tbody>{bills.map(b=><tr key={b.id}><td className="bill-no">#{b.number}</td><td>{dateText(b.issuedAt,language)}</td><td>{formatBDT(b.totalMinor)}</td><td><span className={'status '+(b.status==='POSTED'?'posted':b.status==='REFUNDED'?'refunded':'voided')}>{t(b.status==='POSTED'?'app.billPosted':b.status==='REFUNDED'?'app.billRefund':'app.billVoid')}</span></td><td><button className="text-btn" onClick={()=>open(b.id)}>{t('app.receipt')} <ChevronRight size={13}/></button></td></tr>)}{bills.length===0&&<tr><td className="nothing" colSpan={5}>{t('app.noBills')}</td></tr>}</tbody></table></div></section>;}
function ReceiptView({bill,template,paper}:{bill:ReceiptData;template:ReceiptTemplate;paper:PrintPaper}){
  return <InvoicePaper bill={bill} template={template} paper={paper}/>;
}
function Auth({done}:{done:()=>Promise<void>}){const [mode,setMode]=useState<'login'|'register'>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[displayName,setName]=useState(''),[shopName,setShopName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await post('/auth/'+(mode==='login'?'login':'register'),mode==='login'?{email,password}:{email,password,displayName,shopName});await done();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  const {t}=useLanguage();
  return <div className="auth-page"><aside className="auth-side"><div className="auth-brand"><img className="ozzyl-wordmark" src="/branding/ozzyl-wordmark.svg" width="180" height="45" alt="Ozzyl Billing" /></div><div><div className="eyebrow">SIMPLE · SMART · SECURE</div><h1>{t('app.authHero')}<br/><em>{t('app.authEasy')}</em></h1><p>{t('app.authDescription')}</p></div><div className="auth-footer">© Ozzyl · Local QA Pilot</div></aside><main className="auth-main"><div className="auth-box"><div className="auth-mobile-brand"><img src="/branding/ozzyl-wordmark.svg" width="200" height="50" alt="Ozzyl Billing" /></div><div className="eyebrow">{mode==='login'?'WELCOME BACK':'LOCAL QA SIGNUP'}</div><h2>{t(mode==='login'?'app.authLogin':'app.authSignup')}</h2><p>{t(mode==='login'?'app.authLoginDescription':'app.authSignupDescription')}</p>{error&&<div role="alert" className="alert error">{error}</div>}<form onSubmit={submit}>{mode==='register'&&<><label>{t('common.name')}<input required value={displayName} onChange={e=>setName(e.target.value)}/></label><label>{t('app.authShopName')}<input required value={shopName} onChange={e=>setShopName(e.target.value)}/></label></>}<label>{t('common.email')}<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>{t('app.authPassword')}<input type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary auth-submit" disabled={busy}>{t(busy?'app.authWait':mode==='login'?'app.authLoginAction':'app.authSignupAction')} <ChevronRight size={17}/></button></form><button className="auth-toggle" onClick={()=>{setMode(mode==='login'?'register':'login');setError('')}}>{t(mode==='login'?'app.authNewShop':'app.authExisting')}</button><div className="auth-disclaimer">Local QA Only — Production চালু নয়</div></div></main></div>;
}
function AddStaff({shopId,close,done}:{shopId:string;close:()=>void;done:()=>void}){const {t}=useLanguage();const [email,setEmail]=useState(''),[displayName,setName]=useState(''),[error,setError]=useState('');async function submit(e:React.FormEvent){e.preventDefault();try{await post('/shops/'+shopId+'/staff',{email,displayName});done();}catch(e){setError((e as Error).message);}}
  return <div className="modal-wrap"><div className="modal smallmodal"><div className="modalhead"><h2>{t('app.addStaffTitle')}</h2><button className="icon-btn" onClick={close}><X/></button></div>{error&&<p className="alert error">{error}</p>}<form className="modalform" onSubmit={submit}><label>{t('common.name')}<input required value={displayName} onChange={e=>setName(e.target.value)}/></label><label>{t('common.email')}<input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><p>{t('app.addStaffHelp')}</p><button className="primary">{t('app.add')}</button></form></div></div>;
}
prepareNativeLaunchRoute();
installNativeApiBridge();
const isPublicStoreRoute=/^\/store\/[a-z0-9][a-z0-9-]{0,62}\/?$/.test(window.location.pathname);
const isPublicInvoiceRoute=/^\/invoice\/[0-9a-f-]{36}\/?$/.test(window.location.pathname);
createRoot(document.getElementById('root')!).render(isPublicStoreRoute?
  <React.Suspense fallback={<main style={{padding:'2rem',fontFamily:'system-ui'}}>স্টোর লোড হচ্ছে...</main>}><PublicStorefront/></React.Suspense>:
  <LanguageProvider>{isPublicInvoiceRoute?
    <React.Suspense fallback={<main role="status">Invoice loading…</main>}><PublicCustomerInvoice/></React.Suspense>:
    <App/>}</LanguageProvider>);
