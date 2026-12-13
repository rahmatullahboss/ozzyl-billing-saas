import React from 'react';
import type {BusinessFocus} from '../../shared/business-focus-contract.js';
import type {AppView} from './app-location.js';
import {workspaceProfile} from './business-workspace.js';
import {useLanguage} from '../i18n.js';
import './business-workspace.css';

/** Lightweight presentation hint; shared checkout/payment logic never changes. */
export function BusinessCheckoutStrip({focus,owner,onOpen}:{
 focus:BusinessFocus;owner:boolean;onOpen:(view:AppView,tab?:'medicines'|'products')=>void;
}){
 const {language}=useLanguage(),bn=language==='bn';
 if(focus==='GENERAL')return owner?<div className="business-checkout-strip" role="note"><span>{bn?'আপনার দোকানের ধরন General। ব্যবসাভিত্তিক ইন্টারফেস পেতে Settings থেকে ধরন নির্বাচন করুন।':'Your shop uses General layout. Choose a business type in Settings to personalize the workspace.'}</span><button type="button" className="secondary" onClick={()=>onOpen('settings')}>{bn?'দোকানের ধরন':'Business type'}</button></div>:null;
 const profile=workspaceProfile(focus);
 const special=focus==='PHARMACY'?{view:'catalog' as const,tab:'medicines' as const,bn:'Medicine Master',en:'Medicine Master'}:
  focus==='RESTAURANT'?{view:'restaurant' as const,bn:'টেবিল ও KOT',en:'Tables & KOT'}:
  focus==='ELECTRONICS'?{view:'warranty' as const,bn:'ওয়ারেন্টি',en:'Warranty'}:null;
 return <div className="business-checkout-strip" role="note">
  <div><strong>{bn?profile.nameBn:profile.nameEn}</strong>
   <span>{bn?profile.summaryBn:profile.summaryEn}</span>
  </div>
  {owner&&special&&<button type="button" className="secondary" onClick={()=>onOpen(special.view,'tab' in special?special.tab:undefined)}>{bn?special.bn:special.en}</button>}
  {focus==='PHARMACY'&&<small>{bn?'Medicine reference দিয়ে ওষুধ বিক্রয়ের অনুমতি মেলে না।':'Medicine reference does not authorize dispensing.'}</small>}
  {focus==='RESTAURANT'&&<small>{bn?'টিকিট/KOT বিল পোস্টিং থেকে পৃথক।':'Tickets/KOT do not post bills.'}</small>}
 </div>;
}
