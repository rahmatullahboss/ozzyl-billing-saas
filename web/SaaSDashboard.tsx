import React from 'react';
import {ArrowRight,BarChart3,FileText,Plus,Receipt,Settings2,ShieldCheck,TrendingUp,Wallet} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import {ReportInsights,type ReportVisualData} from './ReportInsights.js';
import {RetailInsights} from './retail/RetailInsights.js';
import {SubscriptionStatusChip,type SubscribedShop} from './SubscriptionNotice.js';
import {ShopOnboardingChecklist} from './retail/ShopOnboardingChecklist.js';
import {useLanguage} from './i18n.js';

type RecentBill={id:string;number:string;issuedAt:string;totalMinor:number;status:string};

function DashboardCard({title,value,sub,icon}:{title:string;value:string;sub:string;icon:React.ReactNode}){
  return <div className="saas-kpi"><div className="saas-kpi-label"><span>{title}</span><span className="saas-kpi-icon">{icon}</span></div><strong>{value}</strong><small>{sub}</small></div>;
}
export function OwnerDashboard({shopId,shopName,subscription,report,loading,openBilling,openReports,openExpenses,openSettings,openProducts,openStaff,openAccountSettings,openBill}:{
  shopId:string;shopName:string;subscription:SubscribedShop;report:(ReportVisualData&{bills:RecentBill[]})|null;loading:boolean;
  openBilling:()=>void;openReports:()=>void;openExpenses:()=>void;openSettings:()=>void;openProducts:()=>void;openStaff:()=>void;openAccountSettings:()=>void;openBill:(id:string)=>void;
}){
  const {t,language,number:formatNumber}=useLanguage();
  const total=report?.totalMinor??0,successful=report?.count??0,voided=report?.voidCount??0,refunded=report?.refundCount??0;
  const method=report?.byPayment.reduce<{method:string;totalMinor:number}|null>((best,x)=>!best||x.totalMinor>best.totalMinor?x:best,null);
  const payName=method?.method==='CASH'?t('orders.cash'):method?.method==='MANUAL_BANK'?t('orders.bank'):method?.method==='MANUAL_MOBILE'?t('orders.mobileBank'):'—';
  return <div className="saas-dashboard">
    <div className="heading saas-dashboard-heading"><div><div className="eyebrow">{t('dashboard.overview')}</div><h1>{t('nav.dashboard')}</h1><p>{shopName} · {t('dashboard.last7')}</p></div>
      <div className="dashboard-heading-actions">
        <SubscriptionStatusChip shop={subscription} onOpenSettings={openAccountSettings}/>
        <button className="primary" onClick={openBilling}><Plus size={17}/>{t('nav.billing')}</button>
      </div>
    </div>
    <ShopOnboardingChecklist shopId={shopId} openBilling={openBilling} openProducts={openProducts} openStaff={openStaff} openSettings={openSettings}/>
    <div className="saas-kpi-grid">
      <DashboardCard title={t('dashboard.totalSales')} value={report?formatBDT(total):'—'} sub={t('dashboard.selected7')} icon={<Wallet size={19}/>}/>
      <DashboardCard title={t('dashboard.successInvoice')} value={report?formatNumber(successful):'—'} sub={t('dashboard.saved')} icon={<Receipt size={19}/>}/>
      <DashboardCard title={t('dashboard.voided')} value={report?formatNumber(voided):'—'} sub={t('dashboard.audit')} icon={<FileText size={19}/>}/>
      <DashboardCard title={t('dashboard.refundRecord')} value={report?formatNumber(refunded):'—'} sub={report?formatBDT(report.refundedMinor??0)+' · '+t('dashboard.notAutomated'):t('dashboard.excluded')} icon={<Receipt size={19}/>}/>
      <DashboardCard title={t('dashboard.topPayment')} value={payName} sub={method?formatBDT(method.totalMinor):t('dashboard.noSales')} icon={<TrendingUp size={19}/>}/>
    </div>
    <div className="dashboard-actions"><div><strong>{t('dashboard.quickActions')}</strong><span>{t('dashboard.quickHelp')}</span></div>
      <button onClick={openBilling}><Plus size={17}/>{t('nav.billing')}</button><button onClick={openReports}><BarChart3 size={17}/>{t('dashboard.fullReport')}</button><button onClick={openExpenses}><Wallet size={17}/>{t('dashboard.viewExpenses')}</button><button onClick={openSettings}><Settings2 size={17}/>{t('dashboard.billDesign')}</button>
    </div>
    {loading&&<p className="insight-loading" role="status">{t('dashboard.updating')}</p>}
    <section className="panel saas-recent">
      <div className="saas-recent-heading"><div><h2>{t('dashboard.recent')}</h2><p>{t('dashboard.previewHelp')}</p></div><button onClick={openReports}>{t('dashboard.allReports')} <ArrowRight size={15}/></button></div>
      <div className="table-scroll"><table><thead><tr><th>{t('receipt.invoice')}</th><th>{t('app.date')}</th><th>{t('bill.total')}</th><th>{t('app.status')}</th><th></th></tr></thead>
        <tbody>{(report?.bills||[]).slice(0,5).map(b=><tr key={b.id}><td><b>#{b.number}</b></td><td>{new Date(b.issuedAt).toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</td><td>{formatBDT(b.totalMinor)}</td><td><span className={'status '+(b.status==='POSTED'?'posted':b.status==='REFUNDED'?'refunded':'voided')}>{t(b.status==='POSTED'?'app.billPosted':b.status==='REFUNDED'?'app.billRefund':'app.billVoid')}</span></td><td><button className="text-btn" onClick={()=>openBill(b.id)}>{t('dashboard.preview')} <ArrowRight size={14}/></button></td></tr>)}
          {!report?.bills?.length&&<tr><td colSpan={5} className="nothing">{t('dashboard.noBills')}</td></tr>}</tbody></table></div>
    </section>
    {report&&<ReportInsights report={report} loading={loading}/>}
    <RetailInsights shopId={shopId}/>
    <p className="dashboard-disclaimer"><ShieldCheck size={14}/> {t('dashboard.ownerOnly')}</p>
  </div>;
}
