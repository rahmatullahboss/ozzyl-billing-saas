import React,{useEffect,useState} from 'react';
import {businessFocuses,businessSetupSteps,validBusinessFocus,type BusinessFocus,type BusinessSetupTarget} from './business-setup-guidance.js';
import {useLanguage} from '../i18n.js';
import './business-setup-guide.css';

const names:Record<BusinessFocus,[string,string]>={
  GENERAL:['সাধারণ দোকান','Retail'],GROCERY:['মুদি / গ্রোসারি','Grocery'],
  WHOLESALE:['পাইকারি','Wholesale'],PHARMACY:['ফার্মেসি','Pharmacy'],
  ELECTRONICS:['ইলেকট্রনিক্স','Electronics'],ONLINE:['অনলাইন স্টোর','Online store']
};
const key=(shopId:string)=>'ozzyl.billing.business-guide.v1:'+shopId;
function read(shopId:string){
  try{return validBusinessFocus(window.localStorage.getItem(key(shopId)));}
  catch{return 'GENERAL';}
}
export function BusinessSetupGuide({shopId,openTarget}:{
  shopId:string;openTarget:(target:BusinessSetupTarget)=>void
}){
  const {language}=useLanguage(),bn=language==='bn';
  const [selected,setSelected]=useState<BusinessFocus>(()=>read(shopId));
  useEffect(()=>{setSelected(read(shopId));},[shopId]);
  function choose(focus:BusinessFocus){
    setSelected(focus);
    try{window.localStorage.setItem(key(shopId),focus);}catch{/** guide remains usable in private mode */}
  }
  return <section className="panel account-business-guide" aria-label={bn?'ব্যবসার ধরনভিত্তিক সেটআপ গাইড':'Business setup guide'}>
    <h2>{bn?'আমার ব্যবসার জন্য সেটআপ গাইড':'Setup guide for my business'}</h2>
    <p>{bn?'আপনার ব্যবসার ধরন বেছে নিয়ে বিদ্যমান কাজগুলোর প্রস্তুতি যাচাই করুন।':'Choose your business focus to review existing workflows.'}</p>
    <div role="group" aria-label={bn?'ব্যবসার ধরন নির্বাচন':'Choose business focus'} className="business-focus-options">
      {businessFocuses.map(focus=><button key={focus} type="button"
        aria-pressed={selected===focus} className={selected===focus?'business-focus-active':''}
        onClick={()=>choose(focus)}>{names[focus][bn?0:1]}</button>)}
    </div>
    <div className="business-focus-actions">
      {businessSetupSteps(selected).map(step=><div key={step.target} className="business-focus-action">
        <div><strong>{bn?step.titleBn:step.titleEn}</strong><small>{bn?step.detailBn:step.detailEn}</small></div>
        <button type="button" className="secondary" onClick={()=>openTarget(step.target)}>
          {bn?'খুলুন':'Open'}
        </button>
      </div>)}
    </div>
    <p className="business-focus-note">{bn?
      'এটি এই ডিভাইসের ব্যক্তিগত গাইড, কেন্দ্রীয় দোকান-সেটিংস নয়। কোনো Feature, অনুমতি বা Provider স্বয়ংক্রিয়ভাবে চালু হয় না। আসল পরিবর্তন নিচের Feature Settings থেকে মালিকের অনুমোদনে করুন।':
      'This is an on-device guide, not a server-side shop setting. It never enables modules, grants permissions or activates providers. Use the audited module settings below.'}</p>
  </section>;
}
