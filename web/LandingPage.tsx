import React,{useEffect,useState} from 'react';
import {
  ArrowRight, ArrowUpRight, BarChart3, Check, CheckCircle2,
  FileSpreadsheet, LockKeyhole, Package, Printer, ReceiptText,
  ShieldCheck, ShoppingBag, Sparkles, Users
} from 'lucide-react';
import './landing.css';

const features = [
  {
    icon: ReceiptText,
    title: 'দ্রুত বিল তৈরি',
    text: 'পণ্য বা সেবার নাম, পরিমাণ ও দাম লিখে কয়েক ধাপেই বিল তৈরি করুন। বিল নম্বর স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
  },
  {
    icon: Package,
    title: 'সেভ করা পণ্য তালিকা',
    text: 'বারবার টাইপ করতে হবে না। পণ্যের নাম, SKU ও বিক্রয়মূল্য একবার সেভ করে পরের বিলে ব্যবহার করুন।'
  },
  {
    icon: Printer,
    title: 'সুন্দর প্রিন্ট ও রসিদ',
    text: 'দোকানের নাম, লোগো ও যোগাযোগের তথ্যসহ POS 58/80mm এবং A4/A5/Letter আকারে রসিদ প্রিন্ট করুন।'
  },
  {
    icon: BarChart3,
    title: 'বিক্রির রিপোর্ট',
    text: 'দোকানের মালিক তারিখভিত্তিক বিক্রি, বিলের সংখ্যা ও পেমেন্টের ধরন অনুযায়ী রিপোর্ট দেখতে পারবেন।'
  },
  {
    icon: Users,
    title: 'মালিক ও ক্যাশিয়ার',
    text: 'কর্মচারীকে ইমেইলে আমন্ত্রণ জানান। মালিকের সম্পূর্ণ রিপোর্ট ও ক্যাশিয়ারের সীমিত অ্যাক্সেস আলাদা থাকে।'
  },
  {
    icon: FileSpreadsheet,
    title: 'CSV এক্সপোর্ট',
    text: 'বিক্রির হিসাব সংরক্ষণ বা অন্যভাবে বিশ্লেষণের জন্য মালিক রিপোর্ট CSV ফাইল হিসেবে নিতে পারবেন।'
  }
];

const steps = [
  {number: '01', title: 'দোকান খুলুন', text: 'নিজের নাম, দোকানের নাম ও ইমেইল দিয়ে রেজিস্ট্রেশন করুন। ইমেইল যাচাই করুন।'},
  {number: '02', title: 'পণ্য সাজান', text: 'চাইলে আগে থেকে পণ্যের নাম ও দাম সেভ করুন; অথবা সরাসরি নতুন বিল লিখুন।'},
  {number: '03', title: 'বিল ও রিপোর্ট দেখুন', text: 'বিল তৈরি, রসিদ প্রিন্ট এবং নিজের দোকানের বিক্রির হিসাব দেখুন।'}
];

export function LandingPage() {
  const [trialDays,setTrialDays]=useState(15);
  useEffect(()=>{
    let alive=true;
    void fetch('/api/public-config',{cache:'no-store'}).then(r=>r.json()).then(x=>{
      if(alive&&Number.isInteger(x.trialDays)&&x.trialDays>=1&&x.trialDays<=90)setTrialDays(x.trialDays);
    }).catch(()=>undefined);
    return ()=>{alive=false;};
  },[]);
  const trial=new Intl.NumberFormat('bn-BD').format(trialDays);
  return <div className="lp">
    <a className="lp-skip" href="#lp-main">মূল বিষয়বস্তুতে যান</a>
    <header className="lp-header">
      <div className="lp-container lp-header-inner">
        <a href="/" className="lp-logo" aria-label="Ozzyl Billing হোম">
          <img className="lp-brand-image" src="/branding/ozzyl-wordmark.svg" width="200" height="50" alt="Ozzyl Billing" />
        </a>
        <nav className="lp-nav" aria-label="প্রধান নেভিগেশন">
          <a href="#features">ফিচার</a>
          <a href="#how-it-works">যেভাবে কাজ করে</a>
          <a href="#faq">সাধারণ প্রশ্ন</a>
          <a href="/dealers">ডিলার প্রোগ্রাম</a>
          <a href="/invoice-maker">ফ্রি ইনভয়েস</a>
        </nav>
        <div className="lp-header-actions">
          <a className="lp-login" href="/login">লগইন</a>
          <a className="lp-button lp-button-solid lp-nav-cta" href="/signup#signup">ফ্রি শুরু করুন <ArrowUpRight size={17}/></a>
        </div>
      </div>
    </header>

    <main id="lp-main">
      <section className="lp-hero" aria-labelledby="lp-heading">
        <div className="lp-container lp-hero-inner">
          <div className="lp-hero-copy">
            <span className="lp-pill"><Sparkles size={14}/> আপনার ব্যবসার জন্য সহজ বিলিং সফটওয়্যার</span>
            <h1 id="lp-heading">বিলিংয়ের ঝামেলা কমান। <span>ব্যবসার হিসাব রাখুন সহজে।</span></h1>
            <p>প্রতিদিনের বিল তৈরি, রসিদ প্রিন্ট, পণ্য তালিকা ও বিক্রির রিপোর্ট—সব এক জায়গায়। ছোট ও মাঝারি ব্যবসার জন্য তৈরি Ozzyl Billing।</p>
            <div className="lp-hero-actions">
              <a href="/signup#signup" className="lp-button lp-button-solid lp-button-large">{trial} দিন ফ্রি শুরু করুন <ArrowRight size={19}/></a>
              <a href="/login" className="lp-button lp-button-outline lp-button-large">আমার অ্যাকাউন্টে লগইন</a>
              <a href="/dealers" className="lp-button lp-button-outline lp-button-large">ডিলার প্রোগ্রাম জানুন</a>
              <a href="/invoice-maker" className="lp-button lp-button-outline lp-button-large">লগইন ছাড়া ইনভয়েস বানান</a>
            </div>
            <div className="lp-trust-line">
              <span><CheckCircle2 size={17}/> ইমেইল দিয়ে শুরু</span>
              <span><CheckCircle2 size={17}/> কার্ড ছাড়াই নিবন্ধন</span>
              <span><CheckCircle2 size={17}/> মোবাইল ও কম্পিউটারে ব্যবহারযোগ্য</span>
            </div>
          </div>

          <div className="lp-hero-visual" aria-label="Ozzyl Billing-এর নমুনা ড্যাশবোর্ড">
            <div className="lp-glow lp-glow-a"/>
            <div className="lp-glow lp-glow-b"/>
            <div className="lp-demo">
              <div className="lp-demo-sidebar">
                <div className="lp-demo-logo"><span>O</span><b>OZZYL</b></div>
                <div className="lp-demo-menu lp-demo-menu-active"><ReceiptText size={16}/> নতুন বিল</div>
                <div className="lp-demo-menu"><BarChart3 size={16}/> রিপোর্ট</div>
                <div className="lp-demo-menu"><Package size={16}/> পণ্য তালিকা</div>
                <div className="lp-demo-menu"><Users size={16}/> কর্মচারী</div>
              </div>
              <div className="lp-demo-main">
                <div className="lp-demo-header"><div><small>দোকানের হিসাব</small><strong>শুভ সকাল! 👋</strong></div><span className="lp-demo-avatar">S</span></div>
                <div className="lp-demo-label">আজকের বিক্রির সারাংশ</div>
                <div className="lp-demo-stats">
                  <div><span>মোট বিক্রি</span><strong>৳ ১২,৮৫০</strong><small>উদাহরণ তথ্য</small></div>
                  <div><span>মোট বিল</span><strong>২৮</strong><small>উদাহরণ তথ্য</small></div>
                </div>
                <div className="lp-demo-chart">
                  <div className="lp-demo-chart-title"><strong>বিক্রির প্রবণতা</strong><span>গত ৭ দিন</span></div>
                  <div className="lp-demo-bars" aria-hidden="true">
                    {[43, 60, 48, 80, 67, 97, 76].map((value,index)=><span key={index} style={{height:value+'%'}}/>)}
                  </div>
                  <div className="lp-demo-days"><span>শনি</span><span>রবি</span><span>সোম</span><span>মঙ্গল</span><span>বুধ</span><span>বৃহঃ</span><span>শুক্র</span></div>
                </div>
                <div className="lp-demo-foot"><span className="lp-demo-dot"/> বিলিং সিস্টেমের নমুনা প্রিভিউ</div>
              </div>
            </div>
            <div className="lp-floating-card"><span className="lp-floating-icon"><Check size={18}/></span><div><strong>বিল তৈরি হয়েছে</strong><small>প্রিন্টের জন্য প্রস্তুত</small></div></div>
            <div className="lp-visual-caption">ড্যাশবোর্ডের উদাহরণ · বাস্তব বিক্রির তথ্য নয়</div>
          </div>
        </div>
      </section>

      <div className="lp-reassurance">
        <div className="lp-container lp-reassurance-inner">
          <span><ShieldCheck size={20}/> মালিক ও ক্যাশিয়ারের আলাদা অনুমতি</span>
          <span><LockKeyhole size={20}/> ইমেইল যাচাইসহ সাইনআপ</span>
          <span><ShoppingBag size={20}/> একাধিক দোকানের তথ্য আলাদা</span>
        </div>
      </div>

      <section className="lp-section lp-features" id="features" aria-labelledby="lp-features-title">
        <div className="lp-container">
          <div className="lp-section-intro">
            <span className="lp-section-kicker">স্মার্ট বিলিং, সহজ কাজ</span>
            <h2 id="lp-features-title">প্রতিদিনের যে কাজগুলো দরকার,<br/><span>সেগুলোই এক জায়গায়।</span></h2>
            <p>জটিল সেটআপ নয়—দ্রুত বিল তৈরি ও বিক্রির হিসাব রাখার জন্য প্রয়োজনীয় ফিচার।</p>
          </div>
          <div className="lp-feature-grid">
            {features.map((feature,index)=>{
              const Icon=feature.icon;
              return <article className="lp-feature-card" key={feature.title}>
                <div className={'lp-feature-icon lp-feature-color-'+(index%3)}><Icon size={25} strokeWidth={1.9}/></div>
                <h3>{feature.title}</h3><p>{feature.text}</p>
              </article>;
            })}
          </div>
        </div>
      </section>

      <section className="lp-section lp-steps-section" id="how-it-works" aria-labelledby="lp-steps-title">
        <div className="lp-container">
          <div className="lp-section-intro">
            <span className="lp-section-kicker">শুরু করা সহজ</span>
            <h2 id="lp-steps-title">মাত্র ৩ ধাপে শুরু করুন</h2>
            <p>প্রথম দিন থেকেই আপনার দোকানের বিল তৈরি করতে পারবেন।</p>
          </div>
          <div className="lp-steps">
            {steps.map(step=><article className="lp-step" key={step.number}>
              <div className="lp-step-number">{step.number}</div>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section className="lp-section lp-trial-section" aria-labelledby="lp-trial-title">
        <div className="lp-container lp-trial-panel">
          <div>
            <span className="lp-trial-tag">{trial} দিনের ফ্রি ট্রায়াল</span>
            <h2 id="lp-trial-title">আপনার দোকানের পরবর্তী বিলটা<br/>Ozzyl দিয়ে তৈরি করুন।</h2>
            <p>ইমেইল দিয়ে দোকান খুলুন, যাচাই করুন, তারপরই বিলিং শুরু করুন। ট্রায়ালের পর সাবস্ক্রিপশন চালু রাখতে প্রশাসনিক অনুমোদন প্রয়োজন।</p>
            <a className="lp-button lp-button-light" href="/signup#signup">দোকান খুলুন <ArrowRight size={19}/></a>
          </div>
          <div className="lp-trial-card" aria-label="ট্রায়ালে যা পাবেন">
            <span className="lp-trial-card-title">আপনার ট্রায়ালে</span>
            <strong>{trial} <small>দিন</small></strong>
            <div><Check size={17}/> বিল ও রসিদ</div>
            <div><Check size={17}/> পণ্য তালিকা</div>
            <div><Check size={17}/> বিক্রির রিপোর্ট</div>
            <div><Check size={17}/> ক্যাশিয়ার আমন্ত্রণ</div>
          </div>
        </div>
      </section>

      <section className="lp-section lp-faq-section" id="faq" aria-labelledby="lp-faq-title">
        <div className="lp-container lp-faq-layout">
          <div className="lp-faq-title">
            <span className="lp-section-kicker">প্রশ্ন ও উত্তর</span>
            <h2 id="lp-faq-title">কিছু সাধারণ প্রশ্ন</h2>
            <p>শুরু করার আগে গুরুত্বপূর্ণ বিষয়গুলো জেনে নিন।</p>
          </div>
          <div className="lp-faq-items">
            <details><summary>ফ্রি ট্রায়াল কত দিন?</summary><p>নতুন দোকান রেজিস্ট্রেশন করলে {trial} দিনের ট্রায়াল পাবেন। ইমেইল যাচাই করে ব্যবহার শুরু করতে হবে।</p></details>
            <details><summary>মোবাইল থেকে বিল করা যাবে?</summary><p>হ্যাঁ। Ozzyl Billing-এর ওয়েব ইন্টারফেস মোবাইল ও কম্পিউটার থেকে ব্যবহার করার জন্য তৈরি।</p></details>
            <details><summary>ক্যাশিয়ার কি সব বিক্রির রিপোর্ট দেখতে পারবে?</summary><p>না। ক্যাশিয়ার শুধু নিজের অনুমোদিত বিল ও আজকের সীমিত হিসাব দেখতে পারবে। সম্পূর্ণ রিপোর্ট দোকানের মালিকের জন্য।</p></details>
            <details><summary>স্টক, বারকোড ও অটোমেটিক পেমেন্ট আছে?</summary><p>ঐচ্ছিক পিস-ভিত্তিক স্টক ট্র্যাকিং, বারকোড স্ক্যান ও Code 128/QR লেবেল প্রিন্টের ব্যবস্থা আছে। স্ক্যানার বা প্রিন্টার ছাড়াও হাতে পণ্য যোগ করে বিল করা যায়। অনলাইন পেমেন্টের স্বয়ংক্রিয় যাচাই এখনো চালু হয়নি।</p></details>
          </div>
        </div>
      </section>

      <section className="lp-bottom-cta">
        <div className="lp-container lp-bottom-inner">
          <div><span className="lp-section-kicker">শুরু হোক আরও সহজে</span><h2>আপনার ব্যবসা, আপনার হিসাব।</h2><p>Ozzyl Billing-এ আজই দোকান খুলে প্রথম বিল তৈরি করুন।</p></div>
          <a className="lp-button lp-button-solid lp-button-large" href="/signup#signup">ফ্রি ট্রায়াল শুরু করুন <ArrowRight size={19}/></a>
        </div>
      </section>
    </main>

    <footer className="lp-footer">
      <div className="lp-container lp-footer-main">
        <a href="/" className="lp-logo" aria-label="Ozzyl Billing হোম"><img className="lp-brand-image" src="/branding/ozzyl-wordmark.svg" width="200" height="50" alt="Ozzyl Billing" /></a>
        <p>দৈনন্দিন বিলিং ও বিক্রির হিসাবের সহজ সফটওয়্যার। সাধারণ রসিদকে NBR-অনুমোদিত VAT/EFD চালান হিসেবে বিবেচনা করবেন না।</p>
        <div className="lp-footer-links"><a href="#features">ফিচার</a><a href="#faq">FAQ</a><a href="/dealers">ডিলার প্রোগ্রাম</a><a href="/login">লগইন</a></div>
      </div>
      <div className="lp-container lp-footer-bottom"><span>© {new Date().getFullYear()} Ozzyl Billing. সর্বস্বত্ব সংরক্ষিত।</span><span>Made for everyday business</span></div>
    </footer>
  </div>;
}
