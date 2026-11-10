import {useEffect, type ReactNode} from 'react';
import './brand-policy.css';

export const BRAND_POLICY_DRAFT_VERSION = '2026-11-08-review-2';

type LayoutProps = {
  eyebrow: string;
  title: string;
  summary: string;
  children: ReactNode;
  draft?: boolean;
};

export function BrandPolicyLayout({eyebrow,title,summary,children,draft=false}:LayoutProps) {
  // Defense in depth: A00 must also keep draft routes disabled until owner/legal release.
  useEffect(()=>{
    if(!draft)return;
    const prior=document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const node=prior??document.createElement('meta');
    const old=prior?.content??'';
    if(!prior){node.name='robots';document.head.appendChild(node);}
    node.content='noindex,nofollow,noarchive';
    return ()=>{if(!prior)node.remove();else node.content=old;};
  },[draft]);
  return <div className="obp" data-release-state={draft?'DRAFT_NEEDS_OWNER_APPROVAL':'INFORMATIONAL'}>
    <a className="obp-skip" href="#obp-content">মূল বিষয়বস্তুতে যান</a>
    <header className="obp-header">
      <div className="obp-container obp-header-inner">
        <a className="obp-logo" href="/" aria-label="Ozzyl Billing হোম">
          <span className="obp-mark" aria-hidden="true">O</span>
          <span className="obp-wordmark"><strong>OZZYL</strong><small>BILLING</small></span>
        </a>
        <nav className="obp-nav" aria-label="সাইটের তথ্য ও নীতিমালা">
          <a href="/about">আমাদের সম্পর্কে</a>
          <a href="/security">নিরাপত্তা</a>
          <a href="/contact">যোগাযোগ</a>
          <a href="/dealers">ডিলারশিপ</a>
        </nav>
        <a className="obp-login" href="/login">লগইন <span aria-hidden="true">↗</span></a>
      </div>
    </header>
    <main id="obp-content" tabIndex={-1}>
      <section className="obp-hero">
        <div className="obp-container">
          <p className="obp-eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p className="obp-summary">{summary}</p>
          {draft && <div className="obp-draft" role="note">
            <strong>খসড়া · NEEDS OWNER APPROVAL · প্রকাশ অনুমোদিত নয়</strong>
            <p>এই লেখা পর্যালোচনার জন্য প্রস্তুত। এটি অনুমোদিত বা কার্যকর আইনি নীতি/চুক্তি কিংবা যাচাইকৃত যোগাযোগের তথ্য নয়। প্রকাশের আগে প্রয়োজনীয় মালিক, তথ্য-সুরক্ষা ও আইন বিশেষজ্ঞের পর্যালোচনা এবং route activation approval আবশ্যক।</p>
            <small>খসড়া সংস্করণ: {BRAND_POLICY_DRAFT_VERSION} · খসড়ার তারিখ: <time dateTime="2026-11-08">৮ নভেম্বর ২০২৬</time></small>
          </div>}
        </div>
      </section>
      <div className="obp-container obp-body">{children}</div>
    </main>
    <footer className="obp-footer">
      <div className="obp-container obp-footer-inner">
        <div>
          <a className="obp-footer-brand" href="/">Ozzyl Billing</a>
          <p>দৈনন্দিন দোকানের বিল ও বিক্রির হিসাব সহজ করার সফটওয়্যার। সাধারণ POS রসিদ NBR-অনুমোদিত VAT/EFD চালানের বিকল্প নয়।</p>
        </div>
        <nav className="obp-footer-links" aria-label="অতিরিক্ত তথ্য">
          <a href="/about">পরিচিতি</a>
          <a href="/contact">যোগাযোগ</a>
          <a href="/security">নিরাপত্তা</a>
          <a href="/privacy">গোপনীয়তা</a>
          <a href="/terms">ব্যবহারের শর্ত</a>
          <a href="/refund-policy">রিফান্ড নীতি</a>
          <a href="/dealers/terms">ডিলারশিপ শর্ত</a>
        </nav>
      </div>
      <div className="obp-container obp-footer-end">© {new Date().getFullYear()} Ozzyl Billing · বাংলাদেশে ব্যবসার জন্য তৈরি</div>
    </footer>
  </div>;
}

type SectionProps = {id:string; title:string; children:ReactNode};
export function BrandPageSection({id,title,children}:SectionProps) {
  return <section className="obp-section" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    <div className="obp-copy">{children}</div>
  </section>;
}

export function BrandPageGrid({children}:{children:ReactNode}) {
  return <div className="obp-grid">{children}</div>;
}

export function BrandPageCard({title,children}:{title:string;children:ReactNode}) {
  return <article className="obp-card"><h3>{title}</h3><div>{children}</div></article>;
}
