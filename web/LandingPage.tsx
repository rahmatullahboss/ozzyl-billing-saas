import React,{useEffect,useState} from 'react';
import {
  ArrowRight, ArrowUpRight, BarChart3, Check, CheckCircle2, Download,
  FileSpreadsheet, LockKeyhole, Monitor, Package, Printer, ReceiptText,
  ShieldCheck, ShoppingBag, Sparkles, Users, WifiOff
} from 'lucide-react';

const WINDOWS_INSTALLER_URL =
  'https://github.com/rahmatullahboss/ozzyl-billing-saas/releases/latest/download/Ozzyl-Billing-POS-Setup.exe';
import './landing.css';
import './public-subscription-pricing.css';
import {subscriptionPlanSet,type SubscriptionPlan} from '../src/subscription-plan-settings-schema.js';
import {useLanguage} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';

const features = [
  {
    icon: ReceiptText,
    titleKey: 'landing.f1Title' as const,
    textKey: 'landing.f1Text' as const
  },
  {
    icon: Package,
    titleKey: 'landing.f2Title' as const,
    textKey: 'landing.f2Text' as const
  },
  {
    icon: Printer,
    titleKey: 'landing.f3Title' as const,
    textKey: 'landing.f3Text' as const
  },
  {
    icon: BarChart3,
    titleKey: 'landing.f4Title' as const,
    textKey: 'landing.f4Text' as const
  },
  {
    icon: Users,
    titleKey: 'landing.f5Title' as const,
    textKey: 'landing.f5Text' as const
  },
  {
    icon: FileSpreadsheet,
    titleKey: 'landing.f6Title' as const,
    textKey: 'landing.f6Text' as const
  }
];

const steps = [
  {number: '01', titleKey: 'landing.s1Title' as const, textKey: 'landing.s1Text' as const},
  {number: '02', titleKey: 'landing.s2Title' as const, textKey: 'landing.s2Text' as const},
  {number: '03', titleKey: 'landing.s3Title' as const, textKey: 'landing.s3Text' as const}
];

export function LandingPage() {
  const {t,language,number}=useLanguage();
  const [trialDays,setTrialDays]=useState(15);
  const [publishedPlans,setPublishedPlans]=useState<{version:number;plans:SubscriptionPlan[]}|null>(null);
  useEffect(()=>{
    let alive=true;
    void fetch('/api/public-config',{cache:'no-store'}).then(r=>r.json()).then(x=>{
      if(alive&&Number.isInteger(x.trialDays)&&x.trialDays>=1&&x.trialDays<=90)setTrialDays(x.trialDays);
    }).catch(()=>undefined);
    return ()=>{alive=false;};
  },[]);
  useEffect(()=>{
    let live=true;
    void fetch('/api/public/subscription-plans',{credentials:'same-origin',cache:'no-store'})
      .then(r=>{if(!r.ok)throw Error('Pricing unavailable');return r.json();})
      .then((data:unknown)=>{
        if(!live||!data||typeof data!=='object')return;
        const x=data as Record<string,unknown>;
        if(x.status!=='PUBLISHED'||x.paymentVerified!==false||x.autoRenewalEnabled!==false||
          !Number.isSafeInteger(x.version)||Number(x.version)<1)return;
        const result=subscriptionPlanSet.safeParse(x.plans);
        if(result.success&&result.data.length>0&&result.data.every(p=>p.enabled))
          setPublishedPlans({version:x.version as number,plans:result.data});
      }).catch(()=>{if(live)setPublishedPlans(null);});
    return ()=>{live=false;};
  },[]);
  const trial=number(trialDays);
  return <div className="lp">
    <a className="lp-skip" href="#lp-main">{t('landing.skip')}</a>
    <header className="lp-header">
      <div className="lp-container lp-header-inner">
        <a href="/" className="lp-logo" aria-label={t('landing.home')}>
          <img className="lp-brand-image" src="/branding/ozzyl-wordmark.svg" width="200" height="50" alt="Ozzyl Billing" />
        </a>
        <nav className="lp-nav" aria-label={t('landing.nav')}>
          <a href="#features">{t('landing.features')}</a>
          <a href="#how-it-works">{t('landing.how')}</a>
          <a href="#desktop-download">{language==='bn'?'সফটওয়্যার ডাউনলোড':'Download App'}</a>
          <a href="#faq">{t('landing.faq')}</a>
          {publishedPlans&&<a href="#pricing">{language==='bn'?'প্যাকেজ ও মূল্য':'Pricing'}</a>}
          <a href="/dealers">{t('landing.dealerProgram')}</a>
        </nav>
        <div className="lp-header-actions"><LanguageSwitcher compact/>
          <a className="lp-login" href="/login">{t('landing.login')}</a>
          <a className="lp-button lp-button-solid lp-nav-cta" href="/signup#signup">{t('landing.startFree')} <ArrowUpRight size={17}/></a>
        </div>
      </div>
    </header>

    <main id="lp-main">
      <section className="lp-hero" aria-labelledby="lp-heading">
        <div className="lp-container lp-hero-inner">
          <div className="lp-hero-copy">
            <span className="lp-pill"><Sparkles size={14}/> {t('landing.pill')}</span>
            <h1 id="lp-heading">{t('landing.heroTitle')} <span>{t('landing.heroHighlight')}</span></h1>
            <p>{t('landing.heroDesc')}</p>
            <div className="lp-hero-actions">
              <a href="/signup#signup" className="lp-button lp-button-solid lp-button-large">{trial} {t('landing.freeDays')} <ArrowRight size={19}/></a>
              <a href={WINDOWS_INSTALLER_URL} className="lp-button lp-button-outline lp-button-large" download><Download size={18}/> {language==='bn'?'Windows সফটওয়্যার ডাউনলোড':'Download Windows App'}</a>
              <a href="/login" className="lp-button lp-button-outline lp-button-large">{t('landing.myAccount')}</a>
              <a href="/dealers" className="lp-button lp-button-outline lp-button-large">{t('landing.learnDealer')}</a>
              <a href="/invoice-maker" className="lp-button lp-button-outline lp-button-large">{language==='bn'?'লগইন ছাড়া ইনভয়েস বানান':'Create an invoice without login'}</a>
            </div>
            <div className="lp-trust-line">
              <span><CheckCircle2 size={17}/> {t('landing.emailStart')}</span>
              <span><CheckCircle2 size={17}/> {t('landing.noCard')}</span>
              <span><CheckCircle2 size={17}/> {t('landing.mobile')}</span>
            </div>
          </div>

          <div className="lp-hero-visual" aria-label={t('landing.sample')}>
            <div className="lp-glow lp-glow-a"/>
            <div className="lp-glow lp-glow-b"/>
            <div className="lp-demo">
              <div className="lp-demo-sidebar">
                <div className="lp-demo-logo"><img className="ozzyl-wordmark" src="/branding/ozzyl-wordmark.svg" width="100" height="25" alt="Ozzyl Billing" /></div>
                <div className="lp-demo-menu lp-demo-menu-active"><ReceiptText size={16}/> {t('nav.billing')}</div>
                <div className="lp-demo-menu"><BarChart3 size={16}/> {t('nav.reports')}</div>
                <div className="lp-demo-menu"><Package size={16}/> {t('nav.catalog')}</div>
                <div className="lp-demo-menu"><Users size={16}/> {t('nav.staff')}</div>
              </div>
              <div className="lp-demo-main">
                <div className="lp-demo-header"><div><small>{t('landing.shopAccounts')}</small><strong>{t('landing.goodMorning')}</strong></div><span className="lp-demo-avatar">S</span></div>
                <div className="lp-demo-label">{t('landing.todaySales')}</div>
                <div className="lp-demo-stats">
                  <div><span>{t('dashboard.totalSales')}</span><strong>৳ ১২,৮৫০</strong><small>{t('landing.sampleData')}</small></div>
                  <div><span>{t('landing.totalBills')}</span><strong>২৮</strong><small>{t('landing.sampleData')}</small></div>
                </div>
                <div className="lp-demo-chart">
                  <div className="lp-demo-chart-title"><strong>{t('landing.salesTrend')}</strong><span>{t('app.last7')}</span></div>
                  <div className="lp-demo-bars" aria-hidden="true">
                    {[43, 60, 48, 80, 67, 97, 76].map((value,index)=><span key={index} style={{height:value+'%'}}/>)}
                  </div>
                  <div className="lp-demo-days"><span>{t('landing.saturday')}</span><span>{t('landing.sunday')}</span><span>{t('landing.monday')}</span><span>{t('landing.tuesday')}</span><span>{t('landing.wednesday')}</span><span>{t('landing.thursday')}</span><span>{t('landing.friday')}</span></div>
                </div>
                <div className="lp-demo-foot"><span className="lp-demo-dot"/> {t('landing.samplePreview')}</div>
              </div>
            </div>
            <div className="lp-floating-card"><span className="lp-floating-icon"><Check size={18}/></span><div><strong>{t('landing.created')}</strong><small>{t('landing.readyPrint')}</small></div></div>
            <div className="lp-visual-caption">{t('landing.previewDisclaimer')}</div>
          </div>
        </div>
      </section>

      <div className="lp-reassurance">
        <div className="lp-container lp-reassurance-inner">
          <span><ShieldCheck size={20}/> {t('landing.roles')}</span>
          <span><LockKeyhole size={20}/> {t('landing.emailVerification')}</span>
          <span><ShoppingBag size={20}/> {t('landing.isolated')}</span>
        </div>
      </div>

      <section className="lp-section lp-features" id="features" aria-labelledby="lp-features-title">
        <div className="lp-container">
          <div className="lp-section-intro">
            <span className="lp-section-kicker">{t('landing.featureKicker')}</span>
            <h2 id="lp-features-title">{t('landing.featureTitle')}<br/><span>{t('landing.featureHighlight')}</span></h2>
            <p>{t('landing.featureDesc')}</p>
          </div>
          <div className="lp-feature-grid">
            {features.map((feature,index)=>{
              const Icon=feature.icon;
              return <article className="lp-feature-card" key={t(feature.titleKey)}>
                <div className={'lp-feature-icon lp-feature-color-'+(index%3)}><Icon size={25} strokeWidth={1.9}/></div>
                <h3>{t(feature.titleKey)}</h3><p>{t(feature.textKey)}</p>
              </article>;
            })}
          </div>
        </div>
      </section>

      {publishedPlans&&<section className="lp-section com01-public-pricing" id="pricing" aria-label="Published Ozzyl subscription pricing">
        <div className="lp-container">
          <div className="lp-section-intro"><h2>{language==='bn'?'অনুমোদিত সাবস্ক্রিপশন প্যাকেজ':'Published subscription plans'}</h2>
          <p>{language==='bn'?'প্রকাশিত মূল্যতালিকা। কোনো স্বয়ংক্রিয় চার্জ বা রিনিউয়াল চালু নেই।':'Only owner-published prices. No automatic charge or renewal.'}</p></div>
          <div className="com01-public-pricing-grid">{publishedPlans.plans.map(plan=><article key={plan.planId} className="com01-public-plan">
            <h3>{plan.name}</h3>{plan.prices.map(price=><p key={price.months}>
              <strong>৳{(BigInt(price.amountMinor)/100n).toString()}.{(BigInt(price.amountMinor)%100n).toString().padStart(2,'0')}</strong>
              <span> / {number(price.months)} {language==='bn'?'মাস':'months'}</span>
            </p>)}
            <small>{language==='bn'?'মূল্য দেখানো হচ্ছে, পেমেন্ট নেওয়া হচ্ছে না':'Price display only — no payment collected'}</small>
          </article>)}</div>
          <p className="com01-public-pricing-note">{language==='bn'?'সেবার সক্ষমতা ও সাবস্ক্রিপশন অ্যাক্টিভেশন আলাদা যাচাইসাপেক্ষ।':'Plan features and activation are verified separately.'}</p>
        </div>
      </section>}
      <section className="lp-section lp-steps-section" id="how-it-works" aria-labelledby="lp-steps-title">
        <div className="lp-container">
          <div className="lp-section-intro">
            <span className="lp-section-kicker">{t('landing.stepsKicker')}</span>
            <h2 id="lp-steps-title">{t('landing.stepsTitle')}</h2>
            <p>{t('landing.stepsDesc')}</p>
          </div>
          <div className="lp-steps">
            {steps.map(step=><article className="lp-step" key={step.number}>
              <div className="lp-step-number">{step.number}</div>
              <h3>{t(step.titleKey)}</h3>
              <p>{t(step.textKey)}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section className="lp-section lp-trial-section" id="desktop-download" aria-labelledby="lp-desktop-title">
        <div className="lp-container lp-trial-panel">
          <div>
            <span className="lp-trial-tag"><Monitor size={15}/> {language==='bn'?'Windows 10 / 11 (64-bit) ডেস্কটপ অ্যাপ':'Windows 10 / 11 (64-bit) Desktop App'}</span>
            <h2 id="lp-desktop-title">
              {language==='bn'?'এক ক্লিকে Ozzyl POS সফটওয়্যার ডাউনলোড করুন':'Download Ozzyl POS Desktop in one click'}
            </h2>
            <p>
              {language==='bn'
                ?'সফটওয়্যারটি ইনস্টল করার পর আপনার অ্যাক্টিভ Ozzyl প্ল্যান দিয়ে লগইন করে ডিভাইস কানেক্ট করতে হবে — সক্রিয় প্ল্যান ছাড়া সফটওয়্যার চালু হবে না। একবার অ্যাক্টিভ হলে ইন্টারনেট না থাকলেও ৭ দিন পর্যন্ত ক্যাশ ও বাকি (Due) বিলিং, হোল্ড কার্ট এবং থার্মাল প্রিন্টিং চলবে; ইন্টারনেট ফিরে এলে সব ডেটা স্বয়ংক্রিয়ভাবে সিঙ্ক হয়ে যাবে।'
                :'After installing, sign in with your active Ozzyl plan to connect this PC — the app requires an active subscription before billing unlocks. Once activated, Cash Sale, Customer Due, Hold Cart, and ESC/POS receipt printing work offline for up to 7 days and sync automatically whenever internet returns.'}
            </p>
            <div className="lp-hero-actions">
              <a className="lp-button lp-button-light" href={WINDOWS_INSTALLER_URL} download>
                <Download size={19}/> {language==='bn'?'ডাউনলোড সফটওয়্যার (.exe)':'Download Software (.exe)'}
              </a>
              <a className="lp-button lp-button-outline" href="/signup#signup">
                {language==='bn'?'নতুন প্ল্যান অ্যাক্টিভ করুন':'Activate a Plan'} <ArrowRight size={17}/>
              </a>
            </div>
          </div>
          <div className="lp-trial-card" aria-label={language==='bn'?'ডেস্কটপ অ্যাপের নিয়মাবলি':'Desktop app highlights'}>
            <span className="lp-trial-card-title"><WifiOff size={15}/> {language==='bn'?'অনলাইন + ৭ দিন অফলাইন':'Online + 7-Day Offline'}</span>
            <strong>৭ <small>{language==='bn'?'দিন লিজ':'Day Lease'}</small></strong>
            <div><Check size={17}/> {language==='bn'?'অ্যাক্টিভ প্ল্যান লগইন ছাড়া ব্যবহার নয়':'Active Ozzyl plan required to unlock'}</div>
            <div><Check size={17}/> {language==='bn'?'অফলাইনে ক্যাশ ও বাকি (Due) বিলিং':'Offline Cash Sale & Customer Due'}</div>
            <div><Check size={17}/> {language==='bn'?'৭ দিন পর কানেক্ট হলেই অটো সিঙ্ক ও নবায়ন':'Auto-sync & lease renewal on reconnect'}</div>
            <div><Check size={17}/> {language==='bn'?'USB / LAN থার্মাল প্রিন্টার (ESC/POS)':'USB / LAN thermal printer (ESC/POS)'}</div>
          </div>
        </div>
      </section>

      <section className="lp-section lp-trial-section" aria-labelledby="lp-trial-title">
        <div className="lp-container lp-trial-panel">
          <div>
            <span className="lp-trial-tag">{trial} {t('landing.trialTag')}</span>
            <h2 id="lp-trial-title">{t('landing.trialTitle')}<br/>{t('landing.trialTitle2')}</h2>
            <p>{t('landing.trialDesc')}</p>
            <a className="lp-button lp-button-light" href="/signup#signup">{t('landing.openShop')} <ArrowRight size={19}/></a>
          </div>
          <div className="lp-trial-card" aria-label={t('landing.trialIn')}>
            <span className="lp-trial-card-title">{t('landing.trialIn')}</span>
            <strong>{trial} <small>{t('landing.days')}</small></strong>
            <div><Check size={17}/> {t('landing.billsReceipts')}</div>
            <div><Check size={17}/> {t('landing.products')}</div>
            <div><Check size={17}/> {t('landing.reports')}</div>
            <div><Check size={17}/> {t('landing.staffInvite')}</div>
          </div>
        </div>
      </section>

      <section className="lp-section lp-faq-section" id="faq" aria-labelledby="lp-faq-title">
        <div className="lp-container lp-faq-layout">
          <div className="lp-faq-title">
            <span className="lp-section-kicker">{t('landing.faqKicker')}</span>
            <h2 id="lp-faq-title">{t('landing.faqTitle')}</h2>
            <p>{t('landing.faqDesc')}</p>
          </div>
          <div className="lp-faq-items">
            <details><summary>{t('landing.q1')}</summary><p>{t('landing.a1Before')} {trial} {t('landing.a1After')}</p></details>
            <details><summary>{t('landing.q2')}</summary><p>{t('landing.a2')}</p></details>
            <details><summary>{t('landing.q3')}</summary><p>{t('landing.a3')}</p></details>
            <details><summary>{t('landing.q4')}</summary><p>{t('landing.a4')}</p></details>
          </div>
        </div>
      </section>

      <section className="lp-bottom-cta">
        <div className="lp-container lp-bottom-inner">
          <div><span className="lp-section-kicker">{t('landing.bottomKicker')}</span><h2>{t('landing.bottomTitle')}</h2><p>{t('landing.bottomDesc')}</p></div>
          <a className="lp-button lp-button-solid lp-button-large" href="/signup#signup">{t('landing.startTrial')} <ArrowRight size={19}/></a>
        </div>
      </section>
    </main>

    <footer className="lp-footer">
      <div className="lp-container lp-footer-main">
        <a href="/" className="lp-logo" aria-label={t('landing.home')}><img className="lp-brand-image" src="/branding/ozzyl-wordmark.svg" width="200" height="50" alt="Ozzyl Billing" /></a>
        <p>{t('landing.footerDesc')}</p>
        <div className="lp-footer-links"><a href="#features">{t('landing.features')}</a><a href="#desktop-download">{language==='bn'?'সফটওয়্যার ডাউনলোড':'Download'}</a><a href="#faq">FAQ</a><a href="/dealers">{t('landing.dealerProgram')}</a><a href="/login">{t('landing.login')}</a></div>
      </div>
      <div className="lp-container lp-footer-bottom"><span>© {new Date().getFullYear()} Ozzyl Billing. {t('landing.rights')}</span><span>Made for everyday business</span></div>
    </footer>
  </div>;
}
