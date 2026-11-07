import React from 'react';
import {ArrowUpRight,CalendarRange,Coins,ReceiptText,TrendingUp,UsersRound,XCircle} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import './report-insights.css';

export type ReportDay={date:string;count:number;totalMinor:number};
export type ReportVisualData={
  from:string;to:string;count:number;totalMinor:number;voidCount:number;refundCount?:number;refundedMinor?:number;
  grossIssuedMinor?:number;outstandingMinor?:number;creditAdjustedMinor?:number;
  collectedMinor?:number;refundRecordedCount?:number;refundRecordedMinor?:number;
  refundRecordedOnly?:boolean;byRefundMethod?:{method:string;totalMinor:number}[];
  recordedFlow?:{recordedOnly:true;collectedMinor:number;refundedMinor:number;netMinor:number;
    collectionsByMethod:{method:string;totalMinor:number}[];
    refundsByMethod:{method:string;totalMinor:number}[]};
  byDay:ReportDay[];
  byCashier:{name:string;count:number;totalMinor:number}[];
  byPayment:{method:string;totalMinor:number}[];
};
const amount=(minor:number)=>formatBDT(minor);
const num=(n:number)=>new Intl.NumberFormat('bn-BD',{maximumFractionDigits:0}).format(n);
const shortCash=(minor:number)=>'৳'+new Intl.NumberFormat('bn-BD',{
  maximumFractionDigits:minor>=100000?1:0,notation:'compact'
}).format(minor/100);
const dayText=(d:string)=>new Date(d+'T00:00:00Z').toLocaleDateString('bn-BD',{day:'numeric',month:'short',timeZone:'UTC'});
const paymentLabel=(v:string)=>v==='CASH'?'নগদ':v==='MANUAL_MOBILE'?'মোবাইল ব্যাংকিং':v==='MANUAL_BANK'?'ব্যাংক':'অন্যান্য';
const paymentPalette=['var(--brand-teal)','var(--brand-blue-secondary)','var(--brand-gold-secondary)','var(--brand-mint)','var(--brand-muted)'];

function completeDays(report:ReportVisualData):ReportDay[]{
  const known=new Map(report.byDay.map(d=>[d.date,d]));
  const start=Date.parse(report.from+'T00:00:00Z'),finish=Date.parse(report.to+'T00:00:00Z');
  if(!Number.isFinite(start)||!Number.isFinite(finish)||finish<start)return [];
  const count=Math.min(367,Math.floor((finish-start)/86400000)+1);
  return Array.from({length:count},(_,i)=>{
    const date=new Date(start+i*86400000).toISOString().slice(0,10);
    return known.get(date)??{date,count:0,totalMinor:0};
  });
}
function bucketDays(days:ReportDay[]){
  const bucketSize=Math.max(1,Math.ceil(days.length/28));
  return Array.from({length:Math.ceil(days.length/bucketSize)},(_,i)=>{
    const group=days.slice(i*bucketSize,(i+1)*bucketSize);
    return {date:group[0].date,end:group[group.length-1].date,totalMinor:group.reduce((x,y)=>x+y.totalMinor,0),count:group.reduce((x,y)=>x+y.count,0)};
  });
}
function Metric({label,value,sub,icon,kind}:{label:string;value:string;sub:string;icon:React.ReactNode;kind:string}){
  return <div className={'insight-metric insight-'+kind}>
    <div className="insight-metric-top"><span>{label}</span><span className="insight-metric-icon">{icon}</span></div>
    <strong>{value}</strong><small>{sub}</small>
  </div>;
}
function TrendChart({report}:{report:ReportVisualData}){
  const days=completeDays(report),series=bucketDays(days);
  const width=750,height=246,left=55,right=16,top=26,bottom=36;
  const innerW=width-left-right,innerH=height-top-bottom;
  const max=Math.max(1,...series.map(x=>x.totalMinor));
  const at=(i:number)=>series.length===1?left+innerW/2:left+i*innerW/(series.length-1);
  const y=(v:number)=>top+innerH*(1-v/max);
  const path=series.map((p,i)=>(i?'L':'M')+at(i).toFixed(2)+' '+y(p.totalMinor).toFixed(2)).join(' ');
  const fill=series.length?'M'+at(0).toFixed(2)+' '+(top+innerH)+' '+path.slice(1)+' L'+at(series.length-1).toFixed(2)+' '+(top+innerH)+' Z':'';
  const peak=days.reduce<ReportDay|null>((best,d)=>!best||d.totalMinor>best.totalMinor?d:best,null);
  return <section className="panel insight-trend" aria-label="বিক্রির ট্রেন্ড">
    <div className="insight-section-heading"><div><div className="insight-eyebrow"><TrendingUp size={14}/> বিক্রির ধারা</div><h2>দিনভিত্তিক বিক্রি</h2><p>{series.length>1&&days.length>28?'প্রতি '+num(Math.ceil(days.length/28))+' দিনের মোট বিক্রি':'প্রতিদিনের মোট বিক্রি'} · বাংলাদেশ সময়</p></div>
      <div className="insight-period"><CalendarRange size={15}/>{dayText(report.from)} – {dayText(report.to)}</div>
    </div>
    {report.count===0?<div className="insight-empty">এই সময়ে কোনো সফল বিল পাওয়া যায়নি।</div>:
    <div className="insight-chart-wrap">
      <svg className="insight-chart" viewBox={'0 0 '+width+' '+height} role="img" aria-label="নির্বাচিত সময়ের বিক্রির রেখাচিত্র" xmlns="http://www.w3.org/2000/svg">
        <title>দোকানের বিক্রির ট্রেন্ড</title>
        <desc>মোট {amount(report.totalMinor)} বিক্রি। সর্বোচ্চ বিক্রির দিন {peak?dayText(peak.date):'নেই'}।</desc>
        <defs><linearGradient id="insight-trend-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--brand-mint)" stopOpacity=".27"/><stop offset="100%" stopColor="var(--brand-mint)" stopOpacity=".01"/></linearGradient></defs>
        {[0,.25,.5,.75,1].map(f=>{
          const v=max*f,cy=y(v);
          return <g key={f}><line x1={left} x2={width-right} y1={cy} y2={cy} stroke="#dce9e9" strokeDasharray="4 5"/><text x={left-8} y={cy+4} textAnchor="end" fill="#849aa0" fontSize="11">{shortCash(v)}</text></g>;
        })}
        {series.length>0&&<><path d={fill} fill="url(#insight-trend-fill)"/><path d={path} fill="none" stroke="var(--brand-teal)" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"/>
          {series.length<=28&&series.map((d,i)=><circle key={d.date} cx={at(i)} cy={y(d.totalMinor)} r={series.length<15?4:2.9} fill="#fff" stroke="var(--brand-teal)" strokeWidth="2"><title>{dayText(d.date)} · {amount(d.totalMinor)} · {num(d.count)} বিল</title></circle>)}
        </>}
        {[0,.25,.5,.75,1].map(f=>{
          const idx=Math.round(f*(series.length-1));const p=series[idx];
          return p?<text key={f} x={at(idx)} y={height-11} fill="#7b939c" fontSize="11" textAnchor="middle">{dayText(p.date)}</text>:null;
        })}
      </svg>
    </div>}
    <div className="insight-chart-foot"><span><span className="insight-legend-dot"/> সফল বিলের বিক্রি</span><span>{peak&&peak.totalMinor>0?'সেরা দিন '+dayText(peak.date)+' · '+amount(peak.totalMinor):'নির্বাচিত সময়'}</span></div>
  </section>;
}
function PaymentBreakdown({report}:{report:ReportVisualData}){
  const ordered=[...report.byPayment].filter(x=>x.totalMinor>0).sort((a,b)=>b.totalMinor-a.totalMinor);
  const total=ordered.reduce((v,x)=>v+x.totalMinor,0);
  return <section className="panel insight-panel" aria-label="পেমেন্টের ধরন অনুযায়ী বিক্রি">
    <div className="insight-section-heading"><div><div className="insight-eyebrow"><Coins size={14}/> COLLECTION MIX</div><h2>পেমেন্টের ধরন</h2><p>মোট আদায় {amount(total)} · টাকা পাওয়ার তারিখ অনুযায়ী, বিলের তারিখ অনুযায়ী নয়</p></div></div>
    {!total?<div className="insight-empty">এখনো পেমেন্টের তথ্য নেই।</div>:
    <><div className="insight-stackedbar" role="img" aria-label="পেমেন্ট ধরন অনুযায়ী বিক্রির ভাগ">
      {ordered.map((x,i)=><div key={x.method} style={{width:(x.totalMinor/total*100)+'%',background:paymentPalette[i%paymentPalette.length]}} title={paymentLabel(x.method)+': '+amount(x.totalMinor)}/>)}
    </div>
    <div className="insight-category-list">{ordered.map((x,i)=>{
      const share=x.totalMinor/total*100;
      return <div className="insight-category" key={x.method}>
        <span className="insight-category-name"><i style={{background:paymentPalette[i%paymentPalette.length]}}/>{paymentLabel(x.method)}</span>
        <span className="insight-category-number">{amount(x.totalMinor)} <small>{share.toFixed(1)}%</small></span>
      </div>;
    })}</div>
    </>}
    {report.recordedFlow&&<div className="insight-category-list" aria-label="নথিভুক্ত টাকা আসা-যাওয়া">
      <div className="insight-category"><span>নথিভুক্ত ফেরত</span><strong>{amount(report.recordedFlow.refundedMinor)}</strong></div>
      <div className="insight-category"><span>আদায় − ফেরত (নিট)</span><strong>{amount(report.recordedFlow.netMinor)}</strong></div>
    </div>}
    <small className="insight-interpretation">এই হিসাব টাকা আদায় ও ফেরত নথিভুক্ত করার তারিখ অনুযায়ী। ব্যাংক যাচাইকৃত ব্যালেন্স বা লাভ নয়; ব্যাংক/মোবাইল পেমেন্ট ম্যানুয়ালি নথিভুক্ত।</small>
  </section>;
}
function EmployeeBreakdown({report}:{report:ReportVisualData}){
  const sorted=[...report.byCashier].filter(x=>x.count>0).sort((a,b)=>b.totalMinor-a.totalMinor);
  const max=Math.max(1,...sorted.map(x=>x.totalMinor));
  return <section className="panel insight-panel" aria-label="কর্মচারীভিত্তিক বিক্রি">
    <div className="insight-section-heading"><div><div className="insight-eyebrow"><UsersRound size={14}/> TEAM PERFORMANCE</div><h2>কার মাধ্যমে কত বিক্রি</h2><p>মালিকসহ বিক্রি করা সকল কর্মচারী</p></div></div>
    {!sorted.length?<div className="insight-empty">এই সময়ে কর্মচারীভিত্তিক বিক্রি নেই।</div>:
    <div className="insight-staff-list">{sorted.map((r,i)=><div key={i} className="insight-staff-row">
      <div className="insight-staff-details"><strong><span className="insight-rank">{String(i+1).padStart(2,'0')}</span> {r.name}</strong><span>{amount(r.totalMinor)}</span></div>
      <div className="insight-staff-track"><div style={{width:(r.totalMinor/max*100)+'%'}}/></div>
      <small>{num(r.count)} টি সফল বিল</small>
    </div>)}</div>}
  </section>;
}
export function ReportInsights({report,loading=false}:{report:ReportVisualData|null;loading?:boolean}){
  if(!report)return <section className="panel insight-welcome">{loading?'রিপোর্ট লোড হচ্ছে…':'তারিখ নির্বাচন করে রিপোর্ট দেখুন।'}</section>;
  const average=report.count?Math.round(report.totalMinor/report.count):0;
  return <div className={'insight-dashboard'+(loading?' insight-updating':'')}>
    <div className="insight-metric-grid">
      <Metric kind="sales" label="মোট বিক্রি" value={amount(report.totalMinor)} sub="নির্বাচিত সময়ের সফল বিল" icon={<TrendingUp size={20}/>}/>
      <Metric kind="orders" label="সফল বিল" value={num(report.count)} sub="বাতিল বিল বাদে" icon={<ReceiptText size={20}/>}/>
      <Metric kind="average" label="বিলপ্রতি গড়" value={amount(average)} sub="মোট বিক্রি ÷ সফল বিল" icon={<ArrowUpRight size={20}/>}/>
      <Metric kind="void" label="বাতিল বিল" value={num(report.voidCount)} sub="বিক্রির মোটে যোগ হয়নি" icon={<XCircle size={20}/>}/>
    </div>
    <TrendChart report={report}/>
    <div className="insight-two-column"><PaymentBreakdown report={report}/><EmployeeBreakdown report={report}/></div>
    <p className="insight-integrity">* চার্টের পরিসংখ্যান নির্বাচিত সময়ের সব সফল বিল থেকে নেওয়া হয়েছে; নিচের তালিকায় সর্বোচ্চ ৫০০টি বিল দেখানো হয়। এটি বিক্রি, মুনাফা নয়।</p>
  </div>;
}
