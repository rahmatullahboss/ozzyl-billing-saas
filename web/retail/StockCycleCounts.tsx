import React,{useEffect,useRef,useState} from 'react';
import {baseUnitsToQuantity,formatStockQuantity,quantityToBaseUnits,type UnitCode} from '../../shared/quantity-units.js';
import {useLanguage} from '../i18n.js';

type Product={id:string;name:string;unitCode?:UnitCode};
type Snapshot={productId:string;name:string;unitCode:UnitCode;
  physicalBaseUnits:string;reservedBaseUnits:string;availableBaseUnits:string;stockRevision:string;locationId?:string;locationName?:string};
type LocationChoice={id:string;name:string};
type SnapshotReply=Snapshot|{g16Active:true;locations:LocationChoice[]};
type Count={id:string;productId:string;productName:string;unitCode:UnitCode;stockRevision:string;
  observedBaseUnits:string;reservedBaseUnits:string;countedBaseUnits:string;
  varianceBaseUnits:string;reason:string|null;status:'PENDING'|'APPROVED'|'REJECTED';
  createdAt:string;stockMovementId:string|null;locationId?:string|null;locationName?:string|null;localObservedBaseUnits?:string|null;localCountedBaseUnits?:string|null};
type Pending={action:'submit'|'approve'|'reject';key:string;target:string;body:unknown};
async function request<T>(shopId:string,method:'GET'|'POST',path:string,body?:unknown,key?:string):Promise<T>{
  const response=await fetch('/api/shops/'+shopId+'/stock-counts'+path,{
    method,credentials:'same-origin',headers:{'content-type':'application/json',
      'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw Object.assign(new Error(data.code||'CYCLE_COUNT_FAILED'),
    {status:response.status,code:data.code});
  return data as T;
}
const enUnitLabel:Record<UnitCode,string>={PCS:'pcs',KG:'kg',G:'g',L:'L',ML:'mL',M:'m',CM:'cm'};
const labels={
  bn:{
    close:'বন্ধ',loading:'স্টক ও গণনার ইতিহাস লোড হচ্ছে…',
    physical:'সিস্টেমে মোট মজুত',reserved:'অর্ডারে সংরক্ষিত',
    available:'এখন বিক্রয়যোগ্য',intro:'শারীরিক গণনা জমা দিলে স্টক সঙ্গে সঙ্গে বদলাবে না। OWNER অনুমোদনে পার্থক্য Audit-এ লেখা হবে।',
    counted:'শারীরিক গণনায় পাওয়া',variance:'সিস্টেমের সঙ্গে পার্থক্য',
    reason:'পার্থক্যের কারণ (পার্থক্য থাকলে প্রয়োজন)',
    reasonInput:'গণনার পার্থক্যের কারণ',reasonPlaceholder:'যেমন: ভাঙা পণ্য বা অতিরিক্ত গণনা',
    reserveWarning:'-এর নিচে physical count অনুমোদন করা যাবে না।',
    saving:'সংরক্ষণ হচ্ছে…',submit:'গণনা জমা দিন',
    history:'গণনার ইতিহাস ও অনুমোদন',empty:'এই পণ্যের কোনো Count নেই।',
    pending:'অনুমোদনের অপেক্ষায়',approved:'অনুমোদিত',rejected:'প্রত্যাখ্যাত',
    system:'সিস্টেমে',count:'গণনায়',difference:'পার্থক্য',detailReason:'কারণ',
    approve:'গণনা অনুমোদন করুন',reject:'প্রত্যাখ্যান',
    rejectReason:'প্রত্যাখ্যানের কারণ',confirmReject:'প্রত্যাখ্যান নিশ্চিত করুন',
    more:'আরও গণনা দেখুন',submitDone:'গণনা জমা হয়েছে; অনুমোদনের আগে স্টক বদলায়নি',
    approveDone:'গণনা অনুমোদিত হয়েছে; স্টক অডিটসহ আপডেট হয়েছে',
    rejectDone:'গণনা প্রত্যাখ্যাত হয়েছে; স্টক অপরিবর্তিত',
    error:'Cycle Count সম্পন্ন হয়নি; তথ্য পুনরায় যাচাই করুন',
    unauthorized:'এই দোকানে Cycle Count করার অনুমতি নেই',
    stale:'স্টক বা রিজার্ভেশন বদলেছে; আবার গণনা করুন'
  },
  en:{
    close:'Close',loading:'Loading stock and count history…',
    physical:'Physical stock in system',reserved:'Reserved for orders',
    available:'Currently available',intro:'Submitting a physical count does not immediately change stock. Owner approval records the difference in the audit trail.',
    counted:'Physically counted',variance:'Difference from system',
    reason:'Variance reason (required when quantities differ)',
    reasonInput:'Variance reason',reasonPlaceholder:'For example: damaged stock or extra units counted',
    reserveWarning:'cannot be approved below reserved physical stock.',
    saving:'Saving…',submit:'Submit count',
    history:'Count history and approvals',empty:'No counts for this product.',
    pending:'Pending approval',approved:'Approved',rejected:'Rejected',
    system:'System',count:'Counted',difference:'Difference',detailReason:'Reason',
    approve:'Approve count',reject:'Reject',
    rejectReason:'Rejection reason',confirmReject:'Confirm rejection',
    more:'Load more counts',submitDone:'Count submitted; stock remains unchanged until approval',
    approveDone:'Count approved; stock and audit trail updated',
    rejectDone:'Count rejected; stock remains unchanged',
    error:'Could not complete the count. Check the details and try again.',
    unauthorized:'Not authorized to count stock in this shop',
    stale:'Stock or reservations changed. Start a new count.'
  }
} as const;
const errorCodes=new Set(['FORBIDDEN','NOT_AUTHENTICATED','SUBSCRIPTION_EXPIRED',
  'COUNT_STOCK_STALE','COUNT_RESERVATION_STALE','COUNT_UNIT_CHANGED',
  'IDEMPOTENCY_MISMATCH','COUNT_RESOLVED','COUNT_NOT_FOUND',
  'INVALID_COUNT_CURSOR','COUNT_PRODUCT_UNTRACKED']);


export function StockCycleCounts({shopId,product,onClose,onCommitted}:{shopId:string;product:Product;
  onClose:()=>void;onCommitted:()=>void}){
  const {language}=useLanguage(),t=labels[language];
  const formatted=(base:string,unit:UnitCode)=>language==='bn'?
    formatStockQuantity(Number(base),unit):
    baseUnitsToQuantity(Number(base),unit)+' '+enUnitLabel[unit];
  function friendlyError(error:unknown){
    const code=(error as {code?:string})?.code;
    if(code==='NOT_AUTHENTICATED'||code==='FORBIDDEN'||code==='SUBSCRIPTION_EXPIRED')
      return t.unauthorized;
    if(code==='COUNT_STOCK_STALE'||code==='COUNT_RESERVATION_STALE'||
       code==='COUNT_UNIT_CHANGED')return t.stale;
    return code&&errorCodes.has(code)?t.error+' ('+code+')':t.error;
  }
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [locations,setLocations]=useState<LocationChoice[]|null>(null);
  const [locationId,setLocationId]=useState('');
  const [rows,setRows]=useState<Count[]>([]);
  const [nextCursor,setNextCursor]=useState<string|null>(null);
  const [counted,setCounted]=useState('');
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const [error,setError]=useState(''),[notice,setNotice]=useState<'PENDING'|'APPROVED'|'REJECTED'|''>('');
  const pending=useRef<Pending|null>(null);
  const posting=useRef(false);
  const currentSnapshot=useRef<string>('');
  const [rejectId,setRejectId]=useState<string|null>(null);
  const [rejectReason,setRejectReason]=useState('');
  async function reload(){
    setLoading(true);
    try{
      const [s,l]=await Promise.all([
        request<SnapshotReply>(shopId,'GET','/products/'+product.id+'/snapshot'+(locationId?'?locationId='+encodeURIComponent(locationId):'')),
        request<{counts:Count[];nextCursor:string|null}>(shopId,'GET','?limit=20&productId='+encodeURIComponent(product.id))
      ]);
      setRows(l.counts);setNextCursor(l.nextCursor);
      if('locations' in s){setLocations(s.locations);setSnapshot(null);return;}
      setSnapshot(s);if(!s.locationId)setLocations(null);
      const identity=s.productId+':'+(s.locationId??'')+':'+s.stockRevision+':'+s.physicalBaseUnits+':'+s.reservedBaseUnits;
      if(currentSnapshot.current!==identity){
        currentSnapshot.current=identity;
        setCounted(baseUnitsToQuantity(Number(s.physicalBaseUnits),s.unitCode));
        setReason('');
      }
    }catch(e){setSnapshot(null);setError((e as {code?:string}).code||'CYCLE_COUNT_FAILED');}
    finally{setLoading(false);}
  }
  useEffect(()=>{void reload();},[shopId,product.id,locationId]);
  async function loadMore(){
    if(!nextCursor||busy||loading)return;
    setLoading(true);setError('');
    try{
      const result=await request<{counts:Count[];nextCursor:string|null}>(
        shopId,'GET','?limit=20&productId='+encodeURIComponent(product.id)+
        '&cursor='+encodeURIComponent(nextCursor));
      setRows(old=>{
        const existing=new Set(old.map(row=>row.id));
        return [...old,...result.counts.filter(row=>!existing.has(row.id))];
      });
      setNextCursor(result.nextCursor);
    }catch(e){setError((e as {code?:string}).code||'CYCLE_COUNT_FAILED');}finally{setLoading(false);}
  }
  let variance:string|null=null;
  if(snapshot){
    try{variance=(BigInt(quantityToBaseUnits(counted,snapshot.unitCode))-
      BigInt(snapshot.physicalBaseUnits)).toString();}
    catch{/* invalid count is rejected by server */}
  }
  async function invoke(action:Pending['action'],target:string,body:unknown,path:string){
    if(busy||posting.current)return;
    let item=pending.current;
    if(item&&(item.action!==action||item.target!==target||JSON.stringify(item.body)!==JSON.stringify(body)))return;
    if(!item){item={action,target,body,key:crypto.randomUUID()};pending.current=item;}
    posting.current=true;setBusy(true);setError('');setNotice('');
    try{
      const result=await request<{status:string;countId:string;replayed:boolean;locationId?:string}>(shopId,'POST',path,item.body,item.key);
      const expectedStatus=action==='submit'?'PENDING':action==='approve'?'APPROVED':'REJECTED';
      if(result.status!==expectedStatus||!result.countId||(action!=='submit'&&result.countId!==target)||(action==='submit'&&snapshot?.locationId&&result.locationId!==snapshot.locationId))throw Error('COUNT_RESULT_UNVERIFIED');
      pending.current=null;
      setNotice(result.status==='PENDING'?'PENDING':
        result.status==='APPROVED'?'APPROVED':'REJECTED');
      setRejectId(null);setRejectReason('');
      await reload();
      if(result.status==='APPROVED')onCommitted();
    }catch(e){
      const status=(e as {status?:number}).status;
      if(status&&status>=400&&status<500&&status!==408&&status!==429){
        pending.current=null;
        await reload();
      }
      setError((e as {code?:string}).code||'CYCLE_COUNT_FAILED');
    }finally{posting.current=false;setBusy(false);}
  }
  function submit(event:React.FormEvent){
    event.preventDefault();
    if(!snapshot||loading||pending.current)return;
    const body={productId:product.id,...(snapshot.locationId?{locationId:snapshot.locationId}:{}),countedQuantity:counted.trim(),
      observedBaseUnits:snapshot.physicalBaseUnits,
      observedStockRevision:snapshot.stockRevision,
      reservedBaseUnits:snapshot.reservedBaseUnits,
      varianceReason:variance==='0'?null:reason.trim()};
    void invoke('submit',product.id,body,'');
  }
  return <div className="stock-modal-backdrop" role="dialog" aria-modal="true" aria-label="Cycle Count">
    <div className="stock-modal" style={{maxHeight:'90vh',overflowY:'auto',maxWidth:660}}>
      <div className="stock-modal-head"><h2>{product.name} — Cycle Count</h2>
        <button type="button" className="secondary" onClick={onClose} disabled={busy||!!pending.current}>{t.close}</button></div>
      {error&&<p role="alert" className="alert error">{friendlyError({code:error})}</p>}
      {notice&&<p role="status" className="alert success">{notice==='PENDING'?t.submitDone:notice==='APPROVED'?t.approveDone:t.rejectDone}</p>}
      {loading&&<p role="status">{t.loading}</p>}
      {locations&&<label>{language==='bn'?'গণনার লোকেশন':'Count location'}<select aria-label="Count location" value={locationId} disabled={busy||loading||!!pending.current} onChange={e=>{setSnapshot(null);setError('');setLocationId(e.target.value);}}><option value="">{language==='bn'?'লোকেশন নির্বাচন করুন':'Select location'}</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
      {pending.current&&!busy&&<button type="button" className="primary" onClick={()=>{const p=pending.current;if(p)void invoke(p.action,p.target,p.body,p.action==='submit'?'':'/'+p.target+'/'+p.action);}}>{language==='bn'?'একই অনুরোধ পুনরায় চেষ্টা করুন':'Retry same request'}</button>}
      {snapshot&&<><div className="tool-fields">
        <p>{t.physical}: <strong>{formatted(snapshot.physicalBaseUnits,snapshot.unitCode)}</strong></p>
        <p>{t.reserved}: <strong>{formatted(snapshot.reservedBaseUnits,snapshot.unitCode)}</strong></p>
        <p>{t.available}: <strong>{formatted(snapshot.availableBaseUnits,snapshot.unitCode)}</strong></p>
        <small>{t.intro}</small>
      </div>
      <form className="tool-fields" onSubmit={submit}>
        <label>{t.counted} ({snapshot.unitCode})
          <input type="number" aria-label={t.counted} min="0"
            max="1000000" step={snapshot.unitCode==='PCS'?'1':'0.001'} required
            disabled={busy||!!pending.current} value={counted} onChange={e=>setCounted(e.target.value)}/></label>
        {variance!==null&&<p>{t.variance}: <strong>
          {variance.startsWith('-')?'-':variance==='0'?'':'+'}{formatted(variance.replace('-',''),snapshot.unitCode)}</strong></p>}
        <label>{t.reason}
          <input aria-label={t.reasonInput} disabled={busy||!!pending.current} value={reason}
            minLength={variance==='0'?0:5} maxLength={300}
            required={variance!==null&&variance!=='0'}
            onChange={e=>setReason(e.target.value)}
            placeholder={t.reasonPlaceholder}/></label>
        {variance!==null&&BigInt(snapshot.reservedBaseUnits)>0n&&<small>
          {t.reserved} {formatted(snapshot.reservedBaseUnits,snapshot.unitCode)} {t.reserveWarning}</small>}
        <button type="submit" className="primary" disabled={busy||loading||!!pending.current||variance===null}>
          {busy?t.saving:t.submit}</button>
      </form></>}
      <hr/>
      <h3>{t.history}</h3>
      {rows.length===0&&!loading&&<p>{t.empty}</p>}
      {rows.map(row=><article className="panel" key={row.id} style={{padding:12,marginBottom:10}}>
        <p><strong>{row.status==='PENDING'?t.pending:row.status==='APPROVED'?t.approved:t.rejected}</strong>
          {' · '}{new Date(row.createdAt).toLocaleString(language==='bn'?'bn-BD':'en-GB')}</p>
        {row.locationId&&<p>{row.locationName??row.locationId}</p>}
        <p>{t.system} {formatted(row.localObservedBaseUnits??row.observedBaseUnits,row.unitCode)} → {t.count} {formatted(row.localCountedBaseUnits??row.countedBaseUnits,row.unitCode)}
          {' · '}{t.difference} {row.varianceBaseUnits.startsWith('-')?'-':'+'}{formatted(row.varianceBaseUnits.replace('-',''),row.unitCode)}</p>
        {row.reason&&<small>{t.detailReason}: {row.reason}</small>}
        {row.status==='PENDING'&&<div className="stock-modal-actions">
          <button type="button" className="primary" disabled={busy||!!pending.current}
            onClick={()=>void invoke('approve',row.id,{},'/'+row.id+'/approve')}>{t.approve}</button>
          <button type="button" className="secondary" disabled={busy||!!pending.current}
            onClick={()=>{setRejectId(row.id);setRejectReason('');}}>{t.reject}</button>
        </div>}
        {row.id===rejectId&&<form className="tool-fields" onSubmit={e=>{
          e.preventDefault();void invoke('reject',row.id,{reason:rejectReason.trim()},'/'+row.id+'/reject');
        }}>
          <label>{t.rejectReason}<input value={rejectReason} minLength={5} required
            aria-label={t.rejectReason} onChange={e=>setRejectReason(e.target.value)}/></label>
          <button className="secondary" disabled={busy}>{t.confirmReject}</button>
        </form>}
      </article>)}
      {nextCursor&&<button type="button" className="secondary" disabled={busy||loading} onClick={()=>void loadMore()}>{t.more}</button>}
    </div>
  </div>;
}
