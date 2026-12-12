import React,{useCallback,useEffect,useRef,useState} from 'react';
import './pharmacy-custody.css';
import {BatchPriceQuotePanel} from '../pharmacy/BatchPriceQuotePanel.js';
import {PharmacyPriceSuggestions} from '../pharmacy/PharmacyPriceSuggestions.js';
import {verifyPharmacyBulkHoldReply,type PharmacyBulkHoldBody} from './pharmacy-bulk-hold-evidence.js';

type Product={id:string;name:string;legal_class:string;enabled:boolean;
  physical_base:string;saleable_base:string;quarantine_base:string;
  provenanced_saleable_base:string;in_transit_base?:string;low_stock?:boolean};
type Lot={id:string;product_id:string;batch_number:string;expires_on:string;printed_mrp_minor?:string|null;printed_mrp_base_units?:string|null;
  purchase_receipt_line_id:string|null;custody_status:string;recalled:boolean;
  saleable_pieces:string;quarantined_pieces:string;evidence_reference:string;
  source_location_id?:string|null;location_name?:string|null;location_proven?:boolean;transit_phase?:'FORWARD'|'REVERSE'|null;days_to_expiry?:number;near_expiry?:boolean;
  original_grn_location?:{locationId:string;locationName:string;locationCode:string}|null;
  current_locations?:{locationId:string;locationName:string;locationCode:string;physicalBase:string;reservedBase?:string|null;revision:string;active:boolean}[]|null;
  location_relocation?:{sourceRevision:string;destinations:{locationId:string;locationName:string;locationCode:string}[]}|null;
  location_hold_required?:boolean;location_hold_ready?:boolean;location_hold_kinds?:('RECALL'|'QUARANTINE'|'EXPIRE_HOLD')[];location_disposal_required?:boolean;location_disposal_ready?:boolean;
  in_transit_base?:string|null;original_grn_cost?:{manufacturer:string|null;originalBase:string;originalCostMinor:string;originalMovementId:string}|null};
type TraceEvent={id:string;kind:string;pieces:string;recorded_at:string;stock_movement_id:string;invoice_id:string|null;movement_location_id:string|null};
type AffectedInvoice={invoiceId:string;invoiceNo:string;invoiceStatus:string;issuedAt:string;
  customerName:string|null;customerPhone:string|null;firstSoldAt:string;
  originalSoldBase:string;originalReturnedBase:string;unreturnedBase:string};
type ManualContactReceipt={id:string;invoiceId:string;contactMethod:string;
  contactOutcome:string;evidenceReference:string;actorUserId:string;recordedAt:string};
type TransferTrace={transfer_event_id:string;transfer_line_id:string;transfer_id:string;lane:string;pieces:string;location_id:string|null;location_name:string|null;recorded_at:string;actor_user_id:string;inspection_evidence:string|null};
type Operator={id:string;name:string;role:'OWNER'|'CASHIER';operator_approved:boolean};
type Verification={id:string;operator_user_id:string;status:string;
  credential_reference:string;authority_reference:string|null;dispensing_approved:boolean};
type Action={id:string;kind:string;pieces:string;reason:string;recorded_at:string};
type RelocationTrace={id:string;pieces:string;recorded_at:string;reason:string;evidence_reference:string;source_name:string;destination_name:string};
type SupplierLotReturn={supplier_return_id:string;purchase_receipt_line_id:string;
  batch_id:string;returned_pieces:string;credit_minor:string;ap_offset_minor:string;
  receivable_minor:string;refund_recorded_minor:string};
const held=['RECALLED','EXPIRED','QUARANTINED','NO_ORIGINAL_GRN'];
async function api<T>(url:string,method='GET',payload?:unknown,key?:string):Promise<T>{
  const response=await fetch(url,{
    method,credentials:'same-origin',headers:{
      'content-type':'application/json','x-ozzyl-client':'1',
      ...(key?{'idempotency-key':key}:{})
    },...(payload===undefined?{}:{body:JSON.stringify(payload)})
  });
  const data=await response.json().catch(()=>({code:'UNREADABLE_RESPONSE'}));
  if(!response.ok){
    const code=String(data.code||'PHARMACY_REQUEST_FAILED');
    throw Object.assign(new Error(response.status===503?'Pharmacy custody migration approval pending':code),{status:response.status});
  }
  return data as T;
}
function makeKey():string{
  if(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function')
    return crypto.randomUUID();
  // Fail closed rather than submit a financial/stock operation without strong
  // unique idempotency in older unsupported WebViews.
  throw new Error('SECURE_IDEMPOTENCY_UNAVAILABLE');
}
export default function PharmacyCustodyPanel({shopId}:Readonly<{shopId:string}>){
  const root='/api/shops/'+encodeURIComponent(shopId)+'/pharmacy';
  const [products,setProducts]=useState<Product[]>([]);
  const [lots,setLots]=useState<Lot[]>([]);
  const [operators,setOperators]=useState<Operator[]>([]);
  const [verifications,setVerifications]=useState<Verification[]>([]);
  const [supplierReturns,setSupplierReturns]=useState<SupplierLotReturn[]>([]);
  const [actions,setActions]=useState<Action[]>([]),[relocations,setRelocations]=useState<RelocationTrace[]>([]);
  const [truncated,setTruncated]=useState(false),[trace,setTrace]=useState<TraceEvent[]>([]),[traceError,setTraceError]=useState(''),[traceOffset,setTraceOffset]=useState(0),[traceNext,setTraceNext]=useState<number|null>(null);
  const [transferTrace,setTransferTrace]=useState<TransferTrace[]>([]),[transferOffset,setTransferOffset]=useState(0),[transferNext,setTransferNext]=useState<number|null>(null);
  const [affectedInvoices,setAffectedInvoices]=useState<AffectedInvoice[]>([]);
  const [manualContacts,setManualContacts]=useState<ManualContactReceipt[]>([]);
  const [manualContactReady,setManualContactReady]=useState(false);
  const [contactOffset,setContactOffset]=useState(0),[contactNext,setContactNext]=useState<number|null>(null);
  const [contactInvoice,setContactInvoice]=useState('');
  const [contactMethod,setContactMethod]=useState<'PHONE'|'IN_PERSON'|'OTHER'>('PHONE');
  const [contactOutcome,setContactOutcome]=useState<'REACHED_REPORTED'|'NO_ANSWER'|'INVALID_CONTACT'|'FOLLOW_UP_NEEDED'>('NO_ANSWER');
  const [contactEvidence,setContactEvidence]=useState('');
  const [customerOffset,setCustomerOffset]=useState(0),[customerNext,setCustomerNext]=useState<number|null>(null);
  const [batchId,setBatchId]=useState(''),[kind,setKind]=useState<'RECALL'|'QUARANTINE'|'EXPIRE_HOLD'>('RECALL');
  const [reason,setReason]=useState(''),[evidenceReference,setEvidenceReference]=useState('');
  const [disposePieces,setDisposePieces]=useState(''),[operatorId,setOperatorId]=useState('');
  const [disposalLocation,setDisposalLocation]=useState('');
  const [relocationDestination,setRelocationDestination]=useState(''),[relocationReason,setRelocationReason]=useState(''),[relocationEvidence,setRelocationEvidence]=useState(''),[relocationConfirmed,setRelocationConfirmed]=useState(false);
  const [relocationRetry,setRelocationRetry]=useState(false);
  const relocationAttempt=useRef<{lotId:string;key:string;body:{sourceLocationId:string;destinationLocationId:string;sourceRevision:string;pieces:string;reason:string;evidenceReference:string}}|null>(null);
  const [credentialReference,setCredentialReference]=useState('');
  const [bulkSelected,setBulkSelected]=useState<string[]>([]);
  const [bulkConfirmed,setBulkConfirmed]=useState(false);
  const [bulkRetry,setBulkRetry]=useState(false);
  const bulkAttempt=useRef<{key:string;body:PharmacyBulkHoldBody}|null>(null);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [custodyReady,setCustodyReady]=useState(false);
  const [holdReady,setHoldReady]=useState(false),[legacyDisposalReady,setLegacyDisposalReady]=useState(false);
  const pending=useRef<{signature:string;key:string}|null>(null);
  const submitting=useRef(false);
  const refresh=useCallback(async()=>{
    const basic=await api<{products:Product[];batches:Lot[];truncated?:boolean;holdReady?:boolean;legacyDisposalReady?:boolean}>(root+'/batches');
    setHoldReady(basic.holdReady===true);setLegacyDisposalReady(basic.legacyDisposalReady===true);
    setTruncated(basic.truncated===true);
    setProducts(basic.products);setLots(basic.batches);
    setBatchId(old=>basic.batches.some(l=>l.id===old)?old:(basic.batches[0]?.id??''));
    const results=await Promise.allSettled([
      api<{operators:Operator[]}>(root+'/operator-candidates'),
      api<{requests:Verification[]}>(root+'/operator-verifications'),
      api<{returns:SupplierLotReturn[]}>(root+'/supplier-lot-returns')
    ]);
    if(results[0].status==='fulfilled')setOperators(results[0].value.operators);
    if(results[1].status==='fulfilled')setVerifications(results[1].value.requests);
    if(results[2].status==='fulfilled')setSupplierReturns(results[2].value.returns);
    setCustodyReady(results[1].status==='fulfilled'&&results[2].status==='fulfilled');
  },[root]);
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');setProducts([]);setLots([]);
    void refresh().catch(e=>{if(active)setError((e as Error).message);})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[refresh]);
  useEffect(()=>{
    let active=true;setActions([]);setRelocations([]);
    if(!batchId||!custodyReady)return;
    void api<{actions:Action[];relocations?:RelocationTrace[]}>(root+'/lots/'+encodeURIComponent(batchId)+'/actions')
      .then(data=>{if(active){setActions(data.actions);setRelocations(data.relocations??[]);}})
      .catch(()=>{if(active)setActions([]);});
    return ()=>{active=false;};
  },[root,batchId,custodyReady]);
  useEffect(()=>{setTraceOffset(0);setTransferOffset(0);setCustomerOffset(0);setContactOffset(0);
    setContactInvoice('');setContactEvidence('');},[root,batchId]);
  useEffect(()=>{
    let active=true;setTrace([]);setTransferTrace([]);setAffectedInvoices([]);setManualContacts([]);
    setManualContactReady(false);setContactNext(null);setTraceError('');setTraceNext(null);setTransferNext(null);setCustomerNext(null);
    if(!batchId)return;
    void api<{events:TraceEvent[];nextOffset:number|null;transfers?:TransferTrace[];transferNextOffset?:number|null;
      affectedInvoices?:AffectedInvoice[];customerNextOffset?:number|null;
      manualContactReady?:boolean;manualContacts?:ManualContactReceipt[];contactNextOffset?:number|null}>(root+'/lots/'+encodeURIComponent(batchId)+'/trace?offset='+traceOffset+'&transferOffset='+transferOffset+'&customerOffset='+customerOffset+'&contactOffset='+contactOffset)
      .then(data=>{if(active){setTrace(data.events);setTraceNext(data.nextOffset);setTransferTrace(data.transfers??[]);setTransferNext(data.transferNextOffset??null);
        setAffectedInvoices(data.affectedInvoices??[]);setCustomerNext(data.customerNextOffset??null);
        setManualContactReady(data.manualContactReady===true);setManualContacts(data.manualContacts??[]);
        setContactNext(data.contactNextOffset??null);}})
      .catch(e=>{if(active)setTraceError((e as Error).message);});
    return ()=>{active=false;};
  },[root,batchId,traceOffset,transferOffset,customerOffset,contactOffset,lots]);
  const chosen=lots.find(l=>l.id===batchId);
  const allowedHold=chosen?.location_hold_required?chosen.location_hold_kinds??[]:['RECALL','QUARANTINE','EXPIRE_HOLD'];
  const holdKindAllowed=allowedHold.includes(kind);
  const bulkEligible=lots.filter(l=>l.location_hold_required&&l.location_hold_ready&&
    l.source_location_id&&l.location_hold_kinds?.includes(kind));
  const bulkEligibleSet=new Set(bulkEligible.map(l=>l.id));
  async function sendMutation(path:string,body:object,success:string){
    if(submitting.current||relocationRetry||bulkRetry)return;
    submitting.current=true;setBusy(true);setError('');setNotice('');
    const signature=path+JSON.stringify(body);
    try{
      if(pending.current?.signature!==signature)
        pending.current={signature,key:makeKey()};
      await api(root+path,'POST',body,pending.current.key);
      pending.current=null;setNotice(success);await refresh();
      if(batchId){
        const r=await api<{actions:Action[];relocations?:RelocationTrace[]}>(root+'/lots/'+encodeURIComponent(batchId)+'/actions');
        setActions(r.actions);setRelocations(r.relocations??[]);
      }
    }catch(e){setError((e as Error).message);}
    finally{submitting.current=false;setBusy(false);}
  }
  function hold(event:React.FormEvent){
    event.preventDefault();if(bulkRetry||!chosen||!custodyReady||!holdReady||(chosen.location_hold_required&&(!chosen.location_hold_ready||!holdKindAllowed)))return;
    void sendMutation('/lots/'+encodeURIComponent(chosen.id)+'/hold',
      {kind,reason:reason.trim(),evidenceReference:evidenceReference.trim(),...(chosen.location_hold_required?{locationId:chosen.source_location_id}:{})},
      'Lot restriction recorded; this does not create a sale or change physical stock.');
  }
  async function bulkHold(){
    if(submitting.current||relocationRetry||busy||!custodyReady||!holdReady)return;
    if(!bulkAttempt.current){
      const ids=[...new Set(bulkSelected)].filter(id=>bulkEligibleSet.has(id));
      if(!bulkConfirmed||ids.length<1||ids.length>25||ids.length!==bulkSelected.length||
        reason.trim().length<8||evidenceReference.trim().length<8)return;
      const selected=bulkEligible.filter(l=>ids.includes(l.id));
      if(selected.length!==ids.length||selected.some(l=>!l.source_location_id))return;
      bulkAttempt.current={key:makeKey(),body:{kind,reason:reason.trim(),
        evidenceReference:evidenceReference.trim(),lots:selected.map(l=>({batchId:l.id,locationId:l.source_location_id!}))}};
    }
    const pendingAttempt=bulkAttempt.current;
    submitting.current=true;setBusy(true);setBulkRetry(true);setError('');setNotice('');
    try{
      const raw=await api<unknown>(root+'/lots/bulk-hold','POST',pendingAttempt.body,pendingAttempt.key);
      verifyPharmacyBulkHoldReply(pendingAttempt.body,raw);
      bulkAttempt.current=null;setBulkRetry(false);setBulkSelected([]);setBulkConfirmed(false);
      setNotice('Selected pharmacy lots restricted. Physical segregation still required; stock and money unchanged.');
      await refresh().catch(()=>setNotice('Restriction recorded; reload the inventory list to view updated lots.'));
    }catch(e){
      setError((e as Error).message);
      const status=(e as {status?:number}).status;
      if(status&&status>=400&&status<500&&status!==408&&status!==429){
        bulkAttempt.current=null;setBulkRetry(false);setBulkConfirmed(false);
        await refresh().catch(()=>{});
      }
    }finally{submitting.current=false;setBusy(false);}
  }
  async function relocate(event:React.FormEvent){
    event.preventDefault();if(submitting.current||!chosen||!custodyReady)return;
    if(!relocationAttempt.current){
      if(!chosen.source_location_id||!chosen.location_relocation||!relocationConfirmed||!chosen.location_relocation.destinations.some(d=>d.locationId===relocationDestination)||relocationReason.trim().length<8||relocationEvidence.trim().length<8)return;
      relocationAttempt.current={lotId:chosen.id,key:makeKey(),body:{sourceLocationId:chosen.source_location_id,destinationLocationId:relocationDestination,sourceRevision:chosen.location_relocation.sourceRevision,pieces:chosen.quarantined_pieces,reason:relocationReason.trim(),evidenceReference:relocationEvidence.trim()}};
    }
    const a=relocationAttempt.current;submitting.current=true;setBusy(true);setRelocationRetry(true);setError('');setNotice('');
    try{
      const r=await api<{relocationId:string;batchId:string;sourceLocationId:string;destinationLocationId:string;pieces:string;physicalRelocation:boolean;globalStockChanged:boolean;pharmacySellingEnabled:boolean}>(root+'/lots/'+encodeURIComponent(a.lotId)+'/relocate-held','POST',a.body,a.key);
      if(!r.relocationId||r.batchId!==a.lotId||r.sourceLocationId!==a.body.sourceLocationId||r.destinationLocationId!==a.body.destinationLocationId||r.pieces!==a.body.pieces||r.physicalRelocation!==true||r.globalStockChanged!==false||r.pharmacySellingEnabled!==false)throw Error('Relocation receipt not verified; retry the same request.');
      relocationAttempt.current=null;setRelocationRetry(false);setRelocationConfirmed(false);setRelocationReason('');setRelocationEvidence('');setRelocationDestination('');
      setNotice('Quarantine relocation recorded / কোয়ারেন্টাইন স্থানান্তর নথিভুক্ত। Total stock unchanged.');
      await refresh();
      const history=await api<{actions:Action[];relocations?:RelocationTrace[]}>(root+'/lots/'+encodeURIComponent(a.lotId)+'/actions');
      setActions(history.actions);setRelocations(history.relocations??[]);
    }catch(e){setError((e as Error).message);const status=(e as {status?:number}).status;if(status&&status>=400&&status<500&&status!==408&&status!==429){relocationAttempt.current=null;setRelocationRetry(false);setRelocationConfirmed(false);await refresh().catch(()=>{});}}
    finally{submitting.current=false;setBusy(false);}
  }
  function dispose(event:React.FormEvent){
    event.preventDefault();if(!chosen||!custodyReady)return;
    const located=chosen.current_locations?.find(l=>l.locationId===disposalLocation&&l.active);
    if(chosen.location_disposal_required?(!chosen.location_disposal_ready||!located):!legacyDisposalReady)return;
    void sendMutation('/lots/'+encodeURIComponent(chosen.id)+'/dispose',
      {pieces:disposePieces,reason:reason.trim(),evidenceReference:evidenceReference.trim(),...(chosen.location_disposal_required&&located?{locationId:located.locationId,locationRevision:located.revision}:{})},
      'Disposal recorded against the original lot and canonical physical stock.');
  }
  function requestOperator(event:React.FormEvent){
    event.preventDefault();if(!custodyReady||!operatorId)return;
    void sendMutation('/operators/'+encodeURIComponent(operatorId)+'/verification-requests',
      {credentialReference:credentialReference.trim()},
      'Verification requested. No dispensing authority was granted.');
  }
  return <section className="panel pharmacy-custody" aria-label="Pharmacy batch custody">
    <h3>Pharmacy — Batch Custody & Safety</h3>
    <p className="pharmacy-warning" role="status">
      Pharmacy selling is disabled pending independent legal/DGDA and operator verification.
      Medicine master lookup, owner actions and a stock label are not sale approvals.
      Prescription/restricted/unknown medicines remain blocked.
    </p>
    {loading&&<p role="status">Loading pharmacy custody…</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    {!custodyReady&&<p className="pharmacy-warning" role="status">
      Advanced custody/disposal and verification writes are unavailable until A00
      approves the forward-only migration. Current balances are read-only.
    </p>}
    {truncated&&<p role="alert">Report limited to first 100 products / 250 lots. This is not a complete inventory list.</p>}
    <p>Shop-wide inventory. Original GRN location is shown where proven; transfers may require separate custody evidence. Near-expiry window: 30 days.</p>
    <div className="pharmacy-summary" role="list">
      {products.map(p=><article key={p.id} role="listitem">
        <strong>{p.name}</strong><small> {p.legal_class} · {p.enabled?'Control configured':'Held'}</small>
        <p>Physical: {p.physical_base} · GRN-provenanced available: {p.provenanced_saleable_base}{p.in_transit_base!==undefined?` · In transit: ${p.in_transit_base}`:''}</p>
        <p>Saleable lot quantity: {p.saleable_base} · Quarantine: {p.quarantine_base}</p>
        {p.low_stock&&<p role="status">Low eligible lot stock (configured threshold)</p>}
      </article>)}
    </div>
    {products.length>0&&<PharmacyPriceSuggestions shopId={shopId} products={products.map(p=>({id:p.id,name:p.name}))}/>}
    <h4>Original supplier lots</h4>
    <label>Select batch
      <select value={batchId} disabled={busy||relocationRetry} onChange={e=>{setBatchId(e.target.value);pending.current=null;setRelocationConfirmed(false);setRelocationDestination('');}}>
        <option value="">Select original lot</option>
        {lots.map(l=><option key={l.id} value={l.id}>
          {l.batch_number} · {l.expires_on} · {l.custody_status}{l.near_expiry?' · Near expiry':''}
        </option>)}
      </select>
    </label>
    {chosen&&<section className="pharmacy-lot-detail" aria-label="Selected lot status">
      <p><strong>{chosen.batch_number}</strong> · Expiry: {chosen.expires_on} ·
        Status: <strong>{chosen.custody_status}</strong></p>
      <p>Saleable: {chosen.saleable_pieces} · Quarantined: {chosen.quarantined_pieces}</p>
      <p>Original GRN: {chosen.purchase_receipt_line_id??'Missing — must remain on hold'}</p>
      <p>Manufacturer / প্রস্তুতকারক: {chosen.original_grn_cost?.manufacturer??'Historical manufacturer not recorded'}</p>
      {chosen.original_grn_cost&&<p>Original receipt cost: ৳{(BigInt(chosen.original_grn_cost.originalCostMinor)/100n).toString()}.{(BigInt(chosen.original_grn_cost.originalCostMinor)%100n).toString().padStart(2,'0')} / {chosen.original_grn_cost.originalBase} pcs (acquisition evidence, not posted COGS)</p>}
      {chosen.location_proven!==undefined&&<p>Batch custody: {chosen.transit_phase==='FORWARD'?'In transit to destination — dispensing blocked':chosen.transit_phase==='REVERSE'?'Returning to origin — dispensing blocked':chosen.location_proven?chosen.location_name:'Unverified — location dispensing blocked'}</p>}
      {chosen.location_proven!==undefined&&<p>Original GRN location: {chosen.original_grn_location?chosen.original_grn_location.locationName+' ('+chosen.original_grn_location.locationCode+')':'Not proven'}</p>}
      <p>Printed MRP: {chosen.printed_mrp_minor&&chosen.printed_mrp_base_units?'৳'+(BigInt(chosen.printed_mrp_minor)/100n).toString()+'.'+(BigInt(chosen.printed_mrp_minor)%100n).toString().padStart(2,'0')+' / '+chosen.printed_mrp_base_units+' pcs':'Unknown — no verified printed price'}</p>
      {chosen.location_proven&&chosen.source_location_id&&!chosen.transit_phase&&!held.includes(chosen.custody_status)&&<BatchPriceQuotePanel key={shopId+':'+chosen.product_id+':'+chosen.source_location_id} shopId={shopId} productId={chosen.product_id} locationId={chosen.source_location_id} locationName={chosen.location_name??'Source location'}/>}
      {held.includes(chosen.custody_status)&&<p>This lot is not eligible for new dispensing.</p>}
    </section>}
    <div className="pharmacy-forms">
      <form onSubmit={hold}>
        <h4>Recall / Quarantine / Expiry Hold</h4>
        <label>Restriction<select value={kind} disabled={!custodyReady||!holdReady||busy||bulkRetry}
          onChange={e=>{setKind(e.target.value as typeof kind);setBulkSelected([]);setBulkConfirmed(false);}}>
          <option value="RECALL" disabled={!allowedHold.includes('RECALL')}>Recall — irreversible hold</option>
          <option value="QUARANTINE" disabled={!allowedHold.includes('QUARANTINE')}>Quarantine</option>
          <option value="EXPIRE_HOLD" disabled={!allowedHold.includes('EXPIRE_HOLD')}>Expired stock hold</option>
        </select></label>
        <label>Inspection / restriction reason
          <textarea required minLength={8} maxLength={300} value={reason} disabled={busy||bulkRetry}
            onChange={e=>setReason(e.target.value)}/></label>
        <label>External evidence/reference (not patient details)
          <input required minLength={8} maxLength={200} value={evidenceReference} disabled={busy||bulkRetry}
            onChange={e=>setEvidenceReference(e.target.value)}/></label>
        {chosen?.location_hold_required&&<p>Restrict dispensing at {chosen.location_name??'unverified location'}; this does not move the physical lot. Physically segregate stock according to approved procedure.</p>}
        <button disabled={!custodyReady||!holdReady||!chosen||busy||bulkRetry||!!(chosen.location_hold_required&&(!chosen.location_hold_ready||!holdKindAllowed))}>Record restriction</button>
         {(bulkEligible.length>0||bulkRetry)&&<section aria-label="Bulk pharmacy restriction">
           <h4>Restrict multiple original lots</h4>
           <p>Select up to 25 eligible, location-proven batches. All selected holds commit together or none commit.
             Expiry hold is available only on or after each batch's expiry date in Dhaka.</p>
           {bulkEligible.map(l=><label key={l.id}>
             <input type="checkbox" disabled={busy||bulkRetry||relocationRetry||(!bulkSelected.includes(l.id)&&bulkSelected.length>=25)}
               checked={bulkSelected.includes(l.id)} onChange={e=>{setBulkSelected(old=>e.target.checked?[...old,l.id]:old.filter(x=>x!==l.id));setBulkConfirmed(false);}}/>
             {l.batch_number} · {l.expires_on} · {l.saleable_pieces} pcs · {l.location_name??'Unverified location'}
           </label>)}
           <label><input type="checkbox" checked={bulkConfirmed} disabled={busy||bulkRetry||relocationRetry}
              onChange={e=>setBulkConfirmed(e.target.checked)}/>
             I confirm the selected source lots and understand physical segregation must be done separately.
           </label>
           <button type="button" disabled={busy||relocationRetry||!holdReady||
             (!bulkRetry&&(!bulkConfirmed||bulkSelected.length===0||reason.trim().length<8||evidenceReference.trim().length<8))}
             onClick={()=>void bulkHold()}>
             {bulkRetry?'Retry original bulk hold':'Restrict selected lots ('+bulkSelected.length+')'}
           </button>
           {bulkRetry&&<small>Uncertain acknowledgement: retry the frozen request with the same key. Do not change the selected lots.</small>}
         </section>}
         {!holdReady&&<small>Location-based hold is not enabled on this schema.</small>}
         {holdReady&&chosen?.location_hold_required&&!chosen.location_hold_ready&&<small>This lot has no currently available restriction action. Check its custody status and physical location.</small>}
      </form>
      {(chosen?.location_relocation||relocationRetry)&&<form onSubmit={relocate}>
         <h4>Move held lot to quarantine / কোয়ারেন্টাইন স্থানান্তর</h4>
         <p>Move the entire held lot to a verified quarantine shelf in this branch. This records physical segregation, not release for sale.</p>
         <p>{chosen?.location_name} · {chosen?.quarantined_pieces} pcs</p>
         <label>Destination quarantine<select required value={relocationDestination} disabled={busy||relocationRetry} onChange={e=>{setRelocationDestination(e.target.value);setRelocationConfirmed(false);}}>
          <option value="">Select quarantine shelf</option>
          {chosen?.location_relocation?.destinations.map(d=><option key={d.locationId} value={d.locationId}>{d.locationName} ({d.locationCode})</option>)}
         </select></label>
         <label>Relocation reason<textarea required minLength={8} maxLength={300} value={relocationReason} disabled={busy||relocationRetry} onChange={e=>setRelocationReason(e.target.value)}/></label>
         <label>Physical relocation evidence<input required minLength={8} maxLength={200} value={relocationEvidence} disabled={busy||relocationRetry} onChange={e=>setRelocationEvidence(e.target.value)}/></label>
         <label><input type="checkbox" required checked={relocationConfirmed} disabled={busy||relocationRetry} onChange={e=>setRelocationConfirmed(e.target.checked)}/> I confirm the whole lot has been physically segregated.</label>
         <button disabled={busy||!custodyReady||(!relocationRetry&&(!relocationDestination||!relocationConfirmed||relocationReason.trim().length<8||relocationEvidence.trim().length<8))}>{relocationRetry?'Retry same relocation':'Record quarantine relocation'}</button>
       </form>}
       <form onSubmit={dispose}>
        <h4>Controlled physical disposal</h4>
        <p>Only verified operators may dispose held, recalled or expired stock;
          disposal reduces the existing physical stock once.</p>
        {chosen?.location_disposal_required&&<label>Original batch location<select required value={disposalLocation} disabled={busy||!chosen.location_disposal_ready}
          onChange={e=>setDisposalLocation(e.target.value)}>
          <option value="">Select location / লোকেশন নির্বাচন</option>
          {chosen.current_locations?.filter(l=>l.active).map(l=><option key={l.locationId} value={l.locationId}>{l.locationName} · {l.physicalBase} pcs</option>)}
        </select><small>Hold the entire original lot first. Only selected location quantity is removed. Verified original WAC is shown in the finance disposal report; missing cost stays unknown.</small></label>}
        <label>Exact pieces to dispose
          <input required type="text" inputMode="numeric" pattern="[1-9][0-9]{0,9}"
            value={disposePieces} onChange={e=>setDisposePieces(e.target.value)}/></label>
        <button disabled={!custodyReady||!chosen||busy||!reason||!evidenceReference||(!chosen.location_disposal_required&&!legacyDisposalReady)||(chosen.location_disposal_required&&(!chosen.location_disposal_ready||chosen.saleable_pieces!=='0'||!chosen.current_locations?.some(l=>l.active&&l.locationId===disposalLocation&&BigInt(l.physicalBase)>=BigInt(/^[1-9][0-9]{0,9}$/.test(disposePieces)?disposePieces:'0'))))}>
          Record verified disposal
        </button>
      </form>
      <form onSubmit={requestOperator}>
        <h4>Operator verification request</h4>
        <label>Shop operator<select required value={operatorId} disabled={!custodyReady||busy}
          onChange={e=>setOperatorId(e.target.value)}>
          <option value="">Select Owner/Cashier</option>
          {operators.map(o=><option key={o.id} value={o.id}>{o.name} · {o.role}</option>)}
        </select></label>
        <label>Credential verification reference (no password or ID scan)
          <input required minLength={8} maxLength={180}
            value={credentialReference} onChange={e=>setCredentialReference(e.target.value)}/></label>
        <button disabled={!custodyReady||!operatorId||busy}>Submit for independent review</button>
        <p>Merchants cannot approve, revoke or verify licences themselves.</p>
      </form>
    </div>
    <h4>Operator verification statuses</h4>
    <ul>{verifications.map(v=><li key={v.id}>
      {operators.find(o=>o.id===v.operator_user_id)?.name??v.operator_user_id}:
      {' '}{v.status} · Dispensing approval: {v.dispensing_approved?'recorded independently':'NO'}
    </li>)}</ul>
    <section aria-label="Affected customer invoices" className="pharmacy-lot-detail">
      <h4>Affected customer invoices — recall follow-up</h4>
      <p>Based on original batch SALE records. This is not proof that a customer was contacted or still possesses the medicine. Customer information is visible only to the shop owner.</p>
      {!traceError&&affectedInvoices.length===0&&<p>No affected invoice on this page.</p>}
      <ul>{affectedInvoices.map(invoice=><li key={invoice.invoiceId}>
        <strong>Invoice #{invoice.invoiceNo}</strong> · {invoice.customerName??'Customer not recorded'}
        {invoice.customerPhone?' · Phone: '+invoice.customerPhone:' · No customer phone recorded'}
        {' · '}Sold {invoice.originalSoldBase} pcs · Recorded returns {invoice.originalReturnedBase} pcs ·
        Not recorded as returned {invoice.unreturnedBase} pcs · First sale {new Date(invoice.firstSoldAt).toLocaleDateString()}
        {' · '}Status {invoice.invoiceStatus}
      </li>)}</ul>
      {customerOffset>0&&<button type="button" onClick={()=>setCustomerOffset(n=>Math.max(0,n-50))}>Previous affected invoices</button>}
      {customerNext!==null&&<button type="button" onClick={()=>setCustomerOffset(customerNext)}>Next affected invoices</button>}
      <h5>Manual recall follow-up receipt (owner only)</h5>
      <p>This records an operator-reported attempt. It never calls, texts, emails or verifies customer receipt.</p>
      <form onSubmit={event=>{
        event.preventDefault();
        if(!chosen?.recalled||!manualContactReady||!contactInvoice||contactEvidence.trim().length<8||busy)return;
        void sendMutation('/lots/'+encodeURIComponent(chosen.id)+'/manual-contact',
          {invoiceId:contactInvoice,contactMethod,contactOutcome,
            evidenceReference:contactEvidence.trim()},
          'Manual recall contact attempt recorded. No external message was sent.');
      }}>
        <label>Affected original invoice
          <select required value={contactInvoice} onChange={event=>setContactInvoice(event.target.value)}>
            <option value="">Select an affected invoice on this page</option>
            {affectedInvoices.map(i=><option key={i.invoiceId} value={i.invoiceId}>#{i.invoiceNo} — {i.customerName??'Customer not recorded'}</option>)}
          </select>
        </label>
        <label>Actual manual method
          <select value={contactMethod} onChange={event=>setContactMethod(event.target.value as typeof contactMethod)}>
            <option value="PHONE">Phone</option><option value="IN_PERSON">In person</option>
            <option value="OTHER">Other offline method</option>
          </select>
        </label>
        <label>Reported outcome
          <select value={contactOutcome} onChange={event=>setContactOutcome(event.target.value as typeof contactOutcome)}>
            <option value="NO_ANSWER">No answer</option>
            <option value="REACHED_REPORTED">Reached (operator reported)</option>
            <option value="INVALID_CONTACT">Invalid contact detail</option>
            <option value="FOLLOW_UP_NEEDED">Follow-up needed</option>
          </select>
        </label>
        <label>Manual evidence reference (no customer medical notes)
          <input required minLength={8} maxLength={200} value={contactEvidence}
            onChange={event=>setContactEvidence(event.target.value)} />
        </label>
        <button type="submit" disabled={!chosen?.recalled||!manualContactReady||!custodyReady||!contactInvoice||contactEvidence.trim().length<8||busy}>
          Record manual follow-up
        </button>
        {!manualContactReady&&<p>Contact posting is unavailable until A00 admits the forward-only schema.</p>}
        {chosen&&!chosen.recalled&&<p>Only recalled original lots can have recall-contact receipts.</p>}
      </form>
      <h5>Immutable reported-contact history</h5>
      <ul>{manualContacts.map(c=><li key={c.id}>
        Invoice {affectedInvoices.find(i=>i.invoiceId===c.invoiceId)?.invoiceNo??c.invoiceId}
        {' · '}{c.contactMethod} · {c.contactOutcome}
        {' · '}{c.evidenceReference} · {new Date(c.recordedAt).toLocaleString()} · Unverified operator report
      </li>)}</ul>
      {contactOffset>0&&<button type="button" disabled={busy}
        onClick={()=>setContactOffset(n=>Math.max(0,n-50))}>Previous contact receipts</button>}
      {contactNext!==null&&<button type="button" disabled={busy}
        onClick={()=>setContactOffset(contactNext)}>Next contact receipts</button>}
    </section>
    <h4>Original lot invoice and movement trace</h4>
    {traceError&&<p role="alert">{traceError}</p>}
    <ul>{trace.map(e=><li key={e.id}>{e.kind} · {e.pieces} pieces · {new Date(e.recorded_at).toLocaleString()} · Movement {e.stock_movement_id}
      {e.invoice_id?' · Invoice '+e.invoice_id:''}{e.movement_location_id?' · Historical movement location '+e.movement_location_id:''}</li>)}</ul>
    {traceOffset>0&&<button type="button" onClick={()=>setTraceOffset(n=>Math.max(0,n-50))}>Previous trace page</button>}
    {traceNext!==null&&<button type="button" onClick={()=>setTraceOffset(traceNext)}>Next trace page</button>}
    <h4>Original transfer custody / স্থানান্তরের প্রমাণ</h4>
    {!traceError&&transferTrace.length===0&&<p>No original transfer receipts on this page.</p>}
    <ul>{transferTrace.map(e=><li key={e.transfer_event_id}>{e.lane} · {e.pieces} pieces · {new Date(e.recorded_at).toLocaleString()} · {e.location_name??(e.lane==='RETURN_START'?'Reverse transit':e.lane==='LOSS'?'Confirmed transit loss':'No recorded location')}
      {' · Transfer '+e.transfer_id}{e.inspection_evidence?' · Inspection: '+e.inspection_evidence:''}</li>)}</ul>
    {transferOffset>0&&<button type="button" onClick={()=>setTransferOffset(n=>Math.max(0,n-50))}>Previous transfer page</button>}
    {transferNext!==null&&<button type="button" onClick={()=>setTransferOffset(transferNext)}>Next transfer page</button>}
    <h4>Physical quarantine relocation history</h4>
    <ul>{relocations.map(r=><li key={r.id}>{r.source_name} → {r.destination_name} · {r.pieces} pcs · {new Date(r.recorded_at).toLocaleString()} · {r.reason} · {r.evidence_reference}</li>)}</ul>
    <h4>Selected lot audit</h4>
    <ul>{actions.map(a=><li key={a.id}>
      {a.kind} · {a.pieces} pieces · {new Date(a.recorded_at).toLocaleString()} · {a.reason}
    </li>)}</ul>
    <h4>Supplier return reconciliation</h4>
    <p>Original GRN supplier return/AP credit and refund receivable are recorded
      by the existing Supplier Purchases module, not this dashboard.</p>
    <ul>{supplierReturns.filter(r=>!batchId||r.batch_id===batchId).map(r=><li key={r.supplier_return_id}>
      Original GRN {r.purchase_receipt_line_id} · Returned {r.returned_pieces} ·
      Credit {r.credit_minor} minor units · AP offset {r.ap_offset_minor} ·
      Refund receivable {r.receivable_minor} · Manual refund receipts recorded: {r.refund_recorded_minor}. This screen does not verify or capture money.
    </li>)}</ul>
    <button className="secondary" type="button" disabled={busy}
      onClick={()=>void refresh().catch(e=>setError((e as Error).message))}>
      Refresh custody evidence
    </button>
  </section>;
}
