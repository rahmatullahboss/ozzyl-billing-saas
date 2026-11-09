import {useEffect,useState} from 'react';
import {CheckCircle2,Circle,ExternalLink} from 'lucide-react';
import './shop-onboarding.css';

type SetupStatus={
  profileReady:boolean;productsReady:boolean;cashierReady:boolean;firstInvoiceReady:boolean;
  printerVerified:false;printerVerificationManual:true
};
type Step={key:'profileReady'|'productsReady'|'firstInvoiceReady';name:string;desc:string;action:()=>void;cta:string};
export function ShopOnboardingChecklist({shopId,openBilling,openProducts,openStaff,openSettings}:{
  shopId:string;openBilling:()=>void;openProducts:()=>void;openStaff:()=>void;openSettings:()=>void
}){
  const [data,setData]=useState<SetupStatus|null>(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState('');
  const [revision,setRevision]=useState(0),[collapsed,setCollapsed]=useState(false);
  useEffect(()=>{
    let active=true;
    setLoading(true);setData(null);setError('');
    void fetch('/api/shops/'+shopId+'/onboarding',{credentials:'same-origin',cache:'no-store'})
      .then(async result=>{
        if(!result.ok)throw Error('সেটআপের অবস্থা পাওয়া যায়নি ('+result.status+')');
        return await result.json() as SetupStatus;
      })
      .then(result=>{if(active){setData(result);setLoading(false);}})
      .catch(err=>{if(active){setError((err as Error).message);setLoading(false);}});
    return ()=>{active=false;};
  },[shopId,revision]);
  const steps:Step[]=[
    {key:'profileReady',name:'দোকানের তথ্য',desc:'ঠিকানা ও যোগাযোগের নম্বর সংরক্ষণ করুন',action:openSettings,cta:'দোকানের তথ্য'},
    {key:'productsReady',name:'প্রথম পণ্য',desc:'পণ্য যোগ করুন অথবা CSV থেকে আমদানি করুন',action:openProducts,cta:'পণ্য যোগ'},
    {key:'firstInvoiceReady',name:'প্রথম বিল',desc:'দোকানের প্রথম ইনভয়েস সংরক্ষণ করুন',action:openBilling,cta:'বিল তৈরি'}
  ];
  // The Owner may operate the cash counter directly. Inviting a second cashier
  // is optional and must never block completion of a working shop.
  const done=steps.filter(x=>Boolean(data?.[x.key])).length;
  if(data&&done===steps.length)return null;
  return <section className="shop-onboarding panel" aria-label="নতুন দোকান চালুর নির্দেশনা">
    <div className="shop-onboarding-heading">
      <div><h2>দোকান চালু করার সহজ ধাপ</h2>
        <p>প্রথমবার ব্যবহারের জন্য সহায়িকা · {loading?'যাচাই চলছে':data?new Intl.NumberFormat('bn-BD').format(done)+'/৩ ধাপ সম্পন্ন':'অবস্থা অজানা'}</p></div>
      <div className="shop-onboarding-actions">
        <button type="button" className="secondary" onClick={()=>setRevision(x=>x+1)} disabled={loading}>আবার যাচাই</button>
        <button type="button" className="secondary" aria-expanded={!collapsed}
          onClick={()=>setCollapsed(x=>!x)}>{collapsed?'ধাপ দেখুন':'লুকান'}</button>
      </div>
    </div>
    {loading&&<p role="status">দোকানের অগ্রগতি যাচাই হচ্ছে…</p>}
    {error&&<p role="alert" className="alert error">{error} আবার যাচাই করুন।</p>}
    {!collapsed&&data&&<>
      <div className="shop-onboarding-progress" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={steps.length} aria-label="দোকান সেটআপ অগ্রগতি">
        <div style={{width:String(done/steps.length*100)+'%'}}/>
      </div>
      <div className="shop-onboarding-steps">
        {steps.map(step=><div className="shop-onboarding-step" key={step.key}>
          <span className="shop-onboarding-symbol" aria-hidden="true">{data[step.key]?<CheckCircle2 size={19}/>:<Circle size={19}/>}</span>
          <div><strong>{step.name}</strong><small>{step.desc}</small></div>
          <button type="button" className="secondary" onClick={step.action}>{step.cta}<ExternalLink size={13}/></button>
        </div>)}
      </div>
      <p className="shop-onboarding-optional">নিজে বিল করতে পারবেন; আলাদা ক্যাশিয়ার যোগ করা ঐচ্ছিক। <button type="button" className="text-btn" onClick={openStaff}>কর্মচারী যোগ</button></p>
      <p className="shop-onboarding-manual"><b>প্রিন্টার যাচাই:</b> রসিদের কাগজ ও ডিজাইন সেটিংসে গিয়ে আপনার আসল প্রিন্টারে পরীক্ষা করুন।
        <button type="button" className="text-btn" onClick={openSettings}>প্রিন্ট সেটিংস</button>
        <small>প্রিন্টার পরীক্ষার ধাপ সফটওয়্যার স্বয়ংক্রিয়ভাবে সফল দেখায় না।</small>
      </p>
    </>}
  </section>;
}
