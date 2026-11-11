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
const GuestInvoiceMaker=React.lazy(async()=>({default:(await import('./GuestInvoiceMaker.js')).GuestInvoiceMaker}));
const DealerLogin=React.lazy(async()=>({default:(await import('./dealer-portal/DealerDashboard.js')).DealerLogin}));
const DealerPortalEntry=React.lazy(async()=>({default:(await import('./dealer-portal/DealerPortalEntry.js')).DealerPortalEntry}));
import {SubscriptionNotice,subscriptionCanBill,type SubscribedShop} from './SubscriptionNotice.js';
import {SecureAuth} from './SecureAuth.js';
import type {SecurityUser} from './AccountSecurity.js';
import {AccountSettings} from './AccountSettings.js';
import {LandingPage} from './LandingPage.js';
import type {ShopProduct,PrintPaper,ReceiptTemplate} from './StoreTools.js';
const ProductCatalog=React.lazy(async()=>({default:(await import('./StoreTools.js')).ProductCatalog}));
const ProductIntelligencePanel=React.lazy(async()=>({default:(await import('./retail/ProductIntelligencePanel.js')).ProductIntelligencePanel}));
const COGSCoveragePanel=React.lazy(async()=>({default:(await import('./retail/COGSCoveragePanel.js')).COGSCoveragePanel}));
const BrandingSettings=React.lazy(async()=>({default:(await import('./StoreTools.js')).BrandingSettings}));
import {CategoriesPanel} from './retail/CategoriesPanel.js';
import {StockAlertsPanel} from './retail/StockAlertsPanel.js';
import {hasRoomForOne,stockLimitError} from './retail/pos-stock-guard.js';
import {AuditViewer} from './retail/AuditViewer.js';
import {StaffRestoreAction,StaffReactivationAcceptance} from './retail/StaffRestoreAction.js';
import {TaxSettings} from './retail/TaxSettings.js';
import {RefundDialog,type RefundView} from './retail/RefundDialog.js';
import {ThemeToggle} from './retail/ThemeToggle.js';
import {RouteLoadingIndicator} from './retail/LoadingStates.js';
import {InvoicePaper} from './InvoiceTemplates.js';
import {resolvedPreferences,resolvedTemplateForPaper,type PrinterType,type TemplatePreferences} from '../shared/print-profile-contract.js';
import './print-profile.css';
import {BluetoothPrinterControls} from './BluetoothPrinterControls.js';
import type {PrinterConnection} from './bluetooth-printer.js';
import './receipt-enhancements.css';
import './invoice-templates.css';
import type {ReportVisualData} from './ReportInsights.js';
const ReportInsights=React.lazy(async()=>({default:(await import('./ReportInsights.js')).ReportInsights}));
const OwnerDashboard=React.lazy(async()=>({default:(await import('./SaaSDashboard.js')).OwnerDashboard}));
import {BillingWorkspace} from './BillingWorkspace.js';
import {normalizeProductBarcode} from './retail/barcode-capture.js';
import {checkNativeScanSelection,mergeNativeScanSelection} from './retail/native-scanner-cart.js';
import type {NativeSelection,ResolvedSelection} from './retail/native-scanner-cart.js';
import {appPath,appViewFromPath,canOpenAppView,type AppView} from './retail/app-location.js';
// Load less-used modules only when their view is opened; ordinary cashier checkout stays eager.
const ExpenseManagement=React.lazy(async()=>({default:(await import('./ExpenseManagement.js')).ExpenseManagement}));
const CustomerManagement=React.lazy(async()=>({default:(await import('./CustomerManagement.js')).CustomerManagement}));
const TrackedCheckout=React.lazy(async()=>({default:(await import('./TrackedCheckout.js')).TrackedCheckout}));
const TrackedOrders=React.lazy(async()=>({default:(await import('./TrackedOrders.js')).TrackedOrders}));
const SupplierPurchases=React.lazy(async()=>({default:(await import('./retail/SupplierPurchases.js')).default}));
const CashShifts=React.lazy(async()=>({default:(await import('./retail/CashShifts.js')).default}));
import type {OrderPaymentMethod} from '../shared/order-delivery-contract.js';
import {emptyCustomer,fromCustomer,validCustomer,type CustomerDraft} from './customer-api.js';
import {MobileAppNavigation} from './MobileAppNavigation.js';
import './saas-refresh.css';
import './brand-theme.css';
import './brand-assets.css';
import './mobile-experience.css';
import './invoice-premium.css';
import './invoice-studio-preview.css';
import './thermal-pos-polish.css';
import './account-settings.css';
import './discount-print.css';
import './retail-ux-polish.css';
import './billing-fullscreen.css';
import './billing-compact.css';
import './billing-speed.css';
import './billing-entry-grid.css';
import './retail/dark-workspaces.css';
import './retail/dark-operations.css';
import './retail/dark-overlays.css';
import './retail/dark-last-mile.css';
import './retail/spacing-detail-polish.css';
import './retail/dark-catalog-cash-spacing.css';

type Shop=SubscribedShop & {id:string;role:'OWNER'|'CASHIER'};
type Session={user:SecurityUser;shops:Shop[];isPlatformAdmin:boolean};
type Bill={id:string;number:string;status:string;totalMinor:number;issuedAt:string;cashierName?:string};
type ReceiptData=Bill&{customerId?:string|null;customerName?:string|null;customerPhone?:string|null;customerAddress?:string|null;discountMinor?:number;discountMode?:'NONE'|'FIXED'|'PERCENT';discountRateBps?:number;subtotalMinor?:number;taxMinor?:number;taxRateBps?:number;refundAllowed?:boolean;refund?:{amountMinor:number;method:string;reason:string;reference:string|null;recordedAt:string;recordedOnly:true}|null;refunds?:Array<{id:string;amountMinor:number;method:string;reason:string;reference:string|null;recordedAt:string;recordedOnly:true}>;creditEvents?:Array<{amountMinor:number;recordedAt:string;reason:string|null;nonCash:true}>;refundRecordedMinor?:number;creditAdjustedMinor?:number;adjustedTotalMinor?:number;netReceivedMinor?:number;dueMinor?:number;storeName:string;storeAddress:string;storePhone:string;storeLogoDataUrl:string|null;footer:string;defaultPaper:PrintPaper;defaultTemplate?:ReceiptTemplate;printerType?:PrinterType;templatePreferences?:TemplatePreferences;lines:{description:string;quantity:string;unitPriceMinor:number;lineTotalMinor:number;unitCode?:UnitCode}[];payments:{method:string;amountMinor:number}[]};
type Today={date:string;count:number;totalMinor:number;bills:Bill[]};
type Report=ReportVisualData&{bills:Bill[];truncated:boolean};
type Row={id:string;description:string;quantity:string;price:string;productId?:string};
type HeldSale={id:string;shopId:string;createdAt:string;rows:Row[];customer:CustomerDraft;
  discountMode:'NONE'|'FIXED'|'PERCENT';discountValue:string;method:string};
const day=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
const dayOffset=(n:number)=>new Date(Date.now()+21600000-n*86400000).toISOString().slice(0,10);
const mkRow=():Row=>({id:crypto.randomUUID(),description:'',quantity:'1',price:''});
const dateText=(v:string)=>new Date(v).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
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
  const [session,setSession]=useState<Session|null>(null),[loading,setLoading]=useState(true);
  // A non-secret UI cache revision. Server-authenticated capabilities,
  // never this token, determine Dealer/Admin authority.
  const [platformScope,setPlatformScope]=useState(()=>crypto.randomUUID());
  const [view,setViewState]=useState<AppView>('billing');
  // Keep the canonical signed-in URL contract, including the new /app/shifts page.
  function setView(next:AppView){
    const activeShop=session?.shops.find(s=>s.id===shopId)??session?.shops[0];
    if(session&&!canOpenAppView(next,activeShop?.role??null,session.isPlatformAdmin))return;
    if(session&&window.location.pathname!==appPath(next)){
      window.history.pushState(null,'',appPath(next));
    }
    setViewState(next);
  }
  const [shopId,setShopId]=useState('');
  const [catalogTab,setCatalogTab]=useState<'products'|'categories'>('products');
  const [stockAdjustTarget,setStockAdjustTarget]=useState<string|null>(null);
  const [taxEnabled,setTaxEnabled]=useState(false);
  const [rows,setRows]=useState<Row[]>([mkRow()]);
  const [heldSales,setHeldSales]=useState<HeldSale[]>([]);
  const [method,setMethod]=useState('CASH');
  const [discountMode,setDiscountMode]=useState<'NONE'|'FIXED'|'PERCENT'>('NONE');
  const [discountValue,setDiscountValue]=useState('');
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
  const [printPaper,setPrintPaper]=useState<PrintPaper>('POS80');
  const [printTemplate,setPrintTemplate]=useState<ReceiptTemplate>('pos80_classic');

  const [bluetoothPrinter,setBluetoothPrinter]=useState<PrinterConnection|null>(null);
  const [today,setToday]=useState<Today|null>(null);
  const [report,setReport]=useState<Report|null>(null);
  const [reportLoading,setReportLoading]=useState(false);
  const reportRequest=useRef(0);
  const [from,setFrom]=useState(dayOffset(6)),[to,setTo]=useState(day());
  const [staff,setStaff]=useState<{id:string;display_name:string;email:string;email_verified_at:string|null;role:string;active:boolean}[]>([]);
  const [addStaff,setAddStaff]=useState(false);
  const [staffRefreshVersion,setStaffRefreshVersion]=useState(0);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const inFlight=useRef<{key:string;body:unknown}|null>(null);
  const scanFlight=useRef(false);
  const pendingScans=useRef<string[]>([]);
  // A delayed lookup from a previous shop must never enter the newly selected shop's cart.
  const activeScanShopId=useRef<string|null>(null);
  const shop=session?.shops.find(x=>x.id===shopId)??session?.shops[0];
  activeScanShopId.current=shop?.id??null;
  const owner=shop?.role==='OWNER';
  const total=useMemo(()=>{
    try{return calculateLines(rows.map(r=>({description:r.description,quantity:r.quantity,unitPriceMinor:takaToMinor(r.price)}))).totalMinor;}
    catch{return null;}
  },[rows]);
  const discount=useMemo(()=>{
    try{
      if(total===null)return {summary:null,error:''};
      const selected:BillDiscount|undefined=discountMode==='NONE'?undefined:discountMode==='FIXED'
        ?{mode:'FIXED',amountMinor:takaToMinor(discountValue||'0')}
        :{mode:'PERCENT',rateBps:parseDiscountPercent(discountValue||'0')};
      return {summary:calculateBillDiscount(total,selected),input:selected,error:''};
    }catch(e){return {summary:null,input:undefined,error:(e as Error).message};}
  },[total,discountMode,discountValue]);
  async function identify(){try{const me=await api<Session>('/me');setPlatformScope(crypto.randomUUID());setSession(me);setShopId(me.shops[0]?.id||'');setViewState((()=>{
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
          // Never let an incoming account or downgraded role inherit private cashier drafts.
          setHeldSales([]);setRows([mkRow()]);setCustomer(emptyCustomer());
          setReceipt(null);setCommittedBill(null);setReport(null);setToday(null);setProducts([]);setStaff([]);setNotice('');
          const hadPendingBill=Boolean(inFlight.current);
          inFlight.current=null;
          setError(hadPendingBill?'আগের লগইনে একটি বিলের ফল অনিশ্চিত ছিল; নতুন বিল করার আগে প্রশাসনিক রেকর্ড যাচাই করুন।':'');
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
      .catch(()=>{if(live){setWalkInAllowed(false);setWalkIn(false);setError('Walk-in সেটিংস লোড করা যায়নি। পুনরায় লগইন করে চেষ্টা করুন।');}})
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
      setNotice(state.enabled?'Walk-in বিল চালু হয়েছে।':'Walk-in বিল বন্ধ হয়েছে।');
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
       /^\/platform(?:\/dealers)?\/?$/.test(window.location.pathname))return;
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
    setProducts(result.products.filter(p=>p.active));
  }catch(e){setError((e as Error).message);}}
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
  function update(id:string,key:keyof Row,value:string){if(inFlight.current||committedBill)return;setRows(prev=>prev.map(r=>r.id===id?{...r,[key]:value,...(key==='description'?{productId:undefined}:{})}:r));}
  function reset(){if(inFlight.current&&!committedBill){setError('আগের বিলের ফল নিশ্চিত হয়নি। একই বিল রিট্রাই করুন; নতুন বিল শুরু করলে ডুপ্লিকেট হতে পারে।');return;}inFlight.current=null;setCommittedBill(null);setRows([mkRow()]);setMethod('CASH');setDiscountMode('NONE');setDiscountValue('');setCustomer(emptyCustomer());setWalkIn(false);setReceipt(null);setError('');setNotice('');}
  function holdCurrentSale(){
    if(!shop||busy||inFlight.current||committedBill)return;
    if(walkIn){setError('Walk-in বিলে Hold নয়; পরে বিক্রির জন্য গ্রাহকের নাম ও নম্বর ব্যবহার করুন।');return;}
    if(!rows.some(r=>r.description.trim())){
      setError('হোল্ড করার জন্য অন্তত একটি পণ্য বা সেবা যুক্ত করুন।');return;
    }
    if(heldSales.filter(x=>x.shopId===shop.id).length>=5){
      setError('এই ট্যাবে সর্বোচ্চ ৫টি বিল হোল্ড করা যাবে। আগে একটি ফিরিয়ে আনুন বা মুছুন।');return;
    }
    setHeldSales(prev=>[...prev,{id:crypto.randomUUID(),shopId:shop.id,createdAt:new Date().toISOString(),
      rows:rows.map(r=>({...r})),customer:{...customer},discountMode,discountValue,method}]);
    setRows([mkRow()]);setCustomer(emptyCustomer());setDiscountMode('NONE');setDiscountValue('');setMethod('CASH');
    setError('');setNotice('বিল সাময়িকভাবে হোল্ড করা হয়েছে। এটি সার্ভারে সেভ হয়নি, স্টকও রিজার্ভ হয়নি।');
  }
  function resumeHeldSale(id:string){
    if(!shop||busy||inFlight.current||committedBill)return;
    const candidate=heldSales.find(x=>x.id===id&&x.shopId===shop.id);if(!candidate)return;
    const hasDraft=rows.some(r=>r.description.trim()||r.productId)||customer.name.trim()||customer.phone.trim()
      ||discountMode!=='NONE'||Boolean(discountValue.trim());
    if(hasDraft){setError('বর্তমান বিল আগে হোল্ড করুন অথবা খালি করুন; অন্যথায় বর্তমান তথ্য হারিয়ে যাবে।');return;}
    setRows(candidate.rows.map(r=>({...r,id:crypto.randomUUID()})));
    setCustomer({...candidate.customer});setDiscountMode(candidate.discountMode);setDiscountValue(candidate.discountValue);setMethod(candidate.method);
    setHeldSales(prev=>prev.filter(x=>x.id!==id));
    setNotice('হোল্ড করা বিল ফিরিয়ে আনা হয়েছে। স্টক ও মূল্য আবার যাচাই করুন।');setError('');
    void loadProducts();
  }
  function discardHeldSale(id:string){
    if(!shop||busy||inFlight.current||committedBill)return;
    if(!window.confirm('হোল্ড করা খসড়া বিলটি মুছে ফেলবেন? এই কাজ ফেরানো যাবে না।'))return;
    setHeldSales(prev=>prev.filter(x=>!(x.id===id&&x.shopId===shop.id)));
  }
  function incrementProductQuantity(current:string,product:ShopProduct):string{
    const unit=product.unitCode??'PCS';
    return baseUnitsToQuantity(quantityToBaseUnits(current,unit)+quantityToBaseUnits(defaultCartQuantity(unit),unit),unit);
  }
  function chooseProduct(rowId:string,productId:string){
    if(inFlight.current||committedBill)return;
    if(!productId){setRows(prev=>prev.map(r=>r.id===rowId?{...r,productId:undefined}:r));return;}
    const match=products.find(p=>p.id===productId);if(!match)return;
    setRows(prev=>prev.map(r=>r.id===rowId?{...r,productId:match.id,description:match.name,quantity:defaultCartQuantity(match.unitCode??'PCS'),price:(match.unitPriceMinor/100).toFixed(2)}:r));
  }
  function quickAddResolvedProduct(product:ShopProduct){
    if(inFlight.current||committedBill||!product.active)return;
    if(!hasRoomForOne(rows,product)){setError(stockLimitError(product));return;}
    setError('');
    setRows(prev=>{
      // Recheck against latest cart state even when the item came from bounded server search.
      if(!hasRoomForOne(prev,product))return prev;
      const prior=prev.find(r=>r.productId===product.id);
      if(prior)return prev.map(r=>r.id===prior.id?{...r,quantity:incrementProductQuantity(r.quantity,product)}:r);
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
  async function scanProduct(inputCode?:string){
    if(!shop||inFlight.current||committedBill||activeScanShopId.current!==shop.id)return;
    const code=normalizeProductBarcode(inputCode??scanValue);
    setScanValue('');
    if(!code){setError('ইন্টারনাল বারকোড O-এর পরে ৬–১২টি সংখ্যা হতে হবে।');return;}
    if(pendingScans.current.length>=30){setError('অনেকগুলো স্ক্যান অপেক্ষায় আছে; আগেরগুলো যোগ হওয়ার পরে আবার স্ক্যান করুন।');return;}
    pendingScans.current.push(code);
    // Do not drop rapid back-to-back HID scans while a preceding API call is active.
    if(scanFlight.current)return;
    scanFlight.current=true;setScanBusy(true);setError('');
    const shopId=shop.id;
    try{
      while(pendingScans.current.length){
        // Shop/session changes invalidate every outstanding lookup for the previous cart.
        if(activeScanShopId.current!==shopId||inFlight.current||committedBill){pendingScans.current=[];break;}
        const nextCode=pendingScans.current.shift()!;
        try{
          const result=await api<{product:ShopProduct}>('/shops/'+shopId+'/products/scan/'+encodeURIComponent(nextCode));
          if(activeScanShopId.current!==shopId||inFlight.current||committedBill){pendingScans.current=[];break;}
          const p=result.product;
          setRows(current=>{
            // This is checked again when React applies a deferred functional state update.
            if(activeScanShopId.current!==shopId)return current;
            // Functional state applies each queued scan to the latest cart; never lose increments.
            if(!hasRoomForOne(current,p)){
              setError(stockLimitError(p));return current;
            }
            const prior=current.find(r=>r.productId===p.id);
            if(prior)return current.map(r=>r.id===prior.id?{...r,quantity:incrementProductQuantity(r.quantity,p)}:r);
            const empty=current.find(r=>!r.description.trim()&&!r.productId);
            if(empty)return current.map(r=>r.id===empty.id?{...r,productId:p.id,description:p.name,quantity:defaultCartQuantity(p.unitCode??'PCS'),price:(p.unitPriceMinor/100).toFixed(2)}:r);
            return [...current,{...mkRow(),productId:p.id,description:p.name,quantity:defaultCartQuantity(p.unitCode??'PCS'),price:(p.unitPriceMinor/100).toFixed(2)}];
          });
        }catch(e){if(activeScanShopId.current===shopId)setError((e as Error).message);}
      }
    }finally{scanFlight.current=false;setScanBusy(false);}
  }
  async function addNativeScannerBatch(raw:NativeSelection[]){
    if(!shop||busy||inFlight.current||committedBill||scanFlight.current)return;
    const shopId=shop.id;
    scanFlight.current=true;setScanBusy(true);setError('');
    try{
      const selections=checkNativeScanSelection(raw);
      if(!selections.length)return;
      const productsFromServer:ResolvedSelection[]=[];
      for(const selection of selections){
        // Re-fetch authoritative price, availability, tenant and active status.
        const result=await api<{product:ShopProduct}>(
          '/shops/'+shopId+'/products/scan/'+encodeURIComponent(selection.barcode));
        if(activeScanShopId.current!==shopId||inFlight.current||committedBill)
          throw Error('দোকান বা বিল বদলে গেছে। আবার স্ক্যান করুন।');
        productsFromServer.push({selection,product:result.product});
      }
      // Validate against the newest cart using a single functional update.
      // On any insufficient stock, the whole batch is kept out.
      setRows(previous=>{
        if(activeScanShopId.current!==shopId||inFlight.current||committedBill)return previous;
        try{return mergeNativeScanSelection(previous,productsFromServer,()=>crypto.randomUUID());}
        catch(e){setError((e as Error).message);return previous;}
      });
      setNotice('স্ক্যান করা পণ্যগুলো বিলে যোগ হয়েছে। পরিমাণ ও মোট টাকা দেখে বিল কনফার্ম করুন।');
    }catch(e){
      if(activeScanShopId.current===shopId)setError((e as Error).message);
    }finally{
      scanFlight.current=false;setScanBusy(false);
    }
  }
  async function submit(){
    if(!shop||busy||committedBill)return;
    if(scanFlight.current){setError('স্ক্যান শেষ হওয়ার পরে বিল সেভ করুন।');return;}
    if(!subscriptionCanBill(shop)){setError('সাবস্ক্রিপশন বন্ধ বা মেয়াদ শেষ। নতুন বিলের জন্য Admin-এর সঙ্গে যোগাযোগ করুন।');return;}
    if(walkIn&&!walkInAllowed){setError('এই দোকানে Walk-in বিল অনুমোদিত নয়।');return;}
    if(!walkIn&&!validCustomer(customer)){setError('বিলের জন্য গ্রাহকের নাম ও সঠিক মোবাইল নম্বর দিন।');return;}
    setBusy(true);setError('');
    try{
      if(!inFlight.current){
        const lines=rows.map(r=>({description:r.description.trim(),quantity:r.quantity,unitPriceMinor:takaToMinor(r.price),...(r.productId?{productId:r.productId}:{})}));
        const info=calculateLines(lines);
        if(info.totalMinor<=0)throw Error('বিলের মোট শূন্য নয়');
        if(!discount.summary)throw Error(discount.error||'ডিসকাউন্ট সঠিক নয়');
        const applied=calculateBillDiscount(info.totalMinor,discount.input);
        let payable=applied.netSubtotalMinor;
        let taxConfirmation:Record<string,unknown>|undefined;
        if(taxEnabled){
          const quote=await post<{enabled:boolean;policyVersion:string;subtotalMinor:number;taxMinor:number;rateBps:number;totalMinor:number}>('/shops/'+shop.id+'/tax/preview',{lines,...(discount.input?{discount:discount.input}:{})});
          if(quote.enabled){
            if(!window.confirm('করসহ মোট '+formatBDT(quote.totalMinor)+' (মূল্য '+formatBDT(quote.subtotalMinor)+' + কর '+formatBDT(quote.taxMinor)+')। এই পরিমাণে বিল করবেন?'))return;
            payable=quote.totalMinor;
            taxConfirmation={policyVersion:quote.policyVersion,subtotalMinor:quote.subtotalMinor,rateBps:quote.rateBps,taxMinor:quote.taxMinor,totalMinor:quote.totalMinor};
          }
        }
        inFlight.current={key:crypto.randomUUID(),body:{customer:walkIn?null:{...customer,name:customer.name.trim(),phone:customer.phone.trim(),address:customer.address.trim()||null},lines,payments:[{method,amountMinor:payable}],...(discount.input?{discount:discount.input}:{}),...(taxConfirmation?{taxConfirmation}:{})}};
      }
      const bill=await post<Bill>('/shops/'+shop.id+'/bills',inFlight.current.body,{'idempotency-key':inFlight.current.key});
      // The server has acknowledged a committed invoice. Never replay POST to recover its receipt.
      inFlight.current=null;
      setCommittedBill({id:bill.id,number:bill.number,shopId:shop.id});
      setCustomer(emptyCustomer());setWalkIn(false);
      setNotice('বিল #'+bill.number+' নিরাপদে সেভ হয়েছে।');
      try{
        const printed=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+bill.id+'/receipt');
        openPrintPreview(printed);
      }catch{
        setError('বিল #'+bill.number+' সেভ হয়েছে, কিন্তু রসিদ লোড হয়নি। আবার বিল না করে “রসিদ আবার খুলুন” ব্যবহার করুন।');
      }
    }catch(e){
      const code=(e as Error&{code?:string}).code;
      if(code==='TAX_QUOTE_STALE'||code==='TAX_CONFIRMATION_REQUIRED')inFlight.current=null;
      setError((e as Error).message+(code?.startsWith('TAX_')?' — নতুন কর হিসাব নিয়ে আবার চেষ্টা করুন।':' — আগের অনুরোধটি একই বিল হিসেবে রিট্রাই করা যাবে।'));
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
      setNotice('বিল #'+committedBill.number+' সেভ আছে; রসিদ আবার খোলা হয়েছে।');
    }catch{
      setError('বিল #'+committedBill.number+' আগে থেকেই সেভ আছে। রসিদ এখনো লোড হচ্ছে না; পরে আবার চেষ্টা করুন।');
    }finally{setBusy(false);}
  }
  async function resendStaffInvitation(userId:string){
    if(!shop||!owner)return;
    setError('');
    try{
      await post('/shops/'+shop.id+'/staff/'+userId+'/resend-invitation',{});
      setNotice('আমন্ত্রণের ইমেইল আবার পাঠানো হয়েছে।');
    }catch(e){setError((e as Error).message);}
  }
  async function disableStaff(userId:string,displayName:string){
    if(!shop||!owner||!window.confirm(displayName+'-এর ক্যাশিয়ার অ্যাক্সেস বন্ধ করবেন?'))return;
    try{await post('/shops/'+shop.id+'/staff/'+userId+'/disable',{});setNotice('কর্মচারীর অ্যাক্সেস বন্ধ হয়েছে।');await refreshStaff();}
    catch(e){setError((e as Error).message);}
  }
  async function onRefundRecorded(record:RefundView){
    if(!shop)return;
    setRefundOpen(false);
    setNotice('রিফান্ডের রেকর্ড সংরক্ষিত হয়েছে। অর্থ ফেরত স্বয়ংক্রিয়ভাবে সম্পন্ন হয়নি।');
    try{
      const updated=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+record.invoiceId+'/receipt');
      setReceipt(updated);
      await loadProducts();
      if(view==='today')setToday(await api<Today>('/shops/'+shop.id+'/my/today'));
      if(owner)await refreshReport(view==='dashboard'?dayOffset(6):from,view==='dashboard'?day():to);
    }catch(e){setError((e as Error).message+' — রিফান্ড রেকর্ড হয়েছে, রসিদ আবার খুলুন।');}
  }
  async function voidBill(){if(!owner||!shop||!receipt)return;const reason=window.prompt('বিল বাতিলের কারণ লিখুন:');if(!reason)return;
    try{await post('/shops/'+shop.id+'/bills/'+receipt.id+'/void',{reason});setReceipt(null);setNotice('বিল বাতিল করা হয়েছে।');await refreshReport();}
    catch(e){setError((e as Error).message);}
  }
  // Public guest documents are device-local. Never wait for /api/me or require a shop.
  // Verification/invitation tokens keep their existing SecureAuth priority.
  const isAuthTokenHash=/^#(?:signup$|(?:verify|invite|reset)=|reactivate=)/.test(window.location.hash);
  if(!isAuthTokenHash&&window.location.pathname.replace(/\/+$/,'')==='/invoice-maker')
    return <React.Suspense fallback={<main role="status">Invoice Maker লোড হচ্ছে…</main>}><GuestInvoiceMaker/></React.Suspense>;
  if(loading)return <div className="loading">Ozzyl Billing চালু হচ্ছে…</div>;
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
    return authPath?<SecureAuth done={identify}/>:<LandingPage/>;
  }
  if(session.isPlatformAdmin&&(!shop||pathname==='/platform'||pathname==='/platform/dealers'))return <PlatformOnlyApp name={session.user.name} sessionScope={platformScope} hasShops={session.shops.length>0} onLogout={()=>{void post("/auth/logout",{}).then(()=>{setPlatformScope(crypto.randomUUID());window.history.replaceState(null,"","/login");setSession(null);}).catch(e=>setError((e as Error).message));}}/>;
  if(!shop)return <div className="empty">দোকান পাওয়া যায়নি</div>;
  return <>
  <div className={'app'+(view==='billing'?' mobile-billing-active billing-fullscreen':'')}>
    <aside className="sidebar">
      <div className="brand"><img className="ozzyl-brand-icon" src="/branding/ozzyl-icon.svg" width="42" height="42" alt="" /><div><strong>OZZYL</strong><small>BILLING</small></div></div>
      <div className="store-label">আপনার দোকান</div>
      <div className="store-switch"><ShoppingBag size={18}/><div><strong>{shop.name}</strong><small>{owner?'দোকানের মালিক':'ক্যাশিয়ার'}</small></div></div>
      <nav>
        {owner&&<button className={view==='dashboard'?'active':''} onClick={()=>setView('dashboard')}><LayoutDashboard size={18}/>ড্যাশবোর্ড</button>}
        <button className={view==='billing'?'active':''} onClick={()=>setView('billing')}><Plus size={18}/>নতুন বিল</button>
        <button className={view==='today'?'active':''} onClick={()=>setView('today')}><Receipt size={18}/>আমার আজকের হিসাব</button>
        <button className={view==='shifts'?'active':''} onClick={()=>setView('shifts')}><Wallet size={18}/>Cash Shift</button>
        <button className={view==='customers'?'active':''} onClick={()=>setView('customers')}><Users size={18}/>গ্রাহক ব্যবস্থাপনা</button>
        {owner&&<button className={view==='orders'?'active':''} onClick={()=>setView('orders')}><Wallet size={18}/>বাকি ও ডেলিভারি</button>}
        {owner&&<><button className={view==='reports'?'active':''} onClick={()=>setView('reports')}><BarChart3 size={18}/>সম্পূর্ণ রিপোর্ট</button>
          <button className={view==='expenses'?'active':''} onClick={()=>setView('expenses')}><Wallet size={18}/>খরচ ব্যবস্থাপনা</button>
          <button className={view==='purchases'?'active':''} onClick={()=>setView('purchases')}><Package size={18}/>Supplier ও Purchase</button>
          <button className={view==='staff'?'active':''} onClick={()=>setView('staff')}><Users size={18}/>কর্মচারী</button>
          <button className={view==='catalog'?'active':''} onClick={()=>setView('catalog')}><Package size={18}/>পণ্য তালিকা</button>
          <button className={view==='stock'?'active':''} onClick={()=>setView('stock')}><Package size={18}/>স্টক সতর্কতা</button>
          <button className={view==='audit'?'active':''} onClick={()=>setView('audit')}><Shield size={18}/>অডিট হিস্টরি</button>
          <button className={view==='branding'?'active':''} onClick={()=>setView('branding')}><Settings2 size={18}/>দোকান ও বিল ডিজাইন</button></>}
        <button className={view==='settings'?'active':''} onClick={()=>setView('settings')}><Shield size={18}/>সেটিংস</button>
        {session.isPlatformAdmin&&<button className={view==='platform'?'active':''} onClick={()=>window.location.assign('/platform')}><Shield size={18}/>প্ল্যাটফর্ম অ্যাডমিন</button>}
        {session.isPlatformAdmin&&<button type="button" onClick={()=>window.location.assign('/platform/dealers')}><Users size={18}/>ডিলার পরিচালনা</button>}
      </nav>
      <div className="sidebar-bottom"><span><Shield size={15}/>{owner?'OWNER ACCESS':'CASHIER ACCESS'}</span><button onClick={()=>post('/auth/logout',{}).then(()=>{window.history.replaceState(null,'','/login');setSession(null);setReceipt(null);})}><LogOut size={18}/>লগআউট</button></div>
    </aside>
    <main className="content">
      <MobileAppNavigation view={view} owner={!!owner} admin={session.isPlatformAdmin}
        shopName={shop.name} userName={session.user.name}
        onNavigate={next=>{setView(next);window.scrollTo({top:0,behavior:'instant'});}}
        onLogout={()=>{void post('/auth/logout',{}).then(()=>{window.history.replaceState(null,'','/login');setSession(null);setReceipt(null);}).catch(e=>setError((e as Error).message));}}/>
      <header className="topbar"><div className="location">{view==='billing'&&<button type="button" className="billing-back-button" onClick={()=>setView(owner?'dashboard':'today')}>{owner?'ড্যাশবোর্ডে ফিরুন':'আজকের হিসাবে ফিরুন'}</button>}দোকান <ChevronRight size={14}/> {view==='dashboard'?'ড্যাশবোর্ড':view==='billing'?'নতুন বিল':view==='today'?'আজকের হিসাব':view==='shifts'?'Cash Shift':view==='customers'?'গ্রাহক ব্যবস্থাপনা':view==='orders'?'বাকি ও ডেলিভারি':view==='reports'?'সম্পূর্ণ রিপোর্ট':view==='expenses'?'খরচ ব্যবস্থাপনা':view==='purchases'?'Supplier ও Purchase':view==='staff'?'কর্মচারী':view==='catalog'?'পণ্য তালিকা':view==='stock'?'স্টক সতর্কতা':view==='audit'?'অডিট হিস্টরি':view==='branding'?'দোকান ও বিল ডিজাইন':view==='settings'?'সেটিংস':'প্ল্যাটফর্ম অ্যাডমিন'}</div><ThemeToggle compact/>{view==='billing'&&<button type="button" className="billing-logout-button" onClick={()=>post('/auth/logout',{}).then(()=>{window.history.replaceState(null,'','/login');setSession(null);setReceipt(null);}).catch(e=>setError((e as Error).message))}><LogOut size={15}/>লগআউট</button>}<div className="profile"><span className="avatar">{session.user.name.slice(0,1)}</span><div><strong>{session.user.name}</strong><small>{owner?'Owner':'Cashier'}</small></div></div></header>
      <div className="page">
        <RouteLoadingIndicator loading={busy||scanBusy||reportLoading} label="অনুরোধ যাচাই হচ্ছে"/>
        {view==='billing'&&!subscriptionCanBill(shop)&&<SubscriptionNotice shop={shop}/>}
        {error&&<div role="alert" className={'alert error'+(view==='billing'?' billing-inline-notice billing-inline-error':'')}>{error}<button onClick={()=>setError('')}>বন্ধ</button></div>}
        {notice&&<div className={'alert success'+(view==='billing'?' billing-inline-notice':'')} role="status">{notice}{view==='billing'&&<button type="button" aria-label="বার্তা বন্ধ করুন" onClick={()=>setNotice('')}>বন্ধ</button>}</div>}
        {committedBill&&committedBill.shopId===shop.id&&view==='billing'&&<div className="alert success billing-inline-notice billing-committed-notice" role="status">
          <strong>বিল #{committedBill.number} সংরক্ষিত।</strong>
          {!receipt&&<button type="button" className="secondary" disabled={busy} onClick={()=>{void retryCommittedReceipt();}}>রসিদ আবার খুলুন</button>}
          <button type="button" className="secondary" disabled={busy} onClick={reset}>পরের বিল</button>
        </div>}
        {view==='dashboard'&&owner&&<React.Suspense fallback={<p role="status">ড্যাশবোর্ড লোড হচ্ছে…</p>}><OwnerDashboard shopId={shop.id} shopName={shop.name} subscription={shop} report={report} loading={reportLoading} openBilling={()=>setView('billing')} openReports={()=>setView('reports')} openExpenses={()=>setView('expenses')} openSettings={()=>setView('branding')} openProducts={()=>setView('catalog')} openStaff={()=>setView('staff')} openAccountSettings={()=>setView('settings')} openBill={openBill}/></React.Suspense>}
        {view==='billing'&&<BillingWorkspace
          shopId={shop.id} customer={customer} onChangeCustomer={setCustomer}
          walkInAllowed={walkInAllowed} walkIn={walkIn} onChangeWalkIn={setWalkIn}
          rows={rows} products={products} total={total} method={method} taxEnabled={taxEnabled}
          discountMode={discountMode} discountValue={discountValue} discountMinor={discount.summary?.discountMinor??0}
          netTotal={discount.summary?.netSubtotalMinor??null} discountError={discount.error} onDiscountMode={setDiscountMode} onDiscountValue={setDiscountValue}
          scanValue={scanValue} scanBusy={scanBusy} busy={busy} locked={busy||!!inFlight.current||!!committedBill} postedBillNumber={committedBill?.number}
          heldCarts={heldSales.filter(x=>x.shopId===shop.id).map(x=>({id:x.id,label:x.customer.name.trim()||'নাম ছাড়া খসড়া',itemCount:x.rows.filter(r=>r.description.trim()).length,createdAt:x.createdAt}))}
          onHold={holdCurrentSale} onResumeHeld={resumeHeldSale} onDiscardHeld={discardHeldSale} subscriptionBlocked={!subscriptionCanBill(shop)}
          onChangeRow={update} onChooseProduct={chooseProduct}
          onAddRow={()=>setRows(x=>[...x,mkRow()])}
          onRemoveRow={rowId=>{if(!inFlight.current)setRows(x=>x.filter(z=>z.id!==rowId));}}
          onQuickAdd={quickAddProduct} onQuickAddProduct={quickAddResolvedProduct} onChangeMethod={setMethod}
          onChangeScan={setScanValue} onScan={()=>{void scanProduct();}} onScanCode={code=>{void scanProduct(code);}} onScanBatch={items=>{void addNativeScannerBatch(items);}}
          onSubmit={()=>{void submit();}} onAdvanced={()=>{if(walkIn){setError('বাকি বা পরে ডেলিভারির জন্য গ্রাহকের তথ্য আবশ্যক। Walk-in বন্ধ করুন।');return;}if(!inFlight.current&&!committedBill&&discount.summary){setError('');setAdvancedOpen(true);}}} onReset={reset}
        />}
        {view==='today'&&<><div className="heading"><div><div className="eyebrow">MY ACTIVITY</div><h1>আমার আজকের হিসাব</h1><p>শুধু আপনার নিজের বিলগুলো।</p></div><button className="secondary" onClick={()=>api<Today>('/shops/'+shop.id+'/my/today').then(setToday)}>রিফ্রেশ</button></div>
          <div className="metrics"><Stat title="আমার বিল" value={String(today?.count??'—')}/><Stat title="আমার বিক্রি" value={today?formatBDT(today.totalMinor):'—'}/></div><BillTable bills={today?.bills||[]} open={openBill}/></>}
        {view==='reports'&&owner&&<><div className="heading"><div><div className="eyebrow">OWNER ONLY</div><h1>দোকানের সম্পূর্ণ হিসাব</h1><p>এটি বিক্রির হিসাব, লাভের হিসাব নয়।</p></div></div>
          <div className="filters"><label>শুরু<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>শেষ<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button className="primary" disabled={reportLoading} onClick={()=>void refreshReport()}>রিপোর্ট দেখুন</button><button className="secondary" onClick={()=>{if(nativeReportExportAvailable())void shareNativeReportCsv(shop.id,"export",report?.from??from,report?.to??to).catch(e=>setError((e as Error).message));else window.location.href="/api/shops/"+shop.id+"/reports/export.csv?from="+encodeURIComponent(report?.from??from)+"&to="+encodeURIComponent(report?.to??to);}}>বিল + ইভেন্ট CSV</button><button className="secondary" onClick={()=>{if(nativeReportExportAvailable())void shareNativeReportCsv(shop.id,"events",report?.from??from,report?.to??to).catch(e=>setError((e as Error).message));else window.location.href="/api/shops/"+shop.id+"/reports/events.csv?from="+encodeURIComponent(report?.from??from)+"&to="+encodeURIComponent(report?.to??to);}}>আদায় ও রিফান্ড CSV</button></div>
          <div className="insight-shortcuts" aria-label="দ্রুত তারিখ নির্বাচন"><button onClick={()=>quickReport(1)}>আজ</button><button onClick={()=>quickReport(7)}>গত ৭ দিন</button><button onClick={()=>quickReport(30)}>গত ৩০ দিন</button></div>
          {reportLoading&&<p className="insight-loading" role="status">বিক্রির চার্ট তৈরি হচ্ছে…</p>}
          <React.Suspense fallback={<p role="status">রিপোর্ট লোড হচ্ছে…</p>}><ReportInsights report={report} loading={reportLoading}/></React.Suspense>
          {report&&<div className="metrics" aria-label="মোট ইস্যু, আদায়, রিফান্ড ও বকেয়ার পৃথক হিসাব">
            <Stat title="মোট ইস্যু — বিলের তারিখে" value={formatBDT(report.grossIssuedMinor??0)}/>
            <Stat title="আদায় — টাকা পাওয়ার তারিখে" value={formatBDT(report.collectedMinor??0)}/>
            <Stat title="রিফান্ড রেকর্ড — রেকর্ডের তারিখে" value={formatBDT(report.refundRecordedMinor??0)}/>
            <Stat title="ক্রেডিট সমন্বয় — নগদ নয়" value={formatBDT(report.creditAdjustedMinor??0)}/>
            <Stat title="বর্তমান মোট বাকি — সব তারিখ" value={formatBDT(report.outstandingMinor??0)}/>
            <Stat title="রিফান্ড রেকর্ড সংখ্যা" value={String(report.refundRecordedCount??0)}/>
          </div>}
          {report&&<p className="tool-muted" role="status">নির্বাচিত সময়ের বিক্রি {formatBDT(report.totalMinor)} (বিল তৈরির তারিখে); টাকা আদায় {formatBDT(report.collectedMinor??0)} (আদায়ের তারিখে); রিফান্ডের রেকর্ড {formatBDT(report.refundRecordedMinor??0)} (রেকর্ড করার তারিখে)। {report.byRefundMethod?.map(p=>(p.method==='CASH'?'নগদ':p.method==='MANUAL_BANK'?'ব্যাংক':'মোবাইল')+' '+formatBDT(p.totalMinor)).join(' · ')}। রিফান্ড রেকর্ড করা মানেই ব্যাংক/মোবাইলে স্বয়ংক্রিয়ভাবে টাকা ফেরত নয়।</p>}
          <h2 className="sectiontitle">বিলের তালিকা</h2><BillTable bills={report?.bills||[]} open={openBill}/>{report?.truncated&&<p>প্রথম ৫০০টি বিল দেখানো হয়েছে।</p>}
        </>}
        {view==='shifts'&&<React.Suspense fallback={<p role="status">Cash Shift লোড হচ্ছে…</p>}><CashShifts key={shop.id} shopId={shop.id} active={subscriptionCanBill(shop)} owner={!!owner}/></React.Suspense>}
        {view==='customers'&&<React.Suspense fallback={<p role="status">গ্রাহকের পেজ লোড হচ্ছে…</p>}><CustomerManagement key={shop.id} shopId={shop.id} owner={!!owner} onStartBill={c=>{setRows([mkRow()]);setDiscountMode('NONE');setDiscountValue('');setCustomer(fromCustomer(c));setView('billing');}}/></React.Suspense>}
        {view==='orders'&&owner&&<React.Suspense fallback={<p role="status">বাকি ও ডেলিভারি লোড হচ্ছে…</p>}><TrackedOrders key={shop.id} shopId={shop.id} shopName={shop.name} active={subscriptionCanBill(shop)}/></React.Suspense>}
        {view==='expenses'&&owner&&<React.Suspense fallback={<p role="status">খরচ ব্যবস্থাপনা লোড হচ্ছে…</p>}><ExpenseManagement key={shop.id} shopId={shop.id} active={subscriptionCanBill(shop)} shopName={shop.name}/></React.Suspense>}
        {view==='purchases'&&owner&&<React.Suspense fallback={<p role="status">Supplier ও Purchase লোড হচ্ছে…</p>}><SupplierPurchases key={shop.id} shopId={shop.id} active={subscriptionCanBill(shop)}/></React.Suspense>}
        {view==='staff'&&owner&&<><div className="heading"><div><div className="eyebrow">TEAM</div><h1>কর্মচারী</h1><p>কর্মী যোগ, আমন্ত্রণ ও প্রবেশাধিকার এক জায়গায়। রিফান্ড অনুমতি Settings-এ।</p></div><button className="primary" onClick={()=>setAddStaff(true)}><Plus size={16}/>যোগ করুন</button></div>
          <StaffRestoreAction shopId={shop.id} refreshKey={staffRefreshVersion} onChanged={()=>void refreshStaff()}/>
          {addStaff&&<AddStaff shopId={shop.id} close={()=>setAddStaff(false)} done={()=>{setAddStaff(false);setStaffRefreshVersion(v=>v+1);void refreshStaff();}}/>}
        </>}
        {view==='catalog'&&owner&&<><div className="heading"><div><div className="eyebrow">SAVED ITEMS</div><h1>পণ্য তালিকা</h1><p>একবার সেভ করুন, পরের প্রতিটি বিলে ব্যবহার করুন।</p></div></div>
          <div role="group" aria-label="পণ্য তালিকা ব্যবস্থাপনা" style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}>
            <button type="button" className={catalogTab==='products'?'primary':'secondary'} aria-pressed={catalogTab==='products'} onClick={()=>setCatalogTab('products')}>পণ্য ও স্টক</button>
            <button type="button" className={catalogTab==='categories'?'primary':'secondary'} aria-pressed={catalogTab==='categories'} onClick={()=>setCatalogTab('categories')}>ক্যাটাগরি ও কস্ট প্রাইস</button>
          </div>
          {catalogTab==='products'?<><React.Suspense fallback={<p role="status">পণ্য তালিকা লোড হচ্ছে…</p>}><ProductCatalog shopId={shop.id} onSaved={()=>{void loadProducts();setInsightsRevision(v=>v+1);}} stockAdjustProductId={stockAdjustTarget} onStockAdjustmentOpened={()=>setStockAdjustTarget(null)}/></React.Suspense><React.Suspense fallback={<p role="status">পণ্য বিশ্লেষণ লোড হচ্ছে…</p>}><ProductIntelligencePanel key={shop.id+'-'+insightsRevision} shopId={shop.id}/></React.Suspense><React.Suspense fallback={<p role="status">স্টকের খরচ যাচাই লোড হচ্ছে…</p>}><COGSCoveragePanel key={'cost-'+shop.id+'-'+insightsRevision} shopId={shop.id}/></React.Suspense></>:<CategoriesPanel shopId={shop.id} isOwner={owner} onChanged={()=>void loadProducts()}/>}</>}
        {view==='stock'&&owner&&<StockAlertsPanel shopId={shop.id} onStockChange={()=>void loadProducts()} onOpenStockAdjustment={productId=>{setStockAdjustTarget(productId);setCatalogTab('products');setView('catalog');}}/>}
        {view==='audit'&&owner&&<AuditViewer shopId={shop.id}/>}
        {view==='branding'&&owner&&<><div className="heading"><div><div className="eyebrow">RECEIPT STUDIO</div><h1>দোকান ও বিল ডিজাইন</h1><p>লোগো, যোগাযোগ, বার্তা এবং প্রিন্টের আকার ঠিক করুন।</p></div></div><React.Suspense fallback={<p role="status">বিলের ডিজাইন লোড হচ্ছে…</p>}><BrandingSettings shopId={shop.id} onSaved={profile=>{setSession(current=>current?{...current,shops:current.shops.map(s=>s.id===shop.id?{...s,name:profile.name}:s)}:current);setPrintPaper(profile.defaultPaper);setPrintTemplate(resolvedTemplateForPaper(profile.defaultPaper,profile.defaultTemplate));}}/></React.Suspense><TaxSettings shopId={shop.id}/></>}
        {view==='settings'&&<AccountSettings shop={shop} user={session.user} owner={!!owner}
          walkInAllowed={walkInAllowed} walkInPolicyBusy={walkInPolicyLoading||walkInPolicySaving||busy||!!inFlight.current}
          onChangeWalkInAllowed={enabled=>{void updateWalkInAllowed(enabled);}}
          onIdentityChanged={async()=>{setSession(await api<Session>('/me'));}} onOpenInvoiceDesign={()=>setView('branding')}/>}
        {view==='platform'&&session.isPlatformAdmin&&<PlatformSubscriptionDashboard/>}
      </div>
    </main>
  </div>
  {advancedOpen&&<React.Suspense fallback={<p role="status">বাকি বিল প্রস্তুত হচ্ছে…</p>}><TrackedCheckout shopId={shop.id} shopName={shop.name} rows={rows} totalMinor={discount.summary?.netSubtotalMinor??0}
    discount={discount.input} method={method as OrderPaymentMethod} owner={!!owner} initialCustomer={customer} onClose={()=>setAdvancedOpen(false)}
    onSaved={()=>{setRows([mkRow()]);setCustomer(emptyCustomer());setDiscountMode('NONE');setDiscountValue('');setReceipt(null);setNotice('বাকি / ডেলিভারি মেমো সংরক্ষিত হয়েছে।');void loadProducts();}}
    onViewOrders={()=>setView('orders')}/></React.Suspense>}
  {receipt&&<div className="modal-wrap" role="dialog" aria-label="রসিদ"><div className="modal receipt-modal invoice-studio-modal"><div className="modalhead"><h2>ইনভয়েস প্রিভিউ</h2><button className="icon-btn" onClick={()=>setReceipt(null)}><X/></button></div>
    <div className="invoice-preview-info"><span>সেটিংসে নির্ধারিত কাগজ: <strong>{paperLabels[printPaper]??printPaper}</strong></span><span>ডিজাইন পরিবর্তন: Settings → দোকান ও বিল ডিজাইন</span></div>
    <div className="invoice-preview-layout"><div className={'receipt-preview format-'+printPaper}><ReceiptView bill={receipt} template={printTemplate} paper={printPaper}/></div></div>
    <BluetoothPrinterControls bill={receipt} paper={printPaper} template={printTemplate} connection={bluetoothPrinter} onChangeConnection={setBluetoothPrinter}/>
    <div className="modal-actions"><button className="secondary" onClick={()=>setReceipt(null)}>বন্ধ</button>{owner&&receipt.status==='POSTED'&&<button className="danger-btn" onClick={voidBill}>বাতিল করুন</button>}{receipt.refundAllowed&&subscriptionCanBill(shop)&&<button className="danger-btn" onClick={()=>setRefundOpen(true)}>রিফান্ড রেকর্ড</button>}<button className="primary" onClick={()=>window.print()}><Printer size={16}/>প্রিন্ট / PDF</button>{view==='billing'&&<button className="secondary" onClick={reset}>পরের বিল</button>}</div></div></div>}
  {receipt&&<RefundDialog open={refundOpen} shopId={shop.id} invoiceId={receipt.id} invoiceNumber={receipt.number} status={receipt.status} totalMinor={receipt.totalMinor} role={owner?'OWNER':'CASHIER'} onClose={()=>setRefundOpen(false)} onRecorded={record=>{void onRefundRecorded(record);}}/>}

  <div className={'print-only print-'+printPaper}>{receipt&&<ReceiptView bill={receipt} template={printTemplate} paper={printPaper}/>}</div>
  </>;
}
function Stat({title,value}:{title:string;value:string}){return <div className="stat"><div><span>{title}</span><strong>{value}</strong></div><div className="stat-icon"><Wallet size={23}/></div></div>;}
function BillTable({bills,open}:{bills:Bill[];open:(id:string)=>void}){return <section className="panel tablepanel"><div className="table-scroll"><table><thead><tr><th>বিল নং</th><th>তারিখ</th><th>মোট</th><th>স্ট্যাটাস</th><th></th></tr></thead><tbody>{bills.map(b=><tr key={b.id}><td className="bill-no">#{b.number}</td><td>{dateText(b.issuedAt)}</td><td>{formatBDT(b.totalMinor)}</td><td><span className={'status '+(b.status==='POSTED'?'posted':b.status==='REFUNDED'?'refunded':'voided')}>{b.status==='POSTED'?'সম্পন্ন':b.status==='REFUNDED'?'রিফান্ড':'বাতিল'}</span></td><td><button className="text-btn" onClick={()=>open(b.id)}>রসিদ <ChevronRight size={13}/></button></td></tr>)}{bills.length===0&&<tr><td className="nothing" colSpan={5}>কোনো বিল নেই</td></tr>}</tbody></table></div></section>;}
function ReceiptView({bill,template,paper}:{bill:ReceiptData;template:ReceiptTemplate;paper:PrintPaper}){
  return <InvoicePaper bill={bill} template={template} paper={paper}/>;
}
function Auth({done}:{done:()=>Promise<void>}){const [mode,setMode]=useState<'login'|'register'>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[displayName,setName]=useState(''),[shopName,setShopName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await post('/auth/'+(mode==='login'?'login':'register'),mode==='login'?{email,password}:{email,password,displayName,shopName});await done();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <div className="auth-page"><aside className="auth-side"><div className="auth-brand"><img className="ozzyl-brand-icon" src="/branding/ozzyl-icon.svg" width="42" height="42" alt="" /> OZZYL BILLING</div><div><div className="eyebrow">SIMPLE · SMART · SECURE</div><h1>বিলিং এবার<br/>আরও <em>সহজ।</em></h1><p>দ্রুত বিল তৈরি করুন, বিক্রির হিসাব রাখুন, ব্যবসার নিয়ন্ত্রণ নিজের হাতে রাখুন।</p></div><div className="auth-footer">© Ozzyl · Local QA Pilot</div></aside><main className="auth-main"><div className="auth-box"><div className="auth-mobile-brand">OZZYL BILLING</div><div className="eyebrow">{mode==='login'?'WELCOME BACK':'LOCAL QA SIGNUP'}</div><h2>{mode==='login'?'লগইন করুন':'নতুন দোকান তৈরি করুন'}</h2><p>{mode==='login'?'আপনার দোকানের হিসাব শুরু করুন।':'শুধু লোকাল QA; ইমেইল যাচাই এখনও নেই।'}</p>{error&&<div role="alert" className="alert error">{error}</div>}<form onSubmit={submit}>{mode==='register'&&<><label>নাম<input required value={displayName} onChange={e=>setName(e.target.value)}/></label><label>দোকানের নাম<input required value={shopName} onChange={e=>setShopName(e.target.value)}/></label></>}<label>ইমেইল<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>পাসওয়ার্ড<input type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary auth-submit" disabled={busy}>{busy?'অপেক্ষা করুন…':mode==='login'?'লগইন':'দোকান তৈরি করুন'} <ChevronRight size={17}/></button></form><button className="auth-toggle" onClick={()=>{setMode(mode==='login'?'register':'login');setError('')}}>{mode==='login'?'লোকাল টেস্টে নতুন দোকান খুলুন':'অ্যাকাউন্ট আছে? লগইন করুন'}</button><div className="auth-disclaimer">Local QA Only — Production চালু নয়</div></div></main></div>;
}
function AddStaff({shopId,close,done}:{shopId:string;close:()=>void;done:()=>void}){const [email,setEmail]=useState(''),[displayName,setName]=useState(''),[error,setError]=useState('');async function submit(e:React.FormEvent){e.preventDefault();try{await post('/shops/'+shopId+'/staff',{email,displayName});done();}catch(e){setError((e as Error).message);}}
  return <div className="modal-wrap"><div className="modal smallmodal"><div className="modalhead"><h2>নতুন ক্যাশিয়ার</h2><button className="icon-btn" onClick={close}><X/></button></div>{error&&<p className="alert error">{error}</p>}<form className="modalform" onSubmit={submit}><label>নাম<input required value={displayName} onChange={e=>setName(e.target.value)}/></label><label>ইমেইল<input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><p>কর্মচারী ইমেইলে আমন্ত্রণ পাবেন এবং নিজের পাসওয়ার্ড সেট করবেন। আমন্ত্রণ গ্রহণের আগে অ্যাক্সেস বন্ধ থাকবে।</p><button className="primary">যোগ করুন</button></form></div></div>;
}
prepareNativeLaunchRoute();
installNativeApiBridge();
createRoot(document.getElementById('root')!).render(<App/>);
