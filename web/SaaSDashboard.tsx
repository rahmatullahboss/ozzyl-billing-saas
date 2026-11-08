import React from 'react';
import {ArrowRight,BarChart3,FileText,Plus,Receipt,Settings2,ShieldCheck,TrendingUp,Wallet} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import {ReportInsights,type ReportVisualData} from './ReportInsights.js';
import {RetailInsights} from './retail/RetailInsights.js';
import {SubscriptionStatusChip,type SubscribedShop} from './SubscriptionNotice.js';
import {ShopOnboardingChecklist} from './retail/ShopOnboardingChecklist.js';

type RecentBill={id:string;number:string;issuedAt:string;totalMinor:number;status:string};
const number=new Intl.NumberFormat('bn-BD',{maximumFractionDigits:0});
function DashboardCard({title,value,sub,icon}:{title:string;value:string;sub:string;icon:React.ReactNode}){
  return <div className="saas-kpi"><div className="saas-kpi-label"><span>{title}</span><span className="saas-kpi-icon">{icon}</span></div><strong>{value}</strong><small>{sub}</small></div>;
}
export function OwnerDashboard({shopId,shopName,subscription,report,loading,openBilling,openReports,openExpenses,openSettings,openProducts,openStaff,openAccountSettings,openBill}:{
  shopId:string;shopName:string;subscription:SubscribedShop;report:(ReportVisualData&{bills:RecentBill[]})|null;loading:boolean;
  openBilling:()=>void;openReports:()=>void;openExpenses:()=>void;openSettings:()=>void;openProducts:()=>void;openStaff:()=>void;openAccountSettings:()=>void;openBill:(id:string)=>void;
}){
  const total=report?.totalMinor??0,successful=report?.count??0,voided=report?.voidCount??0,refunded=report?.refundCount??0;
  const method=report?.byPayment.reduce<{method:string;totalMinor:number}|null>((best,x)=>!best||x.totalMinor>best.totalMinor?x:best,null);
  const payName=method?.method==='CASH'?'নগদ':method?.method==='MANUAL_BANK'?'ব্যাংক':method?.method==='MANUAL_MOBILE'?'মোবাইল ব্যাংকিং':'—';
  return <div className="saas-dashboard">
    <div className="heading saas-dashboard-heading"><div><div className="eyebrow">BUSINESS OVERVIEW</div><h1>ড্যাশবোর্ড</h1><p>{shopName} · গত ৭ দিনের বিক্রি ও কার্যক্রম</p></div>
      <div className="dashboard-heading-actions">
        <SubscriptionStatusChip shop={subscription} onOpenSettings={openAccountSettings}/>
        <button className="primary" onClick={openBilling}><Plus size={17}/>নতুন বিল</button>
      </div>
    </div>
    <ShopOnboardingChecklist shopId={shopId} openBilling={openBilling} openProducts={openProducts} openStaff={openStaff} openSettings={openSettings}/>
    <div className="saas-kpi-grid">
      <DashboardCard title="মোট বিক্রি" value={report?formatBDT(total):'—'} sub="নির্বাচিত ৭ দিন" icon={<Wallet size={19}/>}/>
      <DashboardCard title="সফল ইনভয়েস" value={report?number.format(successful):'—'} sub="সফলভাবে সংরক্ষিত" icon={<Receipt size={19}/>}/>
      <DashboardCard title="বাতিল বিল" value={report?number.format(voided):'—'} sub="অডিট হিস্টরিতে সংরক্ষিত" icon={<FileText size={19}/>}/>
      <DashboardCard title="রিফান্ড রেকর্ড" value={report?number.format(refunded):'—'} sub={report?formatBDT(report.refundedMinor??0)+' · স্বয়ংক্রিয় টাকা ফেরত নয়':'বিক্রি থেকে বাদ'} icon={<Receipt size={19}/>}/>
      <DashboardCard title="প্রধান পেমেন্ট" value={payName} sub={method?formatBDT(method.totalMinor):'কোনো বিক্রি নেই'} icon={<TrendingUp size={19}/>}/>
    </div>
    <div className="dashboard-actions"><div><strong>দ্রুত কাজ করুন</strong><span>আপনার দোকানের গুরুত্বপূর্ণ কাজ এক জায়গায়</span></div>
      <button onClick={openBilling}><Plus size={17}/>নতুন বিল</button><button onClick={openReports}><BarChart3 size={17}/>পূর্ণ রিপোর্ট</button><button onClick={openExpenses}><Wallet size={17}/>খরচ দেখুন</button><button onClick={openSettings}><Settings2 size={17}/>বিলের ডিজাইন</button>
    </div>
    {loading&&<p className="insight-loading" role="status">ড্যাশবোর্ড আপডেট হচ্ছে…</p>}
    {report&&<ReportInsights report={report} loading={loading}/>}
    <RetailInsights shopId={shopId}/>
    <section className="panel saas-recent">
      <div className="saas-recent-heading"><div><h2>সাম্প্রতিক ইনভয়েস</h2><p>দেখতে বা আবার প্রিন্ট করতে বিল খুলুন</p></div><button onClick={openReports}>সব রিপোর্ট <ArrowRight size={15}/></button></div>
      <div className="table-scroll"><table><thead><tr><th>ইনভয়েস</th><th>তারিখ</th><th>মোট</th><th>অবস্থা</th><th></th></tr></thead>
        <tbody>{(report?.bills||[]).slice(0,5).map(b=><tr key={b.id}><td><b>#{b.number}</b></td><td>{new Date(b.issuedAt).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka'})}</td><td>{formatBDT(b.totalMinor)}</td><td><span className={'status '+(b.status==='POSTED'?'posted':b.status==='REFUNDED'?'refunded':'voided')}>{b.status==='POSTED'?'সম্পন্ন':b.status==='REFUNDED'?'রিফান্ড':'বাতিল'}</span></td><td><button className="text-btn" onClick={()=>openBill(b.id)}>প্রিভিউ <ArrowRight size={14}/></button></td></tr>)}
          {!report?.bills?.length&&<tr><td colSpan={5} className="nothing">এই সময়ে কোনো বিল নেই।</td></tr>}</tbody></table></div>
    </section>
    <p className="dashboard-disclaimer"><ShieldCheck size={14}/> শুধুমাত্র দোকানের মালিকের জন্য। এগুলো বিক্রির হিসাব; লাভ-ক্ষতির হিসাব নয়।</p>
  </div>;
}
