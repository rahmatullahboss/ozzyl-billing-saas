import {useEffect, type ReactNode} from 'react';
import './brand-policy.css';
import {useLanguage} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';

export const BRAND_POLICY_DRAFT_VERSION = '2026-11-08-review-2';

type LayoutProps = {
  eyebrow: string;
  title: string;
  summary: string;
  children: ReactNode;
  draft?: boolean;
};

export function BrandPolicyLayout({eyebrow,title,summary,children,draft=false}:LayoutProps) {
  const {t,language}=useLanguage();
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
    <a className="obp-skip" href="#obp-content">{t('policy.skip')}</a>
    <header className="obp-header">
      <div className="obp-container obp-header-inner">
        <a className="obp-logo" href="/" aria-label={t('dealer.home')}>
          <img className="obp-brand-image" src="/branding/ozzyl-wordmark.svg" width="158" height="40" alt="Ozzyl Billing" />
        </a>
        <nav className="obp-nav" aria-label={t('policy.siteNav')}>
          <a href="/about">{t('policy.about')}</a>
          <a href="/security">{t('policy.security')}</a>
          <a href="/contact">{t('policy.contact')}</a>
          <a href="/dealers">{t('policy.dealers')}</a>
        </nav>
        <div className="obp-header-actions"><LanguageSwitcher compact/><a className="obp-login" href="/login">{t('policy.login')} <span aria-hidden="true">↗</span></a></div>
      </div>
    </header>
    <main id="obp-content" tabIndex={-1}>
      <section className="obp-hero">
        <div className="obp-container">
          <p className="obp-eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p className="obp-summary">{summary}</p>
          {draft && <div className="obp-draft" role="note">
            <strong>{t('policy.draft')}</strong>
            <p>{t('policy.draftDesc')}</p>{language==='en'&&<p>{t('policy.untranslatedLegal')}</p>}
            <small>{t('policy.draftVersion')}: {BRAND_POLICY_DRAFT_VERSION} · {t('policy.draftDate')}: <time dateTime="2026-11-08">{language==='bn'?'৮ নভেম্বর ২০২৬':'November 8, 2026'}</time></small>
          </div>}
        </div>
      </section>
      <div className="obp-container obp-body">{children}</div>
    </main>
    <footer className="obp-footer">
      <div className="obp-container obp-footer-inner">
        <div>
          <a className="obp-footer-brand" href="/">Ozzyl Billing</a>
          <p>{t('policy.footerDesc')}</p>
        </div>
        <nav className="obp-footer-links" aria-label={t('policy.extraInfo')}>
          <a href="/about">{t('policy.aboutShort')}</a>
          <a href="/contact">{t('policy.contact')}</a>
          <a href="/security">{t('policy.security')}</a>
          <a href="/privacy">{t('policy.privacy')}</a>
          <a href="/terms">{t('policy.terms')}</a>
          <a href="/refund-policy">{t('policy.refund')}</a>
          <a href="/dealers/terms">{t('policy.dealerTerms')}</a>
        </nav>
      </div>
      <div className="obp-container obp-footer-end">© {new Date().getFullYear()} Ozzyl Billing · {t('policy.builtBangladesh')}</div>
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
