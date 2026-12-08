import React,{useEffect,useState} from 'react';
import {DealerDashboard} from './DealerDashboard.js';
import {
  DealerPortalError,loadDealerMe,loadDealerMembershipChoices,
  type DealerMe,type DealerMembershipChoice
} from './dealer-portal-api.js';

/** No client-provided identity or merchant role may authorize Dealer records.
 * Member choices are independently returned from a cookie-locked SQL function.
 * Each selected dealer is reauthorized in the member-scoped transaction.
 */
export function DealerPortalEntry({
  sessionUserId,sessionScope
}:{sessionUserId:string|null;sessionScope:string}){
  const [choices,setChoices]=useState<DealerMembershipChoice[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [verified,setVerified]=useState<{identity:DealerMe;scope:string}|null>(null);
  const [state,setState]=useState<'loading'|'denied'|'unavailable'|'multiple'|'ready'>('loading');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    setChoices([]);setSelected(null);setVerified(null);
    if(!sessionUserId){setState('denied');return;}
    setState('loading');
    void loadDealerMembershipChoices().then(options=>{
      if(!active)return;
      setChoices(options);
      if(options.length===0)setState('denied');
      else if(options.length===1)setSelected(options[0].dealerId);
      else setState('multiple');
    }).catch(error=>{
      if(!active)return;
      setState(error instanceof DealerPortalError&&error.status===503?'unavailable':'denied');
    });
    return ()=>{active=false;};
  },[sessionUserId,sessionScope,retry]);
  useEffect(()=>{
    let active=true;
    setVerified(null);
    if(!selected||!sessionUserId)return;
    if(!choices.some(x=>x.dealerId===selected)){setState('denied');return;}
    setState('loading');
    void loadDealerMe(selected).then(me=>{
      if(!active)return;
      if(me.user.id!==sessionUserId||me.dealerId!==selected){
        setVerified(null);setState('denied');return;
      }
      setVerified({identity:me,scope:sessionScope});setState('ready');
    }).catch(error=>{
      if(!active)return;
      setVerified(null);
      setState(error instanceof DealerPortalError&&error.status===503?'unavailable':'denied');
    });
    return ()=>{active=false;};
  },[selected,choices,sessionUserId,sessionScope]);
  const allowed=state==='ready'&&verified!==null&&selected!==null&&
    verified.scope===sessionScope&&verified.identity.user.id===sessionUserId&&
    verified.identity.dealerId===selected&&sessionScope.trim().length>=12;
  if(allowed)return <DealerDashboard key={sessionScope+':'+selected}
    authorized={allowed} enabled={allowed} sessionScope={sessionScope} selectedDealerId={selected}/>;
  if(state==='multiple'&&choices.length>1)return <main className="odp-root">
    <h1>আমার অনুমোদিত ডিলার অ্যাকাউন্ট</h1>
    <p>সার্ভারে যাচাইকৃত সদস্যপদ থেকে একটি নির্বাচন করুন। নির্বাচন নিজে কোনো অনুমতি দেয় না।</p>
    <div className="odp-grid">{choices.map(option=><button type="button"
      key={option.dealerId} onClick={()=>setSelected(option.dealerId)}>
      {option.name}</button>)}</div>
  </main>;
  if(state==='loading'&&sessionUserId)return <main className="odp-root" role="status">
    <h1>ডিলার পরিচয় যাচাই হচ্ছে…</h1>
    <p>অনুমোদিত ডিলার membership এবং বর্তমান সেশন সার্ভারে যাচাই করা হচ্ছে।</p>
  </main>;
  return <main className="odp-root" role="status">
    <h1>ডিলার প্রবেশাধিকার</h1>
    <p>{!sessionUserId?'ডিলার পরিচয় যাচাইয়ের জন্য আগে Ozzyl অ্যাকাউন্টে লগইন করুন।':
      state==='unavailable'?'ডিলার পোর্টাল এখনও প্রশাসনিকভাবে চালু করা হয়নি।':
      'এই লগইনে সক্রিয় ও যাচাইকৃত ডিলার অনুমতি পাওয়া যায়নি।'}</p>
    <p>ডিলার হিসেবে অনুমোদিত না হলে দোকানের OWNER/CASHIER পরিচয় দিয়ে এই তথ্য দেখা যাবে না।</p>
    {sessionUserId&&<button type="button" onClick={()=>setRetry(n=>n+1)}>পুনরায় যাচাই করুন</button>}
    <a href="/login">অ্যাকাউন্টে লগইন করুন</a>
  </main>;
}
