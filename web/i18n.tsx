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
