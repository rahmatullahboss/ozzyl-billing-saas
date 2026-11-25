import {useEffect,useState} from 'react';
import {
  getOriginalReturnEmiContext,
  type OriginalReturnEmiContext,type OriginalReturnEmiIntent,
  type OriginalReturnEmiSelection
} from '../order-delivery-api.js';

/**
 * Shared OWNER confirmation for original tracked returns.
 *
 * The server owns the actual original paid/credit/stock values and requires
 * an exact signed revision in the SAME transaction as the return. This screen
 * only prepares signed intent; a preflight estimate never posts money/stock.
 */
export function ReturnEmiApproval({open,shopId,invoiceId,creditMinor,refundMinor,
  disabled,language,onChange}:{
  open:boolean;shopId:string;invoiceId:string;
  creditMinor:number|null;refundMinor:number|null;
  disabled:boolean;language:'bn'|'en';
  onChange:(selection:OriginalReturnEmiSelection)=>void;
}){
  const [context,setContext]=useState<OriginalReturnEmiContext|null>(null);
  const [failure,setFailure]=useState<string|null>(null);
  const [approval,setApproval]=useState<{credit:number|null;refund:number|null;due:number;planId:string;revision:number}|null>(null);
  const [reason,setReason]=useState('');
  const [frequency,setFrequency]=useState<'WEEKLY'|'MONTHLY'>('MONTHLY');
  const [firstDueOn,setFirstDueOn]=useState('');
  const [installments,setInstallments]=useState('3');
  useEffect(()=>{
    if(!open)return;
    let live=true;
    setContext(null);setFailure(null);setApproval(null);setReason('');
    setFirstDueOn('');
    onChange({loading:true,active:false,ready:false,error:null});
    void getOriginalReturnEmiContext(shopId,invoiceId).then(value=>{
      if(!live)return;
      setContext(value);setFailure(null);
      if(value.schemaReady&&value.active){
        setFrequency(value.terms.frequency);
        setInstallments(String(value.terms.installmentCount));
      }
    }).catch(error=>{
      if(live){setContext(null);setFailure(error instanceof Error?error.message:'EMI history unavailable');}
    });
    return()=>{live=false;};
  },[open,shopId,invoiceId,onChange]);
  useEffect(()=>{setApproval(null);},[creditMinor,refundMinor]);

  const due=context?.schemaReady&&context.active&&creditMinor!==null&&refundMinor!==null&&
    Number.isSafeInteger(creditMinor)&&Number.isSafeInteger(refundMinor)?
    context.remainingDueMinor-creditMinor+refundMinor:null;
  const signedReason=reason.trim();
  const count=Number(installments);
  const dueValid=due!==null&&Number.isSafeInteger(due)&&due>=0;
  const reasonValid=signedReason.length>=8&&signedReason.length<=300;
  const termsValid=frequency!==undefined&&/^\d{4}-\d{2}-\d{2}$/.test(firstDueOn)&&
    Number.isSafeInteger(count)&&count>=1&&count<=60;
  const confirmed=!!approval&&context?.schemaReady===true&&context.active===true&&
    approval.planId===context.planId&&approval.revision===context.revisionNo&&
    approval.credit===creditMinor&&approval.refund===refundMinor&&approval.due===due;
  const intent:OriginalReturnEmiIntent|undefined=context?.schemaReady&&context.active&&
    confirmed&&reasonValid&&dueValid?
    (due===0?{action:'CANCEL',planId:context.planId,
      expectedRevision:context.revisionNo,ownerConfirmed:true,expectedRemainingDueMinor:0,reason:signedReason}:
      termsValid?{action:'RESCHEDULE',planId:context.planId,
        expectedRevision:context.revisionNo,ownerConfirmed:true,expectedRemainingDueMinor:due!,
        terms:{frequency,firstDueOn,installmentCount:count,reason:signedReason}}:undefined):
    undefined;

  useEffect(()=>{
    if(!open)return;
    if(failure){onChange({loading:false,active:false,ready:false,error:failure});return;}
    if(!context){onChange({loading:true,active:false,ready:false,error:null});return;}
    if(!context.schemaReady||!context.active){
      onChange({loading:false,active:false,ready:true,error:null});return;
    }
    onChange({loading:false,active:true,ready:!!intent&&dueValid,
      error:dueValid?null:due===null?'Original return quote required':'Original due evidence mismatch',
      ...(intent?{intent}:{})});
  },[open,context,failure,intent?.action,intent?.planId,intent?.expectedRevision,intent?.expectedRemainingDueMinor,
    intent?.action==='RESCHEDULE'?intent.terms.firstDueOn:undefined,
    intent?.action==='RESCHEDULE'?intent.terms.installmentCount:undefined,
    intent?.action==='RESCHEDULE'?intent.terms.frequency:undefined,
    intent?.action==='RESCHEDULE'?intent.terms.reason:intent?.reason,
    due,dueValid,onChange]);

  const taka=(value:number)=>'৳'+(BigInt(value)/100n).toString()+'.'+
    String(BigInt(value)%100n).padStart(2,'0');
  if(!open)return null;
  if(failure)return <p role="alert">{language==='bn'?'মূল EMI যাচাই ব্যর্থ: ':'Original EMI verification failed: '}{failure}</p>;
  if(!context)return <p role="status">{language==='bn'?'মূল EMI পরিকল্পনা যাচাই করা হচ্ছে…':'Checking original EMI agreement…'}</p>;
  if(!context.schemaReady||!context.active)return null;
  return <fieldset className="tracked-return-inspection" disabled={disabled}>
    <legend>{language==='bn'?'মূল EMI সমন্বয় ও মালিকের অনুমোদন':'Original EMI revision and owner authorization'}</legend>
    <p>{language==='bn'?'স্বাক্ষরিত পরিকল্পনা':'Signed plan'} #{context.planId.slice(0,8)} ·
      {language==='bn'?' Revision ':' Revision '}{context.revisionNo} ·
      {language==='bn'?'বর্তমান বকেয়া':'Current due'}: {taka(context.remainingDueMinor)}</p>
    <p>{language==='bn'?'রিটার্নের পরে অনুমিত বকেয়া':'Estimated due after return'}:
      {dueValid?taka(due!):'—'}
      {language==='bn'?' (চূড়ান্ত হিসাব সার্ভার যাচাই করবে)':' (server will verify final amount)'}</p>
    {dueValid&&due!>0&&<div className="tool-fields">
      <p>{language==='bn'?'অবশিষ্ট বকেয়ার নতুন signed EMI বাধ্যতামূলক।':'A new signed schedule is required for the remaining balance.'}</p>
      <label>{language==='bn'?'কিস্তির ধরন':'Frequency'}
        <select value={frequency} onChange={e=>{setFrequency(e.target.value as 'WEEKLY'|'MONTHLY');setApproval(null);}}>
          <option value="MONTHLY">{language==='bn'?'মাসিক':'Monthly'}</option>
          <option value="WEEKLY">{language==='bn'?'সাপ্তাহিক':'Weekly'}</option>
        </select>
      </label>
      <label>{language==='bn'?'প্রথম কিস্তির তারিখ':'First due date'}
        <input type="date" value={firstDueOn}
          onChange={e=>{setFirstDueOn(e.target.value);setApproval(null);}}/>
      </label>
      <label>{language==='bn'?'মোট কিস্তি':'Installment count'}
        <input type="number" min={1} max={60} step={1} value={installments}
          onChange={e=>{setInstallments(e.target.value);setApproval(null);}}/>
      </label>
    </div>}
    {dueValid&&due===0&&<p>{language==='bn'?
      'রিটার্নের পরে কোনো বকেয়া থাকবে না। একই transaction-এ পূর্বের EMI বাতিল হবে।':
      'No receivable remains; the original agreement will be cancelled in the same transaction.'}</p>}
    <label>{language==='bn'?'EMI সংশোধন/বাতিলের কারণ':'Reason for signed EMI change'}
      <textarea rows={2} minLength={8} maxLength={300} value={reason}
        onChange={e=>{setReason(e.target.value);setApproval(null);}}/>
    </label>
    <label className="retail-refund-check">
      <input type="checkbox" checked={confirmed} disabled={!dueValid||!reasonValid||
        (due!>0&&!termsValid)}
        onChange={e=>setApproval(e.target.checked&&dueValid?{credit:creditMinor,refund:refundMinor,due:due!,planId:context.planId,revision:context.revisionNo}:null)}/>
      {language==='bn'?
        'আমি দোকানের মালিক হিসেবে উপরে দেখানো সঠিক অবশিষ্ট বকেয়া ও নতুন EMI শর্ত বা বাতিল নিশ্চিত করছি।':
        'As owner, I approve the exact remaining due shown above and these EMI terms or cancellation.'}
    </label>
    {!dueValid&&<p role="alert">{language==='bn'?
      'রিটার্নের নির্ভরযোগ্য credit quote না পাওয়া পর্যন্ত EMI অনুমোদন দেওয়া যাবে না।':
      'A verified return credit is required before approving EMI changes.'}</p>}
  </fieldset>;
}
