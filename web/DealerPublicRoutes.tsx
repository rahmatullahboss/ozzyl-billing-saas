import React,{useEffect} from 'react';
import {DealerLandingPage,DealerSiteHeader,DealerSiteFooter,useDealerPageMeta} from './DealerLandingPage.js';
import {DealerApplyPage} from './DealerApplyPage.js';
import {BrandAboutPage} from './BrandAboutPage.js';
import {BrandContactPage} from './BrandContactPage.js';
import {BrandSecurityPage} from './BrandSecurityPage.js';
import {DealerTermsPage} from './DealerTermsPage.js';
import {LegalPrivacyPage} from './LegalPrivacyPage.js';
import {LegalTermsPage} from './LegalTermsPage.js';
import {LegalRefundPage} from './LegalRefundPage.js';
import {useLanguage} from './i18n.js';

// Fail-closed until A03 persistence, verified contact and legal release evidence exist.
export const DEALER_APPLICATION_ENABLED=false;
export const DEALER_LEGAL_PUBLISHED=false;
export const DEALER_CONTACT_VERIFIED=false;

type PausedKind='application'|'legal'|'contact';

function PausedDealerPage({kind,path}:{kind:PausedKind;path:string}){
  const {t}=useLanguage();
  const title=t(kind==='application'?'dealer.pausedApplication':
    kind==='legal'?'dealer.pausedLegal':'dealer.pausedContact');
  useDealerPageMeta(title+' | Ozzyl Billing',title,path);
  useEffect(()=>{
    const prior=document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const node=prior??document.createElement('meta');
    const previous=prior?.content??'';
    if(!prior){node.name='robots';document.head.appendChild(node);}
    node.content='noindex,nofollow';
    return ()=>{if(!prior)node.remove();else node.content=previous;};
  },[]);
  return <div className="dl">
    <a className="dl-skip" href="#dl-paused-main">{t('dealer.skip')}</a>
    <DealerSiteHeader/>
    <main className="dl-section" id="dl-paused-main">
      <div className="dl-container">
        <p className="dl-kicker">Ozzyl Billing · {t('dealer.program')}</p>
        <h1>{title}</h1>
        <p>{t(kind==='application'?'dealer.pausedApplicationDesc':kind==='legal'?'dealer.pausedLegalDesc':'dealer.pausedContactDesc')}</p>
        <p>{t('dealer.pausedNoAction')}</p>
        <a className="dl-button dl-button-outline" href="/dealers">{t('dealer.pausedLearn')}</a>
      </div>
    </main>
    <DealerSiteFooter/>
  </div>;
}

export function resolveDealerPublicPage(pathname:string):React.ReactElement|null{
  const path=pathname.replace(/\/+$/,'')||'/';
  switch(path){
    case '/dealers': return <DealerLandingPage/>;
    case '/dealers/apply':
      return DEALER_APPLICATION_ENABLED&&DEALER_LEGAL_PUBLISHED&&DEALER_CONTACT_VERIFIED
        ?<DealerApplyPage/>:<PausedDealerPage kind="application" path={path}/>;
    case '/about': return <BrandAboutPage/>;
    case '/security': return <BrandSecurityPage/>;
    case '/contact':
      return DEALER_CONTACT_VERIFIED?<BrandContactPage/>:<PausedDealerPage kind="contact" path={path}/>;
    case '/dealers/terms':
      return DEALER_LEGAL_PUBLISHED?<DealerTermsPage/>:<PausedDealerPage kind="legal" path={path}/>;
    case '/privacy':
      return DEALER_LEGAL_PUBLISHED?<LegalPrivacyPage/>:<PausedDealerPage kind="legal" path={path}/>;
    case '/terms':
      return DEALER_LEGAL_PUBLISHED?<LegalTermsPage/>:<PausedDealerPage kind="legal" path={path}/>;
    case '/refund-policy':
      return DEALER_LEGAL_PUBLISHED?<LegalRefundPage/>:<PausedDealerPage kind="legal" path={path}/>;
    default:return null;
  }
}
