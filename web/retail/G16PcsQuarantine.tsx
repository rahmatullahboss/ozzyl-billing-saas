import React,{useEffect,useState,useRef} from 'react';

type Loc={id:string;name:string;branchId:string|null;kind:string;active:boolean};
type Product={id:string;name:string};
type Event={id:string;productId:string;sourceLocationId:string;destinationLocationId:string;
  action:string;quantityBase:string;remainingBase:string;inspectionEvidence:string;recordedAt:string};
type Stock={productId:string;physicalBase:string;reservedBase:string;revision:string};
type Action='HOLD_DAMAGE'|'HOLD_EXPIRY'|'HOLD_INSPECTION'|'RELEASE'|'DISPOSE';
type Body={productId:string;sourceLocationId:string;destinationLocationId:string;action:Action;
  quantityBase:number;sourceRevision:number;destinationRevision:number;inspectionEvidence:string;originHoldId?:string;originTransferEventId?:string};
const labels:Record<string,string>={HOLD_DAMAGE:'ক্ষতিগ্রস্ত পণ্য',HOLD_EXPIRY:'মেয়াদোত্তীর্ণ পণ্য',HOLD_INSPECTION:'পরিদর্শনের জন্য আটক',RELEASE:'পরিদর্শনের পর মুক্ত',TRANSFER_HOLD:'স্থানান্তর থেকে আটক',DISPOSE:'স্থায়ীভাবে বাতিল'};
const actionChoices:Action[]=['HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION','RELEASE'];
async function json<T>(shopId:string,path:string,body?:Body,key?:string):Promise<T>{
  const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+path,{credentials:'same-origin',
    headers:{'x-ozzyl-client':'1',...(body?{'content-type':'application/json','idempotency-key':key!}:{})},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const data=await r.json();
  if(!r.ok)throw Object.assign(Error(data.code??'G16_NETWORK_ERROR'),{status:r.status});
  return data as T;
}
export function G16PcsQuarantine({shopId,locations,products,active,onChanged}:{
  shopId:string;locations:Loc[];products:readonly Product[];active:boolean;onChanged:()=>Promise<void>
}){
  const [disposalAvailable,setDisposalAvailable]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [available,setAvailable]=useState(false),[events,setEvents]=useState<Event[]>([]),[transferHolds,setTransferHolds]=useState<Event[]>([]);
  const [kind,setKind]=useState<Action>('HOLD_DAMAGE'),[product,setProduct]=useState('');
  const [source,setSource]=useState(''),[dest,setDest]=useState(''),[origin,setOrigin]=useState('');
  const [quantity,setQuantity]=useState('1'),[evidence,setEvidence]=useState('');
  const [pending,setPending]=useState(false),[retry,setRetry]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const attempt=useRef<{body:Body;key:string}|null>(null);
  const running=useRef(false);
  async function refresh(){
    const h=await json<{available:boolean;events:Event[];transferHolds?:Event[];disposalAvailable?:boolean}>(shopId,'/inventory-quarantine');
    setAvailable(h.available);setEvents(h.events);setTransferHolds(h.transferHolds??[]);setDisposalAvailable(h.disposalAvailable===true);
  }
  useEffect(()=>{let live=true;void json<{available:boolean;events:Event[];transferHolds?:Event[];disposalAvailable?:boolean}>(shopId,'/inventory-quarantine')
    .then(h=>{if(live){setAvailable(h.available);setEvents(h.events);setTransferHolds(h.transferHolds??[]);setDisposalAvailable(h.disposalAvailable===true);}})
    .catch(()=>{if(live)setAvailable(false);});return()=>{live=false;};},[shopId]);
  const disposal=kind==='DISPOSE';
  const release=kind==='RELEASE';
  const needsOrigin=release||disposal;
  const holds=[...events.filter(e=>['HOLD_DAMAGE','HOLD_INSPECTION',...(disposal?['HOLD_EXPIRY']:[])].includes(e.action)),...transferHolds].filter(e=>Number(e.remainingBase)>0);
  const hold=holds.find(e=>e.action+':'+e.id+':'+e.productId===origin);
  const from=needsOrigin?hold?.destinationLocationId??'':source;
  const to=disposal?from:release?hold?.sourceLocationId??'':dest;
  const sku=needsOrigin?hold?.productId??'':product;
  const location=locations.find(l=>l.id===from);
  const eligible=locations.filter(l=>l.active&&l.kind==='QUARANTINE'&&l.branchId===location?.branchId);
  async function submit(){
    if(running.current)return;
    running.current=true;setPending(true);setError('');setNotice('');
    try{
      if(!attempt.current){
        if(disposal&&(!disposalAvailable||!confirmed))throw Error('স্থায়ী stock reduction নিশ্চিত করুন।');
        if(!active||!sku||!from||!to||!/^([1-9][0-9]*)$/.test(quantity)||Number(quantity)>1000000000||evidence.trim().length<12)
          throw Error('সঠিক পণ্য, লোকেশন, পরিমাণ ও পরিদর্শনের প্রমাণ দিন।');
        const stock=async(id:string)=>(await json<{stock:Stock[]}>(shopId,'/inventory-locations/'+encodeURIComponent(id)+'/stock')).stock.find(s=>s.productId===sku);
        const [a,b]=await Promise.all([stock(from),stock(to)]);
        if(!a||!/^\d+$/.test(a.revision)||b&&!/^\d+$/.test(b.revision))throw Error('সর্বশেষ stock revision পাওয়া যায়নি।');
        attempt.current={key:crypto.randomUUID().replaceAll('-',''),body:{productId:sku,sourceLocationId:from,destinationLocationId:to,
          action:kind,quantityBase:Number(quantity),sourceRevision:Number(a.revision),destinationRevision:Number(b?.revision??0),
          inspectionEvidence:evidence.trim(),...(needsOrigin&&hold?(hold.action==='TRANSFER_HOLD'?{originTransferEventId:hold.id}:{originHoldId:hold.id}):{})}};
      }
      const a=attempt.current;
      const receipt=await json<{eventId?:string;action?:string;quantityBase?:number;stockMovementId?:string;valuationStatus?:string;moneyPosted?:boolean}>(shopId,'/inventory-quarantine',a.body,a.key);
      if(!receipt.eventId||receipt.action!==a.body.action||receipt.quantityBase!==a.body.quantityBase||(a.body.action==='DISPOSE'&&(!receipt.stockMovementId||receipt.moneyPosted!==false||receipt.valuationStatus!=='REVIEW_REQUIRED')))
        throw Error('সঠিক receipt নিশ্চিত হয়নি। একই অনুরোধ পুনরায় পাঠান।');
      attempt.current=null;setRetry(false);setEvidence('');setConfirmed(false);setNotice(a.body.action==='DISPOSE'?'স্থায়ী stock reduction নথিভুক্ত হয়েছে। Cost valuation review প্রয়োজন; টাকা পোস্ট হয়নি।':'Stock custody নথিভুক্ত হয়েছে।');
      try{await Promise.all([refresh(),onChanged()]);}catch{setNotice('নথিভুক্ত হয়েছে; সর্বশেষ তথ্যের জন্য রিফ্রেশ করুন।');}
    }catch(e){
      const status=(e as {status?:number}).status;
      if(status&&status>=400&&status<500&&status!==408&&status!==429){attempt.current=null;setRetry(false);}
      else if(attempt.current)setRetry(true);
      setError((e as Error).message);
    }finally{running.current=false;setPending(false);}
  }
  if(!available)return null;
  const disabled=pending||retry||!active;
  const productName=(id:string)=>products.find(p=>p.id===id)?.name??id;
  const locName=(id:string)=>locations.find(l=>l.id===id)?.name??id;
  return <section className="g16-panel" aria-label="PCS quarantine management">
    <h2>ক্ষতিগ্রস্ত / মেয়াদোত্তীর্ণ স্টক ও কোয়ারেন্টাইন</h2>
    <p className="g16-muted">সাধারণ PCS পণ্য; বিক্রয়যোগ্য মজুত থেকে পৃথক রাখা হবে। Hold ও release-এ global stock পরিবর্তন নয়। স্থায়ী disposal-এ stock কমবে; মূল্যায়ন পর্যালোচনা প্রয়োজন। Expiry hold বিক্রয়যোগ্য করা যাবে না।</p>
    {!active&&<p className="g16-warning">ACTIVE stock authority প্রয়োজন।</p>}
    <form className="g16-request-form" onSubmit={e=>{e.preventDefault();void submit();}}>
      <label>কোয়ারেন্টাইন কার্যক্রম<select value={kind} disabled={disabled} onChange={e=>{setKind(e.target.value as Action);setOrigin('');setConfirmed(false);}}>
        {[...actionChoices,...(disposalAvailable?['DISPOSE' as const]:[])].map(id=><option value={id} key={id}>{labels[id]}</option>)}
      </select></label>
      {needsOrigin?<label className="g16-wide">মূল hold নির্বাচন<select required value={origin} disabled={disabled} onChange={e=>{setOrigin(e.target.value);setConfirmed(false);}}>
        <option value="">পরিদর্শিত hold নির্বাচন করুন</option>
        {holds.map(e=>{const k=e.action+':'+e.id+':'+e.productId;return <option key={k} value={k}>{labels[e.action]} · {productName(e.productId)} · {locName(e.destinationLocationId)} · বাকি {e.remainingBase}</option>;})}
      </select></label>:<>
        <label>কোয়ারেন্টাইন পণ্য<select required value={product} disabled={disabled} onChange={e=>setProduct(e.target.value)}>
          <option value="">পণ্য নির্বাচন</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>মূল স্টক লোকেশন<select required value={source} disabled={disabled} onChange={e=>{setSource(e.target.value);setDest('');}}>
          <option value="">লোকেশন নির্বাচন</option>{locations.filter(l=>l.active&&l.kind!=='QUARANTINE').map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label>আটক স্টক লোকেশন<select required value={dest} disabled={disabled} onChange={e=>setDest(e.target.value)}>
          <option value="">লোকেশন নির্বাচন</option>{eligible.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      </>}
      <label>আটক / মুক্ত পরিমাণ<input required inputMode="numeric" value={quantity} disabled={disabled} onChange={e=>setQuantity(e.target.value)}/></label>
      <label className="g16-wide">পরিদর্শনের প্রমাণ<input required minLength={12} maxLength={1000} value={evidence} disabled={disabled} onChange={e=>setEvidence(e.target.value)}/></label>
      {needsOrigin&&hold&&<p className="g16-muted g16-wide">{locName(from)}{disposal?' · স্থায়ীভাবে বাতিল':' → '+locName(to)} · বাকি {hold.remainingBase}</p>}
      {disposal&&<label className="g16-wide"><input type="checkbox" checked={confirmed} disabled={disabled} onChange={e=>setConfirmed(e.target.checked)}/> প্রকৃত পণ্য স্থায়ীভাবে সরানো হয়েছে; পুনরায় বিক্রি হবে না।</label>}
      <button type="submit" className="primary" disabled={pending||(!retry&&(!active||!sku||!from||!to||(disposal&&!confirmed)))}>{pending?'নথিভুক্ত হচ্ছে':retry?'একই অনুরোধ পুনরায় পাঠান':disposal?'স্থায়ীভাবে স্টক বাতিল করুন':release?'পরিদর্শিত স্টক মুক্ত করুন':'কোয়ারেন্টাইনে রাখুন'}</button>
    </form>
    {error&&<p role="alert" className="g16-error">{error}</p>}
    {notice&&<p role="status" className="g16-notice">{notice}</p>}
    <details><summary>অপরিবর্তনীয় custody history</summary><div className="g16-scroll"><table>
      <thead><tr><th>পণ্য</th><th>কার্যক্রম</th><th>পরিমাণ</th><th>অবশিষ্ট hold</th><th>লোকেশন</th><th>প্রমাণ</th></tr></thead>
      <tbody>{[...events,...transferHolds].map(e=><tr key={e.action+':'+e.id+':'+e.productId}><td>{productName(e.productId)}</td><td>{labels[e.action]}</td><td>{e.quantityBase}</td>
        <td>{['RELEASE','DISPOSE'].includes(e.action)?'—':e.remainingBase}</td><td>{locName(e.sourceLocationId)} → {locName(e.destinationLocationId)}</td><td>{e.inspectionEvidence}</td></tr>)}</tbody>
    </table></div></details>
  </section>;
}
