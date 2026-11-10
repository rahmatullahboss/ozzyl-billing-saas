import React from 'react';
import {ArrowRight,CalendarClock,KeyRound,Palette,ShieldCheck,ShoppingBag} from 'lucide-react';
import {AccountSecurity,type SecurityUser} from './AccountSecurity.js';
import {RefundPolicySettings} from './retail/RefundDialog.js';
import {SubscriptionNotice,type SubscribedShop} from './SubscriptionNotice.js';

export function AccountSettings({shop,user,owner,walkInAllowed,walkInPolicyBusy,onChangeWalkInAllowed,onIdentityChanged,onOpenInvoiceDesign}:{
  shop:SubscribedShop & {id:string};user:SecurityUser;owner:boolean;
  walkInAllowed:boolean;walkInPolicyBusy:boolean;onChangeWalkInAllowed:(enabled:boolean)=>void;
  onIdentityChanged:()=>Promise<void>;onOpenInvoiceDesign:()=>void;
}){
  return <div className="account-settings-page">
    <div className="heading account-settings-heading">
      <div><div className="eyebrow">ACCOUNT & SUBSCRIPTION</div>
        <h1>সেটিংস</h1>
        <p>অ্যাকাউন্টের লগইন, পাসওয়ার্ড ও সাবস্ক্রিপশনের বিস্তারিত এক জায়গায়।</p>
      </div>
    </div>
    <div className="account-settings-sections">
      <section className="panel account-settings-section account-settings-subscription" aria-label="সাবস্ক্রিপশন বিস্তারিত">
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><CalendarClock size={19}/></span>
          <div><h2>সাবস্ক্রিপশন</h2><p>মেয়াদ, ট্রায়ালের বাকি সময় এবং প্রয়োজনে Admin-এর যোগাযোগ।</p></div>
        </div>
        <SubscriptionNotice shop={shop}/>
      </section>
      <section className="panel account-settings-section account-settings-login" aria-label="লগইন ও পাসওয়ার্ড সেটিংস">
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><KeyRound size={19}/></span>
          <div><h2>লগইন ও পাসওয়ার্ড</h2><p>আপনার ব্যক্তিগত Google ও ইমেইল-পাসওয়ার্ড লগইন পরিচালনা করুন।</p></div>
        </div>
        <AccountSecurity user={user} onChanged={onIdentityChanged}/>
        <p className="account-settings-footnote"><ShieldCheck size={15}/> পাসওয়ার্ড সেট করার লিংক শুধু আপনার নিবন্ধিত ইমেইলে পাঠানো হয়।</p>
      </section>
      {owner&&<section className="panel account-settings-section account-settings-walkin" aria-label="Walk-in বিল সেটিংস">
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><ShoppingBag size={19}/></span>
          <div><h2>Walk-in বিক্রি</h2><p>দোকানে নাম ও নম্বর ছাড়া তাৎক্ষণিক বিল করা যাবে কি না নির্ধারণ করুন।</p></div>
        </div>
        <label className="account-walkin-toggle">
          <input type="checkbox" aria-label="Walk-in বিক্রি অনুমোদন" checked={walkInAllowed}
            disabled={walkInPolicyBusy} onChange={e=>onChangeWalkInAllowed(e.target.checked)}/>
          <span>দোকানে Walk-in বিল চালু রাখুন</span>
        </label>
        <p className="account-walkin-note">চালু থাকলে নতুন বিল তৈরির শিরোনামের পাশে Walk-in Customer নির্বাচন দেখা যাবে। বাকি বিক্রি ও পরে ডেলিভারির জন্য গ্রাহকের নাম ও নম্বর লাগবে।</p>
      </section>}
      {owner&&<section className="panel account-settings-section account-settings-permissions" aria-label="কর্মচারীর অনুমতি">
        <details className="account-permission-details">
          <summary><ShieldCheck size={18}/> কর্মচারীর অনুমতি <span>রিফান্ডসহ অনুমতি নিয়ন্ত্রণ</span></summary>
          <RefundPolicySettings shopId={shop.id}/>
        </details>
      </section>}
      {owner&&<section className="panel account-settings-section account-settings-shortcut">
        <div className="account-settings-section-head">
          <span className="account-settings-icon"><Palette size={19}/></span>
          <div><h2>দোকান ও বিলের ডিজাইন</h2><p>দোকানের পরিচিতি, লোগো, POS/A4 প্রিন্টার এবং ডিফল্ট ইনভয়েস ডিজাইন।</p></div>
        </div>
        <button type="button" className="secondary account-settings-link" onClick={onOpenInvoiceDesign}>
          বিল ও প্রিন্ট সেটিংস খুলুন <ArrowRight size={16}/>
        </button>
      </section>}
    </div>
  </div>;
}
