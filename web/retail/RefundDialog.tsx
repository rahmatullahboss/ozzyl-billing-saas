import {RefundPaymentAllocationFields,allocationPayload,emptyAllocation} from './RefundPaymentAllocation.js';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {OrderRequestError,returnTrackedOrder,trackedReturnAvailability,trackedQuantityMilli,newOrderKey,getCollectionContext,buildTrackedRefundSource,verifyG16FullReturnStock,type CollectionContext,
  type TrackedOrderDetailResponse,type TrackedReturnInput,type TrackedReturnRecord,
  type OriginalReturnEmiSelection} from '../order-delivery-api.js';
import './refund-dialog.css';
import {SerialSelection} from '../SerialSelection.js';
import {ReturnEmiApproval} from './ReturnEmiApproval.js';
import {formatReturnStockCounts} from './return-stock-summary.js';
import {useLanguage,translate,getStoredLanguage} from '../i18n.js';

import {verifyImmediateRefundAllocations,type OriginalPaymentAllocation} from './immediate-refund-allocation-evidence.js';
type ImmediatePaymentSource=OriginalPaymentAllocation&{method:string};
export type RefundView={
  id:string;invoiceId:string;status:'REFUNDED';amountMinor:number;
  method:'CASH'|'MANUAL_MOBILE'|'MANUAL_BANK';
  reason:string;reference:string|null;recordedAt:string;
  recordedOnly:true;externalReversalExecuted:false;replayed?:boolean;
  paymentAllocations?:OriginalPaymentAllocation[];paymentAllocationStatus?:'COMPLETE'|'UNKNOWN_OR_INCOMPLETE';
};
type RefundDialogProps={
  open:boolean;shopId:string;invoiceId:string;invoiceNumber:string;
  status:string;totalMinor:number;role:'OWNER'|'CASHIER';
  onClose:()=>void;onRecorded:(record:RefundView)=>void;
};
const money=(minor:number)=>{
  if(!Number.isSafeInteger(minor)||minor<0)return translate('refund.unverified',getStoredLanguage());
  const exact=BigInt(minor);
  return '৳'+(exact/100n).toLocaleString('en-BD')+'.'+(exact%100n).toString().padStart(2,'0');
};
// Keep focus inside the financial dialog and restore the entry action on close.
export function useRefundFocus(open:boolean,locked:boolean,onClose:()=>void){
  const dialog=useRef<HTMLElement|null>(null);
  const state=useRef({locked,onClose});state.current={locked,onClose};
  useEffect(()=>{
    if(!open)return;
    const previous=document.activeElement as HTMLElement|null;
    dialog.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    function keyboard(event:KeyboardEvent){
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        if(!state.current.locked)state.current.onClose();
      }
      if(event.key!=='Tab')return;
      const fields=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')??[]);
      const first=fields[0],last=fields.at(-1);
      if(!first){event.preventDefault();dialog.current?.focus();return;}
      if(event.shiftKey&&(document.activeElement===first||!dialog.current?.contains(document.activeElement))){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&(document.activeElement===last||!dialog.current?.contains(document.activeElement))){event.preventDefault();first.focus();}
    }
    document.addEventListener('keydown',keyboard,true);
    return()=>{document.removeEventListener('keydown',keyboard,true);previous?.focus();};
  },[open]);
  return dialog;
}
class RefundRequestError extends Error{
  constructor(message:string,readonly status:number){super(message);}
}
const head={'content-type':'application/json','x-ozzyl-client':'1'};
async function api<T>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url,{...init,credentials:'same-origin',
    headers:{...head,...init?.headers},cache:'no-store'});
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new RefundRequestError((typeof body.message==='string'?body.message:translate('refund.requestFailed',getStoredLanguage()))+(typeof body.code==='string'?' ('+body.code+')':''),response.status);
  return body as T;
}

// An HTTP 2xx alone does not prove a financial write belongs to this invoice.
// If the response is incomplete/mismatched, preserve the original key and retry.

function validRefundResponse(value:unknown,expected:{
  invoiceId:string;amountMinor:number;method:RefundView['method'];
  reason:string;reference:string|null;originalPayments?:readonly OriginalPaymentAllocation[];
}):value is RefundView{
  if(!value||typeof value!=='object')return false;
  const response=value as Partial<RefundView>;
  return typeof response.id==='string'&&response.id.length>0&&
    response.invoiceId===expected.invoiceId&&response.status==='REFUNDED'&&
    response.amountMinor===expected.amountMinor&&response.method===expected.method&&
    response.reason===expected.reason&&response.reference===expected.reference&&
    typeof response.recordedAt==='string'&&Number.isFinite(Date.parse(response.recordedAt))&&
    response.recordedOnly===true&&response.externalReversalExecuted===false&&
    (response.replayed===undefined||typeof response.replayed==='boolean')&&
    (expected.originalPayments===undefined||(response.paymentAllocationStatus==='COMPLETE'&&verifyImmediateRefundAllocations(response.paymentAllocations,expected.originalPayments,expected.amountMinor)));
}

export function RefundDialog({open,shopId,invoiceId,invoiceNumber,status,totalMinor,role,onClose,onRecorded}:RefundDialogProps){
  const {t,language}=useLanguage();
  const [reason,setReason]=useState('');
  const [reference,setReference]=useState('');
  const [method,setMethod]=useState<RefundView['method']>('CASH');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  // Serial evidence errors remain visible while the user edits reason/payment.
  // They cannot be cleared by retry-key reset; the lookup must succeed first.
  const [serialError,setSerialError]=useState('');
  const [serialLines,setSerialLines]=useState<Array<{invoiceLineId:string;productId:string;description:string;quantity:string;serialCount:number}>>([]);
  const [serialByLine,setSerialByLine]=useState<Record<string,string[]>>({});
  const [serialReady,setSerialReady]=useState(false);
  const g16Ui=import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true';
  type ImmediateLine={invoiceLineId:string;productId:string;description:string;quantity:string;sourceLocationId:string;locationName:string;serialCount:number;packCount:number};
  type ImmediateContext={active:boolean;eligible?:boolean;lines?:ImmediateLine[];damagedPackAvailable?:boolean;mixedPackAvailable?:boolean;allocationRequired?:boolean;allocationBlocker?:string;originalPayments?:ImmediatePaymentSource[]};
  const [original,setOriginal]=useState<ImmediateContext|null>(null);
  const [damaged,setDamaged]=useState<Record<string,string>>({});
  const [damagedSelected,setDamagedSelected]=useState<Record<string,boolean>>({});
  const [mixedSelected,setMixedSelected]=useState<Record<string,boolean>>({});
  const damagedKeys=(lineId:string)=>(damaged[lineId]??'').split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean);
  const [refundContext,setRefundContext]=useState<CollectionContext|null>(null),[refundBranch,setRefundBranch]=useState('');
  const [inspections,setInspections]=useState<Record<string,boolean>>({});
  const immediate=original?.active===true;
  const frozen=useRef<{body:string;requested:{invoiceId:string;amountMinor:number;method:RefundView['method'];reason:string;reference:string|null;originalPayments?:readonly OriginalPaymentAllocation[]}}|null>(null);
  const key=useRef<string|null>(null);
  const sending=useRef(false);
  const locked=busy||Boolean(key.current);
  const dialog=useRefundFocus(open,locked,onClose);
  useEffect(()=>{
    let active=true;
    setSerialLines([]);setSerialByLine({});setSerialReady(false);setSerialError('');setOriginal(null);setRefundContext(null);setRefundBranch('');setInspections({});setDamaged({});setDamagedSelected({});setMixedSelected({});frozen.current=null;
    if(open){
      setReason('');setReference('');setMethod('CASH');setConfirmed(false);setError('');key.current=null;
      void (async()=>{
        if(g16Ui){
          const context=await api<ImmediateContext>('/api/shops/'+encodeURIComponent(shopId)+'/bills/'+encodeURIComponent(invoiceId)+'/refund-context');
          if(!active)return;
          setOriginal(context);
          if(context.active){
            if(context.eligible){const c=await getCollectionContext(shopId);if(!active)return;setRefundContext(c);}
            setSerialReady(true);return;
          }
        }
        const result=await api<{lines:typeof serialLines}>('/api/shops/'+encodeURIComponent(shopId)+'/warranty/invoice-serial-lines?invoiceId='+encodeURIComponent(invoiceId));
        if(active){setSerialLines(result.lines);setSerialReady(true);}
      })().catch(e=>{if(active)setSerialError((e as Error).message);});
    }
    return()=>{active=false;};
  },[open,shopId,invoiceId]);
  if(!open)return null;
  const allocationReady=!original?.allocationRequired||verifyImmediateRefundAllocations(original.originalPayments,original.originalPayments??[],totalMinor);
  const eligible=allocationReady&&status==='POSTED'&&Number.isSafeInteger(totalMinor)&&totalMinor>0&&(!g16Ui||original!==null)&&(!immediate||(role==='OWNER'&&original?.eligible===true&&refundContext?.active===true));
  const originalLines=original?.lines??[];
  const damageReady=(l:ImmediateLine)=>{
    if(!damagedSelected[l.invoiceLineId])return true;
    const keys=damagedKeys(l.invoiceLineId),count=keys.length,factor=l.serialCount/l.packCount;
    const quantityOK=mixedSelected[l.invoiceLineId]
      ?original?.mixedPackAvailable===true&&Number.isSafeInteger(factor)&&factor>0&&count>=factor&&count<l.serialCount&&count%factor===0
      :count===l.serialCount;
    return quantityOK&&new Set(keys.map(x=>x.toUpperCase())).size===count&&keys.every(x=>x.length>=4&&x.length<=120);
  };
  const inspectionReady=!immediate||originalLines.every(l=>inspections[l.invoiceLineId]===true&&((l.packCount||l.serialCount)===0||(serialByLine[l.invoiceLineId]?.length??0)===(l.packCount||l.serialCount))&&damageReady(l));
  const sourceReady=!immediate||(method==='CASH'?!!refundContext?.shift:!!refundContext?.branches.some(b=>b.id===refundBranch));
  function resetKey(){key.current=null;frozen.current=null;setError('');}
  async function submit(event:FormEvent){
    event.preventDefault();
    if((!key.current&&!eligible)||reason.trim().length<4||!confirmed||sending.current||!serialReady)return;
    if(!frozen.current&&immediate&&(!inspectionReady||!sourceReady)){setError(language==='bn'?'প্রকৃত ফেরত লোকেশন, শাখা এবং সব আসল প্যাক বা সিরিয়াল নিশ্চিত করুন।':'Confirm the original receiving shelf, refund branch and every exact inspected pack or serial.');return;}
    if(!immediate&&serialLines.some(l=>serialByLine[l.invoiceLineId]?.length!==l.serialCount)){
      setError('Select every original sold serial before recording this refund.');return;
    }
    sending.current=true;
    if(!key.current)key.current=crypto.randomUUID();
    setBusy(true);setError('');
    try{
      if(!frozen.current){
        const requested={invoiceId,amountMinor:totalMinor,method,reason:reason.trim(),reference:reference.trim()||null,
          ...(original?.allocationRequired?{originalPayments:original.originalPayments!.map(({paymentId,amountMinor})=>({paymentId,amountMinor}))}:{})};
        const source=immediate?buildTrackedRefundSource(method,refundContext,refundBranch):{};
        const body=JSON.stringify({confirmed:true,reason:requested.reason,method,expectedAmountMinor:totalMinor,
          ...(immediate?{...source,receivedItems:originalLines.map(l=>({invoiceLineId:l.invoiceLineId,returnLocationId:l.sourceLocationId,inspected:true,
             ...(l.packCount?{physicalPackIds:serialByLine[l.invoiceLineId],...(damagedSelected[l.invoiceLineId]?{damagedPackSerialNumbers:damagedKeys(l.invoiceLineId),...(mixedSelected[l.invoiceLineId]?{intactSealsInspected:true}:{})}:{intactSealsInspected:true})}:l.serialCount?{serialNumbers:serialByLine[l.invoiceLineId]}:{})}))}:{}),
          ...(!immediate&&serialLines.length?{receivedSerials:serialLines.map(l=>({invoiceLineId:l.invoiceLineId,serialNumbers:serialByLine[l.invoiceLineId]??[],inspected:true}))}:{}),
          ...(requested.reference?{reference:requested.reference}:{})});
        frozen.current={requested,body};
      }
      const {requested,body}=frozen.current;
      const result=await api<unknown>(`/api/shops/${encodeURIComponent(shopId)}/bills/${encodeURIComponent(invoiceId)}/refund`,{
        method:'POST',headers:{'idempotency-key':key.current},body
      });
      if(!validRefundResponse(result,requested))
        throw new Error(t('refund.resultInvalid'));
      key.current=null;frozen.current=null;
      onRecorded(result);
    }catch(e){
      if(e instanceof RefundRequestError&&e.status>=400&&e.status<500&&e.status!==408){key.current=null;frozen.current=null;}
      setError((e instanceof Error?e.message:t('refund.failed'))+(key.current?' — '+t('refund.uncertain'):''));
    }finally{sending.current=false;setBusy(false);}
  }
  return <div className="retail-refund-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!locked)onClose();}}>
    <section ref={dialog} tabIndex={-1} className="retail-refund-dialog" role="dialog" aria-modal="true" aria-labelledby="retail-refund-title">
      <header className="retail-refund-head">
        <h2 id="retail-refund-title">{t('refund.fullTitle')}</h2>
        <button type="button" onClick={onClose} disabled={locked} aria-label={t('common.close')}>×</button>
      </header>
      <div className="retail-refund-invoice">
        <span>{t('refund.bill')} #{invoiceNumber}</span><strong>{money(totalMinor)}</strong>
      </div>
      <p className="retail-refund-notice">{t('refund.recordOnly')} {t('refund.noAuto')} {t('refund.afterPaid')}</p>
      <form onSubmit={submit}>
        <label>{t('refund.method')}
          <select value={method} onChange={e=>{setMethod(e.target.value as RefundView['method']);resetKey();}} disabled={locked}>
            <option value="CASH">{t('refund.cash')}</option>
            <option value="MANUAL_MOBILE">{t('refund.mobile')}</option>
            <option value="MANUAL_BANK">{t('refund.bank')}</option>
          </select>
        </label>
        <label>{t('refund.reason')} <span aria-hidden="true">*</span>
          <textarea data-autofocus minLength={4} maxLength={300} rows={2} required value={reason}
            onChange={e=>{setReason(e.target.value);resetKey();}} disabled={locked}
            placeholder={t('refund.reasonHint')}/>
        </label>
        <label>{t('refund.reference')}
          <input value={reference} maxLength={120} disabled={locked}
            onChange={e=>{setReference(e.target.value);resetKey();}}
            placeholder={t('refund.referenceHint')}/>
        </label>
        {immediate&&<>
          {original?.allocationBlocker&&<p role="alert">{language==='bn'?'মূল পেমেন্টের শাখা, আদায়কারী, সময় বা পরিমাণের প্রমাণ অসম্পূর্ণ। অর্থের ইতিহাস যাচাই ছাড়া রিফান্ড করা যাবে না।':'Original payment provenance is incomplete. Refund is blocked pending verified financial history.'}</p>}
          {original?.allocationRequired&&!!original.originalPayments?.length&&<div className="retail-refund-notice"><strong>{language==='bn'?'মূল পেমেন্ট বরাদ্দ':'Original payment allocation'}</strong>{original.originalPayments.map(p=><p key={p.paymentId}>{p.method==='CASH'?t('refund.cash'):p.method==='MANUAL_BANK'?t('refund.bank'):t('refund.mobile')}: {money(p.amountMinor)}</p>)}</div>}
          {method==='CASH'?<p>{language==='bn'?'রিফান্ড ক্যাশ শিফট':'Refund cash shift'}: {refundContext?.shift?.id??'—'}</p>:<label>{language==='bn'?'রিফান্ড শাখা':'Refund branch'}<select aria-label="Refund branch" value={refundBranch} disabled={locked} onChange={e=>{setRefundBranch(e.target.value);setConfirmed(false);resetKey();}}><option value="">{language==='bn'?'প্রকৃত শাখা নির্বাচন করুন':'Select actual branch'}</option>{refundContext?.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          {originalLines.map(line=><div key={line.invoiceLineId} className="retail-partial-line">
            <strong>{line.description} · {line.quantity}</strong>
            <label className="retail-refund-check"><input type="checkbox" checked={inspections[line.invoiceLineId]===true} disabled={locked} onChange={e=>{setInspections(prev=>({...prev,[line.invoiceLineId]:e.target.checked}));setConfirmed(false);resetKey();}}/> {mixedSelected[line.invoiceLineId]?(language==='bn'?'ক্ষতিগ্রস্ত প্যাকের সব সিরিয়াল এবং অন্য প্যাকের অক্ষত সিল সরাসরি যাচাই করেছি':'Witnessed every damaged pack member and verified intact seals on all remaining packs'):damagedSelected[line.invoiceLineId]?(language==='bn'?'মূল বিক্রয় সূত্র যাচাই ও ক্ষতিগ্রস্ত পণ্য গ্রহণ করেছি; স্টকে ফিরবে না':'Original sale source verified and damaged goods received; no restock'):(language==='bn'?'গ্রহণ ও পরিদর্শন সম্পন্ন':'Received and inspected at')} {line.locationName}{line.packCount&&!damagedSelected[line.invoiceLineId]?(language==='bn'?' · আসল সিল অক্ষত':' · Original seals intact'):''}</label>
            {line.packCount>0&&original?.damagedPackAvailable&&<><label>{language==='bn'?'প্যাকের অবস্থা':'Pack condition'}<select disabled={locked} value={mixedSelected[line.invoiceLineId]?'MIXED':damagedSelected[line.invoiceLineId]?'DAMAGED':'INTACT'} onChange={e=>{setMixedSelected(p=>({...p,[line.invoiceLineId]:e.target.value==='MIXED'}));setDamagedSelected(p=>({...p,[line.invoiceLineId]:e.target.value!=='INTACT'}));setInspections(p=>({...p,[line.invoiceLineId]:false}));setConfirmed(false);resetKey();}}><option value="INTACT">{language==='bn'?'অক্ষত সিল':'Intact seals'}</option><option value="DAMAGED">{language==='bn'?'ক্ষতিগ্রস্ত — স্টকে ফিরবে না':'Damaged — no restock'}</option>{original?.mixedPackAvailable&&line.packCount>1&&<option value="MIXED">{language==='bn'?'কিছু অক্ষত, কিছু ক্ষতিগ্রস্ত':'Mixed intact and damaged packs'}</option>}</select></label>{damagedSelected[line.invoiceLineId]&&<p>{language==='bn'?'পণ্য আলাদা রাখুন। রিফান্ডের পরে কোয়ারেন্টাইন স্ক্রিনে প্রকৃত অবস্থান এবং নিষ্পত্তি রেকর্ড করুন।':'Keep goods separate. Record physical hold and disposal in the quarantine workspace after refund.'}</p>}{damagedSelected[line.invoiceLineId]&&<label>{mixedSelected[line.invoiceLineId]?(language==='bn'?'শুধু ক্ষতিগ্রস্ত প্যাকের সব সিরিয়াল':'All serials of damaged packs only'):(language==='bn'?'প্রত্যক্ষভাবে যাচাই করা সব সিরিয়াল':'All physically witnessed serials')} ({mixedSelected[line.invoiceLineId]?'< '+line.serialCount:line.serialCount})<textarea disabled={locked} value={damaged[line.invoiceLineId]??''} onChange={e=>{setDamaged(p=>({...p,[line.invoiceLineId]:e.target.value}));setConfirmed(false);resetKey();}}/></label>}</>}
            {(line.packCount>0||line.serialCount>0)&&<SerialSelection shopId={shopId} productId={line.productId} invoiceLineId={line.invoiceLineId} state="DELIVERED" packInvoice={line.packCount>0} quantity={String(line.packCount||line.serialCount)} value={serialByLine[line.invoiceLineId]??[]} disabled={locked} label={line.description+' · '+(line.packCount?'Original returned packs':'Original returned serials')} onChange={ids=>{setSerialByLine(prev=>({...prev,[line.invoiceLineId]:ids}));setConfirmed(false);resetKey();}}/>}
          </div>)}
        </>}
        {!immediate&&serialLines.map(line=><SerialSelection key={line.invoiceLineId} shopId={shopId}
          productId={line.productId} invoiceLineId={line.invoiceLineId} state="DELIVERED"
          quantity={String(line.serialCount)} value={serialByLine[line.invoiceLineId]??[]}
          disabled={locked} label={line.description+' · Return received serials'}
          onChange={serials=>{setSerialByLine(prev=>({...prev,[line.invoiceLineId]:serials}));resetKey();}}/>)}
        <label className="retail-refund-check">
          <input type="checkbox" checked={confirmed} disabled={locked}
            onChange={e=>setConfirmed(e.target.checked)}/>
          {t('refund.confirmStart')} {money(totalMinor)} {t('refund.confirmEnd')}
        </label>
        {role==='CASHIER'&&<p className="retail-refund-hint">{t('refund.cashierHint')}</p>}
        {!eligible&&<p role="alert">{t('refund.ineligible')}</p>}
        {serialError&&<p className="retail-refund-error" role="alert">{serialError}</p>}
        {error&&<p className="retail-refund-error" role="alert">{error}</p>}
        <footer className="retail-refund-actions">
          <button type="button" onClick={onClose} disabled={locked}>{t('refund.cancel')}</button>
          <button type="submit" disabled={busy||!serialReady||(!key.current&&(!eligible||!inspectionReady||!sourceReady))||!confirmed||reason.trim().length<4}>
            {t(busy?'refund.busy':key.current?'refund.retry':'refund.submit')}
          </button>
        </footer>
      </form>
    </section>
  </div>;
}

/** A01 terminal FULL_RETURN: never claims item-wise partial adjustment support. */
export function TrackedReturnDialog({open,shopId,detail,active,role,onClose,onRecorded,onUnavailable}:{
  open:boolean;shopId:string;detail:TrackedOrderDetailResponse;active:boolean;role:'OWNER'|'CASHIER';
  onClose:()=>void;onRecorded:(record:TrackedReturnRecord)=>void;onUnavailable?:()=>void;
}){
  const {t,language}=useLanguage();
  const [allocation,setAllocation]=useState(emptyAllocation);
  const [reason,setReason]=useState(''),[reference,setReference]=useState('');
  const [method,setMethod]=useState<RefundView['method']>('CASH');
  const [inspected,setInspected]=useState<Record<string,boolean>>({});
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const g16Ui=import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true';
  const [refundContext,setRefundContext]=useState<CollectionContext|null>(null);
  const [refundBranch,setRefundBranch]=useState('');
  const [returnLocation,setReturnLocation]=useState('');
  const [sourceError,setSourceError]=useState('');
  const [serialByLine,setSerialByLine]=useState<Record<string,string[]>>({});
  const [error,setError]=useState(''),[record,setRecord]=useState<TrackedReturnRecord|null>(null);
  const [emiSelection,setEmiSelection]=useState<OriginalReturnEmiSelection|undefined>();
  const attempt=useRef<{key:string;body:TrackedReturnInput}|null>(null),sending=useRef(false);
  const locked=busy||Boolean(attempt.current);
  const dialog=useRefundFocus(open,locked,onClose);
  useEffect(()=>{if(open){setAllocation(emptyAllocation());setReason('');setReference('');setMethod('CASH');setConfirmed(false);setInspected({});setSerialByLine({});
    setError('');setBlocked(false);setRecord(null);setEmiSelection(undefined);attempt.current=null;}},[open,detail.order.invoiceId]);
  useEffect(()=>{let current=true;setRefundContext(null);setRefundBranch('');setReturnLocation('');setSourceError('');
    if(open&&g16Ui)void getCollectionContext(shopId).then(c=>{if(current)setRefundContext(c);}).catch(e=>{if(current)setSourceError((e as Error).message);});
    return()=>{current=false;};
  },[open,shopId,detail.order.invoiceId,g16Ui]);
  useEffect(()=>{if(record)dialog.current?.querySelector<HTMLElement>('[role="status"]')?.focus();},[record]);
  if(!open||role!=='OWNER')return null;
  const available=trackedReturnAvailability(detail,role,active);
  const availability=blocked?{enabled:false,mode:null,reason:
    t('refund.returnUnavailable')}:available;
  const order=detail.order,paid=order.receivedMinor;
  const receivedItems=order.lineItems.filter(l=>(trackedQuantityMilli(l.deliveredQuantity)??0n)>0n);
  const allInspected=receivedItems.every(l=>inspected[l.id]===true&&(!l.sealedPackGroups?.length||serialByLine[l.id]?.length===Number(l.deliveredQuantity)));
  const releasable=order.lineItems.reduce((sum,l)=>
    sum+BigInt(Number.isSafeInteger(l.reservedPieces)&&l.reservedPieces>=0?l.reservedPieces:0),0n);
  let refundSource:{branchId?:string;cashShiftId?:string}={};
  let sourceReady=!g16Ui||refundContext!==null;
  let sourceIssue=sourceError;
  const physicalSource=detail.g16FullReturnLocation;
  const multiSources=detail.g16FullReturnLineLocations;
  const multi=!!multiSources?.length;
  const requiresLocation=!!refundContext?.active&&receivedItems.length>0;
  if(refundContext?.active){
    if(requiresLocation&&(multi?receivedItems.some(l=>!multiSources!.some(x=>x.invoiceLineId===l.id)):(!physicalSource||returnLocation!==physicalSource.id))){
      sourceReady=false;sourceIssue=physicalSource?(language==='bn'?'প্রকৃত মূল গ্রহণের লোকেশন নির্বাচন করুন।':'Select the actual original receiving shelf.'):(language==='bn'?'এই অর্ডারের পণ্য ফেরতের custody যাচাই হয়নি।':'G16 delivered-item custody is not certified for this order.');
    }else if(!receivedItems.length&&paid<=0){
      sourceReady=false;sourceIssue=language==='bn'?'সাধারণ অর্ডার বাতিল ব্যবহার করুন।':'Use unpaid order cancellation.';
    }else if(paid>0)try{refundSource=buildTrackedRefundSource(method,refundContext,refundBranch);}catch(e){sourceReady=false;sourceIssue=(e as Error).message;}
  }
  const allocationValue=allocationPayload(detail.g16RefundAllocation,allocation,paid);
  const canConfirm=allocationValue!==null&&sourceReady&&availability.enabled&&Boolean(availability.mode)&&confirmed&&reason.trim().length>=8&&allInspected&&emiSelection?.ready===true;
  const fullReturn=availability.mode==='FULL_RETURN';
  async function submit(event:FormEvent){
    event.preventDefault();
    if(sending.current||record||(!attempt.current&&!canConfirm))return;
    if(!attempt.current){
      const base={confirmed:true as const,reason:reason.trim(),
        expectedCreditMinor:order.totalMinor,refundAmountMinor:paid,...refundSource,...(allocationValue?{refundPaymentAllocations:allocationValue}:{}),
        ...(emiSelection?.intent?{emiReconciliation:emiSelection.intent}:{})};
      const body:TrackedReturnInput=fullReturn?{
        ...base,scope:'FULL_RETURN',...(requiresLocation&&!multi?{returnLocationId:returnLocation}:{}),...(paid>0?{method}:{}),
        ...(paid>0&&reference.trim()?{reference:reference.trim()}:{}),
        receivedItems:receivedItems.map(l=>({invoiceLineId:l.id,quantity:l.deliveredQuantity,inspected:true as const,
          ...(requiresLocation&&multi?{returnLocationId:multiSources!.find(x=>x.invoiceLineId===l.id)!.id}:{}),
          ...(serialByLine[l.id]?.length?(l.sealedPackGroups?.length?{physicalPackIds:serialByLine[l.id],intactSealsInspected:true as const}:{serialNumbers:serialByLine[l.id]}):{})}))
      }:{
        ...base,scope:'FULL_UNDELIVERED',method,
        ...(reference.trim()?{reference:reference.trim()}:{})
      };
      attempt.current={key:newOrderKey(),body};
    }
    const pending=attempt.current;sending.current=true;setBusy(true);setError('');
    try{
      const result=await returnTrackedOrder(shopId,order.invoiceId,pending.body,pending.key);
      if(pending.body.scope==='FULL_RETURN'&&(pending.body.returnLocationId||pending.body.receivedItems.some(l=>l.returnLocationId)))verifyG16FullReturnStock(detail,result);
      attempt.current=null;setRecord(result);onRecorded(result);
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429){
        attempt.current=null;
        // The old detail is no longer authoritative; never submit a new key against it.
        setBlocked(true);onUnavailable?.();
      }
      setError((e instanceof Error?e.message:t('refund.returnFailed'))+(attempt.current?
        ' — '+t('refund.returnRetry'):
        ' — '+t('refund.reopen')));
    }finally{sending.current=false;setBusy(false);}
  }
  const refunded=record?.refundAmountMinor??paid;
  return <div className="retail-refund-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!locked)onClose();}}>
    <section ref={dialog} tabIndex={-1} className="retail-refund-dialog" role="dialog" aria-modal="true" aria-labelledby="tracked-return-title">
      <header className="retail-refund-head"><h2 id="tracked-return-title">{t('refund.fullMemoTitle')}</h2>
        <button type="button" aria-label={t('common.close')} disabled={locked} onClick={onClose}>×</button></header>
      <div className="retail-refund-invoice"><span>{t('refund.memo')} #{order.invoiceNumber}</span><strong>{money(order.totalMinor)}</strong></div>
      {record?<div className="tracked-return-success" role="status" tabIndex={0}>
        <h3>{t('refund.returnSuccess')}{record.replayed?' · '+t('refund.replayed'):''}</h3>
        <p>{t('refund.return')}: {record.returnId}{record.refundId?' · '+t('refund.refund')+': '+record.refundId:''}<br/>{t('refund.recordedAt')}: {record.recordedAt}</p>
        <p>{t('refund.credit')} {money(record.creditMinor)} · {refunded>0?t('refund.manualRefund')+' '+money(refunded):t('refund.noCash')} · {t('refund.due')} {money(record.dueMinor)}</p>
        <p>{t('refund.release')} {formatReturnStockCounts((record.scope==='PARTIAL_ITEMS'?[]:record.releasedByProduct).map(p=>({baseUnits:p.pieces,unitCode:order.lineItems.find(l=>l.productId===p.productId)?.unitCode})))} · {t('refund.restock')} {formatReturnStockCounts(record.scope==='PARTIAL_ITEMS'?[]:record.scope==='FULL_RETURN'?record.restockedByProduct.map(p=>({baseUnits:p.pieces,unitCode:order.lineItems.find(l=>l.productId===p.productId)?.unitCode})):[])}।</p>
        <p>{t('refund.reasonShort')}: {reason.trim()}</p>
        {record.method&&<p>{t('refund.methodShort')}: {record.method}{record.reference?' · '+t('refund.reference')+': '+record.reference:''}. {t('refund.manualWarning')}</p>}
        <footer className="retail-refund-actions"><button type="button" data-autofocus onClick={onClose}>{t('refund.back')}</button></footer>
      </div>:<form onSubmit={submit}>
        <p className="retail-refund-notice">{t('refund.fullNotice')}</p>
        <dl className="tracked-return-impact" aria-label={t('refund.impact')}>
          <div><dt>{t('refund.original')}</dt><dd>{money(order.totalMinor)}</dd></div>
          <div><dt>{t('refund.collected')}</dt><dd>{money(paid)}</dd></div>
          <div><dt>{t('refund.fullOut')}</dt><dd>{availability.enabled?money(paid):'যাচাই হয়নি'}</dd></div>
          <div><dt>{t('refund.creditNotCash')}</dt><dd>{availability.enabled?money(order.totalMinor):'যাচাই হয়নি'}</dd></div>
          <div><dt>{t('refund.dueAfter')}</dt><dd>{money(order.dueMinor)} → {availability.enabled?'৳0.00':'যাচাই হয়নি'}</dd></div>
          <div><dt>{t('refund.releaseRemaining')}</dt><dd>{releasable>0n?formatReturnStockCounts(order.lineItems.map(l=>({baseUnits:l.reservedPieces,unitCode:l.unitCode})))+' ('+t('refund.noStockIncrease')+')':t('refund.noReserve')}</dd></div>
          <div><dt>{t('refund.needInspect')}</dt><dd>{receivedItems.length} {t('refund.lines')}</dd></div>
        </dl>
        {requiresLocation&&physicalSource&&<label>{language==='bn'?'ফেরত গ্রহণের লোকেশন':'Return receiving shelf'}<select aria-label="Return receiving shelf" value={returnLocation} disabled={locked} onChange={e=>{setReturnLocation(e.target.value);setConfirmed(false);}}>
          <option value="">{language==='bn'?'মূল লোকেশনে সরাসরি গ্রহণ নিশ্চিত করুন':'Confirm physically received at original shelf'}</option><option value={physicalSource.id}>{physicalSource.name}</option>
        </select><small>{language==='bn'?'শুধু পরীক্ষা করা বিক্রয়যোগ্য পণ্য মূল লোকেশনে ফেরত নিন। প্রকৃত সিরিয়াল ও অক্ষত প্যাকের সিল যাচাই করুন। ক্ষতিগ্রস্ত বা খোলা প্যাকের জন্য আলাদা custody প্রয়োজন।':'Return only inspected saleable goods at their original shelf. Verify exact serials and intact seals. Damaged or opened packs require separate custody.'}</small></label>}
        <ReturnEmiApproval open={open} shopId={shopId} invoiceId={order.invoiceId}
          creditMinor={availability.enabled?order.totalMinor:null}
          refundMinor={availability.enabled?paid:null}
          disabled={locked||!availability.enabled} language={language}
          onChange={setEmiSelection}/>
        {receivedItems.length>0&&<fieldset className="tracked-return-inspection" disabled={locked||!availability.enabled}>
          <legend>{t('refund.inspection')}</legend>
          {receivedItems.map(l=><div key={l.id}>
            <label className="retail-refund-check">
              <input type="checkbox" checked={Boolean(inspected[l.id])}
                onChange={e=>{setInspected(prev=>({...prev,[l.id]:e.target.checked}));setConfirmed(false);}}/>
              {l.description} — {l.deliveredQuantity} {t('refund.receivedConfirm')}{l.sealedPackGroups?.length?(language==='bn'?' · আসল প্যাকের সিল অক্ষত এবং বিক্রয়যোগ্য নিশ্চিত করেছি':' · Original pack seals intact and inspected saleable'):''}
              {multi&&requiresLocation&&<> · {language==='bn'?'মূল গ্রহণের লোকেশন':'Original receiving shelf'}: {multiSources!.find(x=>x.invoiceLineId===l.id)?.name}</>}
            </label>
            {l.productId&&<SerialSelection shopId={shopId} productId={l.productId}
              invoiceLineId={l.id} packInvoice={Boolean(l.sealedPackGroups?.length)} state="DELIVERED" quantity={l.deliveredQuantity}
              sellingFactor={l.sellingUnitId?(l.sellingFactor??'0'):'1'}
              value={serialByLine[l.id]??[]} disabled={locked}
              label={l.description+(l.sealedPackGroups?.length?' · Returned intact packs':' · Returned serials')}
              onChange={serials=>{setSerialByLine(prev=>({...prev,[l.id]:serials}));setConfirmed(false);}}/>}
          </div>)}
          <p className="retail-refund-hint">{t('refund.stockHint')}</p>
        </fieldset>}
        {!availability.enabled&&<p role="alert">{availability.reason}</p>}
        {paid>0&&<label>{t('refund.method')}<select disabled={locked||!availability.enabled} value={method} onChange={e=>{setMethod(e.target.value as RefundView['method']);setConfirmed(false);}}>
          <option value="CASH">{t('refund.cash')}</option><option value="MANUAL_MOBILE">{t('refund.mobile')}</option><option value="MANUAL_BANK">{t('refund.bank')}</option></select></label>}
        {refundContext?.active&&paid>0&&<div className="tool-fields">
          {method==='CASH'?<p>Refund cash shift: {refundContext.shift?.id??'—'} · {refundContext.branches.find(b=>b.id===refundContext.shift?.branchId)?.name??'—'}</p>:
            <label>Refund branch<select aria-label="Refund branch" value={refundBranch} disabled={locked} onChange={e=>{setRefundBranch(e.target.value);setConfirmed(false);}}><option value="">Select actual branch</option>{refundContext.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <small>Refund record only. Physical cash payout is a separate confirmed operation.</small>
        </div>}
        {g16Ui&&!refundContext&&!sourceError&&<p>Checking refund authority…</p>}
        {sourceIssue&&<p role="alert">{sourceIssue}</p>}
        <label>{t('refund.returnReason')} *<textarea data-autofocus required minLength={8} maxLength={300} rows={2} disabled={locked||!availability.enabled}
          value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <RefundPaymentAllocationFields evidence={detail.g16RefundAllocation} draft={allocation} onChange={x=>{setAllocation(x);setConfirmed(false);}} refundMinor={paid} disabled={locked||!availability.enabled} language={language}/>
        {paid>0&&<label>{t('refund.returnReference')}<input maxLength={120} disabled={locked||!availability.enabled} value={reference} onChange={e=>setReference(e.target.value)}/></label>}
        <label className="retail-refund-check"><input type="checkbox" disabled={locked||!availability.enabled||!allInspected}
          checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          {paid>0?t('refund.paidConfirm')+' '+money(paid)+'; ': t('refund.noneConfirm')+' '}
          {t('refund.confirmFull')}
        </label>
        {error&&<p className="retail-refund-error" role="alert">{error}</p>}
        <footer className="retail-refund-actions"><button type="button" disabled={locked} onClick={onClose}>{t('refund.cancel')}</button>
          <button type="submit" disabled={busy||(!attempt.current&&!canConfirm)}>
            {t(busy?'refund.busy':attempt.current?'refund.returnRetryButton':'refund.returnButton')}</button></footer>
      </form>}
    </section>
  </div>;
}

export function RefundPolicySettings({shopId}:{shopId:string}){
  const {t}=useLanguage();
  const [enabled,setEnabled]=useState(false);
  const [reason,setReason]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    let alive=true;
    api<{cashierRefundsEnabled:boolean}>(`/api/shops/${shopId}/refund-policy`)
      .then(x=>{if(alive){setEnabled(x.cashierRefundsEnabled);setMessage('');}})
      .catch(()=>{if(alive)setMessage(t('refund.policyLoadError'));})
      .finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[shopId]);
  async function save(event:FormEvent){
    event.preventDefault();setSaving(true);setMessage('');
    try{
      const x=await api<{cashierRefundsEnabled:boolean}>(`/api/shops/${shopId}/refund-policy`,{
        method:'PUT',body:JSON.stringify({cashierRefundsEnabled:enabled,reason:reason.trim()})});
      setEnabled(x.cashierRefundsEnabled);setReason('');setMessage(t('refund.policySaved'));
    }catch(e){setMessage(e instanceof Error?e.message:t('refund.policyFailed'));}
    finally{setSaving(false);}
  }
  return <form className="retail-refund-policy" onSubmit={save}>
    <h3>{t('refund.policyTitle')}</h3>
    <label className="retail-refund-check">
      <input type="checkbox" checked={enabled} disabled={loading||saving}
        onChange={e=>setEnabled(e.target.checked)}/>
      {t('refund.policyAllow')}
    </label>
    <label>{t('refund.policyReason')}
      <input required minLength={4} maxLength={300} value={reason}
        onChange={e=>setReason(e.target.value)} disabled={loading||saving}/>
    </label>
    <button type="submit" disabled={loading||saving||reason.trim().length<4}>{t('refund.policySave')}</button>
    {message&&<p role="status">{message}</p>}
  </form>;
}
