import React,{useEffect,useState} from 'react';
import {UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';
import {baseToSaleQuantity,type ProductIntelligenceResponse,
 type MovementFilter,type ProductVelocityRow,type VelocityWindow
} from '../../shared/product-intelligence-contract.js';
import './ProductIntelligencePanel.css';

const labels:Record<MovementFilter,string>={
  ALL:'সব পণ্য',FAST:'দ্রুত বিক্রি',SLOW:'ধীরে বিক্রি',NORMAL:'মধ্যম',
  NEW:'নতুন পণ্য',UNSOLD:'বিক্রি নেই',ZERO_SALES:'বিক্রি নেই, স্টকও নেই',
  UNKNOWN:'তথ্য যাচাই দরকার'
};
const number=new Intl.NumberFormat('bn-BD');
const baseLabel=(unit:UnitCode)=>unit==='PCS'?'পিস':
  unit==='KG'||unit==='G'?'গ্রাম':unit==='L'||unit==='ML'?'মিলিলিটার':'মিলিমিটার';
function BaseQuantity({value,unit}:{value:string;unit:UnitCode}){
  if(!/^(0|[1-9]\d*)$/.test(value))return <span>যাচাই প্রয়োজন</span>;
  return <span>{baseToSaleQuantity(BigInt(value),unit)} {UNIT_LABEL[unit]}
    {unit!=='PCS'&&<small className="pi-base">({value} {baseLabel(unit)})</small>}
  </span>;
}
function ProductCard({item,report}:{item:ProductVelocityRow;report:ProductIntelligenceResponse}){
  return <article className="pi-product">
    <header>
      <div><strong>{item.name}</strong><small>{item.sku||'SKU নেই'} · {UNIT_LABEL[item.unitCode]} · ক্যাটালগে {number.format(item.ageDays)} দিন</small></div>
      <span className={'pi-status pi-status-'+item.classification}>{labels[item.classification]}</span>
    </header>
    <dl className="pi-data">
      <div><dt>হাতে আছে</dt><dd><BaseQuantity value={item.onHandBase} unit={item.unitCode}/></dd></div>
      <div><dt>রিজার্ভ</dt><dd><BaseQuantity value={item.reservedBase} unit={item.unitCode}/></dd></div>
      <div><dt>ব্যবহারযোগ্য</dt><dd><BaseQuantity value={item.availableBase} unit={item.unitCode}/></dd></div>
      <div><dt>নেট বিক্রি</dt><dd>{item.netSoldQuantity===null?'যাচাই প্রয়োজন':item.netSoldQuantity+' '+UNIT_LABEL[item.unitCode]}</dd></div>
      <div><dt>দৈনিক চাহিদা</dt><dd>{item.avgDailyDemand===null?'N/A':item.avgDailyDemand+' '+UNIT_LABEL[item.unitCode]}</dd></div>
      <div><dt>স্টক চলবে</dt><dd>{item.daysOfCover===null?'N/A':item.daysOfCover+' দিন'}</dd></div>
    </dl>
    <details><summary>বিক্রি ও ফেরতের বিস্তারিত</summary>
      <p>হস্তান্তর: {item.grossDemandQuantity??'N/A'} · বাস্তব ফেরত: {item.returnedQuantity??'N/A'} · নেট: {item.netSoldQuantity??'N/A'} {UNIT_LABEL[item.unitCode]}</p>
      <p>{number.format(item.observedDays)} দিনের উপলব্ধ বিক্রির তথ্য। বুকিং, ড্যামেজ, স্টক-ইন বিক্রি নয়।</p>
    </details>
    <div className="pi-reorder">
      <strong>Reorder preview</strong>
      {item.reorder?<>
        <p>সম্ভাব্য প্রয়োজন: <b>{item.reorder.suggestedQuantity} {UNIT_LABEL[item.unitCode]}</b>
          <small> ({item.reorder.suggestedBase} {baseLabel(item.unitCode)})</small></p>
        <small>লক্ষ্য {item.reorder.targetQuantity} {UNIT_LABEL[item.unitCode]} =
          দৈনিক নেট চাহিদা × ({report.assumptions.coverageDays} কভারেজ +
          {report.assumptions.leadTimeDays} আনুমানিক লিড +
          {report.assumptions.safetyDays} সুরক্ষা) দিন, উপরদিকে পূর্ণ বেস-এককে;
          এরপর ব্যবহারযোগ্য স্টক বাদ।</small>
      </>:<p className="pi-muted">পর্যাপ্ত/নির্ভরযোগ্য ৩০ দিনের তথ্য নেই বা চাহিদা নেই। অনুমানভিত্তিক অর্ডার সাজেস্ট করা হয়নি।</p>}
    </div>
  </article>;
}
export function ProductIntelligencePanel({shopId}:{shopId:string}){
  const [windowDays,setWindowDays]=useState<VelocityWindow>(30);
  const [view,setView]=useState<MovementFilter>('ALL');
  const [page,setPage]=useState(1);
  const [searchText,setSearchText]=useState('');
  const [search,setSearch]=useState('');
  const [revision,setRevision]=useState(0);
  const [report,setReport]=useState<ProductIntelligenceResponse|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    const qs=new URLSearchParams({windowDays:String(windowDays),view,page:String(page),
      pageSize:'20',search});
    setLoading(true);setError('');
    fetch('/api/shops/'+encodeURIComponent(shopId)+'/retail/product-intelligence?'+qs,{
      credentials:'same-origin',signal:abort.signal
    }).then(async response=>{
      if(!response.ok)throw new Error(response.status===401?'লগইন করুন':
        response.status===403?'শুধু মালিক এই তথ্য দেখতে পারবেন':'পণ্যের তথ্য লোড হয়নি');
      return response.json() as Promise<ProductIntelligenceResponse>;
    }).then(value=>{if(!abort.signal.aborted){setReport(value);setLoading(false);}})
      .catch(err=>{if(!abort.signal.aborted){setError(String(err.message));setReport(null);setLoading(false);}});
    return ()=>abort.abort();
  },[shopId,windowDays,view,page,search,revision]);
  return <section className="pi-panel" aria-labelledby="pi-heading">
    <div className="pi-heading">
      <div><h2 id="pi-heading">পণ্য বিক্রির গতি ও স্টক</h2>
        <p>মালিকের জন্য · শুধু সক্রিয়, স্টক-ট্র্যাক করা পণ্য</p></div>
      <button type="button" onClick={()=>setRevision(v=>v+1)}>রিফ্রেশ</button>
    </div>
    <div className="pi-controls">
      <label>বিক্রির সময়
        <select value={windowDays} onChange={e=>{setWindowDays(Number(e.target.value) as VelocityWindow);setPage(1);}}>
          <option value={30}>৩০ দিন</option><option value={60}>৬০ দিন</option><option value={90}>৯০ দিন</option>
        </select>
      </label>
      <label>ধরন
        <select value={view} onChange={e=>{setView(e.target.value as MovementFilter);setPage(1);}}>
          {Object.entries(labels).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select>
      </label>
      <form onSubmit={e=>{e.preventDefault();setPage(1);setSearch(searchText.trim());}}>
        <label>নাম/SKU<input value={searchText} onChange={e=>setSearchText(e.target.value)}
          maxLength={80} placeholder="পণ্য খুঁজুন"/></label>
        <button type="submit">খুঁজুন</button>
      </form>
    </div>
    <div role="status" aria-live="polite">{loading?'তথ্য লোড হচ্ছে…':error}</div>
    {!loading&&!error&&report&&<>
      <p className="pi-caption">{report.from} – {report.to}, বাংলাদেশ সময় · সার্ভার সময় {new Date(report.asOf).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka'})}</p>
      <p className="pi-muted">আজসহ নির্বাচিত দিনগুলো। হস্তান্তরিত পণ্য থেকে বাস্তবে ফেরত পাওয়া পণ্য বাদ।
        ৩০ দিনের কম পুরোনো পণ্যকে অবিক্রীত বলা হয় না। ভিন্ন এককের পণ্য একসঙ্গে র‍্যাঙ্ক নয়।</p>
      {report.products.length===0?<div className="pi-empty">এই ফিল্টারে সক্রিয়, ট্র্যাক করা পণ্য নেই। আর্কাইভ ও স্টক ট্র্যাকিং বন্ধ থাকা পণ্য দেখানো হয়নি।</div>:
        <div className="pi-grid">{report.products.map(item=>
          <ProductCard key={item.productId} item={item} report={report}/>)}</div>}
      <nav aria-label="পণ্যের পৃষ্ঠা" className="pi-pages">
        <span>মোট {number.format(report.total)} · পৃষ্ঠা {number.format(report.page)}/{number.format(Math.max(report.pages,1))}</span>
        <button type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>আগের</button>
        <button type="button" disabled={page>=report.pages} onClick={()=>setPage(p=>p+1)}>পরের</button>
      </nav>
      <p className="pi-disclaimer">Reorder কেবল preview। ৩০ দিনের কভারেজ, আনুমানিক ৭ দিনের lead time ও ৩ দিনের safety।
        সরবরাহকারীর প্রকৃত lead-time যাচাই হয়নি। কোনো ক্রয়াদেশ, লাভের হিসাব বা স্টক পরিবর্তন নয়।</p>
    </>}
  </section>;
}
