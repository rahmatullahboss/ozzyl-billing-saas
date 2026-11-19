import React,{useEffect,useState} from 'react';
import {AlertTriangle,BarChart3,CalendarDays,PackageSearch,RefreshCcw,Boxes} from 'lucide-react';
import type {RetailAnalyticsResponse,TopRetailProduct} from '../../src/retail/analytics-schema.js';
import './retail-insights.css';
import {UNIT_LABEL} from '../../shared/quantity-units.js';
import {reportPeriodWindowAtInstant,type ReportPeriodPreset} from '../../src/retail/report-period-presets.js';

const digits=new Intl.NumberFormat('bn-BD',{maximumFractionDigits:0});
const money=(minor:string):string=>{
  const amount=BigInt(minor);
  const absolute=amount<0n?-amount:amount;
  return (amount<0n?'-':'')+'৳'+digits.format(absolute/100n)+'.'+String(absolute%100n).padStart(2,'0');
};
const quantity=(value:string):string=>{
  const [whole,fraction='']=value.split('.');
  return digits.format(BigInt(whole))+ (fraction.replace(/0+$/,'')?'.'+fraction.replace(/0+$/,''):'');
};
const mills=(value:string):bigint=>{
  const [whole,decimal='']=value.split('.');
  return BigInt(whole)*1000n+BigInt(decimal.padEnd(3,'0').slice(0,3));
};
const percent=(value:string,maximum:string):number=>{
  const max=mills(maximum),n=mills(value);
  return max===0n?0:Number(n*10_000n/max)/100;
};
function dhakaToday():string {return new Date(Date.now()+6*3_600_000).toISOString().slice(0,10);}
function daysAgo(today:string,n:number):string {
  return new Date(Date.parse(today+'T00:00:00Z')-n*86_400_000).toISOString().slice(0,10);
}
const reportPresets:ReadonlyArray<{key:ReportPeriodPreset;label:string}>=[
  {key:'TODAY',label:'আজ'},
  {key:'THIS_WEEK',label:'এই সপ্তাহ'},
  {key:'THIS_MONTH',label:'এই মাস'},
  {key:'THIS_YEAR',label:'এই বছর'}
];
const blankRange=()=>{
  const today=dhakaToday();return {from:daysAgo(today,6),to:today};
};
function ProductBar({product,maxSales}:{product:TopRetailProduct;maxSales:string}){
  return <div className="retail-insights-bar-row">
    <div className="retail-insights-bar-label"><b>{product.name}</b><small>{product.sku||'SKU নেই'}</small></div>
    <div className="retail-insights-track" aria-hidden="true"><div style={{width:percent(product.salesMinor,maxSales)+'%'}}/></div>
    <strong>{quantity(product.quantitySold)} {UNIT_LABEL[product.unitCode??'PCS']}</strong>
  </div>;
}

/** Insert this section into the existing OwnerDashboard; do not mount for cashiers. */
export function RetailInsights({shopId}:{shopId:string}){
  const [range,setRange]=useState(blankRange);
  const [selectedPreset,setSelectedPreset]=useState<ReportPeriodPreset|null>(null);
  const [categoryId,setCategoryId]=useState('');
  const [categories,setCategories]=useState<{id:string;name:string}[]>([]);
  const [report,setReport]=useState<RetailAnalyticsResponse|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();
    fetch('/api/shops/'+encodeURIComponent(shopId)+'/retail/categories',{credentials:'same-origin',signal:abort.signal})
      .then(async response=>response.ok?response.json():null)
      .then(body=>{if(body?.categories)setCategories(body.categories);})
      .catch(()=>{});
    return ()=>abort.abort();
  },[shopId]);
  useEffect(()=>{
    if(!range.from||!range.to||range.from>range.to){setError('সঠিক তারিখের পরিসর দিন');setLoading(false);return;}
    const abort=new AbortController();
    const query=new URLSearchParams({from:range.from,to:range.to});
    if(categoryId)query.set('categoryId',categoryId);
    setLoading(true);setError('');
    fetch('/api/shops/'+encodeURIComponent(shopId)+'/retail/analytics/insights?'+query.toString(),{
      credentials:'same-origin',signal:abort.signal
    }).then(async response=>{
      if(!response.ok)throw new Error(response.status===403?'এই রিপোর্ট দেখার অনুমতি নেই':'রিপোর্ট লোড করা যায়নি');
      return response.json() as Promise<RetailAnalyticsResponse>;
    }).then(body=>{setReport(body);setLoading(false);})
      .catch(err=>{if(!abort.signal.aborted){setError(err.message);setReport(null);setLoading(false);}});
    return ()=>abort.abort();
  },[shopId,range.from,range.to,categoryId,revision]);

  // Date presets only select a range; the server retains report/financial authority.
  const selectPreset=(preset:ReportPeriodPreset)=>{
    const {from,to}=reportPeriodWindowAtInstant(preset,new Date());
    setSelectedPreset(preset);
    setRange({from,to});
  };
  const maxSales=(report?.topProducts??[]).reduce((a,b)=>BigInt(b.salesMinor)>BigInt(a)?b.salesMinor:a,'0');
  const unknown=report?.valuation.unknownCostProducts??0;
  const displayDate=(s:string)=>new Date(s+'T00:00:00Z').toLocaleDateString('bn-BD',{day:'numeric',month:'short',timeZone:'UTC'});
  return <section className="retail-insights" aria-labelledby="retail-insights-title">
    <div className="retail-insights-heading">
      <div><div className="retail-insights-eyebrow"><BarChart3 size={15}/> PRODUCT ANALYTICS</div>
        <h2 id="retail-insights-title">পণ্য বিক্রি ও স্টকের মূল্যায়ন</h2>
        <p>বিদ্যমান মালিকের ড্যাশবোর্ড · শুধু ক্যাটালগ পণ্য</p></div>
      <button className="retail-insights-refresh" type="button" onClick={()=>setRevision(x=>x+1)}
        aria-label="পণ্য রিপোর্ট আপডেট করুন"><RefreshCcw size={16}/> আপডেট</button>
    </div>
    <div className="retail-insights-presets" role="group" aria-label="বাংলাদেশ সময় অনুযায়ী রিপোর্টের সময়কাল">
      {reportPresets.map(({key,label})=><button key={key} type="button" aria-pressed={selectedPreset===key}
        onClick={()=>selectPreset(key)}>{label}</button>)}
    </div>
    <div className="retail-insights-filters" aria-label="পণ্য বিক্রির ফিল্টার">
      <label><CalendarDays size={15}/> শুরু
        <input type="date" value={range.from} onChange={event=>{setSelectedPreset(null);setRange(r=>({...r,from:event.target.value}));}}/></label>
      <label>শেষ
        <input type="date" value={range.to} onChange={event=>{setSelectedPreset(null);setRange(r=>({...r,to:event.target.value}));}}/></label>
      <label>ক্যাটাগরি
        <select value={categoryId} onChange={event=>setCategoryId(event.target.value)}>
          <option value="">সব ক্যাটাগরি</option><option value="uncategorized">ক্যাটাগরি ছাড়া</option>
          {categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
        </select></label>
    </div>
    <div role="status" aria-live="polite" className="retail-insights-loading">
      {loading?'রিপোর্ট লোড হচ্ছে…':error||''}
    </div>
    {report&&!error&&<div className="retail-insights-grid">
      <div className="retail-insights-panel">
        <div className="retail-insights-title"><PackageSearch size={19}/><div><h3>সর্বাধিক বিক্রীত ৫ পণ্য</h3>
          <small>{displayDate(report.from)} – {displayDate(report.to)} · বাংলাদেশ সময়</small></div></div>
        {!report.topProducts.length?<p className="retail-insights-empty">এই সময়ে কোনো ক্যাটালগ পণ্য বিক্রি হয়নি।</p>:<>
          <div className="retail-insights-bars" role="img"
            aria-label={'শীর্ষ পণ্যের পরিমাণ: '+report.topProducts.map(x=>x.name+' '+quantity(x.quantitySold)+' '+UNIT_LABEL[x.unitCode??'PCS']).join(', ')}>
            {report.topProducts.map(p=><ProductBar key={p.productId} product={p} maxSales={maxSales}/>)}
          </div>
          <div className="retail-insights-table-wrap"><table>
            <caption>সর্বাধিক বিক্রিত পণ্যের পরিমাণ ও ডিসকাউন্টের আগের বিক্রিমূল্য</caption>
            <thead><tr><th scope="col">পণ্য ও SKU</th><th scope="col">পরিমাণ</th><th scope="col">ছাড়ের আগের মূল্য (৳)</th></tr></thead>
            <tbody>{report.topProducts.map(p=><tr key={p.productId}>
              <th scope="row">{p.name}<small>{p.sku||'SKU নেই'}</small></th>
              <td>{quantity(p.quantitySold)} {UNIT_LABEL[p.unitCode??'PCS']}</td><td>{money(p.salesMinor)}</td>
            </tr>)}</tbody>
          </table></div>
        </>}
        {report.dailySales.length>0&&<details className="retail-insights-daily">
          <summary>দিনভিত্তিক পণ্যের বিক্রি ({digits.format(report.dailySales.length)} দিন)</summary>
          <div className="retail-insights-table-wrap"><table><caption>এশিয়া/ঢাকা তারিখ অনুযায়ী ক্যাটালগের ডিসকাউন্টের আগের বিক্রিমূল্য</caption>
            <thead><tr><th scope="col">তারিখ</th><th scope="col">পরিমাণ</th><th scope="col">ছাড়ের আগের মূল্য</th></tr></thead>
            <tbody>{report.dailySales.map(d=><tr key={d.date}><th scope="row">{displayDate(d.date)}</th>
              <td>{report.hasMeasuredSales?'মিশ্র একক':quantity(d.quantitySold)+' পিস'}</td><td>{money(d.salesMinor)}</td></tr>)}</tbody>
          </table></div>
        </details>}
      </div>
      <div className="retail-insights-panel retail-insights-valuation">
        <div className="retail-insights-title"><Boxes size={19}/><div><h3>বর্তমান স্টকের মূল্য</h3>
          <small>বিক্রির তারিখ ফিল্টার থেকে স্বতন্ত্র · বর্তমান ক্রয়মূল্যে</small></div></div>
        <div className="retail-insights-value-label">ক্যাটালগ ক্রয়মূল্য দিয়ে আনুমানিক স্টক মূল্য</div>
        <strong className="retail-insights-value">{money(report.valuation.knownCostValueMinor)}</strong>
        <div className="retail-insights-stats">
          <div><small>স্টক ট্র্যাক করা পণ্য</small><strong>{digits.format(report.valuation.trackedProducts)}</strong></div>
          <div><small>মোট বর্তমান স্টক</small><strong>{report.valuation.hasMeasuredStock?'পণ্যের এককভেদে আলাদা':quantity(report.valuation.trackedPieces)+' পিস'}</strong></div>
        </div>
        {unknown>0?<div className="retail-insights-missing" role="note">
          <AlertTriangle size={18}/><p><strong>সম্পূর্ণ স্টক মূল্য জানা নেই</strong>
            <span>{digits.format(unknown)}টি পণ্যের খরচ অজানা; {report.valuation.hasMeasuredStock?'মিশ্র এককের স্টকের মূল্য অন্তর্ভুক্ত হয়নি।':quantity(report.valuation.unknownCostPieces)+' পিস স্টকের মূল্য অন্তর্ভুক্ত হয়নি।'}</span></p>
        </div>:<p className="retail-insights-complete">সব পণ্যের ক্যাটালগ মূল্য দেওয়া আছে; উৎসপ্রমাণ আলাদা যাচাই করা হয়।</p>}
        {report.verifiedValuation&&<div className="retail-insights-verified" role="note">
          <div className="retail-insights-value-label">অপরিবর্তনীয় Purchase/Opening প্রমাণে যাচাইকৃত স্টক মূল্য</div>
          <strong className="retail-insights-value">{report.verifiedValuation.completeAssetMinor===null
            ?'অজানা (অসম্পূর্ণ প্রমাণ)':money(report.verifiedValuation.completeAssetMinor)}</strong>
          <p>প্রমাণিত {digits.format(report.verifiedValuation.verifiedProducts)}/{digits.format(report.verifiedValuation.trackedProducts)} পণ্য।
            {report.verifiedValuation.unknownProducts>0&&<> {digits.format(report.verifiedValuation.unknownProducts)} পণ্যের {report.valuation.hasMeasuredStock?'ভিন্ন এককে ':''}স্টক খরচের উৎস অযাচাইকৃত; শুধু প্রমাণিত অংশের মূল্য {money(report.verifiedValuation.verifiedOnlyAssetMinor)}।</>}</p>
          <small>এটি বর্তমান stock asset-এর প্রমাণভিত্তিক snapshot; historical sale COGS, collected cash বা audited net profit নয়।</small>
        </div>}
        <p className="retail-insights-disclaimer">উপরের বর্তমান ক্যাটালগ-খরচভিত্তিক অনুমান historical cost-এর বিকল্প নয়। যাচাইকৃত খরচ শুধু immutable receipt/opening ও physical movement evidence থেকে গণ্য হবে। Refund, supplier credit এবং payment settlement পৃথক ঘটনা।</p>
      </div>
    </div>}
  </section>;
}
