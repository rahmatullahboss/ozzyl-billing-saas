/** Presentation-only shop workspace model. This never grants access to a module.
 * Existing route/plan/role/capability gates remain authoritative.
 */
import type {BusinessFocus} from '../../shared/business-focus-contract.js';
import type {AppView} from './app-location.js';

export type WorkspaceAction={view:AppView;tab?:'medicines'|'products'|'insights';bn:string;en:string;noteBn:string;noteEn:string;ownerOnly?:boolean};
export type WorkspaceProfile={
 focus:BusinessFocus;nameBn:string;nameEn:string;summaryBn:string;summaryEn:string;
 primary:readonly AppView[];actions:readonly WorkspaceAction[];
};

const profiles:Record<BusinessFocus,WorkspaceProfile>={
 GENERAL:{focus:'GENERAL',nameBn:'সাধারণ দোকান',nameEn:'General retail',summaryBn:'দ্রুত বিলিং, পণ্য ও হিসাব',summaryEn:'Fast billing, products and accounts',
 primary:['dashboard','billing','today','catalog','customers','stock','reports','settings'],actions:[
 {view:'billing',bn:'নতুন বিল',en:'New bill',noteBn:'একই নিরাপদ চেকআউট',noteEn:'Shared secure checkout'},
 {view:'catalog',tab:'products',bn:'পণ্য ও দাম',en:'Products and prices',noteBn:'ক্যাটালগ পরিচালনা',noteEn:'Manage the catalog',ownerOnly:true},
 {view:'reports',bn:'বিক্রয় রিপোর্ট',en:'Sales reports',noteBn:'হিসাব ও বিশ্লেষণ',noteEn:'Accounts and insights',ownerOnly:true}]},
 GROCERY:{focus:'GROCERY',nameBn:'মুদি ও সুপারশপ',nameEn:'Grocery and supermarket',summaryBn:'বারকোড, ওজন, স্টক ও দ্রুত বিক্রয়',summaryEn:'Barcode, weight, stock and fast sales',
 primary:['dashboard','billing','catalog','stock','today','purchases','reports','customers'],actions:[
 {view:'billing',bn:'দ্রুত বিক্রি',en:'Quick checkout',noteBn:'স্ক্যান ও পণ্য যোগ করুন',noteEn:'Scan and add items'},
 {view:'stock',bn:'স্টক সতর্কতা',en:'Stock alerts',noteBn:'কম স্টক পর্যবেক্ষণ',noteEn:'Review low stock',ownerOnly:true},
 {view:'catalog',tab:'products',bn:'পণ্য ও একক',en:'Products and units',noteBn:'ওজন ও পিস',noteEn:'Weight and pieces',ownerOnly:true}]},
 WHOLESALE:{focus:'WHOLESALE',nameBn:'পাইকারি ও ডিস্ট্রিবিউশন',nameEn:'Wholesale and distribution',summaryBn:'বড় অর্ডার, সাপ্লায়ার ও বকেয়া ব্যবস্থাপনা',summaryEn:'Large orders, suppliers and dues',
 primary:['dashboard','orders','purchases','catalog','billing','stock','reports','customers'],actions:[
 {view:'orders',bn:'বড় অর্ডার',en:'Wholesale orders',noteBn:'অর্ডার ও বকেয়া',noteEn:'Orders and dues',ownerOnly:true},
 {view:'purchases',bn:'সাপ্লায়ার ও ক্রয়',en:'Suppliers and purchases',noteBn:'GRN ও পাওনা',noteEn:'Goods receiving and payables',ownerOnly:true},
 {view:'billing',bn:'নতুন বিল',en:'New bill',noteBn:'বিদ্যমান বিলিং',noteEn:'Existing checkout'}]},
 PHARMACY:{focus:'PHARMACY',nameBn:'ফার্মেসি',nameEn:'Pharmacy',summaryBn:'Medicine Master, DGDA রেফারেন্স, ব্যাচ ও মেয়াদ',summaryEn:'Medicine Master, DGDA references, batches and expiry',
 primary:['dashboard','catalog','stock','billing','purchases','today','reports','customers'],actions:[
 {view:'catalog',tab:'medicines',bn:'Medicine Master',en:'Medicine Master',noteBn:'BDMedData ও DGDA যাচাই',noteEn:'BDMedData and DGDA review',ownerOnly:true},
 {view:'stock',bn:'ব্যাচ ও মেয়াদ',en:'Stock and expiry',noteBn:'বিদ্যমান স্টক পর্যবেক্ষণ',noteEn:'Existing stock controls',ownerOnly:true},
 {view:'billing',bn:'সাধারণ বিলিং',en:'Standard billing',noteBn:'এটি dispensing অনুমোদন নয়',noteEn:'Not an authorization to dispense'}]},
 RESTAURANT:{focus:'RESTAURANT',nameBn:'রেস্টুরেন্ট ও ক্যাফে',nameEn:'Restaurant and cafe',summaryBn:'টেবিল, অর্ডার, KOT ও খাবারের মেনু',summaryEn:'Tables, tickets, KOT and food menu',
 primary:['dashboard','restaurant','billing','catalog','today','reports','expenses','customers'],actions:[
 {view:'restaurant',bn:'টেবিল ও KOT',en:'Tables and KOT',noteBn:'বিদ্যমান Restaurant workflow',noteEn:'Existing restaurant workflow',ownerOnly:true},
 {view:'catalog',tab:'products',bn:'খাবারের মেনু',en:'Food menu',noteBn:'মেনু পণ্য ও মূল্য',noteEn:'Menu items and prices',ownerOnly:true},
 {view:'billing',bn:'সাধারণ চেকআউট',en:'Standard checkout',noteBn:'টিকিটের Posting আলাদা নিরাপত্তায়',noteEn:'Ticket posting has separate safety gates'}]},
 ELECTRONICS:{focus:'ELECTRONICS',nameBn:'ইলেকট্রনিক্স ও মোবাইল',nameEn:'Electronics and mobile',summaryBn:'IMEI, সিরিয়াল, ওয়ারেন্টি ও কিস্তি',summaryEn:'IMEI, serial, warranty and installments',
 primary:['dashboard','catalog','warranty','billing','stock','emi','customers','reports'],actions:[
 {view:'catalog',tab:'products',bn:'Serial ও IMEI',en:'Serial and IMEI',noteBn:'পণ্যভিত্তিক সিরিয়াল',noteEn:'Product-level serials',ownerOnly:true},
 {view:'warranty',bn:'ওয়ারেন্টি',en:'Warranty',noteBn:'ওয়ারেন্টি ও এক্সচেঞ্জ',noteEn:'Warranty and exchange',ownerOnly:true},
 {view:'billing',bn:'বিক্রি',en:'Checkout',noteBn:'বর্তমান চেকআউট',noteEn:'Existing checkout'}]},
 ONLINE:{focus:'ONLINE',nameBn:'অনলাইন ব্যবসা',nameEn:'Online business',summaryBn:'স্টোর, অর্ডার ও ডেলিভারি',summaryEn:'Storefront, orders and delivery',
 primary:['dashboard','online-store','orders','catalog','billing','customers','reports','stock'],actions:[
 {view:'online-store',bn:'অনলাইন স্টোর',en:'Online storefront',noteBn:'স্টোর সেটিংস',noteEn:'Storefront settings',ownerOnly:true},
 {view:'orders',bn:'অর্ডার',en:'Orders',noteBn:'ডেলিভারি ও বকেয়া',noteEn:'Delivery and dues',ownerOnly:true},
 {view:'catalog',tab:'products',bn:'পণ্য প্রকাশের প্রস্তুতি',en:'Product catalog',noteBn:'অনলাইন পণ্যের তথ্য',noteEn:'Online product information',ownerOnly:true}]},
 FASHION:{focus:'FASHION',nameBn:'পোশাক ও ফ্যাশন',nameEn:'Fashion and clothing',summaryBn:'সাইজ, রঙ, ভ্যারিয়েন্ট ও স্টক',summaryEn:'Size, color, variants and stock',
 primary:['dashboard','catalog','stock','billing','customers','today','reports','orders'],actions:[
 {view:'catalog',tab:'products',bn:'সাইজ ও কালার',en:'Size and color',noteBn:'বিদ্যমান Product Variants',noteEn:'Existing product variants',ownerOnly:true},
 {view:'stock',bn:'ভ্যারিয়েন্ট স্টক',en:'Variant stock',noteBn:'স্টক যাচাই',noteEn:'Review stock',ownerOnly:true},
 {view:'billing',bn:'নতুন বিক্রি',en:'New sale',noteBn:'ভ্যারিয়েন্ট-সমর্থিত চেকআউট',noteEn:'Variant-aware checkout'}]}
};
export function workspaceProfile(focus:BusinessFocus):WorkspaceProfile{return profiles[focus]}
export function orderedWorkspaceViews(focus:BusinessFocus,available:readonly AppView[]):AppView[]{
 const preferred=profiles[focus].primary;
 const allowed=new Set(available);
 return [...preferred.filter(v=>allowed.has(v)),...available.filter(v=>!preferred.includes(v))];
}
export function isPrimaryWorkspaceView(focus:BusinessFocus,view:AppView):boolean{return profiles[focus].primary.includes(view)}
