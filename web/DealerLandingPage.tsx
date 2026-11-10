import {useEffect, useState} from 'react';
import {
  ArrowRight, ArrowUpRight, BadgeCheck, BarChart3, CheckCircle2,
  ClipboardCheck, Cloud, Handshake, Headphones, LockKeyhole, MapPin,
  Menu, RefreshCw, ServerCog, ShieldCheck, Users, X
} from 'lucide-react';
import './dealer-landing.css';

const BASE_URL = 'https://billing.ozzyl.com';

export function useDealerPageMeta(title: string, description: string, path: string) {
  useEffect(() => {
    const url = BASE_URL + path;
    const previousTitle = document.title;
    document.title = title;
    const updates: Array<{node: HTMLMetaElement | HTMLLinkElement; prior: string | null; name: string}> = [];
    const set = (selector: string, tag: 'meta' | 'link', attribute: string, value: string, attributes: Record<string, string>) => {
      let node = document.head.querySelector<HTMLMetaElement | HTMLLinkElement>(selector);
      const created = !node;
      if (!node) {
        node = document.createElement(tag);
        for (const [key, val] of Object.entries(attributes)) node.setAttribute(key, val);
        document.head.appendChild(node);
      }
      updates.push({node, prior: created ? null : node.getAttribute(attribute), name: attribute});
      node.setAttribute(attribute, value);
    };
    set('meta[name="description"]', 'meta', 'content', description, {name: 'description'});
    set('meta[property="og:title"]', 'meta', 'content', title, {property: 'og:title'});
    set('meta[property="og:description"]', 'meta', 'content', description, {property: 'og:description'});
    set('meta[property="og:url"]', 'meta', 'content', url, {property: 'og:url'});
    set('meta[name="twitter:title"]', 'meta', 'content', title, {name: 'twitter:title'});
    set('meta[name="twitter:description"]', 'meta', 'content', description, {name: 'twitter:description'});
    set('link[rel="canonical"]', 'link', 'href', url, {rel: 'canonical'});
    return () => {
      document.title = previousTitle;
      updates.forEach(({node, prior, name}) => {
        if (prior === null) node.remove();
        else node.setAttribute(name, prior);
      });
    };
  }, [title, description, path]);
}

export function DealerSiteHeader() {
  const [open, setOpen] = useState(false);
  return <header className="dl-header">
    <div className="dl-container dl-header-inner">
      <a href="/" className="dl-brand" aria-label="Ozzyl Billing হোম"><span className="dl-mark">O</span><span>OZZYL <strong>BILLING</strong></span></a>
      <nav className="dl-nav" aria-label="ডিলারশিপ নেভিগেশন">
        <a href="/dealers">ডিলারশিপ</a>
        <a href="/dealers#benefits">সুবিধা</a>
        <a href="/dealers#process">প্রক্রিয়া</a>
        <a href="/dealers#faq">প্রশ্নোত্তর</a>
      </nav>
      <div className="dl-header-actions">
        <a className="dl-signin" href="/login">দোকান লগইন</a>
        <a className="dl-button dl-button-primary dl-header-cta" href="/dealers/apply">আবেদন করুন <ArrowUpRight size={16}/></a>
        <button type="button" className="dl-menu-button" aria-label={open ? 'মেনু বন্ধ করুন' : 'মেনু খুলুন'} aria-expanded={open} aria-controls="dl-mobile-menu" onClick={() => setOpen(!open)}>{open ? <X size={21}/> : <Menu size={21}/>}</button>
      </div>
    </div>
    <nav id="dl-mobile-menu" className="dl-mobile-nav" aria-label="মোবাইল ডিলারশিপ নেভিগেশন" hidden={!open}>
      <a href="/" onClick={() => setOpen(false)}>Ozzyl Billing হোম</a>
      <a href="/dealers" onClick={() => setOpen(false)}>ডিলারশিপ</a>
      <a href="/dealers#benefits" onClick={() => setOpen(false)}>সুবিধা</a>
      <a href="/dealers#process" onClick={() => setOpen(false)}>যেভাবে কাজ করে</a>
      <a href="/dealers#faq" onClick={() => setOpen(false)}>সাধারণ প্রশ্ন</a>
      <a href="/dealers/terms" onClick={() => setOpen(false)}>নিয়ম ও শর্ত</a>
      <a href="/dealers/apply" onClick={() => setOpen(false)}>যোগাযোগ / আবেদন</a>
      <a href="/login" onClick={() => setOpen(false)}>দোকান লগইন</a>
    </nav>
  </header>;
}

export function DealerSiteFooter() {
  return <footer className="dl-footer">
    <div className="dl-container dl-footer-grid">
      <div><a className="dl-brand" href="/" aria-label="Ozzyl Billing হোম"><span className="dl-mark">O</span><span>OZZYL <strong>BILLING</strong></span></a><p>সহজ বিলিং সফটওয়্যার পৌঁছে দিতে স্থানীয় বিক্রয় সহযোগিতার একটি প্রস্তাবিত কর্মসূচি।</p></div>
      <nav aria-label="ডিলারশিপ ফুটার লিংক">
        <a href="/dealers">ডিলারশিপ</a><a href="/dealers/apply">আবেদন</a><a href="/dealers/terms">ডিলারশিপ শর্ত</a><a href="/privacy">গোপনীয়তা নীতি</a>
      </nav>
      <nav aria-label="প্রতিষ্ঠান সম্পর্কিত লিংক">
        <a href="/about">পরিচিতি</a><a href="/contact">যোগাযোগ</a><a href="/security">নিরাপত্তা</a><a href="/terms">ব্যবহারের শর্ত</a><a href="/refund-policy">রিফান্ড নীতি</a>
      </nav>
    </div>
    <div className="dl-container dl-footer-bottom"><span>© {new Date().getFullYear()} Ozzyl Billing</span><span>এটি তথ্যবহুল পৃষ্ঠা; ডিলারশিপ কেবল লিখিত চুক্তি ও অনুমোদনের মাধ্যমে কার্যকর হবে।</span></div>
  </footer>;
}

const benefits = [
  {icon: MapPin, title: 'নিজের এলাকায় কাজের সুযোগ', description: 'চুক্তিতে অনুমোদিত এলাকায় স্থানীয় দোকানের সঙ্গে পরিচিতি গড়তে পারবেন। এলাকা একচেটিয়া—এমন নিশ্চয়তা নেই।'},
  {icon: Handshake, title: 'চুক্তিভিত্তিক চলমান কমিশন', description: 'আপনার মাধ্যমে অনুমোদিত দোকানের যোগ্য ও স্বাধীনভাবে যাচাইকৃত সাবস্ক্রিপশন আদায়ে চুক্তি অনুযায়ী কমিশনের সুযোগ।'},
  {icon: RefreshCw, title: 'সফটওয়্যার আপডেট', description: 'পণ্যের উন্নয়ন ও নতুন সংস্করণ প্রকাশের কাজ Ozzyl পরিচালনা করবে।'},
  {icon: Cloud, title: 'কেন্দ্রীয় সফটওয়্যার পরিচালনা', description: 'সার্ভার ও অ্যাপ পরিচালনার দায়িত্ব কোম্পানির; স্থানীয়ভাবে আলাদা সার্ভার বসাতে হবে না।'},
  {icon: ShieldCheck, title: 'নিরাপত্তা ও ব্যাকআপ কার্যক্রম', description: 'অ্যাক্সেস নিয়ন্ত্রণ, ব্যাকআপ এবং প্রযুক্তিগত পরিচালনা কোম্পানির দায়িত্বের মধ্যে থাকবে।'},
  {icon: Headphones, title: 'প্রযুক্তিগত সহায়তার সমন্বয়', description: 'সফটওয়্যার সংক্রান্ত সমস্যা সঠিক টিমের কাছে পাঠাতে পারবেন; নির্দিষ্ট সাড়া দেওয়ার সময় নিশ্চিত নয়।'},
  {icon: Users, title: 'ডিলার পরিচালনার সুবিধা', description: 'অনুমোদিত ডিলার পোর্টাল চালু হলে নিজের সংযুক্ত দোকান ও লিড দেখার ব্যবস্থা থাকবে; এখনো উন্মুক্ত নয়।'},
  {icon: BarChart3, title: 'যাচাইযোগ্য হিসাবের পরিকল্পনা', description: 'স্বাধীনভাবে যাচাইকৃত আদায় ও অনুমোদিত কমিশন থেকে স্টেটমেন্ট তৈরি করার ব্যবস্থা পরিকল্পনায় রয়েছে।'}
];
const steps = [
  {title:'আবেদন ও এলাকা জানান', body:'আপনার নাম, যোগাযোগ এবং পছন্দের এলাকা পাঠান।'},
  {title:'ব্যক্তিগত আলোচনা ও যাচাই', body:'আবেদন পর্যালোচনা করে উপযুক্ত হলে বিস্তারিত শর্ত ও এলাকাভিত্তিক প্রস্তাব আলোচনা করা হবে।'},
  {title:'লিখিত চুক্তি ও অনুমোদন', body:'পারস্পরিক সম্মতি এবং যাচাইয়ের পরে অধিকার ও দায়িত্ব লিখিতভাবে নির্ধারিত হবে।'},
  {title:'দোকানের সঙ্গে যোগাযোগ', body:'অনুমোদিতভাবে সম্ভাব্য দোকান পরিচিত করুন; প্রত্যেক দোকান আলাদাভাবে যাচাই ও অনুমোদিত হবে।'},
  {title:'আদায় যাচাই ও হিসাব', body:'ভবিষ্যতে অনুমোদিত সাবস্ক্রিপশন আদায় যাচাইয়ের ব্যবস্থা চালু হলে চুক্তি অনুযায়ী হিসাব হবে।'}
];
const faqs = [
  {q:'ডিলারশিপের বিস্তারিত শর্ত কীভাবে জানব?', a:'পছন্দের এলাকা ও পরিচয় দিয়ে আবেদন করুন। আলোচনা ও যাচাইয়ের পর পৃথক লিখিত প্রস্তাব দেওয়া হতে পারে।'},
  {q:'কমিশনের হিসাব কীভাবে হবে?', a:'সক্রিয় লিখিত চুক্তি, অনুমোদিত দোকানের অ্যাট্রিবিউশন এবং স্বাধীনভাবে যাচাইকৃত যোগ্য সাবস্ক্রিপশন আদায়ের ভিত্তিতে। রিফান্ড, কর্তন ও পরিশোধের নিয়ম চুক্তিতে থাকবে। বর্তমানে কমিশন পোস্টিং চালু নয়।'},
  {q:'সব দোকানের বিক্রির তথ্য কি দেখতে পাব?', a:'না। দোকানের POS বিল, গ্রাহকের ব্যক্তিগত তথ্য বা বিক্রির হিসাব ডিলারের জন্য উন্মুক্ত নয়।'},
  {q:'আমি কি নিজের নম্বরে দোকানের সাবস্ক্রিপশন নিতে পারি?', a:'না। সাবস্ক্রিপশন আদায় কেবল Ozzyl-এর অনুমোদিত পেমেন্ট চ্যানেলে হতে হবে।'},
  {q:'আমার এলাকা কি শুধুই আমার থাকবে?', a:'এলাকার পরিধি ও একচেটিয়া অধিকার থাকলে তা নির্দিষ্ট চুক্তিতে লিখিতভাবে থাকবে।'},
  {q:'সফটওয়্যারের প্রযুক্তিগত দায়িত্ব কার?', a:'সফটওয়্যার, কেন্দ্রীয় পরিচালনা, আপডেট ও প্রযুক্তিগত সমস্যার সমাধান Ozzyl-এর দায়িত্ব; স্থানীয় প্রচার ও লিড সংগ্রহ ডিলারের কাজ।'},
  {q:'আবেদন করলেই কি ডিলার হয়ে যাব?', a:'না। আবেদনটি কেবল যোগাযোগের অনুরোধ। যাচাই, অনুমোদন ও স্বাক্ষরিত চুক্তি ছাড়া কোনো ডিলার অধিকার তৈরি হয় না।'}
];

export function DealerLandingPage() {
  useDealerPageMeta('ডিলারশিপ নিন | Ozzyl Billing', 'আপনার এলাকায় Ozzyl Billing-এর ডিলারশিপ সম্পর্কে জানুন। সুবিধা, দায়িত্ব, চুক্তিভিত্তিক কমিশন ও আবেদন প্রক্রিয়া।', '/dealers');
  return <div className="dl">
    <a className="dl-skip" href="#dl-content">মূল বিষয়ে যান</a>
    <DealerSiteHeader/>
    <main id="dl-content">
      <section className="dl-hero" aria-labelledby="dl-hero-title">
        <div className="dl-container dl-hero-grid">
          <div>
            <span className="dl-eyebrow"><BadgeCheck size={16}/> স্থানীয় বিক্রয় সহযোগিতার সুযোগ</span>
            <h1 id="dl-hero-title">আপনার এলাকায় <span>Ozzyl Billing-এর ডিলারশিপ নিন</span></h1>
            <p className="dl-lead">দোকান ও ছোট ব্যবসায় সহজ বিলিং সফটওয়্যার পৌঁছে দিন। আপনি স্থানীয় পরিচিতি ও নতুন দোকান যুক্ত করার কাজে মন দিন—সফটওয়্যার, সার্ভার, আপডেট ও প্রযুক্তিগত পরিচালনা দেখবে Ozzyl।</p>
            <div className="dl-hero-actions"><a className="dl-button dl-button-primary" href="/dealers/apply">ডিলারশিপ সম্পর্কে যোগাযোগ করুন <ArrowRight size={19}/></a><a className="dl-button dl-button-outline" href="/dealers/terms">নিয়ম ও শর্ত দেখুন</a></div>
            <p className="dl-fineprint">আবেদন মানেই অনুমোদন নয়। এলাকার শর্ত ও ব্যক্তিগত প্রস্তাব আলোচনার ভিত্তিতে নির্ধারিত হবে।</p>
          </div>
          <div className="dl-hero-art" aria-label="ডিলারশিপের কাজের ধাপের উদাহরণ">
            <div className="dl-art-top"><span className="dl-art-icon"><Handshake size={26}/></span><div><small>LOCAL PARTNER PROGRAM</small><strong>একসঙ্গে ব্যবসার বিস্তার</strong></div></div>
            <div className="dl-art-track"><span><MapPin size={19}/> আপনার এলাকা</span><span><Users size={19}/> নতুন দোকানের পরিচিতি</span><span><ClipboardCheck size={19}/> অনুমোদন ও চুক্তি</span></div>
            <div className="dl-art-note"><LockKeyhole size={18}/> দোকানের ব্যক্তিগত বিক্রির তথ্য ডিলারকে দেওয়া হয় না</div>
            <span className="dl-art-caption">প্রক্রিয়ার চিত্র · কোনো সক্রিয় ডিলার অ্যাকাউন্ট বা বাস্তব ডেটা নয়</span>
          </div>
        </div>
      </section>
      <section className="dl-section" id="benefits" aria-labelledby="dl-benefits-title">
        <div className="dl-container"><div className="dl-section-head"><span className="dl-kicker">কেন ডিলারশিপ</span><h2 id="dl-benefits-title">সহযোগিতায় যে সুবিধাগুলো থাকবে</h2><p>প্রস্তাবিত কর্মসূচির সুবিধাগুলো চুক্তি, প্রযুক্তিগত প্রস্তুতি ও অনুমোদনের ওপর নির্ভরশীল।</p></div>
          <div className="dl-benefit-grid">{benefits.map(({icon:Icon,title,description})=><article key={title} className="dl-card"><span className="dl-card-icon"><Icon size={23}/></span><h3>{title}</h3><p>{description}</p></article>)}</div>
        </div>
      </section>
      <section className="dl-commission" aria-labelledby="dl-commission-title">
        <div className="dl-container dl-commission-grid"><div><span className="dl-kicker">স্বচ্ছ কমিশন নীতি</span><h2 id="dl-commission-title">যোগ্য যাচাইকৃত সাবস্ক্রিপশন আদায়ের ওপর <span>৫০% কমিশনের সুযোগ</span></h2><p>আপনার মাধ্যমে অনুমোদিত ও চুক্তিতে যুক্ত দোকানের স্বাধীনভাবে যাচাইকৃত যোগ্য <strong>Ozzyl Billing সাবস্ক্রিপশন আদায়ের</strong> ওপর চুক্তি অনুযায়ী ৫০% কমিশনের সুযোগ থাকতে পারে। এটি দোকানের POS বিক্রি বা লাভের অংশ নয়।</p><p>ফ্রি ট্রায়াল, অনাদায়ী সময়, শুধুমাত্র ম্যানুয়াল মেয়াদ বৃদ্ধি, সেটআপ বা ডিলার প্রবেশসংক্রান্ত লেনদেন কমিশনের ভিত্তি নয়। রিফান্ড, কর, কর্তন, চুক্তির মেয়াদ ও পরিশোধের শর্ত লিখিত চুক্তি অনুযায়ী নির্ধারিত হবে।</p><p className="dl-disclaimer"><ShieldCheck size={17}/> কোনো নির্দিষ্ট আয় বা কমিশন পরিশোধের নিশ্চয়তা নেই। স্বতন্ত্র সাবস্ক্রিপশন আদায় যাচাই ও কমিশন পোস্টিং ব্যবস্থা এখনো চালু হয়নি।</p></div><div className="dl-commission-aside"><span className="dl-mini-label">গুরুত্বপূর্ণ</span><h3>আয় কেবল প্রকৃত যোগ্য আদায়ের ভিত্তিতে</h3><ul><li><CheckCircle2 size={18}/> লিখিত চুক্তি ও অনুমোদন</li><li><CheckCircle2 size={18}/> স্বাধীনভাবে যাচাইকৃত সাবস্ক্রিপশন আদায়</li><li><CheckCircle2 size={18}/> চুক্তি অনুযায়ী সমন্বয় ও হিসাব</li></ul><a href="/dealers/terms">সম্পূর্ণ শর্ত জানুন <ArrowRight size={17}/></a></div></div>
      </section>
      <section className="dl-section dl-process-section" id="process" aria-labelledby="dl-process-title"><div className="dl-container"><div className="dl-section-head"><span className="dl-kicker">যেভাবে কাজ হবে</span><h2 id="dl-process-title">আবেদন থেকে অনুমোদন পর্যন্ত</h2></div><ol className="dl-process">{steps.map((step,i)=><li key={step.title}><span className="dl-process-num" aria-hidden="true">{String(i+1).padStart(2,'0')}</span><h3>{step.title}</h3><p>{step.body}</p></li>)}</ol></div></section>
      <section className="dl-section" aria-labelledby="dl-roles-title"><div className="dl-container"><div className="dl-section-head"><span className="dl-kicker">দায়িত্ব ভাগাভাগি</span><h2 id="dl-roles-title">কার কী দায়িত্ব</h2></div><div className="dl-roles"><article><span className="dl-role-icon"><Users size={25}/></span><h3>ডিলারের দায়িত্ব</h3><ul><li>স্থানীয়ভাবে সঠিক তথ্য দিয়ে প্রচার ও সম্ভাব্য দোকানের যোগাযোগ সংগ্রহ</li><li>অনুমতি নিয়ে দোকানের পরিচিতি ও প্রয়োজনীয় সহায়তা</li><li>দোকানের গোপনীয় তথ্য রক্ষা এবং অনুমোদিত সীমা মানা</li><li>গ্রাহককে সরাসরি কোম্পানির অনুমোদিত সেবায় যুক্ত করা</li></ul></article><article><span className="dl-role-icon"><ServerCog size={25}/></span><h3>Ozzyl-এর দায়িত্ব</h3><ul><li>বিলিং সফটওয়্যার ও কেন্দ্রীয় সার্ভারের পরিচালনা</li><li>সফটওয়্যার আপডেট, ব্যাকআপ ও প্রযুক্তিগত সহায়তা</li><li>দোকান ও ডিলার অনুমোদনের নিয়ম পরিচালনা</li><li>যোগ্য আদায় যাচাইয়ের ব্যবস্থা চালু হলে চুক্তিভিত্তিক কমিশন হিসাব</li></ul></article></div></div></section>
      <section className="dl-section dl-eligibility" aria-labelledby="dl-eligibility-title"><div className="dl-container dl-eligibility-grid"><div><span className="dl-kicker">কারা আবেদন করতে পারবেন</span><h2 id="dl-eligibility-title">স্থানীয় ব্যবসা সম্পর্কে ধারণা থাকলে শুরু করুন</h2><p>দোকান, বাজার ও ছোট ব্যবসার সঙ্গে কাজ করার আগ্রহী ব্যক্তি বা প্রতিষ্ঠান আবেদন করতে পারেন। প্রযোজ্য ব্যবসায়িক পরিচয় ও সক্ষমতা যাচাইয়ের প্রয়োজন হতে পারে।</p></div><div className="dl-eligibility-points"><p><CheckCircle2 size={19}/> আপনার পছন্দের এলাকা সম্পর্কে পরিষ্কার ধারণা</p><p><CheckCircle2 size={19}/> দায়িত্বশীল প্রচার ও গ্রাহক যোগাযোগ</p><p><CheckCircle2 size={19}/> তথ্য সুরক্ষা ও চুক্তির নিয়ম মানার সম্মতি</p><p><CheckCircle2 size={19}/> প্রয়োজনে ব্যবসায়িক পরিচয় যাচাইয়ে সহযোগিতা</p></div></div></section>
      <section className="dl-section" id="faq" aria-labelledby="dl-faq-title"><div className="dl-container dl-faq-grid"><div><span className="dl-kicker">প্রশ্নোত্তর</span><h2 id="dl-faq-title">আপনার সাধারণ প্রশ্ন</h2><p>আরও বিস্তারিত ও অনুমোদিত শর্ত জানতে আবেদন করুন।</p></div><div className="dl-faq-list">{faqs.map(item=><details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>)}</div></div></section>
      <section className="dl-final-cta"><div className="dl-container"><div><span className="dl-kicker">আপনার এলাকা জানান</span><h2>আপনার এলাকায় Ozzyl Billing নিয়ে কাজ করতে আগ্রহী?</h2><p>আবেদনের পরে যাচাই ও পারস্পরিক আলোচনার ভিত্তিতে পরবর্তী ধাপ নির্ধারণ করা হবে।</p></div><a className="dl-button dl-button-light" href="/dealers/apply">যোগাযোগের অনুরোধ পাঠান <ArrowRight size={19}/></a></div></section>
    </main>
    <DealerSiteFooter/>
  </div>;
}
