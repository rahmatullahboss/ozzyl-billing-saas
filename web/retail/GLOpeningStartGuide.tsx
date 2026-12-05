import React from 'react';
import type {OpeningSetupGuide} from '../../shared/gl-opening-setup-guide.js';

const steps:Record<OpeningSetupGuide['step'],{title:string;detail:string}>={
 LOADING:{
   title:'সার্ভারের তথ্য পাওয়া প্রয়োজন',
   detail:'খসড়া ও Fiscal Calendar লোড হলে পরবর্তী করণীয় দেখাবে। সংযোগ না থাকলে “সংরক্ষিত খসড়া লোড করুন” ব্যবহার করুন।'
 },
 FISCAL_REQUIRED:{
   title:'আগে Fiscal Calendar নির্ধারণ করুন',
   detail:'পাশের বিদ্যমান Fiscal Calendar settings-এ বছরের শুরুর মাস দিন। আলাদা Activation বা Reviewer লাগবে না।'
 },
 DATE_REQUIRED:{
   title:'Opening Date যাচাই করুন',
   detail:'Fiscal বছরের প্রথম দিন হতে হবে। আজকের পরের তারিখ বা পুরোনো Fiscal settings-এর সঙ্গে অমিল হলে সংশোধন করুন।'
 },
 CHART_REQUIRED:{
   title:'আগে একটি সক্রিয় Chart of Accounts তৈরি করুন',
   detail:'বিদ্যমান Owner Chart of Accounts-এ উপযুক্ত Asset/Liability/Equity Account তৈরি করুন। কোনো Account বা অঙ্ক নিজে থেকে বানানো হবে না।'
 },
 START_LINE:{
   title:'জানা উৎস দিয়ে শুরু করুন',
   detail:'সক্রিয় Account বেছে প্রকৃত অঙ্ক ও দলিলের reference দিন। অজানা অঙ্ককে শূন্য লিখবেন না; কোনো উৎস না থাকলে সেটি আপাতত খালি রাখুন।'
 },
 CHOOSE_ACCOUNT:{
   title:'এই উৎসের জন্য সঠিক Account নির্বাচন করুন',
   detail:'Asset, Liability বা Equity class মেলাতে হবে; পুরোনো/নিষ্ক্রিয় Account ব্যবহার করা যাবে না। প্রয়োজনে Owner Chart of Accounts-এ তৈরি করুন।'
 },
 ENTER_AMOUNT:{
   title:'প্রকৃত Opening Amount লিখুন',
   detail:'অঙ্ক জানা না থাকলে শূন্য অনুমান করবেন না। ওই অসম্পূর্ণ লাইন বাদ দিয়ে অন্য জানা উৎস দিয়ে খসড়া শুরু করতে পারেন।'
 },
 FIX_AMOUNT:{
   title:'অঙ্কের ফরম্যাট সংশোধন করুন',
   detail:'শুধু টাকার পরিমাণ ও সর্বোচ্চ দুই ঘর পয়সা লিখুন; অনুমান/rounding বা ঋণাত্মক ইনপুট ব্যবহার করবেন না।'
 },
 ENTER_REFERENCE:{
   title:'দলিলের reference দিন',
   detail:'ছোট, দোকানভিত্তিক reference লিখুন; গ্রাহকের ব্যক্তিগত তথ্য বা ব্যাংক account number নয়। মূল ফাইল পরে নিরাপদে যুক্ত করা যাবে।'
 },
 FIX_DRAFT:{
   title:'খসড়ার অসঙ্গতি ঠিক করুন',
   detail:'একই উৎসের duplicate reference, অমিল account revision, ভুল side বা সীমার বাইরে টাকার অঙ্ক পরীক্ষা করুন।'
 },
 SAVE_DRAFT:{
   title:'বর্তমান তথ্য খসড়া হিসেবে সংরক্ষণ করুন',
   detail:'সব উৎসের অঙ্ক না জানলেও বৈধ লাইনগুলো আগে সংরক্ষণ করা যায়। এটি কোনো Posting বা Source Approval নয়।'
 },
 SAVED_REVIEW:{
   title:'সংরক্ষিত খসড়ার প্রমাণগুলো পর্যায়ক্রমে পরীক্ষা করুন',
   detail:'নিচের বিদ্যমান Review → Fingerprint → মূল কপি → Owner Confirmation → Evidence Gaps ব্যবহার করুন। প্রতিটি দলিলের সত্যতা স্বাধীনভাবে যাচাই হয়েছে ধরে নেওয়া যাবে না।'
 }
};

/** Existing Owner draft; informational UX only, no new approval or data writer. */
export function GLOpeningStartGuide({guide,onGo}:{
 guide:OpeningSetupGuide;
 onGo:(source:NonNullable<OpeningSetupGuide['source']>,
       field:NonNullable<OpeningSetupGuide['field']>,key:number)=>void;
}){
 const copy=steps[guide.step];
 return <section aria-label="Opening Balance Smart Setup Guide" className="g17-note">
   <strong>Opening Balance — পরবর্তী করণীয়</strong>
   <p><strong>{copy.title}</strong> · {copy.detail}</p>
   <p>আপনার এন্ট্রি: {guide.startedLines}টি শুরু, {guide.validLines}টিতে প্রাথমিক Account/অঙ্ক/reference আছে।
     {guide.draftRevision&&' সংরক্ষিত খসড়া Revision '+guide.draftRevision+'।'}</p>
   {guide.source!==null&&guide.field!==null&&guide.rowKey!==null&&
     <button type="button" className="secondary"
       onClick={()=>onGo(guide.source!,guide.field!,guide.rowKey!)}>
       {guide.source} — সংশ্লিষ্ট ফিল্ডে যান
     </button>}
   {guide.editingSavedRevision&&
     <p>বর্তমান এন্ট্রি সংরক্ষিত Revision থেকে আলাদা। আবার Save করলে নতুন Revision হবে;
       আগের Review, Fingerprint, মূল ফাইলের linkage ও Owner confirmation পুরোনো Revision-এ থাকবে।
       প্রয়োজনমতো নতুন Revision-এ প্রমাণ আবার যুক্ত করতে হবে।</p>}
   <p>Independent source verified: NO · Opening Import: OFF · Journal Posting: OFF</p>
 </section>;
}
