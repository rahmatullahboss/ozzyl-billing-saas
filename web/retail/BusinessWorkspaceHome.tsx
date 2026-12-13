import React from 'react';
import type {BusinessFocus} from '../../shared/business-focus-contract.js';
import type {AppView} from './app-location.js';
import {workspaceProfile} from './business-workspace.js';
import {useLanguage} from '../i18n.js';
import './business-workspace.css';

export function BusinessWorkspaceHome({focus,onOpen,owner,ready}:{
 focus:BusinessFocus;onOpen:(view:AppView,tab?:'medicines'|'products'|'insights')=>void;owner:boolean;ready:boolean;
}){
 const {language}=useLanguage(),bn=language==='bn';
 const profile=workspaceProfile(focus);
 return <section className="panel business-workspace-home" aria-label={bn?'ব্যবসাভিত্তিক কাজ':'Business-specific workspace'}>
  <div className="business-workspace-heading">
   <div><small>{bn?'আমার ব্যবসার ওয়ার্কস্পেস':'MY BUSINESS WORKSPACE'}</small>
    <h2>{bn?profile.nameBn:profile.nameEn}</h2>
    <p>{bn?profile.summaryBn:profile.summaryEn}</p>
   </div>
   <span className="business-workspace-state">{ready?(bn?'সংরক্ষিত দোকানের ধরন':'Shop preference loaded'):(bn?'দোকানের ধরন যাচাই হচ্ছে':'Loading shop preference')}</span>
  </div>
  <div className="business-workspace-actions">
   {profile.actions.filter(a=>owner||!a.ownerOnly).map(a=><button key={a.view+'|'+(a.tab??'')} type="button"
     onClick={()=>onOpen(a.view,a.tab)}>
    <strong>{bn?a.bn:a.en}</strong><small>{bn?a.noteBn:a.noteEn}</small>
   </button>)}
  </div>
  <p className="business-workspace-disclaimer">{bn
    ?'এগুলো বিদ্যমান মডিউলের শর্টকাট। ব্যবসার ধরন নিজে থেকে কোনো নতুন অনুমতি, পেমেন্ট, Pharmacy dispensing বা Restaurant order posting চালু করে না।'
    :'These are shortcuts to existing modules. Business type does not grant permissions, payment, pharmacy dispensing or restaurant order posting.'}</p>
 </section>;
}
