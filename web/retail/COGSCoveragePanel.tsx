import React,{useCallback,useEffect,useState} from 'react';
import './COGSCoveragePanel.css';

type CoverageItem={
  productId:string;name:string;unitCode:string;onHandBase:string;
  valuedOnHandBase:string|null;coverage:'KNOWN'|'UNKNOWN';
  unknownBase:string;knownAssetMinor:string|null;version:string|null;
  canApproveOpening:boolean;reason:string|null;
};
type CoverageResponse={
  page:number;limit:number;total:string;verifiedProfit:false;items:CoverageItem[];
};
async function request<T>(url:string,options:RequestInit={}):Promise<T>{
  const r=await fetch(url,{...options,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1',...(options.headers??{})
  }});
  const data=await r.json().catch(()=>({message:'সার্ভার থেকে তথ্য পাওয়া যায়নি'}));
  if(!r.ok)throw Error(data.message||'স্টক খরচ যাচাই করা যায়নি');
  return data as T;
}
const url=(shopId:string)=>'/api/shops/'+encodeURIComponent(shopId)+'/retail/cogs';
function minorToBDT(v:string){
  const amount=BigInt(v);return '৳'+(amount/100n).toLocaleString('bn-BD')+
    '.'+(amount%100n).toString().padStart(2,'0');
}
function bdtInputToMinor(v:string){
  const value=v.trim();
  if(!/^(?:0|[1-9][0-9]{0,12})(?:\.[0-9]{1,2})?$/.test(value))
    throw new Error('টাকার পরিমাণ সঠিক দিন (যেমন 1250.50)');
  const [whole,decimal='']=value.split('.');
  const minor=BigInt(whole)*100n+BigInt(decimal.padEnd(2,'0'));
  if(minor>9007199254740991n)throw new Error('টাকার পরিমাণ সীমার বাইরে');
  return minor.toString();
}

/** Owner-only opening cost approval and read-only inventory cost coverage.
 * It NEVER sets inventory stock, supplier AP, cash, bank or a profit number. */
export function COGSCoveragePanel({shopId}:{shopId:string}){
  const [page,setPage]=useState(1);
  const [revision,setRevision]=useState(0);
  const [data,setData]=useState<CoverageResponse|null>(null);
  const [selected,setSelected]=useState<CoverageItem|null>(null);
  const [value,setValue]=useState('');
  const [reference,setReference]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const reload=useCallback(()=>setRevision(x=>x+1),[]);
  useEffect(()=>{
    let active=true;const controller=new AbortController();
    setData(null);setError('');
    void request<CoverageResponse>(url(shopId)+'/coverage?page='+page+'&limit=20',
      {signal:controller.signal}).then(x=>{if(active)setData(x);})
      .catch(e=>{if(active&&!(e instanceof Error&&e.name==='AbortError'))
        setError((e as Error).message);});
    return ()=>{active=false;controller.abort();};
  },[shopId,page,revision]);
  async function approve(event:React.FormEvent){
    event.preventDefault();
    if(!selected||busy||!confirmed)return;
    setBusy(true);setError('');setNotice('');
    try{
      await request(url(shopId)+'/opening-evidence',{
        method:'POST',body:JSON.stringify({
          productId:selected.productId,physicalBaseUnits:selected.onHandBase,
          approvedAssetMinor:bdtInputToMinor(value),evidenceReference:reference.trim(),
          affirmative:true
        })});
      setNotice('Opening stock-এর যাচাইকৃত খরচ নথিভুক্ত হয়েছে। স্টক বা ক্যাশ পরিবর্তন হয়নি।');
      setSelected(null);setValue('');setReference('');setConfirmed(false);reload();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="panel cogs-coverage" aria-label="স্টকের ক্রয়মূল্য যাচাই">
    <div className="cogs-coverage-heading">
      <div><h2>স্টকের ক্রয়মূল্য ও COGS</h2><p>প্রমাণিত ক্রয়মূল্য না থাকলে UNKNOWN দেখাবে। অনুমান করে লাভ দেখানো হবে না।</p></div>
      <button className="secondary" type="button" onClick={reload}>রিফ্রেশ</button>
    </div>
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    {!data?<p role="status">স্টকের খরচ যাচাই হচ্ছে…</p>:<>
      <div className="cogs-coverage-list">
        {data.items.map(item=><article className="cogs-coverage-item" key={item.productId}>
          <div><strong>{item.name}</strong><small>{item.onHandBase} base unit · {item.unitCode}</small>
            <small>{item.coverage==='KNOWN'
              ?'প্রমাণিত inventory asset: '+minorToBDT(item.knownAssetMinor??'0')
              :'খরচের সম্পূর্ণ প্রমাণ নেই — UNKNOWN'}</small></div>
          {item.coverage!=='KNOWN'&&item.canApproveOpening&&BigInt(item.onHandBase)>0n&&
            <button className="secondary" type="button"
              onClick={()=>{
                setSelected(item);setConfirmed(false);setValue('');setReference('');
                setError('');setNotice('');
              }}>Opening cost অনুমোদন</button>}
        </article>)}
        {!data.items.length&&<p>স্টক ট্র্যাক করা পণ্য নেই।</p>}
      </div>
      <div className="cogs-coverage-pagination">
        <button type="button" className="secondary" disabled={page===1}
          onClick={()=>setPage(p=>p-1)}>আগের</button>
        <span>পৃষ্ঠা {page} · মোট {data.total} পণ্য</span>
        <button type="button" className="secondary"
          disabled={BigInt(page*20)>=BigInt(data.total)}
          onClick={()=>setPage(p=>p+1)}>পরের</button>
      </div>
    </>}
    {selected&&<form className="cogs-opening" onSubmit={e=>void approve(e)}>
      <h3>{selected.name}: যাচাইকৃত opening cost</h3>
      <p>বর্তমান স্টক: <strong>{selected.onHandBase} base unit</strong>। এই ফর্ম কোনো পণ্য বা পরিমাণ স্টকে যোগ করবে না।</p>
      <label>মোট opening stock-এর প্রমাণিত ক্রয়মূল্য (৳)
        <input required inputMode="decimal" value={value}
          placeholder="উদাহরণ: 1250.50" onChange={e=>setValue(e.target.value)}/>
      </label>
      <label>ভৌত গণনা/ক্রয়ের প্রমাণের রেফারেন্স
        <input required minLength={8} maxLength={150} value={reference}
          placeholder="স্টক কাউন্ট নথি/চালান নম্বর" onChange={e=>setReference(e.target.value)}/>
      </label>
      <label className="cogs-confirm">
        <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        আমি যাচাই করেছি: এই পরিমাণ প্রকৃত স্টক এবং উল্লিখিত মোট ক্রয়মূল্য প্রমাণিত।
      </label>
      <div className="cogs-coverage-actions">
        <button type="submit" className="primary" disabled={busy||!confirmed}>
          {busy?'সংরক্ষণ হচ্ছে…':'প্রমাণ নথিভুক্ত করুন'}</button>
        <button type="button" className="secondary" disabled={busy}
          onClick={()=>setSelected(null)}>বাতিল</button>
      </div>
    </form>}
    <small>এই তথ্য কেবল COGS-এর ভিত্তি। এটি audited net profit, ব্যাংক সেটেলমেন্ট বা supplier payment নয়।</small>
  </section>;
}
