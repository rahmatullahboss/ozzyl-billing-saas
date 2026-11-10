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

// Fail-closed until A03 persistence, verified contact and legal release evidence exist.
export const DEALER_APPLICATION_ENABLED=false;
export const DEALER_LEGAL_PUBLISHED=false;
export const DEALER_CONTACT_VERIFIED=false;

type PausedKind='application'|'legal'|'contact';

function PausedDealerPage({kind,path}:{kind:PausedKind;path:string}){
  const title=kind==='application'?'অনলাইন আবেদন এখনো চালু হয়নি':
    kind==='legal'?'অনুমোদিত নীতিমালা এখনো প্রকাশিত হয়নি':'যোগাযোগের তথ্য যাচাই চলছে';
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
    <a className="dl-skip" href="#dl-paused-main">মূল বিষয়ে যান</a>
    <DealerSiteHeader/>
    <main className="dl-section" id="dl-paused-main">
      <div className="dl-container">
        <p className="dl-kicker">Ozzyl Billing · ডিলার প্রোগ্রাম</p>
        <h1>{title}</h1>
        <p>{kind==='application'
          ?'গোপনীয়তা নীতির অনুমোদন এবং সার্ভারে আবেদন নিরাপদে সংরক্ষণের ব্যবস্থা যাচাই না হওয়া পর্যন্ত কোনো আবেদন সংগ্রহ করা হচ্ছে না।'
          :kind==='legal'
          ?'এটি এখনো আইনি পর্যালোচনাধীন। অসম্পূর্ণ খসড়াকে কার্যকর শর্ত বা গোপনীয়তা নীতি হিসেবে প্রকাশ করা হচ্ছে না।'
          :'ভুল যোগাযোগের ঠিকানা বা নম্বর দেওয়ার পরিবর্তে যাচাই শেষ না হওয়া পর্যন্ত এই তথ্য প্রকাশ করা হচ্ছে না।'}</p>
        <p>কোনো ডিলার অ্যাকাউন্ট, কমিশন বা পেমেন্ট এই পৃষ্ঠার মাধ্যমে চালু করা হয়নি।</p>
        <a className="dl-button dl-button-outline" href="/dealers">ডিলারশিপ সম্পর্কে জানুন</a>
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
