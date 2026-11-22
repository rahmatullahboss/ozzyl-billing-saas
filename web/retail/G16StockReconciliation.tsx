import React,{useState} from 'react';

type Result={
  productName:string;unitCode:string;authorityMode:string;epoch:string;balanced:boolean;issues:string[];
  globalPhysicalBase:string;globalReservedBase:string;originalMovementBase:string;
  locationPhysicalBase:string;locationReservedBase:string;inTransitBase:string;claimedBase:string;originalReservedBase:string;
  reservationMismatchCount:string;transferMismatchCount:string;orphanTransferEventCount:string;
  locations:{locationId:string;locationName:string;kind:string;physicalBase:string;reservedBase:string;
    eventPhysicalBase:string;eventReservedBase:string;claimedBase:string;hasBalance:boolean;balanced:boolean}[];
};
const issueLabels:Record<string,string>={
  NOT_ACTIVE_TRACKED_STOCK:'ACTIVE tracked inventory নয়',
  NO_LOCATION_EVIDENCE:'লোকেশনের প্রমাণ পাওয়া যায়নি',
  GLOBAL_PHYSICAL_MISMATCH:'Global stock বনাম location + transit অমিল',
  ORIGINAL_MOVEMENT_MISMATCH:'Original stock movement অমিল',
  GLOBAL_RESERVATION_MISMATCH:'Global reservation অমিল',
  LOCATION_EVIDENCE_MISMATCH:'লোকেশনভিত্তিক event / reservation অমিল',
  ORIGINAL_RESERVATION_MISMATCH:'Original invoice reservation অমিল',
  TRANSFER_EVENT_MISMATCH:'Transfer event অমিল'
};
/** Diagnostic only; does not adjust, approve, reconstruct or activate stock. */
export function G16StockReconciliation({products,load}:{
  products:readonly {id:string;name:string}[];load:(id:string)=>Promise<Result>
}){
  const [productId,setProductId]=useState('');
  const [result,setResult]=useState<Result|null>(null);
  const [pending,setPending]=useState(false),[error,setError]=useState('');
  async function inspect(){
    if(pending||!productId)return;
    setPending(true);setResult(null);setError('');
    try{setResult(await load(productId));}
    catch(e){setError((e as Error).message);}
    finally{setPending(false);}
  }
  return <section className="g16-panel" aria-label="Stock reconciliation">
    <h2>স্টক রিকনসিলিয়েশন</h2>
    <p className="g16-muted">মূল রেকর্ডের সঙ্গে তুলনা; কোনো মজুত পরিবর্তন, opening certification বা অনুমোদন নয়।</p>
    <form onSubmit={e=>{e.preventDefault();void inspect();}}>
      <label>পণ্য নির্বাচন<select value={productId} disabled={pending} required onChange={e=>{
        setProductId(e.target.value);setResult(null);setError('');
      }}><option value="">পণ্য নির্বাচন করুন</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <button className="primary" disabled={pending||!productId}>{pending?'যাচাই চলছে':'স্টক মিলিয়ে দেখুন'}</button>
    </form>
    {error&&<p className="g16-error" role="alert">{error}</p>}
    {result&&<>
      <p role="status" className={result.balanced?'g16-notice':'g16-warning'}>
        {result.balanced?'Aggregate evidence মিলে গেছে':'অমিল / অসম্পূর্ণ প্রমাণ পাওয়া গেছে'} · {result.authorityMode} · Epoch {result.epoch}
      </p>
      <div className="g16-summary">
        <div><strong>Global stock</strong><span>{result.globalPhysicalBase} {result.unitCode}</span></div>
        <div><strong>Original movement</strong><span>{result.originalMovementBase}</span></div>
        <div><strong>Location stock</strong><span>{result.locationPhysicalBase}</span></div>
        <div><strong>In transit</strong><span>{result.inTransitBase}</span></div>
        <div><strong>Reserved (global / location)</strong><span>{result.globalReservedBase} / {result.locationReservedBase}</span></div>
        <div><strong>Reserved (claim / invoice)</strong><span>{result.claimedBase} / {result.originalReservedBase}</span></div>
      </div>
      {!!result.issues.length&&<ul>{result.issues.map(i=><li key={i}>{issueLabels[i]??i}</li>)}</ul>}
      <div className="g16-summary">{result.locations.map(l=><div key={l.locationId}>
        <strong>{l.locationName} · {l.kind}</strong><span>{l.hasBalance===false?'মূল লোকেশন ব্যালেন্স অনুপস্থিত':l.balanced?'মিলেছে':'অমিল'}</span>
        <span>Physical {l.physicalBase} / Event {l.eventPhysicalBase}</span>
        <span>Reserved {l.reservedBase} / Event {l.eventReservedBase} / Claim {l.claimedBase}</span>
      </div>)}</div>
    </>}
  </section>;
}
