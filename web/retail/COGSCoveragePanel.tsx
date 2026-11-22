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
type ProofEvent={
  movementId:string;movementKind:string;movementBase:string;
  recordedAt:string;status:string;originalReceiptLineId:string|null;
  originalReceiptCostMinor:string|null;
  originalReceiptPackQuantity:string|null;originalReceiptBasePerPack:string|null;
  verifiedPhysicalCostMinor:string|null;
  originalSources:{kind:string;referenceId:string;sourceVersion:string}[];
  exactSaleLotAttributed:false;providerSettlementIncluded:false;
};
type PharmacyCostProof={state:'COMPLETE_SCAN'|'TOO_LARGE';movements:{movementId:string;originalSoldBase:string;
  acquisition:{numeratorMinor:string;denominator:string;roundedComparisonMinor:string}|null;postedWacMinor:string|null;
  roundedAcquisitionMinusWacMinor:string|null;lots:{batchId:string;batchNumber:string;manufacturer:string|null;pieces:string;valid:boolean;originalBase:string|null;originalCostMinor:string|null}[]}[]};
type ProofResponse={productId:string;events:ProofEvent[];pharmacySaleCost?:PharmacyCostProof|null;
  moreHistoricalMovementsAvailable:boolean;recordedEventPageExhausted:boolean;
  exactSaleLotAttributionCertified:false;providerSettlementIncluded:false;netProfitMinor:null;};
const statusLabel=(status:string)=>({
  ORIGINAL_RECEIPT_VERIFIED:'মূল GRN/Receipt প্রমাণিত (পুরো চালানের খরচ)',
  APPROVED_OPENING_SOURCE:'অনুমোদিত opening থেকে প্রমাণিত WAC',
  POOLED_WAC_SOURCE_VERIFIED:'মূল receipt উৎস প্রমাণিত; exact sale lot নয়',
  INSPECTED_RETURN_COST_VERIFIED:'মূল বিক্রির COGS থেকে যাচাইকৃত ফেরত',
  ORIGINAL_SALE_REFUND_COST_VERIFIED:'মূল সম্পূর্ণ বিক্রির ফেরত খরচ',
  MIXED_REFUND_RESTORED_COST_VERIFIED:'মূল মিশ্র ফেরতে পুনরুদ্ধার করা খরচ',
  SUPPLIER_RETURN_CARRYING_COST_VERIFIED:'সাপ্লায়ার রিটার্নের যাচাইকৃত বহনমূল্য',
  DISPOSAL_CARRYING_COST_VERIFIED:'নিষ্পত্তির যাচাইকৃত বহনমূল্য',
  UNKNOWN_ORIGINAL_RECEIPT:'মূল receipt অনুপস্থিত/অসঙ্গত',
  UNKNOWN_SOURCE_LINK:'মূল receipt/opening প্রমাণ মেলে না',
  UNKNOWN_PHYSICAL_COST:'Physical stock cost UNKNOWN',
  UNKNOWN_STOCK_MOVEMENT:'COGS event snapshot অনুপস্থিত',
  UNKNOWN_SOURCE_COUNT:'উৎসের সংখ্যা যাচাইসীমার বাইরে',
  UNKNOWN_COST_DIRECTION:'অবৈধ stock movement'
} as Record<string,string>)[status]??'খরচ যাচাই হয়নি';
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
  const [proof,setProof]=useState<ProofResponse|null>(null);
  const [proofLoading,setProofLoading]=useState(false);
  const [proofError,setProofError]=useState('');
  const proofAbort=React.useRef<AbortController|null>(null);
  useEffect(()=>{
    proofAbort.current?.abort();
    setProof(null);setProofError('');setProofLoading(false);
    return()=>proofAbort.current?.abort();
  },[shopId]);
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
  function loadProof(productId:string){
    proofAbort.current?.abort();
    const abort=new AbortController();proofAbort.current=abort;
    setProof(null);setProofError('');setProofLoading(true);
    void request<ProofResponse>(url(shopId)+'/physical-evidence?productId='+
      encodeURIComponent(productId)+'&limit=50',{signal:abort.signal})
      .then(result=>{
        if(abort.signal.aborted)return;
        if(result.productId!==productId||
          typeof result.moreHistoricalMovementsAvailable!=='boolean'||
          typeof result.recordedEventPageExhausted!=='boolean'||
          result.recordedEventPageExhausted===result.moreHistoricalMovementsAvailable||
          result.exactSaleLotAttributionCertified!==false||
          result.providerSettlementIncluded!==false||result.netProfitMinor!==null||
          !Array.isArray(result.events)||result.events.length>50||
          result.events.some(event=>{
            const known=['APPROVED_OPENING_SOURCE','POOLED_WAC_SOURCE_VERIFIED',
              'INSPECTED_RETURN_COST_VERIFIED','ORIGINAL_SALE_REFUND_COST_VERIFIED','MIXED_REFUND_RESTORED_COST_VERIFIED',
               'SUPPLIER_RETURN_CARRYING_COST_VERIFIED','DISPOSAL_CARRYING_COST_VERIFIED'].includes(event.status);
            const cost=event.verifiedPhysicalCostMinor;
            const receiptCost=event.originalReceiptCostMinor;
            return event.exactSaleLotAttributed!==false||
              event.providerSettlementIncluded!==false||
              typeof event.status!=='string'||typeof event.movementKind!=='string'||
              !Number.isFinite(Date.parse(event.recordedAt))||
              !Array.isArray(event.originalSources)||
              event.originalSources.length>500||
              (cost!==null&&!/^(0|[1-9]\d*)$/.test(cost))||
              (receiptCost!==null&&!/^(0|[1-9]\d*)$/.test(receiptCost))||
              known!==(cost!==null);
          }))
          throw Error('Receipt/COGS প্রমাণের তথ্য অসংগত');
        setProof(result);
      }).catch(e=>{if(!abort.signal.aborted)setProofError((e as Error).message);})
      .finally(()=>{if(!abort.signal.aborted)setProofLoading(false);});
  }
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
          <button className="secondary" type="button" disabled={proofLoading}
            onClick={()=>loadProof(item.productId)}>মূল Receipt/COGS প্রমাণ</button>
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
    {proofError&&<p role="alert" className="alert error">{proofError}</p>}
    {proofLoading&&<p role="status">মূল receipt-এর প্রমাণ মিলিয়ে দেখা হচ্ছে…</p>}
    {proof&&<section className="cogs-physical-proof" aria-label="মূল Receipt ও COGS audit">
      <div className="cogs-coverage-heading">
        <div><h3>মূল Receipt ও Physical COGS Audit</h3>
          <p>এটি কেবল original receipt/opening ও stock event-এর প্রমাণ।
            বিক্রির জন্য নির্দিষ্ট lot বরাদ্দ বা supplier-return cost অনুমান নয়।</p></div>
        <button type="button" className="secondary" onClick={()=>setProof(null)}>বন্ধ করুন</button>
      </div>
      {proof.moreHistoricalMovementsAvailable&&<p role="note">সর্বশেষ ৫০টি movement দেখানো হচ্ছে;
        এর আগের ইতিহাসও আছে। এই তালিকা সম্পূর্ণ historical cost certification নয়।</p>}
      {!proof.events.length&&<p>এই পণ্যের নির্ভরযোগ্য historical physical stock movement পাওয়া যায়নি;
        কোনো শূন্য-খরচ বা লাভ অনুমান করা হয়নি।</p>}
      {proof.pharmacySaleCost?.state==='TOO_LARGE'&&<p role="note">ওষুধের ব্যাচ উৎসের সংখ্যা যাচাইসীমার বাইরে।</p>}
      {proof.pharmacySaleCost?.movements.length? <section aria-label="Pharmacy sale acquisition and COGS">
        <h3>ওষুধের মূল ব্যাচ ক্রয়মূল্য ও পোস্ট করা COGS</h3>
        <p>নির্দিষ্ট GRN-এর আনুপাতিক ক্রয়মূল্য তুলনার জন্য। পোস্ট করা COGS দোকানের মূল WAC থেকে আসে; দুইটি যোগ করবেন না।</p>
        {proof.pharmacySaleCost.movements.map(m=><article key={m.movementId} className="cogs-proof-item">
          <strong>মূল বিক্রি: {m.originalSoldBase} base unit</strong>
          <small>Movement: {m.movementId}</small>
          <div>পোস্ট করা যাচাইকৃত WAC: {m.postedWacMinor===null?'অজানা':minorToBDT(m.postedWacMinor)}</div>
          <div>ব্যাচ acquisition তুলনা: {m.acquisition===null?'অজানা':minorToBDT(m.acquisition.roundedComparisonMinor)}</div>
          {m.lots.map(l=><small key={l.batchId}>{l.batchNumber} · {l.manufacturer??'Manufacturer অজানা'} · {l.pieces} base unit · {l.valid&&l.originalCostMinor!==null?minorToBDT(l.originalCostMinor)+' / '+l.originalBase+' base unit':'মূল ক্রয়মূল্য অজানা'}</small>)}
        </article>)}
      </section>:null}
      <div className="cogs-proof-list">{proof.events.map(event=>
        <article key={event.movementId} className="cogs-proof-item">
          <strong>{event.movementKind} · {event.movementBase} base unit</strong>
          <small>{new Date(event.recordedAt).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka'})}</small>
          <div>{statusLabel(event.status)}</div>
          <div>যাচাইকৃত physical COGS/recovered cost: {event.verifiedPhysicalCostMinor===null
            ?'UNKNOWN':minorToBDT(event.verifiedPhysicalCostMinor)}</div>
          {event.originalReceiptLineId&&<small>
            Original receipt line: {event.originalReceiptLineId} ·
            সম্পূর্ণ চালানের মূল cost: {event.originalReceiptCostMinor===null?'UNKNOWN':
              minorToBDT(event.originalReceiptCostMinor)}
            {event.originalReceiptPackQuantity&&event.originalReceiptBasePerPack&&<>
              {' '}· {event.originalReceiptPackQuantity} pack × {event.originalReceiptBasePerPack} base unit
            </>}
            (supplier return-এর cost reversal নয়)
          </small>}
          {event.originalSources.length>0&&<small>উৎস: {event.originalSources.map(s=>
            s.kind+' '+s.referenceId).join(' · ')}</small>}
        </article>)}</div>
    </section>}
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
