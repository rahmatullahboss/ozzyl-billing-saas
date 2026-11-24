import {RefundPaymentAllocationFields,allocationPayload,emptyAllocation} from './RefundPaymentAllocation.js';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {OrderPaymentMethod} from '../../shared/order-delivery-contract.js';
import {
  getTrackedOrder,getPharmacyReturnSources,getCollectionContext,buildTrackedRefundSource,type CollectionContext,newOrderKey,OrderRequestError,partialRefundMinor,quantityFromMilli,
  requestPartialQuote,returnTrackedOrder,trackedPartialAvailability,trackedQuantityMilli,
  type TrackedOrderDetailResponse,type TrackedPartialItem,type TrackedPartialQuote,
  type TrackedPartialQuoteDraft,type TrackedPartialReturnInput,type TrackedReturnRecord,
  type PharmacyReturnSources,type OriginalReturnEmiSelection
} from '../order-delivery-api.js';
import {useRefundFocus} from './RefundDialog.js';
import {SerialSelection} from '../SerialSelection.js';
import {ReturnEmiApproval} from './ReturnEmiApproval.js';
import './refund-dialog.css';
import {formatReturnStockCounts} from './return-stock-summary.js';
import {useLanguage,getStoredLanguage,translate} from '../i18n.js';
import {mixedPackRestockBase} from '../../shared/tracked-mixed-pack-return.js';

type Choice={received:string;cancel:string;inspected:boolean;condition:'RESTOCKABLE'|'DAMAGED'|'MIXED';damagedPackSerials?:string;
  originalSaleMovementId?:string;originalBatchSaleEventId?:string};
type Props={
  open:boolean;shopId:string;detail:TrackedOrderDetailResponse;active:boolean;role:'OWNER'|'CASHIER';
  onClose:()=>void;onRecorded:(result:TrackedReturnRecord)=>void;onUnavailable?:()=>void;
};
const money=(n:number)=>Number.isSafeInteger(n)&&n>=0?
  '৳'+(BigInt(n)/100n).toLocaleString('en-BD')+'.'+String(BigInt(n)%100n).padStart(2,'0'):translate('partial.unverified',getStoredLanguage());
const zero:Choice={received:'0',cancel:'0',inspected:false,condition:'DAMAGED'};
const mills=(s:string)=>trackedQuantityMilli(s)??0n;

/** Draft-only frontend: money credit comes exclusively from an owner-authorized
 * read-only server quote. Until A00 implements /returns/preview, submit stays disabled.
 * The eventual POST rechecks money, inventory, ownership and version in PostgreSQL.
 */
export function PartialReturnDialog({open,shopId,detail,active,role,onClose,onRecorded,onUnavailable}:Props){
  const {t,language}=useLanguage();
  const order=detail.order;
  const [choices,setChoices]=useState<Record<string,Choice>>({});
  const [receivedSerials,setReceivedSerials]=useState<Record<string,string[]>>({});
  const [reservedSerials,setReservedSerials]=useState<Record<string,string[]>>({});
  const [sourceContext,setSourceContext]=useState<CollectionContext|null>(null),[refundBranch,setRefundBranch]=useState(''),[returnLocation,setReturnLocation]=useState('');
  const [sourceError,setSourceError]=useState('');
  const g16=detail.g16PartialReturnEnabled!==undefined;
  const crossBranch=Boolean(detail.g16FullReturnLineLocations?.length&&detail.g16PartialReturnEnabled);
  // Pharmacy deliberately exposes a narrower partial-only physical return source.
  // Do not substitute FULL_RETURN authority for an original medicine batch return.
  const originalPartialLocation=detail.g16PartialReturnLocation??detail.g16FullReturnLocation;
  const receivingLocations=crossBranch?[...new Map((detail.g16FullReturnLineLocations??[]).map(l=>[l.id,l])).values()]:
    originalPartialLocation?[originalPartialLocation]:[];
  const hasReceipt=Object.values(choices).some(c=>mills(c.received)>0n);
  useEffect(()=>{let live=true;setSourceContext(null);setRefundBranch('');setReturnLocation('');setSourceError('');
    if(open&&g16)void getCollectionContext(shopId).then(c=>{if(live)setSourceContext(c);}).catch(e=>{if(live)setSourceError((e as Error).message);});
    return()=>{live=false;};},[open,g16,shopId,detail.order.invoiceId]);
  const [allocation,setAllocation]=useState(emptyAllocation);
  const [reason,setReason]=useState(''),[reference,setReference]=useState('');
  const [moneyInput,setMoneyInput]=useState('0'),[method,setMethod]=useState<OrderPaymentMethod>('CASH');
  const [quoteBundle,setQuoteBundle]=useState<{quote:TrackedPartialQuote;draft:TrackedPartialQuoteDraft}|null>(null);
  const [emiSelection,setEmiSelection]=useState<OriginalReturnEmiSelection|undefined>();
  const [confirmed,setConfirmed]=useState(false),[loading,setLoading]=useState(false),[posting,setPosting]=useState(false);
  const [error,setError]=useState(''),[record,setRecord]=useState<TrackedReturnRecord|null>(null);
  const [blocked,setBlocked]=useState(false);
  const [pharmacySources,setPharmacySources]=useState<PharmacyReturnSources|null>(null);
  const [pharmacySourcesError,setPharmacySourcesError]=useState('');
  const attempt=useRef<{key:string;body:TrackedPartialReturnInput}|null>(null);
  const inFlight=useRef(false);
  const locked=loading||posting||Boolean(attempt.current);
  const dialog=useRefundFocus(open,locked,onClose);
  useEffect(()=>{
    if(open){
      setAllocation(emptyAllocation());setChoices({});setReceivedSerials({});setReservedSerials({});setReason('');setReference('');setMoneyInput('0');setMethod('CASH');
      setQuoteBundle(null);setEmiSelection(undefined);setConfirmed(false);setLoading(false);setPosting(false);
      setError('');setRecord(null);setBlocked(false);attempt.current=null;
      setPharmacySources(null);setPharmacySourcesError('');
    }
  },[open,order.invoiceId]);
  useEffect(()=>{
    if(!open||role!=='OWNER'||!active)return;
    let alive=true;
    void getPharmacyReturnSources(shopId,order.invoiceId)
      .then(data=>{
        if(!alive)return;
        if(data.invoiceId!==order.invoiceId||!Array.isArray(data.pharmacyLineIds)||
          !Array.isArray(data.sources))throw Error('Medicine source যাচাই অসম্পূর্ণ');
        setPharmacySources(data);
      })
      .catch(e=>{
        if(!alive)return;
        if(e instanceof OrderRequestError&&e.status===404){
          // Older production API / pharmacy globally disabled: regular POS
          // returns still use their existing path. Pharmacy SALE posting is
          // independently blocked by the server until approval.
          setPharmacySources({invoiceId:order.invoiceId,pharmacyLineIds:[],sources:[]});
        }else{
          setPharmacySourcesError('Pharmacy source history যাচাই হয়নি: '+(e as Error).message);
          setBlocked(true);
        }
      });
    return()=>{alive=false;};
  },[open,role,active,shopId,order.invoiceId]);
  useEffect(()=>{
    if(record)dialog.current?.querySelector<HTMLElement>('[role="status"]')?.focus();
  },[record]);
  if(!open||role!=='OWNER')return null;
  const availability=trackedPartialAvailability(detail,role,active);
  const canEdit=availability.enabled&&!blocked;
  const netCollected=order.netReceivedMinor??0;
  const refundMinor=partialRefundMinor(moneyInput);
  function resetQuote(){
    setQuoteBundle(null);setConfirmed(false);setError('');
  }
  function changeChoice(id:string,next:Partial<Choice>){
    if(locked)return;
    setChoices(prev=>({...prev,[id]:{...(prev[id]??zero),...next}}));
    resetQuote();
  }
  function buildDraft():{draft:TrackedPartialQuoteDraft}|{error:string}{
    if(!canEdit)return {error:availability.reason||t('partial.disabled')};
    if(!pharmacySources)return {error:'Medicine original sale যাচাই হচ্ছে; পুনরায় চেষ্টা করুন'};
    if(refundMinor===null||refundMinor>netCollected)
      return {error:t('partial.invalidRefund')};
    const items:TrackedPartialItem[]=[];
    for(const l of order.lineItems){
      const selected=choices[l.id]??zero;
      const received=trackedQuantityMilli(selected.received),cancel=trackedQuantityMilli(selected.cancel);
      const maxReceived=trackedQuantityMilli(l.netDeliveredQuantity??'');
      const original=trackedQuantityMilli(l.quantity);
      const delivered=trackedQuantityMilli(l.deliveredQuantity);
      const returnedUnhanded=trackedQuantityMilli(l.returnedUnhandedQuantity??'');
      if(received===null||cancel===null||maxReceived===null||original===null||
        delivered===null||returnedUnhanded===null)
        return {error:l.description+': '+t('partial.invalidQuantity')};
      const maxCancel=original-delivered-returnedUnhanded;
      if(received>maxReceived||cancel>maxCancel)
        return {error:l.description+': '+t('partial.overQuantity')};
      if(received+cancel===0n)continue;
      if(received>0n&&!selected.inspected)
        return {error:l.description+': '+t('partial.requireInspection')};
      if(l.sealedPackGroups?.length&&(received%1000n!==0n||cancel%1000n!==0n||(received>0n&&(BigInt(receivedSerials[l.id]?.length??0)!==received/1000n))||(cancel>0n&&BigInt(reservedSerials[l.id]?.length??0)!==cancel/1000n)))
        return {error:l.description+': '+(language==='bn'?'অক্ষত প্যাক ও বাতিলের জন্য আসল সম্পূর্ণ প্যাক নির্বাচন করুন।':'Select the exact intact returned and reserved whole packs.')};
      const damagedPackSerials=(selected.damagedPackSerials??'').split(/[\r\n,]+/).map(x=>x.trim().toUpperCase()).filter(Boolean);
      if(l.sealedPackGroups?.length&&received>0n&&selected.condition==='DAMAGED'&&(!g16||BigInt(damagedPackSerials.length)!==received/1000n*BigInt(l.sellingFactor??'0')||new Set(damagedPackSerials).size!==damagedPackSerials.length))return {error:l.description+': Scan all exact original serials in the damaged packs'};
      if(selected.condition==='MIXED'&&received>0n){if(!g16||crossBranch||!l.sealedPackGroups?.length||mixedPackRestockBase({receivedQuantity:quantityFromMilli(received),sellingFactor:l.sellingFactor??'0',physicalPackIds:receivedSerials[l.id],damagedPackSerialNumbers:damagedPackSerials,intactSealsInspected:true,groups:l.sealedPackGroups})===null)return {error:l.description+': '+(language==='bn'?'শুধু সম্পূর্ণ ক্ষতিগ্রস্ত প্যাকের সিরিয়াল দিন; অন্তত একটি অক্ষত প্যাক প্রয়োজন।':'Scan complete damaged groups only; at least one intact group is required')};}
      const isPharmacy=pharmacySources.pharmacyLineIds.includes(l.id);
      let originalSaleMovementId:string|undefined,originalBatchSaleEventId:string|undefined;
      if(isPharmacy&&received>0n){
        const lots=(pharmacySources.exactBatchSources??[]).filter(x=>x.invoiceLineId===l.id&&BigInt(x.remainingBase)>0n);
        const lot=lots.find(x=>x.originalBatchSaleEventId===selected.originalBatchSaleEventId)|| (lots.length===1?lots[0]:undefined);
        if(!lot)return {error:l.description+': সঠিক মূল ব্যাচ নির্বাচন করুন'};
        const factor=l.sellingUnitId?BigInt(l.sellingFactor??'0'):1n;
        if(factor<=0n||received*factor%1000n!==0n||received*factor/1000n>BigInt(lot.remainingBase))
          return {error:l.description+': মূল ব্যাচে এত ওষুধ ফেরত দেওয়ার অবশিষ্ট নেই'};
        if(lots.length>1&&!pharmacySources.exactBatchReturnReady)
          return {error:l.description+': মূল ব্যাচ ফেরত মাইগ্রেশন প্রয়োজন'};
        originalSaleMovementId=lot.originalSaleMovementId;
        if(pharmacySources.exactBatchReturnReady)originalBatchSaleEventId=lot.originalBatchSaleEventId;
      }
      items.push({invoiceLineId:l.id,quantity:quantityFromMilli(received+cancel),
        receivedQuantity:quantityFromMilli(received),inspected:received>0n,
        // Pharmacy stock re-enters physical custody but never saleable;
        // database triggers force original-lot QUARANTINE.
        restockable:received>0n&&(isPharmacy||selected.condition==='RESTOCKABLE'||selected.condition==='MIXED'),
        ...(originalSaleMovementId?{originalSaleMovementId}:{}),
        ...(originalBatchSaleEventId?{originalBatchSaleEventId}:{}),
        ...(l.sealedPackGroups?.length?{
          ...(received>0n?{physicalPackIds:receivedSerials[l.id]??[],...(selected.condition==='RESTOCKABLE'?{intactSealsInspected:true as const}:selected.condition==='MIXED'?{intactSealsInspected:true as const,damagedPackSerialNumbers:damagedPackSerials}:{damagedPackSerialNumbers:damagedPackSerials})}:{}),
          ...(cancel>0n?{releasePhysicalPackIds:reservedSerials[l.id]??[]}:{}),
        }:{
          ...(receivedSerials[l.id]?.length?{serialNumbers:receivedSerials[l.id]}:{}),
          ...(reservedSerials[l.id]?.length?{releaseSerialNumbers:reservedSerials[l.id]}:{})
        })});
    }
    if(g16){
      if(!sourceContext?.active)return {error:'G16 source not ready'};
      if(items.some(i=>mills(i.receivedQuantity)>0n&&(
        (crossBranch?detail.g16FullReturnLineLocations?.find(s=>s.invoiceLineId===i.invoiceLineId)?.id!==returnLocation:
          originalPartialLocation?.id!==returnLocation)||
        !returnLocation||!i.restockable&&(crossBranch||(!i.serialNumbers?.length&&!i.damagedPackSerialNumbers?.length)))))
        return {error:language==='bn'?'মূল গ্রহণের লোকেশন নিশ্চিত করুন। ক্ষতিগ্রস্ত সিরিয়াল পণ্যের সঠিক serial দিন।':'Confirm the original receiving shelf. Damaged serialized items require exact serial identity.'};
      if(refundMinor>0)try{buildTrackedRefundSource(method,sourceContext,refundBranch);}catch(e){return {error:(e as Error).message};}
    }
    if(allocationPayload(detail.g16RefundAllocation,allocation,refundMinor)===null)return {error:language==='bn'?'মূল payment allocation-এর টাকা মিলছে না।':'Original payment allocation does not reconcile.'};
    if(items.length===0)return {error:t('partial.requireItem')};
    return {draft:{scope:'PARTIAL_ITEMS',items,refundAmountMinor:refundMinor}};
  }
  async function preview(event:FormEvent){
    event.preventDefault();
    if(loading||posting||attempt.current||record||!canEdit)return;
    const built=buildDraft();
    if('error' in built){setError(built.error);return;}
    setLoading(true);setQuoteBundle(null);setConfirmed(false);setError('');
    try{
      const quote=await requestPartialQuote(shopId,order.invoiceId,detail,built.draft);
      setQuoteBundle({quote,draft:built.draft});
    }catch(e){
      const apiMissing=e instanceof OrderRequestError&&[404,405].includes(e.status);
      setError(apiMissing?
        t('partial.previewMissing'):
        (e instanceof Error?e.message:t('partial.quoteFailed')));
    }finally{setLoading(false);}
  }
  async function commit(event:FormEvent){
    event.preventDefault();
    if(inFlight.current||record||
      (!attempt.current&&(!quoteBundle||!confirmed||!canEdit||reason.trim().length<8||emiSelection?.ready!==true)))return;

    // DOM button.click() can dispatch twice before React paints disabled state.
    // Acquire this synchronous lock BEFORE first await, including GET preflight.
    // Exactly one frozen key/body belongs to the financial action.
    inFlight.current=true;
    setPosting(true);
    try{
      if(!attempt.current){
        const built=buildDraft();
        if('error' in built||!quoteBundle||
          JSON.stringify(built.draft)!==JSON.stringify(quoteBundle.draft)){
          setQuoteBundle(null);setConfirmed(false);
          setError(t('partial.quoteAgain'));return;
        }
        const q=quoteBundle.quote;
        if(Date.now()-Date.parse(q.quotedAt)>120000||
          Date.now()<Date.parse(q.quotedAt)-30000){
          setQuoteBundle(null);setConfirmed(false);
          setError(t('partial.quoteExpired'));return;
        }
        // Freeze the immutable request (including the key) before the first
        // asynchronous preflight. A preflight rejection has sent NO return POST,
        // so clear it; once POST begins, unknown outcomes keep it for replay.
        const body:TrackedPartialReturnInput={confirmed:true,scope:'PARTIAL_ITEMS',
          reason:reason.trim(),expectedCreditBeforeMinor:q.expectedCreditBeforeMinor,
          expectedCreditMinor:q.expectedCreditMinor,refundAmountMinor:q.refundAmountMinor,
          items:quoteBundle.draft.items,
           ...(allocation.enabled?{refundPaymentAllocations:allocationPayload(detail.g16RefundAllocation,allocation,q.refundAmountMinor)!}:{}),
           ...(g16&&q.refundAmountMinor>0?buildTrackedRefundSource(method,sourceContext,refundBranch):{}),
           ...(g16&&returnLocation&&(!crossBranch||hasReceipt)?{returnLocationId:returnLocation}:{}),
          ...(q.refundAmountMinor>0?{method}:{}),
          ...(q.refundAmountMinor>0&&reference.trim()?{reference:reference.trim()}:{}),
          ...(emiSelection?.intent?{emiReconciliation:emiSelection.intent}:{}),
        };
        attempt.current={key:newOrderKey(),body};
        try{
          const fresh=await getTrackedOrder(shopId,order.invoiceId);
          if(fresh.order.updatedAt!==q.orderUpdatedAt||
            fresh.order.creditAdjustmentMinor!==q.expectedCreditBeforeMinor||
            fresh.order.refundedMinor!==order.refundedMinor||
            fresh.order.receivedMinor!==order.receivedMinor||
            !trackedPartialAvailability(fresh,role,active).enabled){
            attempt.current=null;
            setQuoteBundle(null);setConfirmed(false);
            setError(t('partial.changed'));
            return;
          }
        }catch(e){
          attempt.current=null;
          setError((e instanceof Error?e.message:'বর্তমান মেমো যাচাই হয়নি')+
            ' — '+t('partial.noPost'));
          return;
        }
      }
      // Retries intentionally skip stale GET/quote rechecks: the original
      // POST may already have committed. Replay exactly the same key/payload.
      const pending=attempt.current;
      if(!pending)return;
      setError('');
      try{
        const result=await returnTrackedOrder(shopId,order.invoiceId,pending.body,pending.key);
        if(result.scope!=='PARTIAL_ITEMS'||!quoteBundle||result.effects.some(e=>{const q=quoteBundle.quote.effects.find(x=>x.invoiceLineId===e.invoiceLineId);return !q||e.releasedPieces!==q.releasedPieces||e.restockedPieces!==q.restockedPieces||e.creditMinor!==q.creditMinor;}))
          throw new Error('আংশিক রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
        attempt.current=null;
        setRecord(result);
        onRecorded(result);
      }catch(e){
        const knownRejection=e instanceof OrderRequestError&&e.status>=400&&
          e.status<500&&e.status!==408&&e.code!=='IDEMPOTENCY_IN_PROGRESS';
        if(knownRejection){
          attempt.current=null;
          setBlocked(true);onUnavailable?.();
        }
        setError((e instanceof Error?e.message:t('partial.failed'))+(attempt.current?
          ' — '+t('partial.uncertain'):
          ' — '+t('partial.reopenBefore')));
      }
    }finally{
      // Only the owner of this critical section can release it. Concurrent
      // synthetic/native clicks return above without touching this flag.
      inFlight.current=false;
      setPosting(false);
    }
  }
  return <div className="retail-refund-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!locked)onClose();}}>
    <section className="retail-refund-dialog retail-partial-dialog" ref={dialog} tabIndex={-1}
      role="dialog" aria-modal="true" aria-labelledby="tracked-partial-title">
      <header className="retail-refund-head">
        <h2 id="tracked-partial-title">{t('partial.title')}</h2>
        <button type="button" aria-label={t('common.close')} disabled={locked} onClick={onClose}>×</button>
      </header>
      <div className="retail-refund-invoice"><span>{t('partial.memo')} #{order.invoiceNumber}</span><strong>{money(order.totalMinor)}</strong></div>
      {record?.scope==='PARTIAL_ITEMS'?<div role="status" tabIndex={0} className="tracked-return-success">
        <h3>{t(record.status==='POSTED'?'partial.successPartial':'partial.successFull')}</h3>
        <p>{t('partial.return')} #{record.returnId} · {record.recordedAt}{record.replayed?' · '+t('partial.replayed'):''}</p>
        <p>{t('partial.creditNow')} {money(record.creditMinor)} · {t('partial.refundManual')} {money(record.refundAmountMinor)} · {t('partial.dueNow')} {money(record.dueMinor)}</p>
        <p>{t('partial.cumulativeCredit')} {money(record.cumulativeCreditMinor)} · {t('partial.cumulativeRefund')} {money(record.cumulativeRefundMinor)}</p>
        <p>{t('partial.released')} {formatReturnStockCounts(record.effects.map(e=>({baseUnits:e.releasedPieces,unitCode:order.lineItems.find(l=>l.id===e.invoiceLineId)?.unitCode})))} · {t('partial.restock')} {formatReturnStockCounts(record.effects.map(e=>({baseUnits:e.restockedPieces,unitCode:order.lineItems.find(l=>l.id===e.invoiceLineId)?.unitCode})))}।</p>
        {pharmacySources?.pharmacyLineIds.some(id=>record.effects.some(e=>
          e.invoiceLineId===id&&e.restockedPieces>0))&&
          <p role="status">ফেরত ওষুধের পরিমাণ Original Batch-এর Quarantine stock-এ গেছে; বিক্রয়যোগ্য stock-এ ফেরত আসেনি।</p>}
        <p>{t('partial.noAuto')}</p>
        <footer className="retail-refund-actions"><button type="button" data-autofocus onClick={onClose}>{t('partial.back')}</button></footer>
      </div>:<div className="retail-partial-body">
        <p className="retail-refund-notice">{t('partial.warning')}</p>
        {!canEdit&&<p role="alert">{blocked?t('partial.reopen'):availability.reason}</p>}
        <form onSubmit={preview} aria-label={t('partial.draft')}>
          <fieldset className="tracked-return-inspection" disabled={locked||!canEdit}>
            <legend>{t('partial.choose')}</legend>
            {order.lineItems.map(l=>{
              const v=choices[l.id]??zero;
              const received=trackedQuantityMilli(l.netDeliveredQuantity??'')??0n;
              const original=trackedQuantityMilli(l.quantity)??0n;
              const alreadyDelivered=trackedQuantityMilli(l.deliveredQuantity)??0n;
              const returnedUnhanded=trackedQuantityMilli(l.returnedUnhandedQuantity??'')??0n;
              const cancel=original-alreadyDelivered-returnedUnhanded;
              return <div className="retail-partial-line" key={l.id}>
                <strong>{l.description}</strong>
                {crossBranch&&<small>{detail.g16HandoverLineSources?.find(s=>s.invoiceLineId===l.id)?.branchName??''} — {detail.g16FullReturnLineLocations?.find(s=>s.invoiceLineId===l.id)?.name}</small>}
                <small>{t('partial.total')} {l.quantity} · {t('partial.previous')} {l.returnedQuantity??t('partial.unverified')} · {t('partial.delivered')} {quantityFromMilli(received)} · {t('partial.undelivered')} {quantityFromMilli(cancel)}</small>
                <div className="retail-partial-line-fields">
                  <label>{t('partial.received')} ({t('partial.max')} {quantityFromMilli(received)})
                    <input type="text" inputMode="decimal" value={v.received}
                      onChange={e=>changeChoice(l.id,{received:e.target.value})}
                      aria-label={l.description+' '+t('partial.received')}/></label>
                  <label>{t('partial.cancel')} ({t('partial.max')} {quantityFromMilli(cancel)})
                    <input type="text" inputMode="decimal" value={v.cancel}
                      onChange={e=>changeChoice(l.id,{cancel:e.target.value})}
                      aria-label={l.description+' '+t('partial.cancelReserved')}/></label>
                </div>
                {l.productId&&mills(v.received)>0n&&<SerialSelection
                  shopId={shopId} productId={l.productId} invoiceLineId={l.id} packInvoice={Boolean(l.sealedPackGroups?.length)}
                  state="DELIVERED" quantity={v.received}
                  sellingFactor={l.sellingUnitId?(l.sellingFactor??'0'):'1'} value={receivedSerials[l.id]??[]}
                  disabled={locked||!canEdit} label={l.description+' · Physically returned serials'}
                  onChange={serials=>{setReceivedSerials(prev=>({...prev,[l.id]:serials}));resetQuote();}}/>}
                {l.productId&&mills(v.cancel)>0n&&<SerialSelection
                  shopId={shopId} productId={l.productId} invoiceLineId={l.id} packInvoice={Boolean(l.sealedPackGroups?.length)}
                  state="ALLOCATED" quantity={v.cancel}
                  sellingFactor={l.sellingUnitId?(l.sellingFactor??'0'):'1'} value={reservedSerials[l.id]??[]}
                  disabled={locked||!canEdit} label={l.description+' · Cancel reserved serials'}
                  onChange={serials=>{setReservedSerials(prev=>({...prev,[l.id]:serials}));resetQuote();}}/>}
                {mills(v.received)>0n&&<>
                  <label className="retail-refund-check"><input type="checkbox"
                    checked={v.inspected} onChange={e=>changeChoice(l.id,{inspected:e.target.checked})}/>
                    {t('partial.inspected')} ({v.received}) {l.sealedPackGroups?.length&&v.condition==='RESTOCKABLE'?(language==='bn'?' · আসল প্যাকের সিল অক্ষত':' · Original pack seals intact'):''}
                  </label>
                  {pharmacySources?.pharmacyLineIds.includes(l.id)?<>
                    <p className="retail-refund-notice">Pharmacy return: শারীরিকভাবে গ্রহণ করা ওষুধ সবসময় আসল Batch-এর QUARANTINE-এ যাবে; সরাসরি বিক্রয়যোগ্য নয়।</p>
                    {(()=>{
                      const sources=(pharmacySources.exactBatchSources??[]).filter(s=>s.invoiceLineId===l.id&&BigInt(s.remainingBase)>0n);
                      return sources.length>1?<label>ওষুধটির মূল ব্যাচ নির্বাচন করুন
                        <select required value={v.originalBatchSaleEventId??''}
                          onChange={e=>changeChoice(l.id,{originalBatchSaleEventId:e.target.value})}>
                          <option value="">মূল ব্যাচ নির্বাচন করুন</option>
                          {sources.map(s=><option key={s.originalBatchSaleEventId} value={s.originalBatchSaleEventId}>
                            {s.batchNumber} · {s.expiresOn} · অবশিষ্ট {s.remainingBase} পিস · {s.originalBatchSaleEventId.slice(0,8)}
                          </option>)}
                        </select>
                      </label>:sources.length===1?
                        <small>Batch: {sources[0].batchNumber} · {sources[0].expiresOn} · অবশিষ্ট {sources[0].remainingBase} পিস</small>:
                        <p role="alert">মূল ব্যাচে ফেরত নেওয়ার মতো ওষুধ নেই</p>;
                    })()}
                  </>:<label>{t('partial.condition')}
                    <select value={v.condition} onChange={e=>changeChoice(l.id,{condition:e.target.value as Choice['condition']})}>
                      <option value="DAMAGED">{t('partial.damaged')}</option>
                      <option value="RESTOCKABLE">{t('partial.good')}</option>
                       {g16&&!crossBranch&&!!l.sealedPackGroups?.length&&mills(v.received)>=2000n&&<option value="MIXED">{language==='bn'?'অক্ষত ও ক্ষতিগ্রস্ত সম্পূর্ণ প্যাক':'Mixed intact and damaged whole packs'}</option>}
                    </select>
                  </label>}
                  {l.sealedPackGroups?.length&&(v.condition==='DAMAGED'||v.condition==='MIXED')&&<label>{language==='bn'?'ক্ষতিগ্রস্ত প্যাকের প্রতিটি আসল serial/IMEI স্ক্যান করুন (এক লাইনে একটি); বিক্রয়যোগ্য স্টকে যোগ হবে না।':'Scan every original serial/IMEI inside damaged packs (one per line); no saleable restock.'}<textarea value={v.damagedPackSerials??''} onChange={e=>changeChoice(l.id,{damagedPackSerials:e.target.value})} disabled={locked||!canEdit}/></label>}
                </>}
              </div>;
            })}
          </fieldset>
          {g16&&hasReceipt&&<label>{language==='bn'?'ফেরত গ্রহণের মূল লোকেশন':'Original receiving location'}
            <select required disabled={locked||!canEdit} value={returnLocation}
              onChange={e=>{setReturnLocation(e.target.value);resetQuote();}}>
              <option value="">{language==='bn'?'লোকেশন নির্বাচন করুন':'Select location'}</option>
              {receivingLocations.map(l=><option key={l.id} value={l.id}>{l.name} {sourceContext?.branches.find(b=>b.id===l.branchId)?.name??''}</option>)}
            </select>
            {crossBranch&&<small>{language==='bn'?'একবারে একটি মূল লোকেশনে গ্রহণ করুন। অন্য লোকেশনের জন্য আলাদা রিটার্ন করুন।':'Receive at one original location per event; create a separate return for another location.'}</small>}
          </label>}
          {g16&&sourceError&&<p role="alert">{sourceError}</p>}
          <label>{t('partial.refundMoney')}
            <input data-autofocus type="text" inputMode="decimal" value={moneyInput}
              disabled={locked||!canEdit} onChange={e=>{setMoneyInput(e.target.value);if(!partialRefundMinor(e.target.value))setAllocation(emptyAllocation());resetQuote();}} aria-label={t('partial.refundMoney')}/></label>
          {refundMinor!==null&&refundMinor>0&&<>
            <label>{t('partial.method')}
              <select disabled={locked||!canEdit} value={method}
                onChange={e=>{setMethod(e.target.value as OrderPaymentMethod);resetQuote();}}>
                <option value="CASH">{t('partial.cash')}</option>
                <option value="MANUAL_MOBILE">{t('partial.mobile')}</option>
                <option value="MANUAL_BANK">{t('partial.bank')}</option>
              </select></label>
            {g16&&sourceContext?.active&&(method==='CASH'?
              <p>{language==='bn'?'খোলা ক্যাশ শিফট: ':'Open cash shift: '}{sourceContext.shift?.id.slice(0,8)??'—'}</p>:
              <label>{language==='bn'?'রিফান্ডের শাখা':'Refund branch'}
                <select required value={refundBranch} disabled={locked||!canEdit} onChange={e=>{setRefundBranch(e.target.value);resetQuote();}}>
                  <option value="">{language==='bn'?'শাখা নির্বাচন করুন':'Select branch'}</option>
                  {sourceContext.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>)}
            <label>{t('partial.reference')}<input maxLength={120} value={reference}
              disabled={locked||!canEdit} onChange={e=>{setReference(e.target.value);resetQuote();}}/></label>
          </>}
          <RefundPaymentAllocationFields evidence={detail.g16RefundAllocation} draft={allocation} onChange={x=>{setAllocation(x);resetQuote();}} refundMinor={refundMinor??0} disabled={locked||!canEdit} language={language}/>
          <label>{t('partial.reason')}
            <textarea rows={2} minLength={8} maxLength={300} value={reason} disabled={locked||!canEdit}
              onChange={e=>{setReason(e.target.value);resetQuote();}} aria-label={t('partial.reason')}/></label>
          <div className="retail-refund-actions">
            <button type="submit" disabled={locked||!canEdit||refundMinor===null||reason.trim().length<8}>
              {t(loading?'partial.quoteBusy':'partial.quoteButton')}</button>
          </div>
        </form>
        <dl className="tracked-return-impact" aria-label={t('partial.impact')}>
          <div><dt>{t('partial.original')}</dt><dd>{money(order.totalMinor)}</dd></div>
          <div><dt>{t('partial.previousCredit')}</dt><dd>{money(order.creditAdjustmentMinor??NaN)}</dd></div>
          <div><dt>{t('partial.previousRefund')}</dt><dd>{money(order.refundedMinor??NaN)}</dd></div>
          <div><dt>{t('partial.dueNow')}</dt><dd>{money(order.dueMinor)}</dd></div>
          <div><dt>{t('partial.thisCredit')}</dt><dd>{quoteBundle?money(quoteBundle.quote.expectedCreditMinor):t('partial.noQuote')}</dd></div>
          <div><dt>{t('partial.thisOut')}</dt><dd>{quoteBundle?money(quoteBundle.quote.refundAmountMinor):t('partial.noQuote')}</dd></div>
          <div><dt>{t('partial.afterDue')}</dt><dd>{quoteBundle?money(quoteBundle.quote.dueMinor):t('partial.noQuote')}</dd></div>
          <div><dt>{t('partial.stockImpact')}</dt><dd>{quoteBundle?
            quoteBundle.quote.effects.reduce((n,e)=>n+BigInt(e.releasedPieces),0n).toString()+' / '+
            quoteBundle.quote.effects.reduce((n,e)=>n+BigInt(e.restockedPieces),0n).toString()+' '+t('pi.pieces'):t('partial.needQuote')}</dd></div>
        </dl>
        {quoteBundle&&<p className="retail-refund-hint" role="status">{t('partial.verified')} · {t('partial.memo')}: {t(quoteBundle.quote.allReturned?'partial.fullReturned':'partial.active')} · {t('partial.newEvent')}</p>}
        {!quoteBundle&&<p className="retail-refund-hint" role="status">{t('partial.quoteWarning')}</p>}
        <label className="retail-refund-check"><input type="checkbox" aria-label={t('partial.financeConfirm')}
          disabled={locked||!canEdit||!quoteBundle} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          {t('partial.financeConfirm')}
        </label>
        <ReturnEmiApproval open={open} shopId={shopId} invoiceId={order.invoiceId}
          creditMinor={quoteBundle?.quote.expectedCreditMinor??null}
          refundMinor={quoteBundle?.quote.refundAmountMinor??null}
          disabled={locked||!canEdit} language={language}
          onChange={setEmiSelection}/>
        {pharmacySourcesError&&<p role="alert" className="retail-refund-error">{pharmacySourcesError}</p>}
        {error&&<p role="alert" className="retail-refund-error">{error}</p>}
        <form onSubmit={commit} className="retail-refund-actions">
          <button type="button" disabled={locked} onClick={onClose}>{t('partial.cancelAction')}</button>
          <button type="submit" disabled={posting||(!attempt.current&&(!quoteBundle||!confirmed||!canEdit||reason.trim().length<8||emiSelection?.ready!==true))}>
            {t(posting?'partial.posting':attempt.current?'partial.retry':'partial.submit')}
          </button>
        </form>
      </div>}
    </section>
  </div>;
}
