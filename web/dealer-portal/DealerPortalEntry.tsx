import React,{useEffect,useState} from 'react';
import {DealerDashboard} from './DealerDashboard.js';
import {DealerPortalError,loadDealerMe,type DealerMe} from './dealer-portal-api.js';

/**
 * Routes the existing verified Ozzyl login into the Dealer Portal.
 * This does not authorize anyone from a client flag or the merchant role.
 * Only a validated /api/dealer/me response (including a transaction-held
 * active dealer membership and live session) permits the dashboard to mount.
 * Existing production Fastify flags are literal OFF, so it stays unavailable
 * until release-certified. A changed login/scope immediately remounts here.
 */
export function DealerPortalEntry({
  sessionUserId,sessionScope
}:{sessionUserId:string|null;sessionScope:string}){
  const [verified,setVerified]=useState<{identity:DealerMe;scope:string}|null>(null);
  const [state,setState]=useState<'loading'|'denied'|'unavailable'|'multiple'|'ready'>('loading');
  useEffect(()=>{
    setVerified(null);
    if(!sessionUserId){setState('denied');return;}
    let active=true;
    setState('loading');
    void loadDealerMe().then(me=>{
      if(!active)return;
      if(me.user.id!==sessionUserId){
        setVerified(null);setState('denied');return;
      }
      setVerified({identity:me,scope:sessionScope});setState('ready');
    }).catch(error=>{
      if(!active)return;
      setVerified(null);
      setState(error instanceof DealerPortalError&&error.status===409?'multiple':
        error instanceof DealerPortalError&&error.status===503?'unavailable':'denied');
    });
    return ()=>{active=false;};
  },[sessionUserId,sessionScope]);

  const allowed=state==='ready'&&verified!==null&&
    verified.scope===sessionScope&&verified.identity.user.id===sessionUserId&&
    sessionScope.trim().length>=12;
  if(allowed)return <DealerDashboard
    authorized={allowed} enabled={allowed} sessionScope={sessionScope}/>;
  if(state==='loading'&&sessionUserId)return <main className="odp-root" role="status">
    <h1>ডিলার পরিচয় যাচাই হচ্ছে…</h1>
    <p>অনুমোদিত ডিলার membership এবং বর্তমান সেশন সার্ভারে যাচাই করা হচ্ছে।</p>
  </main>;
  return <main className="odp-root" role="status">
    <h1>ডিলার প্রবেশাধিকার</h1>
    <p>{!sessionUserId?'ডিলার পরিচয় যাচাইয়ের জন্য আগে Ozzyl অ্যাকাউন্টে লগইন করুন।':
      state==='multiple'?'একাধিক ডিলার অ্যাকাউন্ট থাকায় নির্দিষ্ট অনুমোদিত ডিলার নির্বাচন প্রয়োজন।':
      state==='unavailable'?'ডিলার পোর্টাল এখনও প্রশাসনিকভাবে চালু করা হয়নি।':
      'এই লগইনে সক্রিয় ও যাচাইকৃত ডিলার অনুমতি পাওয়া যায়নি।'}</p>
    <p>ডিলার হিসেবে অনুমোদিত না হলে দোকানের OWNER/CASHIER পরিচয় দিয়ে এই তথ্য দেখা যাবে না।</p>
    <a href="/login">অ্যাকাউন্টে লগইন করুন</a>
  </main>;
}
