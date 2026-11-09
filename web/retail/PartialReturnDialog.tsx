import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {OrderPaymentMethod} from '../../shared/order-delivery-contract.js';
import {
  getTrackedOrder,newOrderKey,OrderRequestError,partialRefundMinor,quantityFromMilli,
  requestPartialQuote,returnTrackedOrder,trackedPartialAvailability,trackedQuantityMilli,
  type TrackedOrderDetailResponse,type TrackedPartialItem,type TrackedPartialQuote,
  type TrackedPartialQuoteDraft,type TrackedPartialReturnInput,type TrackedReturnRecord
} from '../order-delivery-api.js';
import {useRefundFocus} from './RefundDialog.js';
import './refund-dialog.css';
import {formatReturnStockCounts} from './return-stock-summary.js';

type Choice={received:string;cancel:string;inspected:boolean;condition:'RESTOCKABLE'|'DAMAGED'};
type Props={
  open:boolean;shopId:string;detail:TrackedOrderDetailResponse;active:boolean;role:'OWNER'|'CASHIER';
  onClose:()=>void;onRecorded:(result:TrackedReturnRecord)=>void;onUnavailable?:()=>void;
};
const money=(n:number)=>Number.isSafeInteger(n)&&n>=0?
  '৳'+(BigInt(n)/100n).toLocaleString('en-BD')+'.'+String(BigInt(n)%100n).padStart(2,'0'):'যাচাই হয়নি';
const zero:Choice={received:'0',cancel:'0',inspected:false,condition:'DAMAGED'};
const mills=(s:string)=>trackedQuantityMilli(s)??0n;

/** Draft-only frontend: money credit comes exclusively from an owner-authorized
 * read-only server quote. Until A00 implements /returns/preview, submit stays disabled.
 * The eventual POST rechecks money, inventory, ownership and version in PostgreSQL.
 */
export function PartialReturnDialog({open,shopId,detail,active,role,onClose,onRecorded,onUnavailable}:Props){
  const order=detail.order;
  const [choices,setChoices]=useState<Record<string,Choice>>({});
  const [reason,setReason]=useState(''),[reference,setReference]=useState('');
  const [moneyInput,setMoneyInput]=useState('0'),[method,setMethod]=useState<OrderPaymentMethod>('CASH');
  const [quoteBundle,setQuoteBundle]=useState<{quote:TrackedPartialQuote;draft:TrackedPartialQuoteDraft}|null>(null);
  const [confirmed,setConfirmed]=useState(false),[loading,setLoading]=useState(false),[posting,setPosting]=useState(false);
  const [error,setError]=useState(''),[record,setRecord]=useState<TrackedReturnRecord|null>(null);
  const [blocked,setBlocked]=useState(false);
  const attempt=useRef<{key:string;body:TrackedPartialReturnInput}|null>(null);
  const inFlight=useRef(false);
  const locked=loading||posting||Boolean(attempt.current);
  const dialog=useRefundFocus(open,locked,onClose);
  useEffect(()=>{
    if(open){
      setChoices({});setReason('');setReference('');setMoneyInput('0');setMethod('CASH');
      setQuoteBundle(null);setConfirmed(false);setLoading(false);setPosting(false);
      setError('');setRecord(null);setBlocked(false);attempt.current=null;
    }
  },[open,order.invoiceId]);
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
    if(!canEdit)return {error:availability.reason||'রিটার্ন চালু নেই'};
    if(refundMinor===null||refundMinor>netCollected)
      return {error:'টাকা ফেরতের পরিমাণ বর্তমান net collection-এর মধ্যে দিন।'};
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
        return {error:l.description+': ফেরতের পরিমাণ অবৈধ। তিন ঘরের বেশি দশমিক চলবে না।'};
      const maxCancel=original-delivered-returnedUnhanded;
      if(received>maxReceived||cancel>maxCancel)
        return {error:l.description+': আগে ফেরত/ডেলিভারি হয়ে যাওয়া পরিমাণ আবার নেওয়া যাবে না।'};
      if(received+cancel===0n)continue;
      if(received>0n&&!selected.inspected)
        return {error:l.description+': হাতে পাওয়া পণ্য পরীক্ষা করে চেক করুন।'};
      items.push({invoiceLineId:l.id,quantity:quantityFromMilli(received+cancel),
        receivedQuantity:quantityFromMilli(received),inspected:received>0n,
        restockable:received>0n&&selected.condition==='RESTOCKABLE'});
    }
    if(items.length===0)return {error:'অন্তত একটি পণ্যের ফেরত/বাতিল পরিমাণ লিখুন।'};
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
        'সার্ভারে read-only Return Preview API এখনো নেই। Agent 00 integration ছাড়া রিটার্ন রেকর্ড করা যাবে না।':
        (e instanceof Error?e.message:'সার্ভারের quote যাচাই করা যায়নি'));
    }finally{setLoading(false);}
  }
  async function commit(event:FormEvent){
    event.preventDefault();
    if(inFlight.current||record||
      (!attempt.current&&(!quoteBundle||!confirmed||!canEdit||reason.trim().length<8)))return;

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
          setError('নতুন করে server quote যাচাই করুন।');return;
        }
        const q=quoteBundle.quote;
        if(Date.now()-Date.parse(q.quotedAt)>120000||
          Date.now()<Date.parse(q.quotedAt)-30000){
          setQuoteBundle(null);setConfirmed(false);
          setError('Quote-এর মেয়াদ শেষ; নতুন করে যাচাই করুন।');return;
        }
        // Freeze the immutable request (including the key) before the first
        // asynchronous preflight. A preflight rejection has sent NO return POST,
        // so clear it; once POST begins, unknown outcomes keep it for replay.
        const body:TrackedPartialReturnInput={confirmed:true,scope:'PARTIAL_ITEMS',
          reason:reason.trim(),expectedCreditBeforeMinor:q.expectedCreditBeforeMinor,
          expectedCreditMinor:q.expectedCreditMinor,refundAmountMinor:q.refundAmountMinor,
          items:quoteBundle.draft.items,
          ...(q.refundAmountMinor>0?{method}:{}),
          ...(q.refundAmountMinor>0&&reference.trim()?{reference:reference.trim()}:{}),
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
            setError('মেমোর টাকা/ডেলিভারি পরিবর্তিত হয়েছে। আবার খুলে নতুন preview নিন।');
            return;
          }
        }catch(e){
          attempt.current=null;
          setError((e instanceof Error?e.message:'বর্তমান মেমো যাচাই হয়নি')+
            ' — কোনো রিটার্ন পাঠানো হয়নি।');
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
        if(result.scope!=='PARTIAL_ITEMS')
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
        setError((e instanceof Error?e.message:'রিটার্ন সম্পন্ন হয়নি')+(attempt.current?
          ' — ফল অনিশ্চিত। ফর্ম বন্ধ করবেন না; একই key এবং একই payload দিয়ে retry করুন।':
          ' — কোনো নতুন অনুরোধ পাঠানোর আগে মেমো আবার খুলুন।'));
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
        <h2 id="tracked-partial-title">পণ্যভিত্তিক আংশিক রিটার্ন</h2>
        <button type="button" aria-label="বন্ধ করুন" disabled={locked} onClick={onClose}>×</button>
      </header>
      <div className="retail-refund-invoice"><span>মেমো #{order.invoiceNumber}</span><strong>{money(order.totalMinor)}</strong></div>
      {record?.scope==='PARTIAL_ITEMS'?<div role="status" tabIndex={0} className="tracked-return-success">
        <h3>{record.status==='POSTED'?'আংশিক রিটার্ন রেকর্ড হয়েছে — মেমো চালু আছে':'সব পণ্য ফেরত — মেমো বন্ধ হয়েছে'}</h3>
        <p>রিটার্ন #{record.returnId} · {record.recordedAt}{record.replayed?' · একই অনুরোধের ফল':''}</p>
        <p>এবার credit {money(record.creditMinor)} · ম্যানুয়াল ফেরতের রেকর্ড {money(record.refundAmountMinor)} · এখন বাকি {money(record.dueMinor)}</p>
        <p>সব মিলিয়ে credit {money(record.cumulativeCreditMinor)} · মোট ফেরত {money(record.cumulativeRefundMinor)}</p>
        <p>রিজার্ভ মুক্ত {formatReturnStockCounts(record.effects.map(e=>({baseUnits:e.releasedPieces,unitCode:order.lineItems.find(l=>l.id===e.invoiceLineId)?.unitCode})))} · পরীক্ষা করে স্টকে যোগ {formatReturnStockCounts(record.effects.map(e=>({baseUnits:e.restockedPieces,unitCode:order.lineItems.find(l=>l.id===e.invoiceLineId)?.unitCode})))}।</p>
        <p>প্রদানকারীর স্বয়ংক্রিয় টাকা ফেরত নয়; এটি ম্যানুয়াল রেকর্ড।</p>
        <footer className="retail-refund-actions"><button type="button" data-autofocus onClick={onClose}>মেমোতে ফিরুন</button></footer>
      </div>:<div className="retail-partial-body">
        <p className="retail-refund-notice">
          একবারে শুধু নির্বাচিত পণ্য/পরিমাণ credit হবে; বাকি মেমো চালু থাকবে।
          ডেলিভারি হওয়া পণ্য হাতে পেয়ে পরীক্ষা না করে স্টক যোগ করবেন না। ক্ষতিগ্রস্ত পণ্যে স্টক যোগ হবে না।
          কোনো ব্যাংক/মোবাইল provider reversal স্বয়ংক্রিয়ভাবে হয় না।
        </p>
        {!canEdit&&<p role="alert">{blocked?'নতুন রিটার্নের আগে মেমো আবার খুলুন।':availability.reason}</p>}
        <form onSubmit={preview} aria-label="পণ্যভিত্তিক রিটার্নের খসড়া">
          <fieldset className="tracked-return-inspection" disabled={locked||!canEdit}>
            <legend>যে পণ্য ও পরিমাণ ফেরত/বাতিল করবেন</legend>
            {order.lineItems.map(l=>{
              const v=choices[l.id]??zero;
              const received=trackedQuantityMilli(l.netDeliveredQuantity??'')??0n;
              const original=trackedQuantityMilli(l.quantity)??0n;
              const alreadyDelivered=trackedQuantityMilli(l.deliveredQuantity)??0n;
              const returnedUnhanded=trackedQuantityMilli(l.returnedUnhandedQuantity??'')??0n;
              const cancel=original-alreadyDelivered-returnedUnhanded;
              return <div className="retail-partial-line" key={l.id}>
                <strong>{l.description}</strong>
                <small>মোট {l.quantity} · আগে ফেরত {l.returnedQuantity??'যাচাই হয়নি'} · হাতে দেওয়া কিন্তু এখনো ফেরত নয় {quantityFromMilli(received)} · ডেলিভারি না হওয়া বাকি {quantityFromMilli(cancel)}</small>
                <div className="retail-partial-line-fields">
                  <label>হাতে ফেরত পাওয়া (সর্বোচ্চ {quantityFromMilli(received)})
                    <input type="text" inputMode="decimal" value={v.received}
                      onChange={e=>changeChoice(l.id,{received:e.target.value})}
                      aria-label={l.description+' হাতে ফেরত পাওয়া'}/></label>
                  <label>না দেওয়া পণ্য বাতিল (সর্বোচ্চ {quantityFromMilli(cancel)})
                    <input type="text" inputMode="decimal" value={v.cancel}
                      onChange={e=>changeChoice(l.id,{cancel:e.target.value})}
                      aria-label={l.description+' রিজার্ভ বাতিল'}/></label>
                </div>
                {mills(v.received)>0n&&<>
                  <label className="retail-refund-check"><input type="checkbox"
                    checked={v.inspected} onChange={e=>changeChoice(l.id,{inspected:e.target.checked})}/>
                    ফেরত আসা {v.received} ইউনিট হাতে পেয়ে পরীক্ষা করেছি
                  </label>
                  <label>ফেরত পণ্যের অবস্থা
                    <select value={v.condition} onChange={e=>changeChoice(l.id,{condition:e.target.value as Choice['condition']})}>
                      <option value="DAMAGED">ক্ষতিগ্রস্ত / বিক্রয়যোগ্য নয় — স্টক যোগ হবে না</option>
                      <option value="RESTOCKABLE">ভালো ও বিক্রয়যোগ্য — মূল স্টক ইতিহাস অনুযায়ী যোগ করুন</option>
                    </select>
                  </label>
                </>}
              </div>;
            })}
          </fieldset>
          <label>ম্যানুয়াল টাকা ফেরত (টাকা, ০ হলে শুধু credit)
            <input data-autofocus type="text" inputMode="decimal" value={moneyInput}
              disabled={locked||!canEdit} onChange={e=>{setMoneyInput(e.target.value);resetQuote();}} aria-label="ম্যানুয়াল ফেরতের টাকা"/></label>
          {refundMinor!==null&&refundMinor>0&&<>
            <label>টাকা ফেরতের মাধ্যম
              <select disabled={locked||!canEdit} value={method}
                onChange={e=>{setMethod(e.target.value as OrderPaymentMethod);resetQuote();}}>
                <option value="CASH">নগদ ফেরত</option>
                <option value="MANUAL_MOBILE">ম্যানুয়াল মোবাইল</option>
                <option value="MANUAL_BANK">ম্যানুয়াল ব্যাংক</option>
              </select></label>
            <label>রেফারেন্স (ঐচ্ছিক)<input maxLength={120} value={reference}
              disabled={locked||!canEdit} onChange={e=>{setReference(e.target.value);resetQuote();}}/></label>
          </>}
          <label>কারণ (কমপক্ষে ৮ অক্ষর)
            <textarea rows={2} minLength={8} maxLength={300} value={reason} disabled={locked||!canEdit}
              onChange={e=>{setReason(e.target.value);resetQuote();}} aria-label="আংশিক রিটার্নের কারণ"/></label>
          <div className="retail-refund-actions">
            <button type="submit" disabled={locked||!canEdit||refundMinor===null||reason.trim().length<8}>
              {loading?'সার্ভার quote যাচাই হচ্ছে…':'সার্ভার থেকে রিটার্ন হিসাব যাচাই করুন'}</button>
          </div>
        </form>
        <dl className="tracked-return-impact" aria-label="আংশিক রিটার্নের যাচাইকৃত হিসাব">
          <div><dt>মূল বিল</dt><dd>{money(order.totalMinor)}</dd></div>
          <div><dt>আগের credit</dt><dd>{money(order.creditAdjustmentMinor??NaN)}</dd></div>
          <div><dt>আগের manual refunds</dt><dd>{money(order.refundedMinor??NaN)}</dd></div>
          <div><dt>এখনকার বাকি</dt><dd>{money(order.dueMinor)}</dd></div>
          <div><dt>এইবার credit (সার্ভার)</dt><dd>{quoteBundle?money(quoteBundle.quote.expectedCreditMinor):'যাচাইকৃত quote নেই'}</dd></div>
          <div><dt>এইবার money-out</dt><dd>{quoteBundle?money(quoteBundle.quote.refundAmountMinor):'যাচাইকৃত quote নেই'}</dd></div>
          <div><dt>এবারের পর বাকি</dt><dd>{quoteBundle?money(quoteBundle.quote.dueMinor):'যাচাইকৃত quote নেই'}</dd></div>
          <div><dt>রিজার্ভ মুক্ত / স্টকে ফেরত</dt><dd>{quoteBundle?
            quoteBundle.quote.effects.reduce((n,e)=>n+BigInt(e.releasedPieces),0n).toString()+' / '+
            quoteBundle.quote.effects.reduce((n,e)=>n+BigInt(e.restockedPieces),0n).toString()+' পিস':'সার্ভার quote প্রয়োজন'}</dd></div>
        </dl>
        {quoteBundle&&<p className="retail-refund-hint" role="status">সার্ভার quote যাচাইকৃত · মেমোর পরবর্তী অবস্থা: {quoteBundle.quote.allReturned?'পুরো ফেরত':'চালু থাকবে'} · আর্থিক ইতিহাস পরিবর্তন নয়, নতুন event হবে।</p>}
        {!quoteBundle&&<p className="retail-refund-hint" role="status">সার্ভারের যাচাইকৃত quote ছাড়া কোনো রিটার্ন submit করা যাবে না।</p>}
        <label className="retail-refund-check"><input type="checkbox" aria-label="চূড়ান্ত আর্থিক নিশ্চিতকরণ"
          disabled={locked||!canEdit||!quoteBundle} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          সার্ভারের credit, manual টাকা ফেরত, বর্তমান বাকি, reserved stock release এবং হাতে পরীক্ষা করা পণ্যের restock/nonrestock সব যাচাই করেছি।
        </label>
        {error&&<p role="alert" className="retail-refund-error">{error}</p>}
        <form onSubmit={commit} className="retail-refund-actions">
          <button type="button" disabled={locked} onClick={onClose}>বাতিল</button>
          <button type="submit" disabled={posting||(!attempt.current&&(!quoteBundle||!confirmed||!canEdit||reason.trim().length<8))}>
            {posting?'রেকর্ড হচ্ছে…':attempt.current?'একই রিটার্ন রিট্রাই করুন':'নির্বাচিত পণ্য রিটার্ন রেকর্ড করুন'}
          </button>
        </form>
      </div>}
    </section>
  </div>;
}
