import React, {createContext, useContext, useEffect, useMemo, useState} from 'react';

/**
 * UI language is presentation-only: never translate persisted shop/customer/product
 * content, database enums, financial amounts, IDs, or API contracts.
 * Keep the language catalog complete before exposing a screen in English.
 */
export type AppLanguage = 'bn' | 'en';
const STORAGE_KEY = 'ozzyl.billing.ui.language';

const messages = {
  'common.language': {bn:'ভাষা', en:'Language'},
  'common.bangla': {bn:'বাংলা', en:'বাংলা'},
  'common.english': {bn:'English', en:'English'},
  'common.close': {bn:'বন্ধ', en:'Close'},
  'common.save': {bn:'সেভ করুন', en:'Save'},
  'common.cancel': {bn:'বাতিল', en:'Cancel'},
  'common.edit': {bn:'এডিট', en:'Edit'},
  'common.next': {bn:'পরের', en:'Next'},
  'common.previous': {bn:'আগের', en:'Previous'},
  'common.logout': {bn:'লগআউট', en:'Log out'},
  'common.owner': {bn:'দোকানের মালিক', en:'Shop owner'},
  'common.cashier': {bn:'ক্যাশিয়ার', en:'Cashier'},
  'common.more': {bn:'আরও', en:'More'},
  'common.openMenu': {bn:'মেনু খুলুন', en:'Open menu'},
  'common.closeMenu': {bn:'মেনু বন্ধ করুন', en:'Close menu'},
  'common.mobileMenu': {bn:'মোবাইল মেনু', en:'Mobile menu'},
  'common.shopProfileMenu': {bn:'দোকান ও প্রোফাইল মেনু', en:'Shop and profile menu'},
  'common.shop': {bn:'দোকান', en:'Shop'},
  'common.yourShop': {bn:'আপনার দোকান', en:'Your shop'},
  'common.access': {bn:'অ্যাক্সেস', en:'Access'},
  'common.loading': {bn:'লোড হচ্ছে…', en:'Loading…'},
  'common.refresh': {bn:'রিফ্রেশ', en:'Refresh'},
  'common.name': {bn:'নাম', en:'Name'},
  'common.phone': {bn:'মোবাইল নম্বর', en:'Mobile number'},
  'common.email': {bn:'ইমেইল', en:'Email'},
  'common.addressOptional': {bn:'ঠিকানা (ঐচ্ছিক)', en:'Address (optional)'},
  'common.none': {bn:'কোনো তথ্য নেই', en:'No records'},
  'nav.dashboard': {bn:'ড্যাশবোর্ড', en:'Dashboard'},
  'nav.billing': {bn:'নতুন বিল', en:'New bill'},
  'nav.today': {bn:'বিল হিসাব', en:'Bill history'},
  'nav.todayMine': {bn:'আমার আজকের হিসাব', en:'My activity today'},
  'nav.shifts': {bn:'ক্যাশ শিফট', en:'Cash shifts'},
  'nav.customers': {bn:'গ্রাহক ব্যবস্থাপনা', en:'Customers'},
  'nav.orders': {bn:'বাকি ও ডেলিভারি', en:'Dues & delivery'},
  'nav.reports': {bn:'সম্পূর্ণ রিপোর্ট', en:'Reports'},
  'nav.expenses': {bn:'খরচ ব্যবস্থাপনা', en:'Expenses'},
  'nav.purchases': {bn:'সরবরাহকারী ও ক্রয়', en:'Suppliers & purchases'},
  'nav.staff': {bn:'কর্মচারী', en:'Staff'},
  'nav.catalog': {bn:'পণ্য তালিকা', en:'Products'},
  'nav.stock': {bn:'স্টক সতর্কতা', en:'Stock alerts'},
  'nav.audit': {bn:'অডিট ইতিহাস', en:'Audit history'},
  'nav.branding': {bn:'দোকান ও বিল ডিজাইন', en:'Shop & invoice design'},
  'nav.settings': {bn:'সেটিংস', en:'Settings'},
  'nav.platform': {bn:'প্ল্যাটফর্ম অ্যাডমিন', en:'Platform administration'},
  'settings.title': {bn:'সেটিংস', en:'Settings'},
  'settings.eyebrow': {bn:'অ্যাকাউন্ট ও সাবস্ক্রিপশন', en:'ACCOUNT & SUBSCRIPTION'},
  'settings.description': {bn:'অ্যাকাউন্টের লগইন, পাসওয়ার্ড ও সাবস্ক্রিপশনের বিস্তারিত এক জায়গায়।', en:'Manage your sign-in, password, and subscription in one place.'},
  'settings.subscription': {bn:'সাবস্ক্রিপশন', en:'Subscription'},
  'settings.subscriptionDetail': {bn:'মেয়াদ, ট্রায়ালের বাকি সময় এবং প্রয়োজনে অ্যাডমিনের যোগাযোগ।', en:'View your expiry date, trial time remaining, and administrator contact.'},
  'settings.login': {bn:'লগইন ও পাসওয়ার্ড', en:'Sign-in & password'},
  'settings.loginDetail': {bn:'আপনার ব্যক্তিগত গুগল ও ইমেইল-পাসওয়ার্ড লগইন পরিচালনা করুন।', en:'Manage your Google and email/password sign-in.'},
  'settings.passwordNote': {bn:'পাসওয়ার্ড সেট করার লিংক শুধু আপনার নিবন্ধিত ইমেইলে পাঠানো হয়।', en:'Password setup links are sent only to your registered email.'},
  'settings.walkin': {bn:'নাম-নম্বর ছাড়া বিক্রি', en:'Walk-in sales'},
  'settings.walkinDetail': {bn:'দোকানে নাম ও নম্বর ছাড়া তাৎক্ষণিক বিল করা যাবে কি না নির্ধারণ করুন।', en:'Allow or disable quick bills without a customer name or number.'},
  'settings.walkinToggle': {bn:'দোকানে নাম-নম্বর ছাড়া বিল চালু রাখুন', en:'Allow walk-in billing'},
  'settings.walkinNote': {bn:'চালু থাকলে নতুন বিলের পাশে নাম-নম্বর ছাড়া গ্রাহক নির্বাচন দেখা যাবে। বাকি বিক্রি ও পরে ডেলিভারির জন্য গ্রাহকের নাম ও নম্বর লাগবে।', en:'When enabled, the new-bill page shows a walk-in option. Credit sales and delayed deliveries still require a customer name and number.'},
  'settings.permissions': {bn:'কর্মচারীর অনুমতি', en:'Staff permissions'},
  'settings.permissionsDetail': {bn:'রিফান্ডসহ অনুমতি নিয়ন্ত্রণ', en:'Control permissions, including refunds'},
  'settings.invoiceDesign': {bn:'দোকান ও বিলের ডিজাইন', en:'Shop & invoice design'},
  'settings.invoiceDesignDetail': {bn:'দোকানের পরিচিতি, লোগো, প্রিন্টার এবং ডিফল্ট ইনভয়েস ডিজাইন।', en:'Manage shop details, logo, printer and default invoice design.'},
  'settings.openPrint': {bn:'বিল ও প্রিন্ট সেটিংস খুলুন', en:'Open invoice & print settings'},
  'settings.languageDetail': {bn:'সফটওয়্যারের লেখার ভাষা বেছে নিন। গ্রাহকের দেওয়া তথ্য অপরিবর্তিত থাকবে।', en:'Choose the interface language. Customer-entered details stay unchanged.'},
  'customers.title': {bn:'গ্রাহক ব্যবস্থাপনা', en:'Customer management'},
  'customers.description': {bn:'গ্রাহকের পরিচয়, ঠিকানা, ক্রয়ের ইতিহাস ও বাকি হিসাব একই জায়গায়।', en:'Customer details, purchases and outstanding dues in one place.'},
  'customers.searchPlaceholder': {bn:'নাম বা মোবাইল দিয়ে খুঁজুন', en:'Search name or phone'},
  'customers.search': {bn:'গ্রাহক খুঁজুন', en:'Find customer'},
  'customers.new': {bn:'নতুন গ্রাহক', en:'New customer'},
  'customers.edit': {bn:'গ্রাহক সংশোধন', en:'Edit customer'},
  'customers.none': {bn:'কোনো গ্রাহক নেই', en:'No customers found'},
  'customers.inactive': {bn:'নিষ্ক্রিয়', en:'Inactive'},
  'customers.page': {bn:'পৃষ্ঠা', en:'Page'},
  'customers.total': {bn:'মোট', en:'Total'},
  'customers.people': {bn:'জন গ্রাহক', en:'customers'},
  'customers.lastPurchase': {bn:'শেষ কেনাকাটা', en:'Last purchase'},
  'customers.noInvoice': {bn:'এখনো কোনো বিল নেই', en:'No invoices yet'},
  'customers.gross': {bn:'মোট ইস্যু (বাতিল ছাড়া)', en:'Gross issued (excluding voids)'},
  'customers.sales': {bn:'চলতি বিক্রি (পূর্ণ ফেরত বাদে)', en:'Active sales (excluding fully refunded)'},
  'customers.collections': {bn:'মোট টাকা আদায়ের রেকর্ড', en:'Collections recorded'},
  'customers.refunds': {bn:'রিফান্ডের রেকর্ড', en:'Refunds recorded'},
  'customers.due': {bn:'বর্তমান বাকি', en:'Current outstanding'},
  'customers.adjustments': {bn:'ক্রেডিট সমন্বয় (নগদ নয়)', en:'Non-cash credit adjustments'},
  'customers.invoiceHistory': {bn:'বিলের ইতিহাস', en:'Invoice history'},
  'customers.eventHistory': {bn:'টাকা আদায়, রিফান্ড ও ক্রেডিটের ইতিহাস', en:'Collections, refunds & credit history'},
  'customers.saveSuccess': {bn:'নতুন গ্রাহক সেভ হয়েছে', en:'Customer saved'},
  'customers.updateSuccess': {bn:'গ্রাহকের তথ্য সংশোধন হয়েছে', en:'Customer updated'},
  'customers.restored': {bn:'গ্রাহক আবার সক্রিয় হয়েছে', en:'Customer reactivated'},
  'customers.archived': {bn:'গ্রাহক নিষ্ক্রিয় হয়েছে', en:'Customer deactivated'},
  'customers.validError': {bn:'গ্রাহকের সঠিক নাম ও ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন।', en:'Enter a customer name and a valid 11-digit Bangladeshi mobile number.'},
  'customers.confirmArchive': {bn:'-কে নিষ্ক্রিয় করবেন? পুরোনো বিল ও বাকি হিসাব থাকবে।', en:' will be deactivated. Old bills and dues remain. Continue?'},
  'customers.saving': {bn:'সেভ হচ্ছে…', en:'Saving…'},
  'customers.noLinked': {bn:'এখনো কোনো যুক্ত বিল নেই।', en:'No linked invoices yet.'},
  'customers.archive': {bn:'গ্রাহক নিষ্ক্রিয় করুন', en:'Deactivate customer'},
  'customers.restore': {bn:'আবার সক্রিয় করুন', en:'Reactivate customer'},
  'customers.startBill': {bn:'এই গ্রাহকের নতুন বিল', en:'New bill for this customer'},
  'customers.noEvents': {bn:'এখনো কোনো টাকা আদায়, রিফান্ড বা ক্রেডিট ইভেন্ট নেই।', en:'No collection, refund or credit events yet.'},
  'customers.latestEvents': {bn:'সর্বশেষ ১০০টি ইভেন্ট দেখানো হয়েছে।', en:'Showing the latest 100 events.'},
  'customers.latestBills': {bn:'সাম্প্রতিক ১০০টি বিল দেখানো হয়েছে।', en:'Showing the latest 100 bills.'},
  'customers.netFlow': {bn:'আদায় − রিফান্ডের রেকর্ড', en:'Recorded collections minus refunds'},
  'customers.unsettledNote': {bn:'ব্যাংক/মোবাইলের প্রকৃত সেটেলমেন্ট নিশ্চিত নয়।', en:'Bank/mobile settlement is not independently confirmed.'},
  'customers.memo': {bn:'বাকি/ডেলিভারি মেমো', en:'Due/delivery memo'},
  'customers.voided': {bn:'বাতিল · বাকি নেই', en:'Voided · no dues'},
  'customers.refunded': {bn:'ফেরত/সমন্বয় · বাকি নেই', en:'Refunded/adjusted · no dues'},
  'customers.duePrefix': {bn:'বাকি', en:'Due'},
  'customers.refundRecord': {bn:'ফেরতের রেকর্ড', en:'Refund recorded'},
  'customers.creditAdjusted': {bn:'ক্রেডিট সমন্বয়', en:'Credit adjustment'},
  'customers.collectionEvent': {bn:'টাকা আদায়', en:'Collection'},
  'customers.refundEvent': {bn:'রিফান্ড রেকর্ড', en:'Refund recorded'},
  'customers.nonCashEvent': {bn:'ক্রেডিট সমন্বয় (নগদ নয়)', en:'Non-cash credit adjustment'},
  'customers.nonCashSettlement': {bn:'বকেয়া সমন্বয়', en:'Due adjustment'},
  'customers.notBankRefund': {bn:'স্বয়ংক্রিয় ব্যাংক ফেরত নয়', en:'Not an automatic bank refund'},
  'orders.title': {bn:'বাকি টাকা ও ডেলিভারি', en:'Dues & delivery'},
  'orders.eyebrow': {bn:'মালিক · অর্ডার হিসাব', en:'OWNER · ORDER TRACKING'},
  'orders.description': {bn:'স্বাভাবিক বিল আগের মতোই। শুধু বাকি বা পরে দেওয়ার মেমো এখানে আসবে।', en:'Regular sales remain unchanged. Only credit and delayed-delivery orders appear here.'},
  'orders.kpiLabel': {bn:'বকেয়া ও ডেলিভারির গুরুত্বপূর্ণ সূচক', en:'Dues and delivery summary'},
  'orders.totalDue': {bn:'মোট বাকি টাকা', en:'Total outstanding'},
  'orders.uncollected': {bn:'এখনো আদায় হয়নি', en:'Not yet collected'},
  'orders.overdueDue': {bn:'মেয়াদ পেরানো বকেয়া', en:'Overdue payments'},
  'orders.overduePaymentDetail': {bn:'টাকা দেওয়ার তারিখ পেরিয়েছে', en:'Payment due date has passed'},
  'orders.awaitingDelivery': {bn:'ডেলিভারি বাকি', en:'Awaiting delivery'},
  'orders.awaitingDeliveryDetail': {bn:'পণ্য দেওয়ার কাজ বাকি', en:'Products still need delivery'},
  'orders.overdueDelivery': {bn:'বিলম্বিত ডেলিভারি', en:'Overdue deliveries'},
  'orders.overdueDeliveryDetail': {bn:'নির্ধারিত দিন পেরিয়েছে', en:'Delivery date has passed'},
  'orders.extraMonth': {bn:'এই মাসের অতিরিক্ত হিসাব দেখুন', en:'Show monthly totals'},
  'orders.monthIssued': {bn:'এই মাসে বিল ইস্যু', en:'Invoiced this month'},
  'orders.monthCollected': {bn:'এই মাসে টাকা আদায়', en:'Collected this month'},
  'orders.deliveredWithDue': {bn:'পণ্য দেওয়া, টাকা বাকি', en:'Delivered with unpaid balance'},
  'orders.monthNote': {bn:'ইস্যু ও আদায়ের সময়সীমা মাসভিত্তিক; মোট বকেয়া বর্তমান অবস্থা।', en:'Monthly figures use transaction dates; total outstanding is current.'},
  'orders.filters': {bn:'কাজ অনুযায়ী অর্ডার দেখুন', en:'Filter orders by status'},
  'orders.filterAll': {bn:'সব অর্ডার', en:'All orders'},
  'orders.filterDue': {bn:'টাকা বাকি', en:'Unpaid'},
  'orders.filterDelivery': {bn:'ডেলিভারি বাকি', en:'Awaiting delivery'},
  'orders.filterOverdue': {bn:'বিলম্বিত ডেলিভারি', en:'Overdue delivery'},
  'orders.filterCompleted': {bn:'সম্পূর্ণ', en:'Completed'},
  'orders.search': {bn:'অর্ডার খুঁজুন', en:'Search orders'},
  'orders.searchPlaceholder': {bn:'গ্রাহক, ফোন, মেমো বা পণ্য খুঁজুন', en:'Search customer, phone, memo or product'},
  'orders.searchAction': {bn:'খুঁজুন', en:'Search'},
  'orders.listLabel': {bn:'অর্ডারের তালিকা', en:'Order list'},
  'orders.none': {bn:'এখন কোনো অর্ডার পাওয়া যায়নি।', en:'No orders found.'},
  'orders.count': {bn:'টি অর্ডার', en:'orders'},
  'orders.retry': {bn:'একই অনুরোধ রিট্রাই করুন', en:'Retry the same request'},
  'orders.select': {bn:'নির্বাচিত অর্ডার', en:'Selected order'},
  'orders.selectInstruction': {bn:'মেমো নির্বাচন করলে টাকা আদায় ও পণ্য ডেলিভারির অপশন দেখবেন।', en:'Select an order to collect dues or hand over products.'},
  'orders.memo': {bn:'মেমো', en:'Memo'},
  'orders.paper': {bn:'সেটিংসের কাগজ', en:'Configured paper'},
  'orders.originalMemo': {bn:'মূল মেমো', en:'Original memo'},
  'orders.total': {bn:'মোট', en:'Total'},
  'orders.originalBill': {bn:'মূল বিল', en:'Original bill'},
  'orders.received': {bn:'জমা', en:'Received'},
  'orders.originalReceived': {bn:'মূল জমা', en:'Original received'},
  'orders.due': {bn:'বাকি', en:'Due'},
  'orders.delivery': {bn:'ডেলিভারি', en:'Delivery'},
  'orders.collectedProgress': {bn:'টাকা আদায়ের অগ্রগতি', en:'Payment progress'},
  'orders.deliveredProgress': {bn:'পণ্য ডেলিভারির অগ্রগতি', en:'Delivery progress'},
  'orders.collectTitle': {bn:'বাকি টাকা আদায়', en:'Collect outstanding payment'},
  'orders.collectAmount': {bn:'এখন কত টাকা পেলেন (৳)?', en:'Amount received now (৳)?'},
  'orders.paymentMethod': {bn:'পেমেন্ট পদ্ধতি', en:'Payment method'},
  'orders.cash': {bn:'নগদ', en:'Cash'},
  'orders.mobileBank': {bn:'মোবাইল ব্যাংকিং', en:'Mobile banking'},
  'orders.bank': {bn:'ব্যাংক', en:'Bank'},
  'orders.reference': {bn:'লেনদেন রেফারেন্স (ঐচ্ছিক)', en:'Transaction reference (optional)'},
  'orders.collect': {bn:'টাকা জমা দিন', en:'Record payment'},
  'orders.collectRetry': {bn:'একই আদায় রিট্রাই', en:'Retry payment'},
  'orders.handoverTitle': {bn:'পণ্য ডেলিভারি', en:'Product handover'},
  'orders.handoverNote': {bn:'প্রতিটি পণ্যের এখন দেওয়া পরিমাণ লিখুন। স্টক হস্তান্তরের সময় কমবে।', en:'Enter delivered quantities. Stock is deducted when handed over.'},
  'orders.recipient': {bn:'গ্রহণকারীর নাম', en:'Recipient name'},
  'orders.handover': {bn:'পণ্য হস্তান্তর করুন', en:'Hand over products'},
  'orders.handoverRetry': {bn:'একই ডেলিভারি রিট্রাই', en:'Retry handover'},
  'orders.ready': {bn:'পণ্য প্রস্তুত', en:'Ready for delivery'},
  'orders.paymentHistory': {bn:'টাকা জমার ইতিহাস', en:'Payment history'},
  'orders.deliveryHistory': {bn:'ডেলিভারি ইতিহাস', en:'Delivery history'},
  'orders.noPayments': {bn:'এখনও টাকা জমা হয়নি।', en:'No payments recorded yet.'},
  'orders.noHandovers': {bn:'এখনও পণ্য দেওয়া হয়নি।', en:'No deliveries recorded yet.'},
  'orders.receipt': {bn:'রসিদ', en:'Receipt'},
  'orders.challan': {bn:'চালান', en:'Delivery note'},
  'orders.voidedNoDue': {bn:'বাতিল — বকেয়া নেই', en:'Voided — no dues'},
  'orders.refundedNoDue': {bn:'ফেরত — বকেয়া নেই', en:'Refunded — no dues'},
  'orders.deliveryStopped': {bn:'ডেলিভারি বন্ধ', en:'Delivery closed'},
  'orders.cancelled': {bn:'এই অর্ডার বাতিল।', en:'This order is voided.'},
  'orders.cancelOrder': {bn:'টাকা ও পণ্য দেওয়া হয়নি — অর্ডার বাতিল', en:'No payment or delivery — cancel order'},

  'customers.stillNoHistory': {bn:'এখনো কোনো বিল নেই', en:'No invoices yet'},

} as const;

export type TranslationKey = keyof typeof messages;
export function translate(key: TranslationKey, language: AppLanguage): string {return messages[key][language];}
export const translationKeys = Object.freeze(Object.keys(messages) as TranslationKey[]);
type LanguageContextValue = {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
  t: (key: TranslationKey) => string;
  number: (value: number) => string;
  date: (value: Date, options?: Intl.DateTimeFormatOptions) => string;
};
const LanguageContext = createContext<LanguageContextValue | null>(null);

function initialLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'bn';
  try { return window.localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'bn'; }
  catch { return 'bn'; }
}

export function LanguageProvider({children}: {children: React.ReactNode}) {
  const [language, setLanguage] = useState<AppLanguage>(initialLanguage);
  useEffect(() => {
    document.documentElement.lang = language === 'bn' ? 'bn-BD' : 'en';
    document.documentElement.dataset.uiLanguage = language;
    try { window.localStorage.setItem(STORAGE_KEY, language); } catch { /* private mode */ }
  }, [language]);
  const value = useMemo<LanguageContextValue>(() => ({
    language, setLanguage,
    t: (key) => translate(key,language),
    number: value => new Intl.NumberFormat(language === 'bn' ? 'bn-BD' : 'en-BD').format(value),
    date: (value, options) => new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-BD',
      {timeZone:'Asia/Dhaka', ...options}).format(value),
  }), [language]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('LanguageProvider is missing');
  return value;
}
