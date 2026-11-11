import {useEffect, useState} from 'react';
import {
  ArrowRight, ArrowUpRight, BadgeCheck, BarChart3, CheckCircle2,
  ClipboardCheck, Cloud, Handshake, Headphones, LockKeyhole, MapPin,
  Menu, RefreshCw, ServerCog, ShieldCheck, Users, X
} from 'lucide-react';
import './dealer-landing.css';
import {useLanguage} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';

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
  const {t}=useLanguage();
  const [open, setOpen] = useState(false);
  return <header className="dl-header">
    <div className="dl-container dl-header-inner">
      <a href="/" className="dl-brand" aria-label={t('dealer.home')}><img className="dl-brand-image" src="/branding/ozzyl-wordmark.svg" width="158" height="40" alt="Ozzyl Billing" /></a>
      <nav className="dl-nav" aria-label={t('dealer.navigation')}>
        <a href="/dealers">{t('dealer.title')}</a>
        <a href="/dealers#benefits">{t('dealer.benefits')}</a>
        <a href="/dealers#process">{t('dealer.process')}</a>
        <a href="/dealers#faq">{t('dealer.faq')}</a>
      </nav>
      <div className="dl-header-actions"><LanguageSwitcher compact/>
        <a className="dl-signin" href="/login">{t('dealer.signIn')}</a>
        <a className="dl-button dl-button-primary dl-header-cta" href="/dealers/apply">{t('dealer.apply')} <ArrowUpRight size={16}/></a>
        <button type="button" className="dl-menu-button" aria-label={t(open?'common.closeMenu':'common.openMenu')} aria-expanded={open} aria-controls="dl-mobile-menu" onClick={() => setOpen(!open)}>{open ? <X size={21}/> : <Menu size={21}/>}</button>
      </div>
    </div>
    <nav id="dl-mobile-menu" className="dl-mobile-nav" aria-label={t('dealer.mobileNav')} hidden={!open}>
      <a href="/" onClick={() => setOpen(false)}>{t('dealer.home')}</a>
      <a href="/dealers" onClick={() => setOpen(false)}>{t('dealer.title')}</a>
      <a href="/dealers#benefits" onClick={() => setOpen(false)}>{t('dealer.benefits')}</a>
      <a href="/dealers#process" onClick={() => setOpen(false)}>{t('dealer.how')}</a>
      <a href="/dealers#faq" onClick={() => setOpen(false)}>{t('dealer.faqFull')}</a>
      <a href="/dealers/terms" onClick={() => setOpen(false)}>{t('dealer.terms')}</a>
      <a href="/dealers/apply" onClick={() => setOpen(false)}>{t('dealer.contactApply')}</a>
      <a href="/login" onClick={() => setOpen(false)}>{t('dealer.signIn')}</a>
    <div className="dl-mobile-language"><LanguageSwitcher compact/></div>
    </nav>
  </header>;
}

export function DealerSiteFooter() {
  const {t}=useLanguage();
  return <footer className="dl-footer">
    <div className="dl-container dl-footer-grid">
      <div><a className="dl-brand" href="/" aria-label={t('dealer.home')}><img className="dl-brand-image" src="/branding/ozzyl-wordmark.svg" width="158" height="40" alt="Ozzyl Billing" /></a><p>{t('dealer.footerDesc')}</p></div>
      <nav aria-label={t('dealer.footerLinks')}>
        <a href="/dealers">{t('dealer.title')}</a><a href="/dealers/apply">{t('dealer.applyShort')}</a><a href="/dealers/terms">{t('dealer.dealerTerms')}</a><a href="/privacy">{t('dealer.privacy')}</a>
      </nav>
      <nav aria-label={t('dealer.companyLinks')}>
        <a href="/about">{t('dealer.about')}</a><a href="/contact">{t('dealer.contact')}</a><a href="/security">{t('dealer.security')}</a><a href="/terms">{t('dealer.termsOfUse')}</a><a href="/refund-policy">{t('dealer.refund')}</a>
      </nav>
    </div>
    <div className="dl-container dl-footer-bottom"><span>© {new Date().getFullYear()} Ozzyl Billing</span><span>{t('dealer.footerDisclaimer')}</span></div>
  </footer>;
}

const benefits = [
  {icon:MapPin,titleKey:'dealer.benefit1Title',descriptionKey:'dealer.benefit1Desc'},
  {icon:Handshake,titleKey:'dealer.benefit2Title',descriptionKey:'dealer.benefit2Desc'},
  {icon:RefreshCw,titleKey:'dealer.benefit3Title',descriptionKey:'dealer.benefit3Desc'},
  {icon:Cloud,titleKey:'dealer.benefit4Title',descriptionKey:'dealer.benefit4Desc'},
  {icon:ShieldCheck,titleKey:'dealer.benefit5Title',descriptionKey:'dealer.benefit5Desc'},
  {icon:Headphones,titleKey:'dealer.benefit6Title',descriptionKey:'dealer.benefit6Desc'},
  {icon:Users,titleKey:'dealer.benefit7Title',descriptionKey:'dealer.benefit7Desc'},
  {icon:BarChart3,titleKey:'dealer.benefit8Title',descriptionKey:'dealer.benefit8Desc'},
] as const;
const steps = [
  {titleKey:'dealer.step1Title',descriptionKey:'dealer.step1Desc'},
  {titleKey:'dealer.step2Title',descriptionKey:'dealer.step2Desc'},
  {titleKey:'dealer.step3Title',descriptionKey:'dealer.step3Desc'},
  {titleKey:'dealer.step4Title',descriptionKey:'dealer.step4Desc'},
  {titleKey:'dealer.step5Title',descriptionKey:'dealer.step5Desc'},
] as const;
const faqs = [
  {questionKey:'dealer.faq1Q',answerKey:'dealer.faq1A'},
  {questionKey:'dealer.faq2Q',answerKey:'dealer.faq2A'},
  {questionKey:'dealer.faq3Q',answerKey:'dealer.faq3A'},
  {questionKey:'dealer.faq4Q',answerKey:'dealer.faq4A'},
  {questionKey:'dealer.faq5Q',answerKey:'dealer.faq5A'},
  {questionKey:'dealer.faq6Q',answerKey:'dealer.faq6A'},
  {questionKey:'dealer.faq7Q',answerKey:'dealer.faq7A'},
] as const;

export function DealerLandingPage() {
  const {t}=useLanguage();
  useDealerPageMeta(t('dealer.metaTitle'),t('dealer.metaDescription'),'/dealers');
  return <div className="dl">
    <a className="dl-skip" href="#dl-content">{t('dealer.skip')}</a>
    <DealerSiteHeader/>
    <main id="dl-content">
      <section className="dl-hero" aria-labelledby="dl-hero-title">
        <div className="dl-container dl-hero-grid">
          <div>
            <span className="dl-eyebrow"><BadgeCheck size={16}/> {t('dealer.heroEyebrow')}</span>
            <h1 id="dl-hero-title">{t('dealer.heroFirst')} <span>{t('dealer.heroSecond')}</span></h1>
            <p className="dl-lead">{t('dealer.heroDesc')}</p>
            <div className="dl-hero-actions"><a className="dl-button dl-button-primary" href="/dealers/apply">{t('dealer.contactCta')} <ArrowRight size={19}/></a><a className="dl-button dl-button-outline" href="/dealers/terms">{t('dealer.viewTerms')}</a></div>
            <p className="dl-fineprint">{t('dealer.heroWarning')}</p>
          </div>
          <div className="dl-hero-art" aria-label={t('dealer.heroArtLabel')}>
            <div className="dl-art-top"><span className="dl-art-icon"><Handshake size={26}/></span><div><small>LOCAL PARTNER PROGRAM</small><strong>{t('dealer.partnership')}</strong></div></div>
            <div className="dl-art-track"><span><MapPin size={19}/> {t('dealer.yourArea')}</span><span><Users size={19}/> {t('dealer.shopIntro')}</span><span><ClipboardCheck size={19}/> {t('dealer.approvalContract')}</span></div>
            <div className="dl-art-note"><LockKeyhole size={18}/> {t('dealer.noPosAccess')}</div>
            <span className="dl-art-caption">{t('dealer.heroArtCaption')}</span>
          </div>
        </div>
      </section>
      <section className="dl-section" id="benefits" aria-labelledby="dl-benefits-title">
        <div className="dl-container"><div className="dl-section-head"><span className="dl-kicker">{t('dealer.why')}</span><h2 id="dl-benefits-title">{t('dealer.benefitsTitle')}</h2><p>{t('dealer.benefitsNotice')}</p></div>
          <div className="dl-benefit-grid">{benefits.map(({icon:Icon,titleKey,descriptionKey})=><article key={titleKey} className="dl-card"><span className="dl-card-icon"><Icon size={23}/></span><h3>{t(titleKey)}</h3><p>{t(descriptionKey)}</p></article>)}</div>
        </div>
      </section>
      <section className="dl-commission" aria-labelledby="dl-commission-title">
        <div className="dl-container dl-commission-grid"><div><span className="dl-kicker">{t('dealer.commissionEyebrow')}</span><h2 id="dl-commission-title">{t('dealer.commissionTitle')} <span>{t('dealer.commissionPercent')}</span></h2><p>{t('dealer.commissionDesc')}</p><p>{t('dealer.commissionExcluded')}</p><p className="dl-disclaimer"><ShieldCheck size={17}/> {t('dealer.commissionNoGuarantee')}</p></div><div className="dl-commission-aside"><span className="dl-mini-label">{t('dealer.important')}</span><h3>{t('dealer.eligibleReceiptsOnly')}</h3><ul><li><CheckCircle2 size={18}/> {t('dealer.writtenContract')}</li><li><CheckCircle2 size={18}/> {t('dealer.verifiedReceipts')}</li><li><CheckCircle2 size={18}/> {t('dealer.adjustments')}</li></ul><a href="/dealers/terms">{t('dealer.fullTerms')} <ArrowRight size={17}/></a></div></div>
      </section>
      <section className="dl-section dl-process-section" id="process" aria-labelledby="dl-process-title"><div className="dl-container"><div className="dl-section-head"><span className="dl-kicker">{t('dealer.stepsEyebrow')}</span><h2 id="dl-process-title">{t('dealer.stepsTitle')}</h2></div><ol className="dl-process">{steps.map((step,i)=><li key={step.titleKey}><span className="dl-process-num" aria-hidden="true">{String(i+1).padStart(2,'0')}</span><h3>{t(step.titleKey)}</h3><p>{t(step.descriptionKey)}</p></li>)}</ol></div></section>
      <section className="dl-section" aria-labelledby="dl-roles-title"><div className="dl-container"><div className="dl-section-head"><span className="dl-kicker">{t('dealer.rolesEyebrow')}</span><h2 id="dl-roles-title">{t('dealer.rolesTitle')}</h2></div><div className="dl-roles"><article><span className="dl-role-icon"><Users size={25}/></span><h3>{t('dealer.dealerResponsibilities')}</h3><ul><li>{t('dealer.role1')}</li><li>{t('dealer.role2')}</li><li>{t('dealer.role3')}</li><li>{t('dealer.role4')}</li></ul></article><article><span className="dl-role-icon"><ServerCog size={25}/></span><h3>{t('dealer.ozzylResponsibilities')}</h3><ul><li>{t('dealer.companyRole1')}</li><li>{t('dealer.companyRole2')}</li><li>{t('dealer.companyRole3')}</li><li>{t('dealer.companyRole4')}</li></ul></article></div></div></section>
      <section className="dl-section dl-eligibility" aria-labelledby="dl-eligibility-title"><div className="dl-container dl-eligibility-grid"><div><span className="dl-kicker">{t('dealer.eligibilityEyebrow')}</span><h2 id="dl-eligibility-title">{t('dealer.eligibilityTitle')}</h2><p>{t('dealer.eligibilityDesc')}</p></div><div className="dl-eligibility-points"><p><CheckCircle2 size={19}/> {t('dealer.areaKnowledge')}</p><p><CheckCircle2 size={19}/> {t('dealer.responsibleOutreach')}</p><p><CheckCircle2 size={19}/> {t('dealer.privacyAgreement')}</p><p><CheckCircle2 size={19}/> {t('dealer.identityCooperation')}</p></div></div></section>
      <section className="dl-section" id="faq" aria-labelledby="dl-faq-title"><div className="dl-container dl-faq-grid"><div><span className="dl-kicker">{t('dealer.faq')}</span><h2 id="dl-faq-title">{t('dealer.faqTitle')}</h2><p>{t('dealer.faqDesc')}</p></div><div className="dl-faq-list">{faqs.map(item=><details key={item.questionKey}><summary>{t(item.questionKey)}</summary><p>{t(item.answerKey)}</p></details>)}</div></div></section>
      <section className="dl-final-cta"><div className="dl-container"><div><span className="dl-kicker">{t('dealer.finalEyebrow')}</span><h2>{t('dealer.finalTitle')}</h2><p>{t('dealer.finalDesc')}</p></div><a className="dl-button dl-button-light" href="/dealers/apply">{t('dealer.sendInquiry')} <ArrowRight size={19}/></a></div></section>
    </main>
    <DealerSiteFooter/>
  </div>;
}
