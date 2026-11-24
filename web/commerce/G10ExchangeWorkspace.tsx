import React,{useEffect,useRef,useState} from 'react';
import {
  g10DraftFingerprint,g10PostingBlocker,postG10AtomicExchange,
  readG10CommittedReceipt,requestG10Quote,requestG10CashierHandoff,
  readG10OwnerHandoffs,g10DraftFromHandoff,G10ClientError,
  type G10CommitReceipt,type G10ExchangeDraft,type G10ExchangeRole,
  type G10ServerQuote,type G10OwnerHandoff,type G10PackPageCursor
} from './g10-exchange-client.js';
import {
  g10RecoveryPointer,readG10PendingReceipt,saveG10PendingReceipt,
  clearCommittedG10PendingReceipt,type G10PendingReceipt
} from './g10-pending-receipt-store.js';

/**
 * Shared React/Capacitor G10 candidate. A00 must supply authenticated,
 * shop-bound original/replacement choices and a server-derived preview.
 * This is intentionally NOT mounted in the global app before G10/079 signoff.
 */
export type G10ExchangeWorkspaceProps={
  shopId:string;
  /** Authenticated account identity; never a customer phone or device-generated ID. */
  actorUserId:string;
  role:G10ExchangeRole;
  enabled?:boolean;
  originalInvoices:readonly {id:string;label:string;lines:readonly {
    id:string;label:string;returnedBeforeMinor:string;
  }[]}[];
  replacementProducts:readonly {id:string;label:string;
    units?:readonly {id:string;label:string;code:string}[]}[];
  /** A00 must supply owner-authorized OPEN shifts; never accept arbitrary shop shifts. */
  availableCashShifts?:readonly {id:string;label:string}[];
  /** Defaults to the authenticated read-only server quote; no client price computation. */
  quoteOnServer?:(draft:G10ExchangeDraft,page?:G10PackPageCursor)=>Promise<G10ServerQuote>;
  onCashierHandoff?:(draft:G10ExchangeDraft)=>void|Promise<void>;
};
const initial=():G10ExchangeDraft=>({
  originalInvoiceId:'',originalInvoiceLineId:'',returnedQuantity:'1',
  replacementProductId:'',replacementQuantity:'1',reason:'',
  returnRestockable:false,originalReturnInspected:false,
  collectedNowMinor:'0'
});
const money=(raw:string)=>{
  try{return '৳'+(BigInt(raw)/100n).toString()+'.'+
    (BigInt(raw)%100n).toString().padStart(2,'0');}
  catch{return '—';}
};

type RecoveryState={scope:string;pending:G10PendingReceipt|null;error:string|null};
const recoveryScope=(shopId:string,actorUserId:string)=>shopId+':'+actorUserId;
function loadRecovery(shopId:string,actorUserId:string):RecoveryState{
  const scope=recoveryScope(shopId,actorUserId);
  try{return {scope,pending:readG10PendingReceipt(shopId,actorUserId),error:null};}
  catch(e){return {scope,pending:null,
    error:e instanceof Error?e.message:'G10_RECOVERY_UNAVAILABLE'};}
}

export function G10ExchangeWorkspace({
  shopId,actorUserId,role,enabled=false,originalInvoices,replacementProducts,
  availableCashShifts=[],quoteOnServer,onCashierHandoff
}:G10ExchangeWorkspaceProps){
  const [draft,setDraft]=useState<G10ExchangeDraft>(initial);
  const [approvedClaims,setApprovedClaims]=useState<{id:string;serialNumber:string;invoiceId:string;invoiceLineId:string;invoiceNumber:string;productName:string}[]>([]);
  const [claimSelection,setClaimSelection]=useState('');
  const [newSaleTerms,setNewSaleTerms]=useState<''|'NEW_SALE_TERMS'|'REMAINING_ORIGINAL_TERMS'>('');
  const [quoteState,setQuoteState]=useState<{
    quote:G10ServerQuote;fingerprint:string;shopId:string
  }|null>(null);
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState<string|null>(null);
  const [receipt,setReceipt]=useState<G10CommitReceipt|null>(null);
  type ActiveWarrantyAdvice={eligible:true;advisoryOnly:true;postingAllowed:false;originalSerialNumber:string;replacementSerialNumber:string;reason:string;originalEmi?:{schemaReady:boolean;activePlanId:string|null;effectiveStatus:string|null;remainingDueMinor:string|null;ownerReconciliationRequired:boolean}};
  const [activeWarrantyPreview,setActiveWarrantyPreview]=useState<{fingerprint:string;claimId:string;result:ActiveWarrantyAdvice}|null>(null);
  const [handoffConfirmed,setHandoffConfirmed]=useState(false);
  const [ownerHandoffs,setOwnerHandoffs]=useState<G10OwnerHandoff[]|null>(null);
  const [recovery,setRecovery]=useState(()=>loadRecovery(shopId,actorUserId));
  const scope=recoveryScope(shopId,actorUserId);
  // Permission changes invalidate any in-flight UI callback, even for the
  // same user/shop. Persisted recovery remains keyed by actor identity only.
  const uiScope=scope+':'+role;
  const activeScope=useRef(uiScope);
  activeScope.current=uiScope;
  const recoveryReady=recovery.scope===scope&&!recovery.error;
  const uncertain=recoveryReady?recovery.pending:null;
  const singleFlight=useRef(false);
  const invoice=originalInvoices.find(item=>item.id===draft.originalInvoiceId);
  const line=invoice?.lines.find(item=>item.id===draft.originalInvoiceLineId);
  const selectedProduct=replacementProducts.find(item=>item.id===draft.replacementProductId);
  const quote=quoteState?.shopId===shopId?quoteState.quote:null;
  const fingerprint=quoteState?.shopId===shopId?quoteState.fingerprint:null;
  const blocker=g10PostingBlocker({
    role,enabled,shopId,draft,quote,
    quotedDraftFingerprint:fingerprint
  });
  useEffect(()=>{
    // Switching account/shop must not discard the previous pending key.
    setDraft(initial());setQuoteState(null);setReceipt(null);setApprovedClaims([]);setClaimSelection('');setNewSaleTerms('');setActiveWarrantyPreview(null);
    setHandoffConfirmed(false);setOwnerHandoffs(null);
    setRecovery(loadRecovery(shopId,actorUserId));setProblem(null);
    // A previous identity's async completion must not leave this view busy.
    setBusy(false);
  },[shopId,actorUserId,role]);
  const patch=(fields:Partial<G10ExchangeDraft>)=>{
    if('originalInvoiceId' in fields||'originalInvoiceLineId' in fields){
      setClaimSelection('');setNewSaleTerms('');
      fields={...fields,warrantyReplacement:undefined,ownerConfirmedPhysicalCashHandover:false,physicalCashShiftId:undefined,physicalCashRefundReference:undefined,originalReturnInspected:false,emi:undefined};
    }
    // Previously recorded owner agreement terms must not silently follow a
    // changed physical selection, refund or external payment method to a
    // different exchange. Unrelated UI edits keep the existing draft.
    if(draft.emi&&['returnedQuantity','replacementProductId','replacementQuantity',
      'replacementSellingUnitId','originalSerialNumbers','replacementSerialNumbers',
      'originalPhysicalPackIds','replacementPhysicalPackIds','warrantyReplacement',
      'returnRestockable','reason','collectedNowMinor','collectionMethod',
      'physicalCashShiftId','ownerConfirmedPhysicalCashHandover',
      'physicalCashRefundReference'].some(key=>key in fields))
      fields={...fields,emi:undefined};
    setDraft(previous=>({...previous,...fields}));
    const quoteInputs=['originalInvoiceId','originalInvoiceLineId','emi',
      'returnedQuantity','replacementProductId','replacementSellingUnitId',
      'replacementQuantity','originalSerialNumbers','replacementSerialNumbers','originalPhysicalPackIds','replacementPhysicalPackIds','warrantyReplacement',
      'reason','returnRestockable','originalReturnInspected'];
    if(quoteInputs.some(key=>key in fields))setQuoteState(null);
    setActiveWarrantyPreview(null);setProblem(null);setHandoffConfirmed(false);
  };
  const updateEmi=(lane:'originalReschedule'|'replacementAgreement',
    value:NonNullable<G10ExchangeDraft['emi']>['originalReschedule'])=>
    patch({emi:{...draft.emi,[lane]:value}});
  async function loadApprovedClaims(){
    const source=uiScope;
    try{const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/warranty/claims?status=REPLACEMENT_APPROVED',{credentials:'same-origin',cache:'no-store'});
      if(!r.ok)throw Error('G10_WARRANTY_CLAIMS_UNAVAILABLE');
      const data=await r.json();if(activeScope.current!==source)return;
      setApprovedClaims(data.claims.filter((c:{status:string;serialReplacementRequired?:boolean;serialNumber?:string;invoiceId?:string;invoiceLineId?:string})=>c.status==='REPLACEMENT_APPROVED'&&c.serialReplacementRequired===true&&Boolean(c.serialNumber)&&originalInvoices.some(i=>i.id===c.invoiceId&&i.lines.some(l=>l.id===c.invoiceLineId))));
    }catch(e){if(activeScope.current===source)setProblem((e as Error).message);}
  }
  async function preview(page:G10PackPageCursor={}){
    if(singleFlight.current||uncertain)return;
    singleFlight.current=true;setBusy(true);setProblem(null);setQuoteState(null);
    const snapshot=g10DraftFingerprint(draft),sourceShop=shopId,
      sourceUiScope=uiScope;
    try{
      const fresh=await (quoteOnServer??((d,p)=>requestG10Quote(shopId,d,p)))(draft,page);
      if(activeScope.current!==sourceUiScope)return;
      setQuoteState({quote:fresh,fingerprint:snapshot,shopId:sourceShop});
    }catch(e){
      if(activeScope.current===sourceUiScope)
        setProblem(e instanceof Error?e.message:'G10_QUOTE_UNAVAILABLE');
    }finally{
      singleFlight.current=false;
      if(activeScope.current===sourceUiScope)setBusy(false);
    }
  }
  async function checkActiveWarrantyReplacement(){
    const policy=draft.warrantyReplacement;
    const serials=draft.replacementSerialNumbers?.map(s=>s.trim()).filter(Boolean)??[];
    if(singleFlight.current||uncertain||!quote||quote.reason!=='G10_ACTIVE_LOCATION_WRITER_PENDING'||
       !quote.locationStock||!policy||serials.length!==1||!claimSelection||policy.claimId!==claimSelection)return;
    singleFlight.current=true;setBusy(true);setProblem(null);setActiveWarrantyPreview(null);
    const sourceScope=uiScope,snapshot=g10DraftFingerprint(draft);
    try{
      const params=new URLSearchParams({
        replacementSerialNumber:serials[0],sourceLocationId:quote.locationStock.locationId,
        coveragePolicy:policy.coveragePolicy,
        ...(policy.customerAgreedSubstituteOrUpgrade?{customerAgreedSubstituteOrUpgrade:'true'}:{})
      });
      const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/warranty/claims/'+
        encodeURIComponent(policy.claimId)+'/replacement-preflight?'+params.toString(),
        {method:'GET',credentials:'same-origin',cache:'no-store'});
      const body:unknown=await response.json().catch(()=>null);
      if(!response.ok)throw Error(body&&typeof body==='object'&&'code' in body&&typeof body.code==='string'?body.code:'G16_WARRANTY_PREFLIGHT_UNAVAILABLE');
      if(!body||typeof body!=='object'||!('eligible' in body)||body.eligible!==true||
        !('postingAllowed' in body)||body.postingAllowed!==false||
        !('advisoryOnly' in body)||body.advisoryOnly!==true)
        throw Error('G16_WARRANTY_PREFLIGHT_PROOF_INVALID');
      if(activeScope.current===sourceScope)
        setActiveWarrantyPreview({fingerprint:snapshot,claimId:policy.claimId,result:body as ActiveWarrantyAdvice});
    }catch(e){
      if(activeScope.current===sourceScope)setProblem(e instanceof Error?e.message:'G16_WARRANTY_PREFLIGHT_UNAVAILABLE');
    }finally{
      singleFlight.current=false;
      if(activeScope.current===sourceScope)setBusy(false);
    }
  }
  async function commit(){
    if(blocker||singleFlight.current||!quote||!recoveryReady||uncertain||receipt||(claimSelection&&!newSaleTerms))return;
    singleFlight.current=true;setBusy(true);setProblem(null);
    const key=crypto.randomUUID(),originalId=draft.originalInvoiceId,
      sourceScope=scope,sourceUiScope=uiScope;
    let pending:G10PendingReceipt;
    try{
      pending=g10RecoveryPointer({shopId,actorUserId,originalInvoiceId:originalId,
        idempotencyKey:key});
      // Save first; if browser storage cannot retain the key, do NOT POST.
      saveG10PendingReceipt(pending);
      if(activeScope.current===sourceUiScope)
        setRecovery({scope:sourceScope,pending,error:null});
    }catch(e){
      if(activeScope.current===sourceUiScope){
        setProblem(e instanceof Error?e.message:'G10_RECOVERY_WRITE_FAILED');
        setRecovery(loadRecovery(shopId,actorUserId));
      }
      singleFlight.current=false;
      if(activeScope.current===sourceUiScope)setBusy(false);
      return;
    }
    try{
      const committed=await postG10AtomicExchange(shopId,key,draft,quote);
      clearCommittedG10PendingReceipt(pending);
      if(activeScope.current===sourceUiScope){
        setRecovery({scope:sourceScope,pending:null,error:null});
        setReceipt(committed);
      }
    }catch(e){
      // A 4xx is also fenced until a read-only receipt is reconciled.
      // Never silently issue a second exchange POST.
      if(activeScope.current===sourceUiScope)
        setProblem(e instanceof G10ClientError?e.code:'G10_COMMIT_UNCERTAIN_CHECK_RECEIPT');
      try{
        const result=await readG10CommittedReceipt(shopId,originalId,key);
        if(result.committed){
          clearCommittedG10PendingReceipt(pending);
          if(activeScope.current===sourceUiScope){
            setReceipt(result.receipt);
            setRecovery({scope:sourceScope,pending:null,error:null});
            setProblem(null);
          }
        }
      }catch{
        if(activeScope.current===sourceUiScope)
          setProblem('G10_COMMIT_UNCERTAIN_CHECK_RECEIPT');
      }
    }finally{
      singleFlight.current=false;
      if(activeScope.current===sourceUiScope)setBusy(false);
    }
  }
  async function requestOwnerReview(){
    if(role!=='CASHIER'||!enabled||!quote||singleFlight.current||
       uncertain||handoffConfirmed||!recoveryReady)return;
    singleFlight.current=true;setBusy(true);setProblem(null);
    const sourceUiScope=uiScope;
    try{
      if(onCashierHandoff)await onCashierHandoff(draft);
      else{
        const key='g10_handoff_'+crypto.randomUUID().replaceAll('-','');
        await requestG10CashierHandoff(shopId,key,draft);
      }
      if(activeScope.current===sourceUiScope)setHandoffConfirmed(true);
    }catch(e){
      if(activeScope.current===sourceUiScope)
        setProblem(e instanceof Error?e.message:'G10_HANDOFF_UNAVAILABLE');
    }finally{
      singleFlight.current=false;
      if(activeScope.current===sourceUiScope)setBusy(false);
    }
  }
  async function openOwnerHandoffs(){
    if(role!=='OWNER'||singleFlight.current)return;
    singleFlight.current=true;setBusy(true);setProblem(null);
    const sourceUiScope=uiScope;
    try{
      const items=await readG10OwnerHandoffs(shopId);
      if(activeScope.current===sourceUiScope)setOwnerHandoffs(items);
    }catch(e){
      if(activeScope.current===sourceUiScope)
        setProblem(e instanceof Error?e.message:'G10_OWNER_INBOX_UNAVAILABLE');
    }finally{
      singleFlight.current=false;
      if(activeScope.current===sourceUiScope)setBusy(false);
    }
  }
  function useHandoff(handoff:G10OwnerHandoff){
    try{
      const staged=g10DraftFromHandoff(handoff);
      // The audit handoff can NEVER set a posting quote or saved approval.
      setDraft(staged);setQuoteState(null);setReceipt(null);setProblem(null);
    }catch(e){
      setProblem(e instanceof Error?e.message:'G10_UNTRUSTED_HANDOFF');
    }
  }
  async function checkReceipt(){
    if(!uncertain||singleFlight.current)return;
    singleFlight.current=true;setBusy(true);
    const sourceScope=scope,sourceUiScope=uiScope;
    try{
      const result=await readG10CommittedReceipt(uncertain.shopId,
        uncertain.originalInvoiceId,uncertain.idempotencyKey);
      if(result.committed){
        clearCommittedG10PendingReceipt(uncertain);
        if(activeScope.current===sourceUiScope){
          setReceipt(result.receipt);
          setRecovery({scope:sourceScope,pending:null,error:null});
          setProblem(null);
        }
      }else if(activeScope.current===sourceUiScope)
        setProblem('G10_COMMIT_STILL_UNCONFIRMED_DO_NOT_REPOST');
    }catch{
      if(activeScope.current===sourceUiScope)
        setProblem('G10_RECEIPT_READ_UNAVAILABLE_DO_NOT_REPOST');
    }finally{
      singleFlight.current=false;
      if(activeScope.current===sourceUiScope)setBusy(false);
    }
  }
  return <section className="g10-exchange-workspace" aria-label="Item exchange">
    <header>
      <h2>পণ্য এক্সচেঞ্জ</h2>
      <p>মূল মেমো থেকে ফেরত ও প্রতিস্থাপন নির্বাচন। নতুন মেমো/স্টক/লেনদেন সার্ভার এক ট্রানজ্যাকশনে যাচাই করবে।</p>
    </header>
    {!enabled&&<p role="status">G10 চালু হয়নি—A00-এর migration ও আর্থিক যাচাই প্রয়োজন।</p>}
    {!recoveryReady&&<p role="alert">পুরোনো এক্সচেঞ্জ যাচাইয়ের local recovery পাওয়া যাচ্ছে না। নতুন POST বন্ধ। {recovery.error??'G10_RECOVERY_CONTEXT_CHANGED'}</p>}
    {role==='CASHIER'&&<p role="status">ক্যাশিয়ার অনুরোধ প্রস্তুত করতে পারবেন; টাকা ফেরত বা এক্সচেঞ্জ অনুমোদন করবেন মালিক।</p>}
    {role==='OWNER'&&<div>
      <button type="button" disabled={busy} onClick={()=>void openOwnerHandoffs()}>
        ক্যাশিয়ারদের রিভিউ অনুরোধ দেখুন
      </button>
      {ownerHandoffs&&<div role="region" aria-label="Cashier exchange requests">
        {ownerHandoffs.length===0&&<p>এখন কোনো রিভিউ অনুরোধ নেই।</p>}
        {ownerHandoffs.map(item=><div key={item.requestId}>
          <span>মেমো {item.originalInvoiceId} — ক্যাশিয়ার {item.cashierUserId}</span>
          <button type="button" disabled={busy} onClick={()=>useHandoff(item)}>
            ফর্মে আনুন এবং নতুন করে যাচাই করুন
          </button>
        </div>)}
        <p>এগুলো কেবল audit request; approval নয়। পোস্ট করার আগে নতুন quote বাধ্যতামূলক।</p>
      </div>}
    </div>}
    <div className="g10-exchange-grid">
      <label>মূল মেমো
        <select aria-label="মূল মেমো" value={draft.originalInvoiceId} disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({originalInvoiceId:e.target.value,originalInvoiceLineId:'',originalSerialNumbers:undefined,originalPhysicalPackIds:undefined})}>
          <option value="">মেমো নির্বাচন</option>
          {originalInvoices.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      <label>ফেরত দেওয়া পণ্য
        <select aria-label="ফেরত দেওয়া পণ্য" value={draft.originalInvoiceLineId} disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({originalInvoiceLineId:e.target.value,originalSerialNumbers:undefined,originalPhysicalPackIds:undefined})}>
          <option value="">লাইন নির্বাচন</option>
          {invoice?.lines.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      <label>ফেরত পরিমাণ
        <input value={draft.returnedQuantity} inputMode="decimal"
          disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({returnedQuantity:e.target.value})}/>
      </label>
      <label>নতুন পণ্য
        <select aria-label="নতুন পণ্য" value={draft.replacementProductId} disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({replacementProductId:e.target.value,
            replacementSellingUnitId:undefined,replacementSerialNumbers:undefined,replacementPhysicalPackIds:undefined})}>
          <option value="">পণ্য নির্বাচন</option>
          {replacementProducts.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      {selectedProduct?.units&&selectedProduct.units.length>0&&
        <label>বিক্রয় ইউনিট (Piece / Pack / Box / Carton)
          <select value={draft.replacementSellingUnitId??''}
            disabled={busy||Boolean(uncertain)}
            onChange={e=>patch({replacementSellingUnitId:e.target.value||undefined,replacementPhysicalPackIds:undefined})}>
            <option value="">Default product unit</option>
            {selectedProduct.units.map(unit=>
              <option key={unit.id} value={unit.id}>{unit.label} ({unit.code})</option>)}
          </select>
        </label>}
      <label>নতুন পণ্যের পরিমাণ
        <input value={draft.replacementQuantity} inputMode="decimal"
          disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({replacementQuantity:e.target.value})}/>
      </label>
      {role==='OWNER'&&<>
        <fieldset disabled={busy||Boolean(uncertain)}><legend>অনুমোদিত warranty replacement (ঐচ্ছিক)</legend>
          <button type="button" onClick={()=>void loadApprovedClaims()}>অনুমোদিত ক্লেইম দেখুন</button>
          <label>ক্লেইম নির্বাচন<select value={claimSelection} onChange={e=>{const id=e.target.value;const claim=approvedClaims.find(c=>c.id===id);patch({warrantyReplacement:undefined,...(claim?{originalInvoiceId:claim.invoiceId,originalInvoiceLineId:claim.invoiceLineId,returnedQuantity:'1',replacementQuantity:'1',originalSerialNumbers:[claim.serialNumber],returnRestockable:false,originalReturnInspected:false,collectedNowMinor:'0',collectionMethod:undefined,physicalCashShiftId:undefined,ownerConfirmedPhysicalCashHandover:false,physicalCashRefundReference:undefined}:{originalSerialNumbers:undefined})});setClaimSelection(id);setNewSaleTerms('');}}><option value="">সাধারণ এক্সচেঞ্জ</option>{approvedClaims.map(c=><option key={c.id} value={c.id}>{c.invoiceNumber} · {c.productName} · {c.serialNumber}</option>)}</select></label>
          {claimSelection&&<label>ওয়ারেন্টি নীতি<select value={newSaleTerms} onChange={e=>{const policy=e.target.value as typeof newSaleTerms;setNewSaleTerms(policy);patch({warrantyReplacement:policy?{claimId:claimSelection,coveragePolicy:policy}:undefined});}}><option value="">নীতি নির্বাচন করুন</option><option value="REMAINING_ORIGINAL_TERMS">পুরোনো ওয়ারেন্টির অবশিষ্ট মেয়াদ (মেয়াদ বাড়বে না)</option><option value="NEW_SALE_TERMS">নতুন বিক্রয়ের ওয়ারেন্টি</option></select> সাধারণ replacement: একই পণ্য, সমমূল্য; পুরোনো পণ্য পুনরায় বিক্রয়যোগ্য নয়।</label>}
          {claimSelection&&newSaleTerms==='NEW_SALE_TERMS'&&<label><input type="checkbox" checked={draft.warrantyReplacement?.customerAgreedSubstituteOrUpgrade===true} onChange={e=>patch({warrantyReplacement:{claimId:claimSelection,coveragePolicy:'NEW_SALE_TERMS',...(e.target.checked?{customerAgreedSubstituteOrUpgrade:true as const}:{})}})}/> গ্রাহকের সম্মতিতে বিকল্প পণ্য; সম্পূর্ণ মূল্য পার্থক্য বাস্তবে আদায় বা অনুমোদিত নগদ ফেরতের মাধ্যমে সমন্বয় করুন। নগদ ফেরত কেবল অনুমোদিত writer ও প্রকৃত OPEN cash shift-এর ক্ষেত্রে।</label>}
        </fieldset>
        <details aria-label="Signed original and replacement EMI agreements">
          <summary>EMI সমন্বয় ও নতুন স্বাক্ষরিত কিস্তির শর্ত</summary>
          <p>মূল EMI-এর পূর্বের টাকা নতুন মেমোতে স্থানান্তর হবে না। মূল রিটার্ন ও অতিরিক্ত আদায়ের পরে সার্ভার প্রকৃত বকেয়া যাচাই করবে। মূল EMI বকেয়া থাকলে নতুন revision এবং প্রতিস্থাপন EMI বকেয়া থাকলে নতুন agreement-এর শর্ত মালিককে দিতে হবে।</p>
          {(['originalReschedule','replacementAgreement'] as const).map(lane=>{
            const signed=draft.emi?.[lane];
            return <fieldset key={lane} disabled={busy||Boolean(uncertain)}>
              <legend>{lane==='originalReschedule'?'মূল EMI-এর নতুন schedule':'প্রতিস্থাপন মেমোর নতুন EMI'}</legend>
              <label><input type="checkbox" checked={Boolean(signed)}
                onChange={e=>updateEmi(lane,e.target.checked?{
                  frequency:'MONTHLY',firstDueOn:'',installmentCount:1,reason:''
                }:undefined)}/> এই মেমোর নতুন স্বাক্ষরিত কিস্তির শর্ত আছে</label>
              {signed&&<>
                <label>কিস্তির ধরন<select value={signed.frequency}
                  onChange={e=>updateEmi(lane,{...signed,frequency:e.target.value as 'WEEKLY'|'MONTHLY'})}>
                  <option value="WEEKLY">সাপ্তাহিক</option><option value="MONTHLY">মাসিক</option>
                </select></label>
                <label>প্রথম কিস্তির তারিখ<input type="date" value={signed.firstDueOn}
                  onChange={e=>updateEmi(lane,{...signed,firstDueOn:e.target.value})}/></label>
                <label>কিস্তির সংখ্যা<input type="number" min={1} max={60} step={1} value={signed.installmentCount}
                  onChange={e=>updateEmi(lane,{...signed,installmentCount:Number(e.target.value)})}/></label>
                <label>মালিকের স্বাক্ষরিত পরিবর্তনের কারণ<textarea maxLength={300} value={signed.reason}
                  onChange={e=>updateEmi(lane,{...signed,reason:e.target.value})}/></label>
              </>}
            </fieldset>;
          })}
        </details>
        <details open={quote?.packQuote?true:undefined}>
          <summary>Sealed Box / Carton এক্সচেঞ্জ যাচাই</summary>
          <p>মূল প্যাকের ID ও নতুন প্যাকের ID স্ক্যান করুন; loose পণ্যকে sealed pack হিসেবে গণনা করা হবে না। যাচাইটি এখনো posting নয়।</p>
          <label>ফেরত প্যাকের ID (প্রতি লাইনে একটি)
            <textarea aria-label="Original physical pack IDs" rows={3} maxLength={18500} disabled={busy||Boolean(uncertain)} value={(draft.originalPhysicalPackIds??[]).join('\n')} onChange={e=>patch({originalPhysicalPackIds:e.target.value.split('\n')})}/>
          </label>
          <label>নতুন প্যাকের ID (প্রতি লাইনে একটি)
            <textarea aria-label="Replacement physical pack IDs" rows={3} maxLength={18500} disabled={busy||Boolean(uncertain)} value={(draft.replacementPhysicalPackIds??[]).join('\n')} onChange={e=>patch({replacementPhysicalPackIds:e.target.value.split('\n')})}/>
          </label>
        </details>
        <label>ফেরত পণ্যের Serial / IMEI (প্রতি লাইনে একটি)
          <textarea aria-label="Original serials" rows={3} maxLength={6050} disabled={busy||Boolean(uncertain)} value={(draft.originalSerialNumbers??[]).join('\n')} onChange={e=>patch({originalSerialNumbers:e.target.value.split('\n')})}/>
        </label>
        <label>নতুন পণ্যের Serial / IMEI (প্রতি লাইনে একটি)
          <textarea aria-label="Replacement serials" rows={3} maxLength={6050} disabled={busy||Boolean(uncertain)} value={(draft.replacementSerialNumbers??[]).join('\n')} onChange={e=>patch({replacementSerialNumbers:e.target.value.split('\n')})}/>
        </label>
      </>}
      <label>কারণ
        <textarea value={draft.reason} maxLength={300}
          disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({reason:e.target.value})}/>
      </label>
      <label><input type="checkbox" checked={draft.originalReturnInspected}
        disabled={busy||Boolean(uncertain)}
        onChange={e=>patch({originalReturnInspected:e.target.checked})}/>
        পণ্য হাতে পেয়েছি ও পরীক্ষা করেছি
      </label>
      <label><input type="checkbox" checked={draft.returnRestockable}
        disabled={busy||Boolean(uncertain)}
        onChange={e=>patch({returnRestockable:e.target.checked})}/>
        ফেরত পণ্য পুনরায় বিক্রয়যোগ্য
      </label>
    </div>
    {line&&<p>মূল লাইনের পূর্ববর্তী credit: {money(line.returnedBeforeMinor)} (সার্ভার আবার যাচাই করবে)</p>}
    <button type="button" disabled={busy||!recoveryReady||Boolean(uncertain)||!draft.originalInvoiceLineId||
      !draft.replacementProductId||!draft.originalReturnInspected}
      onClick={()=>void preview()}>মূল্য ও স্টক যাচাই</button>
    {quote&&<div role="region" aria-label="Verified exchange quote">
      <p>মূল ফেরত মূল্য: {money(quote.returnedCreditMinor)}; নতুন মূল্য: {money(quote.replacementTotalMinor)}</p>
      <p>অতিরিক্ত আদায়যোগ্য: {money(quote.additionalCollectionMinor)};
        ফেরত প্রদেয়: {money(quote.manualRefundDueMinor)}</p>
      {quote.stockScope==='ORIGINAL_SALEABLE_LOCATION'&&quote.locationStock&&
        <p>মূল বিক্রয়ের লোকেশন: {quote.locationStock.locationName} · অবশিষ্ট base stock {quote.locationStock.availableBase}</p>}
      {quote.packQuote&&<div role="status">
        {quote.packQuote.original.required&&<p>মূল ফেরতযোগ্য whole pack: {quote.packQuote.original.eligibleCount}; নির্বাচিত {quote.packQuote.original.selected.length}/{quote.packQuote.original.requestedCount}।</p>}
        {quote.packQuote.replacement.required&&<p>মূল লোকেশনে বিক্রয়যোগ্য sealed pack: {quote.packQuote.replacement.eligibleCount}; নির্বাচিত {quote.packQuote.replacement.selected.length}/{quote.packQuote.replacement.requestedCount}।</p>}
        <p>{quote.packQuote.selectionVerified?'নির্বাচিত exact pack প্রমাণ যাচাই হয়েছে।':'প্রতিটি actual pack ID স্ক্যান করে পুনরায় quote যাচাই করুন।'} Posting এখনো অনুমোদিত নয়।</p>
        {role==='OWNER'&&(['original','replacement'] as const).map(lane=>{
          const proof=quote.packQuote![lane],page=proof.page;
          if(!proof.required||!page)return null;
          return <details key={lane}>
            <summary>{lane==='original'?'মূল প্যাকের তালিকা':'নতুন প্যাকের তালিকা'} ({page.options.length}/{proof.eligibleCount})</summary>
            {page.options.length===0?<p>এই পাতায় আর কোনো প্যাক নেই।</p>:<ul>{page.options.map(p=><li key={p.physicalId}><code>{p.physicalId}</code> · {p.kind} · {p.factor} PCS</li>)}</ul>}
            <button type="button" disabled={busy||Boolean(uncertain)} onClick={()=>void preview()}>প্রথম পাতা</button>
            {page.nextAfterId&&<button type="button" disabled={busy||Boolean(uncertain)}
              onClick={()=>void preview(lane==='original'?{originalPackAfterId:page.nextAfterId!}:{replacementPackAfterId:page.nextAfterId!})}>পরবর্তী পাতা</button>}
          </details>;
        })}
      </div>}
      {quote.serialSelectionVerified&&<p role="status">সার্ভারে নির্বাচিত মূল ও নতুন Serial যাচাই হয়েছে; পোস্ট করার সময় আবার যাচাই হবে।</p>}
      {quote.serialRequirements&&<p role="status">{quote.serialRequirements.original?'ফেরত পণ্যের সঠিক Serial / IMEI আবশ্যক। ':''}{quote.serialRequirements.replacement?'নতুন পণ্যের সঠিক Serial / IMEI আবশ্যক।':''}</p>}
      {quote.reason==='G10_ACTIVE_LOCATION_WRITER_PENDING'&&claimSelection&&draft.warrantyReplacement&&quote.locationStock&&<div>
        <button type="button" disabled={busy||Boolean(uncertain)||!draft.replacementSerialNumbers?.some(s=>s.trim())} onClick={()=>void checkActiveWarrantyReplacement()}>ACTIVE ওয়ারেন্টি Replacement Serial যাচাই</button>
        {activeWarrantyPreview?.fingerprint===g10DraftFingerprint(draft)&&activeWarrantyPreview.claimId===claimSelection&&<div role="status"><p>Approved claim ও Serial যাচাই: {activeWarrantyPreview.result.originalSerialNumber} → {activeWarrantyPreview.result.replacementSerialNumber}। এটি শুধু preflight; এখনো পোস্ট করা যাবে না।</p>{activeWarrantyPreview.result.originalEmi&&<p>{!activeWarrantyPreview.result.originalEmi.schemaReady?'মূল EMI schema যাচাই সম্ভব হয়নি; owner review আবশ্যক।':activeWarrantyPreview.result.originalEmi.activePlanId?'মূল EMI: '+activeWarrantyPreview.result.originalEmi.effectiveStatus+' · বকেয়া '+money(activeWarrantyPreview.result.originalEmi.remainingDueMinor??'0')+' · নতুন signed reconciliation আবশ্যক।':'মূল মেমোতে সক্রিয় EMI নেই; পুরোনো payment/return আলাদাভাবে যাচাই হবে।'}</p>}</div>}
      </div>}
      {quote.reason==='G10_ACTIVE_LOCATION_WRITER_PENDING'&&
        <p role="status">শাখার মূল custody অনুযায়ী quotation; ACTIVE exchange writer অনুমোদিত না হওয়া পর্যন্ত লেনদেন বন্ধ।</p>}
      {quote.reason==='G10_MUS_OR_SPLIT_WRITER_A00_PENDING'&&
        <p role="status">MUS/ছোট-মূল্যের replacement quotation কেবল preview; A00-এর canonical writer signoff ছাড়া POST বন্ধ।</p>}
      {quote.manualRefundDueMinor!=='0'&&!quote.downgradeRefundWriterCertified&&
        <p role="alert">কম দামের এক্সচেঞ্জ: আলাদা refund evidence writer অনুমোদিত নয়। লেনদেন বন্ধ।</p>}
      {role==='OWNER'&&quote.manualRefundDueMinor!=='0'&&
        quote.downgradeRefundWriterCertified&&
        <fieldset aria-label="Owner physical cash refund">
          <legend>নগদ ফেরত — মালিকের শারীরিক হস্তান্তর নিশ্চিতকরণ</legend>
          <p>প্রকৃত ক্যাশ ড্রয়ার থেকে {money(quote.manualRefundDueMinor)}
            গ্রাহককে দেওয়ার আগে এটি নিশ্চিত করবেন না। ব্যাংক/মোবাইল ট্রান্সফার নয়।</p>
          <label>OPEN ক্যাশ শিফট
            <select value={draft.physicalCashShiftId??''}
              disabled={busy||Boolean(uncertain)}
              onChange={e=>patch({physicalCashShiftId:e.target.value||undefined,
                ownerConfirmedPhysicalCashHandover:false})}>
              <option value="">সক্রিয় ক্যাশ শিফট নির্বাচন</option>
              {availableCashShifts.map(shift=>
                <option key={shift.id} value={shift.id}>{shift.label}</option>)}
            </select>
          </label>
          {availableCashShifts.length===0&&<p role="alert">
            অনুমোদিত OPEN ক্যাশ শিফট পাওয়া যায়নি; পোস্ট বন্ধ।
          </p>}
          <label>ক্যাশ হস্তান্তরের রেফারেন্স
            <input value={draft.physicalCashRefundReference??''} maxLength={120}
              disabled={busy||Boolean(uncertain)}
              onChange={e=>patch({physicalCashRefundReference:e.target.value})}/>
          </label>
          <label><input type="checkbox"
            checked={draft.ownerConfirmedPhysicalCashHandover===true}
            disabled={busy||Boolean(uncertain)}
            onChange={e=>patch({ownerConfirmedPhysicalCashHandover:e.target.checked})}/>
            আমি মালিক, নির্দিষ্ট টাকা বাস্তবে গ্রাহককে হাতে দিয়েছি
          </label>
        </fieldset>}
      {role==='OWNER'&&<label>এখন নথিভুক্ত আদায় (পয়সায়, প্রকৃত আদায়ের ভিত্তিতে)
        <input inputMode="numeric" value={draft.collectedNowMinor}
          disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({collectedNowMinor:e.target.value})}/>
      </label>}
      {role==='OWNER'&&<label>আদায়ের মাধ্যম
        <select value={draft.collectionMethod??''} disabled={busy||Boolean(uncertain)}
          onChange={e=>patch({collectionMethod:e.target.value?
            e.target.value as G10ExchangeDraft['collectionMethod']:undefined})}>
          <option value="">কোনো নতুন আদায় নেই</option>
          <option value="CASH">Cash</option>
          <option value="MANUAL_MOBILE">Mobile — manual record</option>
          <option value="MANUAL_BANK">Bank — manual record</option>
        </select>
      </label>}
    </div>}
    {role==='CASHIER'&&<button type="button"
      disabled={busy||!enabled||!recoveryReady||Boolean(uncertain)||
        !quote||handoffConfirmed||!draft.originalReturnInspected}
      onClick={()=>void requestOwnerReview()}>মালিকের রিভিউয়ের জন্য অনুরোধ প্রস্তুত</button>}
    {handoffConfirmed&&<p role="status">
      {onCashierHandoff?'অনুরোধ প্রস্তুত হয়েছে।':'সার্ভারে রিভিউ অনুরোধ নথিভুক্ত হয়েছে।'}
      এটি অনুমোদন বা এক্সচেঞ্জ পোস্ট নয়; মালিক নতুন quote যাচাই করবেন।
    </p>}
    {role==='OWNER'&&<button type="button" onClick={()=>void commit()}
      disabled={busy||!recoveryReady||Boolean(blocker)||Boolean(uncertain)||Boolean(receipt)||Boolean(claimSelection&&!newSaleTerms)}>
      যাচাইকৃত এক্সচেঞ্জ সম্পন্ন করুন
    </button>}
    {role==='OWNER'&&blocker&&quote&&<p role="status">প্রকাশ/পোস্ট বন্ধ: {blocker}</p>}
    {uncertain&&<div role="alert">
      <p>পোস্টের ফল নিশ্চিত নয়। আবার এক্সচেঞ্জ সাবমিট করবেন না।</p>
      <button type="button" disabled={busy} onClick={()=>void checkReceipt()}>
        শুধু পূর্ববর্তী রসিদ যাচাই করুন
      </button>
    </div>}
    {receipt&&<p role="status">সার্ভার নিশ্চিত করেছে।
      মূল মেমো: {receipt.originalInvoiceId};
      প্রতিস্থাপন মেমো: {receipt.replacementInvoiceId}।
      {receipt.physicalCashPayoutId?
        `প্রকৃত ক্যাশ ফেরত: ${money(receipt.physicallyDisbursedCashMinor??'0')}
          (পেআউট: ${receipt.physicalCashPayoutId})।`:
        'Provider reversal কার্যকর হয়েছে এমন দাবি করা হচ্ছে না।'}</p>}
    {receipt?.serialEvidence&&<section aria-label="Verified serial exchange evidence">
      <h3>যাচাইকৃত Serial / IMEI লেনদেন</h3>
      {receipt.serialEvidence.warrantyReplacement&&<p>সম্পন্ন ক্লেইম: <code>{receipt.serialEvidence.warrantyReplacement.claimId}</code> · নতুন warranty ID: <code>{receipt.serialEvidence.warrantyReplacement.replacementWarrantyId}</code> · {receipt.serialEvidence.warrantyReplacement.coveragePolicy==='REMAINING_ORIGINAL_TERMS'?'পুরোনো ওয়ারেন্টির অবশিষ্ট মেয়াদ':'নতুন বিক্রয়ের ওয়ারেন্টি'}</p>}
      {receipt.serialEvidence.returned.map(u=><p key={u.unitId}>ফেরত unit ID: <code>{u.unitId}</code> · Return event: <code>{u.returnEventId}</code></p>)}
      {receipt.serialEvidence.replacement.map(u=><p key={u.unitId}>নতুন unit ID: <code>{u.unitId}</code> · Delivery event: <code>{u.deliveryEventId}</code> · Warranty: <code>{u.warrantyId}</code></p>)}
    </section>}
    {problem&&<p role="alert">{problem}</p>}
  </section>;
}
