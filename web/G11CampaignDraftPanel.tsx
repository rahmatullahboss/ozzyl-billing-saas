import React,{useEffect,useRef,useState} from 'react';
import type {CustomerIntelligenceSegment,CustomerIntelligenceWindow} from '../shared/customer-intelligence-contract.js';
import type {MarketingChannel,MarketingPurpose} from '../shared/marketing-consent-contract.js';
import type {CampaignDraftPreview} from '../shared/g11-campaign-preview.js';
import {
  g11TakaToMinor,g11MinorToTaka,reviewG11CampaignDraft,
  type CampaignDraftKind,type G11CampaignDraftInput,type G11CampaignDraftReview
} from '../shared/g11-campaign-draft.js';
import {ProductImageThumbnail} from './retail/ProductImageThumbnail.js';
import {useLanguage} from './i18n.js';
import './G11CampaignDraftPanel.css';

export type G11CatalogChoice=Readonly<{id:string;name:string;active:boolean}>;
/** Must be backed by authenticated shop/OWNER service; never trust UI props as authorization. */
export type G11CampaignDraftPreviewTransport=Readonly<{
  preview:(request:G11CampaignDraftReview,signal:AbortSignal)=>Promise<CampaignDraftPreview>;
  /** Optional fail-closed persistence. Never a send or activation action. */
  save?:(request:G11CampaignDraftReview,requestKey:string,signal:AbortSignal)=>
    Promise<{campaign:{id:string;state:'DRAFT';killSwitch:true};sendingEnabled:false;providerConfigured:false}>;
  schedule?:(shopId:string,campaignId:string,signal:AbortSignal)=>Promise<{
    status:'SCHEDULED_SAFE_OFF'|'ALREADY_SCHEDULED';queuedCount:number;
    suppressedCount:number;reservedMinor:string;sendingEnabled:false;
  }>;
  cancel?:(shopId:string,campaignId:string,signal:AbortSignal)=>Promise<{
    status:'CANCELLED'|'ALREADY_CANCELLED';suppressedQueuedCount:number;
    inFlightCount:number;sendingEnabled:false;
  }>;
  evidence?:(shopId:string,campaignId:string,signal:AbortSignal)=>Promise<{
    campaignId:string;providerDeliveredCount:string;queuedCount:string;
    awaitingProviderCount:string;leasedCount:string;unknownAcceptanceCount:string;
    verifiedProviderAttempts:string;verifiedDeliveryEvents:string;
    failedCount:string;suppressedCount:string;
    actualProviderCostMinor:string|null;actualCostKnown:boolean;
    attributedConversions:null;
  }>;
  list?:(shopId:string,signal:AbortSignal)=>Promise<{
    campaigns:readonly {id:string;title:string;channel:string;state:string;startsAt:string}[];
    sendingEnabled:false;
  }>;
}>;
export type G11CampaignDraftPanelProps=Readonly<{
  shopId:string;
  owner:boolean;
  products:readonly G11CatalogChoice[];
  previewTransport?:G11CampaignDraftPreviewTransport;
}>;

function dhakaInput(offsetDays:number):string{
  const dt=new Date(Date.now()+6*3600_000+offsetDays*86400_000);
  return dt.toISOString().slice(0,16);
}
function emptyDraft(shopId:string):G11CampaignDraftInput{
  return {shopId,kind:'SEASONAL',channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
    segment:'repeat',windowDays:30,language:'bn',title:'',body:'',productId:null,
    startsAt:dhakaInput(0)+':00+06:00',endsAt:dhakaInput(7)+':00+06:00',
    estimatedUnitCostMinor:'50',budgetMinor:'50000'};
}
function timeInput(value:string):string{return value.slice(0,16);}
function fromInput(value:string):string{return value+':00+06:00';}
function checkedResult(r:CampaignDraftPreview):boolean{
  return r.previewOnly===true&&
    (r.source==='RI03_AND_RI07'||r.source==='RI03_ONLY_NO_VERIFIED_CONSENT')&&
    (r.source!=='RI03_ONLY_NO_VERIFIED_CONSENT'||
      (r.eligibleCount==='0'&&r.suppressedCount===r.selectedCount&&
       r.estimatedCostMinor==='0'&&r.killSwitchEngaged===true))&&
    r.sendingEnabled===false&&r.activationAllowed===false&&
    r.deliveredCount===null&&r.actualProviderCostMinor===null&&
    r.attributedConversionCount===null&&
    /^(?:0|[1-9][0-9]*)$/.test(r.selectedCount)&&
    /^(?:0|[1-9][0-9]*)$/.test(r.eligibleCount)&&
    /^(?:0|[1-9][0-9]*)$/.test(r.suppressedCount)&&
    BigInt(r.eligibleCount)+BigInt(r.suppressedCount)===BigInt(r.selectedCount)&&
    /^(?:0|[1-9][0-9]*)$/.test(r.estimatedCostMinor);
}
const localized={
  bn:{
    title:'ক্যাম্পেইন ড্রাফট ও প্রিভিউ',intro:'এটি শুধু পরিকল্পনা। কোথাও বার্তা পাঠানো, অডিয়েন্স এক্সপোর্ট বা অনুমোদন করা যাবে না।',
    kind:'অফারের ধরন',seasonal:'মৌসুমি অফার',newArrival:'নতুন পণ্য',birthday:'জন্মদিনের অফার',
    product:'পণ্য ও ছবি (বিদ্যমান ক্যাটালগ থেকে)',noProduct:'পণ্য নির্বাচন করা হয়নি',optional:'ঐচ্ছিক',
    channel:'মাধ্যম',purpose:'বার্তার উদ্দেশ্য',promo:'প্রচারমূলক অফার',loyalty:'নিয়মিত ক্রেতাদের অফার',
    segment:'গ্রাহকের ধরন',top:'সেরা ক্রেতা',repeat:'বারবার কেনেন',oneTime:'একবার কিনেছেন',
    zeroPurchase:'এখনও কেনেননি',window:'ক্রয়ের সময়সীমা',all:'সর্বকাল',
    language:'বার্তার ভাষা',headline:'শিরোনাম',message:'বার্তার খসড়া',
    start:'অফারের শুরু (ঢাকা সময়)',end:'অফারের শেষ (ঢাকা সময়)',
    unitCost:'প্রতি বার্তার অনুমিত খরচ (৳)',budget:'সর্বোচ্চ পরিকল্পিত বাজেট (৳)',
    costDisclaimer:'খরচটি আপনার অনুমান; এটি provider-এর যাচাইকৃত মূল্য নয়।',
    preview:'নিরাপদ অডিয়েন্স প্রিভিউ',unavailable:'Server-side consent-verified preview এখনও যুক্ত হয়নি।',
    requestFailed:'নিরাপদ প্রিভিউ পাওয়া যায়নি।',invalid:'ড্রাফটের তথ্য সঠিক করুন।',
    selected:'মোট নির্বাচিত',eligible:'যাচাইকৃত যোগ্য',suppressed:'বাদ পড়েছে',
    estimate:'মোট অনুমিত খরচ',overBudget:'অনুমিত খরচ বাজেটের বেশি',
    sendingOff:'Sending OFF · Approval OFF · কোনো মেসেজ পাঠানো হয়নি',
    notSaved:'ড্রাফট সার্ভারে সেভ না হওয়া পর্যন্ত কোনো স্থায়ী রেকর্ড নেই।',
    saveDraft:'সেভ ড্রাফট (Sending OFF)',saved:'ড্রাফট সেভ হয়েছে (Sending OFF)',saveFailed:'ড্রাফট সেভ হয়নি; Marketing schema বা নিরাপদ writer সক্রিয় নাও থাকতে পারে।',
    listDrafts:'সেভ করা ড্রাফট দেখুন',listFailed:'সেভ করা ড্রাফট এখন লোড করা যাচ্ছে না।',noDrafts:'সেভ করা কোনো ড্রাফট নেই।',
    schedule:'সময়সূচি ও কিউ প্রস্তুত (Sending OFF)',scheduleFailed:'যাচাইকৃত provider/consent ছাড়া কিউ প্রস্তুত করা যাচ্ছে না।',
    scheduleSuccess:'সময়সূচি সংরক্ষিত, Sending OFF',
    cancel:'ক্যাম্পেইন বাতিল',report:'ডেলিভারি রিপোর্ট',
    cancelled:'ক্যাম্পেইন বাতিল হয়েছে; চলমান provider request ফেরানো যায় না।',
    actionError:'অপারেশনটি সম্পন্ন হয়নি।',
    reportHeading:'যাচাইকৃত ডেলিভারি প্রমাণ',costUnknown:'প্রকৃত provider খরচ যাচাই হয়নি'
  },
  en:{
    title:'Campaign draft & preview',intro:'Planning only. This screen cannot send messages, export recipients or approve campaigns.',
    kind:'Promotion type',seasonal:'Seasonal offer',newArrival:'New product',birthday:'Birthday offer',
    product:'Product and photo (existing catalog)',noProduct:'No product selected',optional:'Optional',
    channel:'Channel',purpose:'Message purpose',promo:'Promotional offers',loyalty:'Loyalty offers',
    segment:'Customer segment',top:'Top spenders',repeat:'Repeat buyers',oneTime:'One-time buyers',
    zeroPurchase:'No purchases',window:'Purchase window',all:'All time',
    language:'Message language',headline:'Headline',message:'Message draft',
    start:'Offer starts (Dhaka time)',end:'Offer ends (Dhaka time)',
    unitCost:'Assumed cost per message (৳)',budget:'Planned maximum budget (৳)',
    costDisclaimer:'Cost is your estimate, not a verified provider fee.',
    preview:'Safe audience preview',unavailable:'Consent-verified server preview is not connected.',
    requestFailed:'Safe preview could not be verified.',invalid:'Correct the draft fields.',
    selected:'Selected',eligible:'Verified eligible',suppressed:'Suppressed',
    estimate:'Estimated total',overBudget:'Estimate exceeds budget',
    sendingOff:'Sending OFF · Approval OFF · No messages sent',
    notSaved:'No persistent record exists until the server confirms a saved draft.',
    saveDraft:'Save draft (Sending OFF)',saved:'Draft saved (Sending OFF)',saveFailed:'Draft not saved; marketing schema or isolated writer may not be available.',
    listDrafts:'View saved drafts',listFailed:'Saved drafts cannot be loaded now.',noDrafts:'No saved drafts.',
    schedule:'Prepare schedule & queue (Sending OFF)',scheduleFailed:'A verified provider and consent are required to prepare this queue.',
    scheduleSuccess:'Schedule saved, Sending OFF',
    cancel:'Cancel campaign',report:'Delivery report',
    cancelled:'Campaign cancelled; in-flight provider requests cannot be recalled.',
    actionError:'Action could not be completed.',
    reportHeading:'Verified delivery evidence',costUnknown:'Actual provider cost not verified'
  }
} as const;

export function G11CampaignDraftPanel({
  shopId,owner,products,previewTransport
}:G11CampaignDraftPanelProps){
  const {language}=useLanguage();
  const l=localized[language];
  const [draft,setDraft]=useState<G11CampaignDraftInput>(()=>emptyDraft(shopId));
  const [costText,setCostText]=useState('0.50');
  const [budgetText,setBudgetText]=useState('500.00');
  const [preview,setPreview]=useState<CampaignDraftPreview|null>(null);
  const [checkedDraft,setCheckedDraft]=useState<G11CampaignDraftReview|null>(null);
  const [savedId,setSavedId]=useState<string|null>(null);
  const [saving,setSaving]=useState(false);
  const [saveError,setSaveError]=useState('');
  const [scheduleBusy,setScheduleBusy]=useState(false);
  const [scheduleError,setScheduleError]=useState('');
  const [scheduleResult,setScheduleResult]=useState<null|{queuedCount:number;suppressedCount:number}>(null);
  const saveKey=useRef<string|null>(null);
  const [draftsList,setDraftsList]=useState<null|readonly {id:string;title:string;channel:string;state:string;startsAt:string}[]>(null);
  const [listBusy,setListBusy]=useState(false);
  const [listError,setListError]=useState('');
  const [actionId,setActionId]=useState<string|null>(null);
  const [actionStatus,setActionStatus]=useState('');
  const [evidence,setEvidence]=useState<null|{
    campaignId:string;providerDeliveredCount:string;queuedCount:string;
    awaitingProviderCount:string;leasedCount:string;unknownAcceptanceCount:string;
    verifiedProviderAttempts:string;verifiedDeliveryEvents:string;
    failedCount:string;suppressedCount:string;
    actualProviderCostMinor:string|null;actualCostKnown:boolean;
    attributedConversions:null;
  }>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const generation=useRef(0);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{
    generation.current++;
    controller.current?.abort();
    setDraft(emptyDraft(shopId));setCostText('0.50');setBudgetText('500.00');
    setPreview(null);setCheckedDraft(null);setSavedId(null);setSaveError('');
    setScheduleResult(null);setScheduleError('');setScheduleBusy(false);
    saveKey.current=null;setSaving(false);setDraftsList(null);setListError('');
    setListBusy(false);setError('');setBusy(false);
    setActionId(null);setActionStatus('');setEvidence(null);
  },[shopId,owner]);
  useEffect(()=>()=>{generation.current++;controller.current?.abort();},[]);
  const productsForShop=products.filter(p=>p.active);
  const chosen=productsForShop.find(p=>p.id===draft.productId);
  function update(patch:Partial<G11CampaignDraftInput>){
    generation.current++;controller.current?.abort();
    setPreview(null);setCheckedDraft(null);setSavedId(null);setSaveError('');
    setScheduleResult(null);setScheduleError('');setScheduleBusy(false);
    saveKey.current=null;setSaving(false);setError('');setBusy(false);
    setDraft(current=>({...current,...patch}));
  }
  function updateMoney(which:'cost'|'budget',value:string){
    generation.current++;controller.current?.abort();
    setPreview(null);setCheckedDraft(null);setSavedId(null);setSaveError('');
    setScheduleResult(null);setScheduleError('');setScheduleBusy(false);
    saveKey.current=null;setSaving(false);setError('');setBusy(false);
    if(which==='cost')setCostText(value);else setBudgetText(value);
    try{
      const minor=g11TakaToMinor(value);
      setDraft(current=>({...current,[which==='cost'?'estimatedUnitCostMinor':'budgetMinor']:minor}));
    }catch{
      setDraft(current=>({...current,[which==='cost'?'estimatedUnitCostMinor':'budgetMinor']:'INVALID'}));
    }
  }
  async function requestPreview(event:React.FormEvent){
    event.preventDefault();if(!owner||busy||!previewTransport)return;
    const run=++generation.current;
    controller.current?.abort();
    const abort=new AbortController();controller.current=abort;
    setError('');setPreview(null);setCheckedDraft(null);setSavedId(null);setSaveError('');setBusy(true);
    try{
      const checked=reviewG11CampaignDraft(draft);
      if(!productsForShop.some(p=>p.id===checked.productId)&&checked.productId!==null)
        throw new Error('G11_PRODUCT_SCOPE_INVALID');
      const result=await previewTransport.preview(checked,abort.signal);
      if(run!==generation.current||abort.signal.aborted)return;
      if(!checkedResult(result))throw new Error('G11_PREVIEW_INTEGRITY');
      if(result.estimatedCostMinor!==(
        BigInt(result.eligibleCount)*BigInt(checked.estimatedUnitCostMinor)).toString()||
        result.budgetMinor!==checked.budgetMinor||
        result.budgetExceeded!==(BigInt(result.estimatedCostMinor)>BigInt(checked.budgetMinor)))
        throw new Error('G11_PREVIEW_BUDGET_INTEGRITY');
      setPreview(result);setCheckedDraft(checked);
    }catch{
      if(run===generation.current&&!abort.signal.aborted)setError(l.requestFailed+' '+l.invalid);
    }finally{if(run===generation.current)setBusy(false);}
  }
  async function saveDraft(){
    if(!owner||saving||!preview||!checkedDraft||!previewTransport?.save||savedId||
       checkedDraft.channel==='EMAIL')return;
    const run=generation.current;
    const checked=reviewG11CampaignDraft(draft);
    if(JSON.stringify(checked)!==JSON.stringify(checkedDraft))return;
    const requestKey=saveKey.current??crypto.randomUUID();
    saveKey.current=requestKey;setSaving(true);setSaveError('');
    const abort=new AbortController();
    try{
      const response=await previewTransport.save(checked,requestKey,abort.signal);
      if(run!==generation.current)return;
      if(response.campaign.state!=='DRAFT'||response.campaign.killSwitch!==true||
         response.sendingEnabled!==false||response.providerConfigured!==false||
         !/^[a-f0-9-]{36}$/i.test(response.campaign.id))
        throw new Error('G11_DRAFT_RECEIPT_INVALID');
      setSavedId(response.campaign.id);setDraftsList(null);
    }catch{
      if(run===generation.current)setSaveError(l.saveFailed);
    }finally{if(run===generation.current)setSaving(false);}
  }
  async function prepareSchedule(){
    if(!owner||!savedId||!previewTransport?.schedule||scheduleBusy||scheduleResult)return;
    const run=generation.current;
    const abort=new AbortController();setScheduleBusy(true);setScheduleError('');
    try{
      const result=await previewTransport.schedule(shopId,savedId,abort.signal);
      if(run!==generation.current)return;
      if(result.sendingEnabled!==false||
         !['SCHEDULED_SAFE_OFF','ALREADY_SCHEDULED'].includes(result.status)||
         !Number.isSafeInteger(result.queuedCount)||result.queuedCount<0||
         !Number.isSafeInteger(result.suppressedCount)||result.suppressedCount<0)
        throw new Error('G11_SCHEDULE_RECEIPT_INVALID');
      setScheduleResult({queuedCount:result.queuedCount,
        suppressedCount:result.suppressedCount});
    }catch{if(run===generation.current)setScheduleError(l.scheduleFailed);}
    finally{if(run===generation.current)setScheduleBusy(false);}
  }
  async function loadDrafts(){
    if(!owner||!previewTransport?.list||listBusy)return;
    const abort=new AbortController();
    const run=generation.current;
    setListBusy(true);setListError('');
    try{
      const result=await previewTransport.list(shopId,abort.signal);
      if(run!==generation.current)return;
      if(result.sendingEnabled!==false||!Array.isArray(result.campaigns)||
         result.campaigns.some(c=>typeof c.id!=='string'||typeof c.title!=='string'))
        throw new Error('G11_DRAFT_LIST_INTEGRITY');
      setDraftsList(result.campaigns);
    }catch{if(run===generation.current){setListError(l.listFailed);setDraftsList(null);}}
    finally{if(run===generation.current)setListBusy(false);}
  }
  async function cancelListed(campaignId:string){
    if(!owner||!previewTransport?.cancel||actionId)return;
    const run=generation.current;
    const abort=new AbortController();setActionId(campaignId);setActionStatus('');
    try{
      const result=await previewTransport.cancel(shopId,campaignId,abort.signal);
      if(run!==generation.current)return;
      if(result.sendingEnabled!==false||
         !['CANCELLED','ALREADY_CANCELLED'].includes(result.status))
        throw Error('G11_CANCEL_RECEIPT_INVALID');
      setDraftsList(previous=>previous?.map(c=>
        c.id===campaignId?{...c,state:'CANCELLED'}:c)??null);
      if(savedId===campaignId)setScheduleResult(null);
      setActionStatus(l.cancelled+' '+result.inFlightCount+' in-flight');
    }catch{if(run===generation.current)setActionStatus(l.actionError);}
    finally{if(run===generation.current)setActionId(null);}
  }
  async function showEvidence(campaignId:string){
    if(!owner||!previewTransport?.evidence||actionId)return;
    const run=generation.current;
    const abort=new AbortController();setActionId(campaignId);setActionStatus('');
    try{
      const result=await previewTransport.evidence(shopId,campaignId,abort.signal);
      if(run!==generation.current)return;
      if(result.campaignId!==campaignId)throw Error('G11_EVIDENCE_SCOPE_INVALID');
      setEvidence(result);
    }catch{if(run===generation.current)setActionStatus(l.actionError);}
    finally{if(run===generation.current)setActionId(null);}
  }
  if(!owner)return null;
  return <section className="panel g11-draft" aria-label={l.title}>
    <div className="g11-heading">
      <div><h2>{l.title}</h2><p>{l.intro}</p></div>
      <span className="g11-off">OFF</span>
    </div>
    <form onSubmit={e=>void requestPreview(e)}>
      <div className="g11-grid">
        <label>{l.kind}<select value={draft.kind} onChange={e=>update({kind:e.target.value as CampaignDraftKind})}>
          <option value="SEASONAL">{l.seasonal}</option>
          <option value="NEW_ARRIVAL">{l.newArrival}</option>
          <option value="BIRTHDAY">{l.birthday}</option>
        </select></label>
        <label>{l.product} <small>{l.optional}</small>
          <select value={draft.productId??''} onChange={e=>update({productId:e.target.value||null})}>
            <option value="">{l.noProduct}</option>
            {productsForShop.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>{l.channel}
          <select value={draft.channel} onChange={e=>update({channel:e.target.value as G11CampaignDraftInput['channel']})}>
            <option value="SMS">SMS</option><option value="WHATSAPP">WhatsApp Business</option><option value="EMAIL">Email (preview only)</option>
          </select></label>
        <label>{l.purpose}
          <select value={draft.purpose} onChange={e=>update({purpose:e.target.value as MarketingPurpose})}>
            <option value="PROMOTIONAL_OFFERS">{l.promo}</option>
            <option value="LOYALTY_OFFERS">{l.loyalty}</option>
          </select></label>
        <label>{l.segment}
          <select value={draft.segment} onChange={e=>update({segment:e.target.value as CustomerIntelligenceSegment})}>
            <option value="top">{l.top}</option><option value="repeat">{l.repeat}</option>
            <option value="oneTime">{l.oneTime}</option><option value="zeroPurchase">{l.zeroPurchase}</option>
          </select></label>
        <label>{l.window}
          <select value={draft.windowDays??''} onChange={e=>update({windowDays:e.target.value===''?null:Number(e.target.value) as CustomerIntelligenceWindow})}>
            <option value="">{l.all}</option><option value="30">30</option>
            <option value="60">60</option><option value="90">90</option>
          </select></label>
        <label>{l.language}<select value={draft.language} onChange={e=>update({language:e.target.value as 'bn'|'en'})}>
          <option value="bn">বাংলা</option><option value="en">English</option>
        </select></label>
        <label>{l.headline}<input maxLength={100} value={draft.title} onChange={e=>update({title:e.target.value})}/></label>
        <label className="g11-span">{l.message}
          <textarea rows={3} maxLength={700} value={draft.body} onChange={e=>update({body:e.target.value})}/>
        </label>
        <label>{l.start}<input type="datetime-local" value={timeInput(draft.startsAt)}
          onChange={e=>update({startsAt:fromInput(e.target.value)})}/></label>
        <label>{l.end}<input type="datetime-local" value={timeInput(draft.endsAt)}
          onChange={e=>update({endsAt:fromInput(e.target.value)})}/></label>
        <label>{l.unitCost}<input inputMode="decimal" value={costText}
          onChange={e=>updateMoney('cost',e.target.value)}/></label>
        <label>{l.budget}<input inputMode="decimal" value={budgetText}
          onChange={e=>updateMoney('budget',e.target.value)}/></label>
      </div>
      {chosen&&<div className="g11-product"><ProductImageThumbnail shopId={shopId} productId={chosen.id}
        alt={chosen.name} size={56}/><span>{chosen.name}</span></div>}
      <p className="g11-muted">{l.costDisclaimer}</p>
      <div className="g11-actions"><button type="submit" disabled={!previewTransport||busy}>
        {busy?'…':l.preview}</button>
        {!previewTransport&&<span>{l.unavailable}</span>}</div>
    </form>
    {error&&<p role="alert" className="g11-error">{error}</p>}
    {preview&&<div className="g11-results" role="status">
      <strong>{l.preview}</strong>
      <div className="g11-metrics">
        <span>{l.selected}<b>{preview.selectedCount}</b></span>
        <span>{l.eligible}<b>{preview.eligibleCount}</b></span>
        <span>{l.suppressed}<b>{preview.suppressedCount}</b></span>
        <span>{l.estimate}<b>৳{g11MinorToTaka(preview.estimatedCostMinor)}</b></span>
      </div>
      {preview.budgetExceeded&&<p className="g11-error">{l.overBudget}</p>}
      {checkedDraft&&previewTransport?.save&&checkedDraft.channel!=='EMAIL'&&
        checkedDraft.kind!=='BIRTHDAY'&&<div className="g11-actions">
        <button type="button" disabled={saving||!!savedId||busy}
          onClick={()=>void saveDraft()}>{saving?'…':savedId?l.saved:l.saveDraft}</button>
      </div>}
      {savedId&&<p role="status">{l.saved} · {savedId}</p>}
      {savedId&&previewTransport?.schedule&&<div className="g11-actions">
        <button type="button" disabled={scheduleBusy||!!scheduleResult}
          onClick={()=>void prepareSchedule()}>{scheduleBusy?'…':l.schedule}</button>
      </div>}
      {scheduleResult&&<p role="status">{l.scheduleSuccess} ·
        {' '+scheduleResult.queuedCount} queued · {scheduleResult.suppressedCount} suppressed</p>}
      {scheduleError&&<p role="alert" className="g11-error">{scheduleError}</p>}
      {saveError&&<p role="alert" className="g11-error">{saveError}</p>}
    </div>}
    {previewTransport?.list&&<div className="g11-results">
      <button type="button" onClick={()=>void loadDrafts()} disabled={listBusy}>
        {listBusy?'…':l.listDrafts}</button>
      {listError&&<p role="alert" className="g11-error">{listError}</p>}
      {draftsList&&<div role="status">
        {draftsList.length===0?<p>{l.noDrafts}</p>:<ul>
          {draftsList.map(item=><li key={item.id}>
            <strong>{item.title}</strong> · {item.channel} · {item.state}
            {previewTransport?.cancel&&['SCHEDULED','PAUSED'].includes(item.state)&&
              <button type="button" disabled={!!actionId}
                onClick={()=>void cancelListed(item.id)}>{l.cancel}</button>}
            {previewTransport?.evidence&&
              <button type="button" disabled={!!actionId}
                onClick={()=>void showEvidence(item.id)}>{l.report}</button>}
          </li>)}
        </ul>}
      </div>}
    </div>}
    {actionStatus&&<p role="status">{actionStatus}</p>}
    {evidence&&<div className="g11-results" role="status">
      <strong>{l.reportHeading}</strong>
      <p>{evidence.campaignId}</p>
      <div className="g11-metrics">
        <span>Queued <b>{evidence.queuedCount}</b></span>
        <span>Awaiting <b>{evidence.awaitingProviderCount}</b></span>
        <span>Leased <b>{evidence.leasedCount}</b></span>
        <span>Unknown outcome <b>{evidence.unknownAcceptanceCount}</b></span>
        <span>Provider attempts <b>{evidence.verifiedProviderAttempts}</b></span>
        <span>Verified deliveries <b>{evidence.verifiedDeliveryEvents}</b></span>
        <span>Delivered <b>{evidence.providerDeliveredCount}</b></span>
        <span>Failed <b>{evidence.failedCount}</b></span>
        <span>Suppressed <b>{evidence.suppressedCount}</b></span>
      </div>
      <p>{evidence.actualCostKnown&&evidence.actualProviderCostMinor!==null
        ?'৳'+g11MinorToTaka(evidence.actualProviderCostMinor):l.costUnknown}</p>
    </div>}
    <p className="g11-foot" role="note">{l.sendingOff} · {!savedId&&l.notSaved}</p>
  </section>;
}
