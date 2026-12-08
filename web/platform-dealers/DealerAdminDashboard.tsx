import React,{useEffect,useMemo,useRef,useState} from 'react';
import {AlertCircle,CheckCircle2,ChevronLeft,ChevronRight,FileText,Handshake,
  MapPinned,RefreshCw,Search,ShieldAlert,ShieldCheck,Store,Users,Wallet,X} from 'lucide-react';
import {
  createCommandGuard,canRetryDealerMutation,dealerAdminAccessKey,dealerAdminCommands,DealerAdminApiError,formatPrivateFee,
  loadApplicationPage,loadDealerAnalytics,loadDealerContracts,loadDealerDetail,loadDealerPage,
  loadTerritoryCatalog,loadDealerTerritoryGrants,
  type ApplicationPage,type DealerAnalytics,type DealerApplication,type DealerContract,
  type DealerDetail,type DealerFilter,type DealerPage,type DealerSummary,
  type DealerTerritory,type DealerTerritoryGrant
} from './dealer-admin-api.js';
import {takaToMinor,minorToTaka,pdfTermsDigest} from './dealer-contract-draft.js';
import './dealer-admin.css';
import {useLanguage,getStoredLanguage,translate,type TranslationKey} from '../i18n.js';
const ConfiguredCommissionSettingsPanel=React.lazy(async()=>({
  default:(await import('./ConfiguredCommissionSettingsPanel.js')).ConfiguredCommissionSettingsPanel
}));
const ManualEvidenceAdminPanel=React.lazy(async()=>({
  default:(await import('./ManualEvidenceAdminPanel.js')).ManualEvidenceAdminPanel
}));
const ManualFinanceAttestationPanel=React.lazy(async()=>({
  default:(await import('./ManualFinanceAttestationPanel.js')).ManualFinanceAttestationPanel
}));
const ManualAllocationCandidatePanel=React.lazy(async()=>({
  default:(await import('./ManualAllocationCandidatePanel.js')).ManualAllocationCandidatePanel
}));
const CommissionEligibilityPreviewPanel=React.lazy(async()=>({
  default:(await import('./CommissionEligibilityPreviewPanel.js')).CommissionEligibilityPreviewPanel
}));
const ManualClearingCandidatePanel=React.lazy(async()=>({
  default:(await import('./ManualClearingCandidatePanel.js')).ManualClearingCandidatePanel
}));
const ManualSaasReceiptPanel=React.lazy(async()=>({
  default:(await import('./ManualSaasReceiptPanel.js')).ManualSaasReceiptPanel
}));
const ManualSaasRefundPanel=React.lazy(async()=>({
  default:(await import('./ManualSaasRefundPanel.js')).ManualSaasRefundPanel
}));
const SaasEntitlementPanel=React.lazy(async()=>({
  default:(await import('./SaasEntitlementPanel.js')).SaasEntitlementPanel
}));
const SaasRefundReviewCasePanel=React.lazy(async()=>({
  default:(await import('./SaasRefundReviewCasePanel.js')).SaasRefundReviewCasePanel
}));
const SaasSettlementProofPanel=React.lazy(async()=>({
  default:(await import('./SaasSettlementProofPanel.js')).SaasSettlementProofPanel
}));
const SaasSettlementEvidencePanel=React.lazy(async()=>({
  default:(await import('./SaasSettlementEvidencePanel.js')).SaasSettlementEvidencePanel
}));
const SaasEvidenceIndependentReviewPanel=React.lazy(async()=>({
  default:(await import('./SaasEvidenceIndependentReviewPanel.js')).SaasEvidenceIndependentReviewPanel
}));
const ProviderAuthRiskReadinessPanel=React.lazy(async()=>({
  default:(await import('./ProviderAuthRiskReadinessPanel.js')).ProviderAuthRiskReadinessPanel
}));
const CommissionReleaseAuditPanel=React.lazy(async()=>({
  default:(await import('./CommissionReleaseAuditPanel.js')).CommissionReleaseAuditPanel
}));

type Tab='overview'|'dealers'|'applications'|'operations';
type Operation='register'|'approve'|'suspend'|'territory-grant'|'contract-draft'|'application-approve'|'application-reject';
type MutationPayload={reason:string;userId?:string;displayName?:string;legalName?:string;
  phone?:string;email?:string;territoryId?:string;effectiveFrom?:string;effectiveTo?:string;
  exclusive?:boolean;version?:number;termStart?:string;termEnd?:string;
  termsHash?:string;feeQuoteMinor?:string;commissionBps?:number};
type MutationResult={dealerId?:string;applicationId?:string;status?:string;userId?:string;
  grantId?:string;territoryId?:string;contractId?:string;version?:number};
type Guard=ReturnType<typeof createCommandGuard<MutationPayload,MutationResult>>;
const bn=(value:number)=>new Intl.NumberFormat(getStoredLanguage()==='bn'?'bn-BD':'en-BD').format(value);
const date=(value?:string|null)=>{
  if(!value)return '—';
  const dt=new Date(value);
  return Number.isNaN(dt.getTime())?'—':dt.toLocaleDateString(getStoredLanguage()==='bn'?'bn-BD':'en-BD',
    {timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric'});
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Round-trip a DB UTC timestamp into the browser's local datetime input. */
const localDateInput=(iso:string)=>{
  const dateValue=new Date(iso);
  return new Date(dateValue.getTime()-dateValue.getTimezoneOffset()*60000)
    .toISOString().slice(0,16);
};
const statusKeys:Record<string,TranslationKey>={
  PENDING:'dealerAdmin.pending',ACTIVE:'dealerAdmin.active',SUSPENDED:'dealerAdmin.suspended',APPROVED:'dealerAdmin.approved',
  REJECTED:'dealerAdmin.rejected',DRAFT:'dealerAdmin.draft',SIGNED:'dealerAdmin.signed'
};
function Status({value}:{value:string}){
  const {t}=useLanguage();
  return <span className={'od-status od-status-'+value.toLowerCase()}>{t(statusKeys[value]??'dealerAdmin.unknown')}</span>;
}
function Unavailable({children}:{children:React.ReactNode}){
  return <p className="od-unavailable"><ShieldAlert size={16} aria-hidden="true"/>{children}</p>;
}
function ErrorNotice({message,onRetry}:{message:string;onRetry?:()=>void}){
  const {t}=useLanguage();
  return <div role="alert" className="od-error"><AlertCircle size={18} aria-hidden="true"/>
    <span>{message}</span>{onRetry&&<button type="button" className="od-secondary" onClick={onRetry}>{t('dealerAdmin.retry')}</button>}</div>;
}
function Empty({children}:{children:React.ReactNode}){
  return <p className="od-empty">{children}</p>;
}
function Metric({label,value,source}:{label:string;value:number|null;source:string}){
  const {t}=useLanguage();
  return <article className="od-metric">
    <span>{label}</span><strong>{value===null?t('dealerAdmin.noData'):bn(value)}</strong><small>{source}</small>
  </article>;
}
type ActionDialog={kind:Operation;id:string;name:string};
function tabLabel(tab:Tab){
  const key=({overview:'dealerAdmin.overview',dealers:'dealerAdmin.dealers',applications:'dealerAdmin.applications',operations:'dealerAdmin.operations'} as const)[tab];
  return translate(key,getStoredLanguage());
}
function getError(e:unknown){return e instanceof Error?e.message:'সার্ভারের উত্তর যাচাই করা যায়নি।';}

/**
 * Parent MUST pass authorized=true only after its existing authenticated platform-only
 * shell has established the session. This is not an auth check: every API rechecks on server.
 * A00 must explicitly opt in to writes and private contract reads after independent gates.
 * No public/merchant component imports this module.
 */
type RecoveryRecord={
  scope:string;accessKey:string;action:ActionDialog;body:MutationPayload;guard:Guard
};
type DashboardProps={
  authorized?:boolean;
  /** An A00-issued, non-secret identity/revision key, rotated for EVERY login, logout,
   * principal switch or effective permission revision. Never pass a session cookie. */
  sessionScope?:string;
  enableWrites?:boolean;
  allowPrivateContracts?:boolean;
  /** Optional A00 route guard hook: true means unresolved mutation; block SPA exit. */
  onUnresolvedChange?:(unresolved:boolean)=>void;
};

/**
 * Render-time security boundary: key changes destroy all old React private state,
 * including PII, contract fees, pending responses and dialogs BEFORE the next paint.
 * The guarded pending write is kept separately in memory for SAME-scope recovery;
 * a different session cannot replay it or create a new mutation.
 */
export function DealerAdminDashboard({
  authorized=false,sessionScope,enableWrites=false,allowPrivateContracts=false,onUnresolvedChange
}:DashboardProps){
  const {t}=useLanguage();
  const recoveryRef=useRef<RecoveryRecord|null>(null);
  const [,setRecoveryVersion]=useState(0);
  const notifyRecovery=()=>{
    setRecoveryVersion(n=>n+1);
    onUnresolvedChange?.(recoveryRef.current!==null);
  };
  useEffect(()=>{
    const warn=(event:BeforeUnloadEvent)=>{
      if(recoveryRef.current){
        event.preventDefault();
        event.returnValue='';
      }
    };
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[]);
  const verified=authorized&&typeof sessionScope==='string'&&sessionScope.trim().length>=12;
  if(!verified)return <section className="od-root" aria-label={t('dealerAdmin.title')}>
    <ErrorNotice message={t('dealerAdmin.missingScope')}/>
    {recoveryRef.current&&<Unavailable>{t('dealerAdmin.unresolvedScope')}</Unavailable>}
  </section>;
  return <ScopedDealerAdminDashboard
    key={JSON.stringify([sessionScope,enableWrites,allowPrivateContracts])}
    sessionScope={sessionScope!} authorized={true} enableWrites={enableWrites}
    allowPrivateContracts={allowPrivateContracts}
    recoveryRef={recoveryRef} notifyRecovery={notifyRecovery}/>;
}

function ScopedDealerAdminDashboard({
  authorized,sessionScope,enableWrites,allowPrivateContracts,recoveryRef,notifyRecovery
}:Required<Pick<DashboardProps,'authorized'|'enableWrites'|'allowPrivateContracts'>> & {
  sessionScope:string;recoveryRef:React.RefObject<RecoveryRecord|null>;
  notifyRecovery:()=>void;
}){
  const {t}=useLanguage();
  const [tab,setTab]=useState<Tab>('overview');
  const [refreshToken,setRefreshToken]=useState(0);
  const [denied,setDenied]=useState(false);
  const [overview,setOverview]=useState<DealerAnalytics|null>(null);
  const [overviewBusy,setOverviewBusy]=useState(false);
  const [overviewError,setOverviewError]=useState('');
  const [dealerPage,setDealerPage]=useState<DealerPage|null>(null);
  const [dealerBusy,setDealerBusy]=useState(false);
  const [dealerError,setDealerError]=useState('');
  const [filter,setFilter]=useState<DealerFilter>('ALL');
  const [search,setSearch]=useState('');
  const [dealerCursors,setDealerCursors]=useState<(string|undefined)[]>([undefined]);
  const [dealerPageNumber,setDealerPageNumber]=useState(0);
  const [applicationPage,setApplicationPage]=useState<ApplicationPage|null>(null);
  const [applicationBusy,setApplicationBusy]=useState(false);
  const [applicationError,setApplicationError]=useState('');
  const [applicationCursors,setApplicationCursors]=useState<(string|undefined)[]>([undefined]);
  const [applicationPageNumber,setApplicationPageNumber]=useState(0);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [detail,setDetail]=useState<DealerDetail|null>(null);
  const [detailBusy,setDetailBusy]=useState(false);
  const [detailError,setDetailError]=useState('');
  const [contracts,setContracts]=useState<DealerContract[]|null>(null);
  const [contractError,setContractError]=useState('');
  const [contractHasNext,setContractHasNext]=useState(false);
  const [contractCursor,setContractCursor]=useState<string|null>(null);
  const [contractPageBusy,setContractPageBusy]=useState(false);
  const [catalog,setCatalog]=useState<DealerTerritory[]>([]);
  const [catalogCursor,setCatalogCursor]=useState<string|null>(null);
  const [catalogHasNext,setCatalogHasNext]=useState(false);
  const [catalogBusy,setCatalogBusy]=useState(false);
  const [catalogError,setCatalogError]=useState('');
  const [grants,setGrants]=useState<DealerTerritoryGrant[]>([]);
  const [grantsCursor,setGrantsCursor]=useState<string|null>(null);
  const [grantsHasNext,setGrantsHasNext]=useState(false);
  const [grantsBusy,setGrantsBusy]=useState(false);
  const [grantsError,setGrantsError]=useState('');
  const [dialog,setDialog]=useState<ActionDialog|null>(null);
  const [reason,setReason]=useState('');
  const [userId,setUserId]=useState('');
  const [displayName,setDisplayName]=useState('');
  const [legalName,setLegalName]=useState('');
  const [phone,setPhone]=useState('');
  const [email,setEmail]=useState('');
  const [territoryId,setTerritoryId]=useState('');
  const [grantFrom,setGrantFrom]=useState('');
  const [grantTo,setGrantTo]=useState('');
  const [grantExclusive,setGrantExclusive]=useState(false);
  const [draftVersion,setDraftVersion]=useState('1');
  const [draftFrom,setDraftFrom]=useState('');
  const [draftTo,setDraftTo]=useState('');
  const [draftQuoteTaka,setDraftQuoteTaka]=useState('');
  const [draftCommissionPct,setDraftCommissionPct]=useState('50');
  const [draftTermsHash,setDraftTermsHash]=useState('');
  const [draftHashError,setDraftHashError]=useState('');
  const [draftHashBusy,setDraftHashBusy]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [pendingBusy,setPendingBusy]=useState(false);
  const [actionError,setActionError]=useState('');
  const [notice,setNotice]=useState('');
  const reasonFocus=useRef<HTMLTextAreaElement|null>(null);
  const registerNameFocus=useRef<HTMLInputElement|null>(null);
  const draftHashRevision=useRef(0);
  const dialogElement=useRef<HTMLElement|null>(null);
  const pending=recoveryRef.current;
  const accessKey=dealerAdminAccessKey(enableWrites,allowPrivateContracts);
  const scopedPending=canRetryDealerMutation(pending,{scope:sessionScope,accessKey,authorized:!denied});
  const unresolved=!!pending;

  useEffect(()=>{
    if(!dialog)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const container=dialogElement.current;
    const first=container?.querySelector<HTMLElement>(
      'button:not([disabled]),input:not([disabled]),textarea:not([disabled])'
    );
    if(dialog.kind==='register'&&registerNameFocus.current&&!registerNameFocus.current.disabled)
      registerNameFocus.current.focus();
    else if(reasonFocus.current&&!reasonFocus.current.disabled)reasonFocus.current.focus();
    else first?.focus();
    const keepInside=(event:FocusEvent)=>{
      if(container&&event.target instanceof Node&&!container.contains(event.target)){
        (container.querySelector<HTMLElement>(
          'button:not([disabled]),input:not([disabled]),textarea:not([disabled])'
        )??container).focus();
      }
    };
    document.addEventListener('focusin',keepInside);
    return ()=>{
      document.removeEventListener('focusin',keepInside);
      if(previous?.isConnected)previous.focus();
    };
  },[dialog]);

  function containFocus(e:React.KeyboardEvent<HTMLElement>){
    if(e.key==='Escape'){
      if(!pendingBusy){e.preventDefault();dismissDialog();}
      return;
    }
    if(e.key!=='Tab')return;
    const host=dialogElement.current;
    if(!host)return;
    const focusable=Array.from(host.querySelectorAll<HTMLElement>(
      'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])'
    )).filter(el=>el.getClientRects().length>0&&el.tabIndex>=0);
    if(!focusable.length){e.preventDefault();host.focus();return;}
    const first=focusable[0],last=focusable[focusable.length-1],active=document.activeElement;
    if(e.shiftKey&&(active===first||!host.contains(active))){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&(active===last||!host.contains(active))){e.preventDefault();first.focus();}
  }

  // Explicit auth-denial boundary clears all previously loaded private information.
  function handleError(e:unknown,setMessage:(message:string)=>void){
    if(e instanceof DealerAdminApiError&&(e.status===401||e.status===403)){
      setDenied(true);setOverview(null);setDealerPage(null);setApplicationPage(null);
      setDetail(null);setContracts(null);setSelectedId(null);setDialog(null);
      // A rejected/revoked session cannot retry an unresolved mutation.
      // Keep its original requestKey in the session-scoped recovery ref; never
      // disclose the prior principal's mutation details in a later session.
    }
    setMessage(getError(e));
  }
  const reload=()=>{setNotice('');setRefreshToken(x=>x+1);};

  useEffect(()=>{
    if(!authorized||denied||tab!=='overview')return;
    let live=true;setOverviewBusy(true);setOverviewError('');setOverview(null);
    void loadDealerAnalytics().then(value=>{if(live)setOverview(value);})
      .catch(e=>{if(live)handleError(e,setOverviewError);})
      .finally(()=>{if(live)setOverviewBusy(false);});
    return ()=>{live=false;};
  },[authorized,denied,tab,refreshToken]);

  useEffect(()=>{
    if(!authorized||denied||tab!=='dealers')return;
    let live=true;setDealerBusy(true);setDealerError('');setDealerPage(null);
    void loadDealerPage(filter,dealerCursors[dealerPageNumber]).then(value=>{
      if(live)setDealerPage(value);
    }).catch(e=>{if(live)handleError(e,setDealerError);})
      .finally(()=>{if(live)setDealerBusy(false);});
    return ()=>{live=false;};
  },[authorized,denied,tab,filter,dealerPageNumber,dealerCursors,refreshToken]);

  useEffect(()=>{
    if(!authorized||denied||tab!=='applications')return;
    let live=true;setApplicationBusy(true);setApplicationError('');setApplicationPage(null);
    void loadApplicationPage(applicationCursors[applicationPageNumber]).then(value=>{
      if(live)setApplicationPage(value);
    }).catch(e=>{if(live)handleError(e,setApplicationError);})
      .finally(()=>{if(live)setApplicationBusy(false);});
    return ()=>{live=false;};
  },[authorized,denied,tab,applicationPageNumber,applicationCursors,refreshToken]);

  useEffect(()=>{
    if(!authorized||denied||!selectedId)return;
    let live=true;setDetail(null);setContracts(null);setDetailBusy(true);setDetailError('');setContractError('');
    void loadDealerDetail(selectedId).then(value=>{if(live)setDetail(value);})
      .catch(e=>{if(live)handleError(e,setDetailError);})
      .finally(()=>{if(live)setDetailBusy(false);});
    return ()=>{live=false;};
  },[authorized,denied,selectedId,refreshToken]);

  useEffect(()=>{
    if(!authorized||denied||!selectedId||!allowPrivateContracts)return;
    let live=true;setContractError('');setContracts(null);
    setContractCursor(null);setContractHasNext(false);setContractPageBusy(true);
    void loadDealerContracts(selectedId).then(page=>{
      if(live){
        setContracts(page.contracts);
        setContractHasNext(page.hasNext);
        setContractCursor(page.nextCursor);
      }
    }).catch(e=>{if(live)handleError(e,setContractError);})
      .finally(()=>{if(live)setContractPageBusy(false);});
    return ()=>{live=false;};
  },[authorized,denied,selectedId,allowPrivateContracts,refreshToken]);

  useEffect(()=>{
    if(!authorized||denied||!selectedId)return;
    let live=true;
    setCatalog([]);setCatalogCursor(null);setCatalogHasNext(false);
    setGrants([]);setGrantsCursor(null);setGrantsHasNext(false);
    setCatalogBusy(true);setGrantsBusy(true);setCatalogError('');setGrantsError('');
    void loadTerritoryCatalog(undefined,50).then(page=>{
      if(live){setCatalog(page.territories);setCatalogCursor(page.nextCursor);setCatalogHasNext(page.hasNext);}
    }).catch(error=>{if(live)handleError(error,setCatalogError);})
      .finally(()=>{if(live)setCatalogBusy(false);});
    void loadDealerTerritoryGrants(selectedId,undefined,50).then(page=>{
      if(live){setGrants(page.grants);setGrantsCursor(page.nextCursor);setGrantsHasNext(page.hasNext);}
    }).catch(error=>{if(live)handleError(error,setGrantsError);})
      .finally(()=>{if(live)setGrantsBusy(false);});
    return ()=>{live=false;};
  },[authorized,denied,selectedId,refreshToken]);
  async function moreCatalog(){
    if(!selectedId||!catalogHasNext||!catalogCursor||catalogBusy||denied)return;
    setCatalogBusy(true);setCatalogError('');
    try{
      const page=await loadTerritoryCatalog(catalogCursor,50);
      setCatalog(old=>[...old,...page.territories]);
      setCatalogCursor(page.nextCursor);setCatalogHasNext(page.hasNext);
    }catch(error){handleError(error,setCatalogError);}
    finally{setCatalogBusy(false);}
  }
  async function moreGrants(){
    if(!selectedId||!grantsHasNext||!grantsCursor||grantsBusy||denied)return;
    const target=selectedId;setGrantsBusy(true);setGrantsError('');
    try{
      const page=await loadDealerTerritoryGrants(target,grantsCursor,50);
      if(target===selectedId){setGrants(old=>[...old,...page.grants]);
        setGrantsCursor(page.nextCursor);setGrantsHasNext(page.hasNext);}
    }catch(error){if(target===selectedId)handleError(error,setGrantsError);}
    finally{setGrantsBusy(false);}
  }
  const selectedDealerRef=useRef(selectedId);
  selectedDealerRef.current=selectedId;
  async function moreContracts(){
    if(!authorized||denied||!allowPrivateContracts||!selectedId||
      !contractHasNext||!contractCursor||contractPageBusy)return;
    const dealerId=selectedId;
    setContractPageBusy(true);setContractError('');
    try{
      const page=await loadDealerContracts(dealerId,contractCursor,50);
      if(selectedDealerRef.current===dealerId){
        setContracts(old=>[...(old??[]),...page.contracts]);
        setContractHasNext(page.hasNext);setContractCursor(page.nextCursor);
      }
    }catch(e){
      if(selectedDealerRef.current===dealerId)handleError(e,setContractError);
    }finally{
      if(selectedDealerRef.current===dealerId)setContractPageBusy(false);
    }
  }
  async function onDraftPdf(event:React.ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0]??null;
    const generation=++draftHashRevision.current;
    setDraftTermsHash('');setDraftHashError('');
    if(!file)return;
    setDraftHashBusy(true);
    try{
      const hash=await pdfTermsDigest(file);
      if(draftHashRevision.current===generation)setDraftTermsHash(hash);
    }catch(e){
      if(draftHashRevision.current===generation)setDraftHashError(getError(e));
    }finally{
      if(draftHashRevision.current===generation)setDraftHashBusy(false);
    }
  }
  const visibleDealers=useMemo(()=>{
    const q=search.trim().toLocaleLowerCase();
    return (dealerPage?.dealers??[]).filter(d=>d.display_name.toLocaleLowerCase().includes(q));
  },[dealerPage,search]);

  function showRegistration(){
    if(!authorized||denied||!enableWrites||unresolved)return;
    setDialog({kind:'register',id:'new',name:'নতুন ডিলার'});
    setDisplayName('');setLegalName('');setPhone('');setEmail('');
    setReason('');setUserId('');setConfirmed(false);setActionError('');
  }
  function showContractDraft(){
    if(!selectedId||!detail||detail.status==='SUSPENDED'||!authorized||denied||
      !enableWrites||!allowPrivateContracts||unresolved)return;
    ++draftHashRevision.current;
    setDialog({kind:'contract-draft',id:selectedId,name:detail.display_name});
    const suggested=(contracts??[]).reduce((max,c)=>Math.max(max,c.version),0)+1;
    setDraftVersion(String(suggested));setDraftFrom('');setDraftTo('');
    setDraftQuoteTaka('');setDraftTermsHash('');setDraftHashError('');setDraftHashBusy(false);
    setReason('');setConfirmed(false);setActionError('');
  }
  function showGrant(){
    if(!selectedId||!detail||detail.status!=='ACTIVE'||!authorized||denied||!enableWrites||
      unresolved||!contracts?.some(c=>c.status==='SIGNED'))return;
    setDialog({kind:'territory-grant',id:selectedId,name:detail.display_name});
    setTerritoryId('');setGrantFrom('');setGrantTo('');setGrantExclusive(false);
    setReason('');setConfirmed(false);setActionError('');
  }
  function showAction(kind:Operation,id:string,name:string){
    if(!authorized||denied||!enableWrites||unresolved||!uuid.test(id))return;
    setDialog({kind,id,name});setReason('');setUserId('');setConfirmed(false);
    setActionError('');
  }
  function reopenOriginal(){
    const original=recoveryRef.current;
    if(!original||!canRetryDealerMutation(original,{scope:sessionScope,accessKey,authorized:!denied})||
      !enableWrites)return;
    setDialog(original.action);setReason(original.body.reason);
    setUserId(original.body.userId??'');
    setDisplayName(original.body.displayName??'');setLegalName(original.body.legalName??'');
    setPhone(original.body.phone??'');setEmail(original.body.email??'');
    setTerritoryId(original.body.territoryId??'');
    setGrantFrom(original.body.effectiveFrom?localDateInput(original.body.effectiveFrom):'');
    setGrantTo(original.body.effectiveTo?localDateInput(original.body.effectiveTo):'');
    setGrantExclusive(original.body.exclusive??false);
    ++draftHashRevision.current;
    setDraftVersion(String(original.body.version??1));
    setDraftFrom(original.body.termStart?localDateInput(original.body.termStart):'');
    setDraftTo(original.body.termEnd?localDateInput(original.body.termEnd):'');
    setDraftQuoteTaka(original.body.feeQuoteMinor?minorToTaka(original.body.feeQuoteMinor):'');
    setDraftTermsHash(original.body.termsHash??'');
    setDraftHashError('');setDraftHashBusy(false);
    setConfirmed(false);setActionError('');
  }
  function dismissDialog(){
    if(pendingBusy)return;
    // Closing a dialog is NOT cancelling/rolling back the server operation.
    // Retain original body + key and block new writes until resolved.
    ++draftHashRevision.current;
    setDialog(null);setActionError('');
  }
  async function submitAction(event:React.FormEvent){
    event.preventDefault();
    if(!authorized||denied||!enableWrites||!dialog||pendingBusy||!confirmed||reason.trim().length<8||
        reason.trim().length>500)return;
    if(dialog.kind==='approve'&&!uuid.test(userId.trim())){setActionError('সঠিক যাচাইকৃত User ID লিখুন।');return;}
    if(dialog.kind==='register'&&(
      displayName.trim().length<2||displayName.trim().length>120||
      legalName.trim().length<2||legalName.trim().length>160||
      !/^(?:01[3-9]\d{8}|\+8801[3-9]\d{8})$/.test(phone.trim())||
      (email.trim().length>0&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())||email.trim().length>254))
    )){setActionError('ডিলারের নাম, আইনি নাম, বৈধ বাংলাদেশি ফোন ও ইমেইল যাচাই করুন।');return;}
    if(dialog.kind==='contract-draft'&&(!allowPrivateContracts||draftHashBusy||
      !/^[1-9]\d{0,5}$/.test(draftVersion)||takaToMinor(draftQuoteTaka)===null||
      takaToMinor(draftCommissionPct)===null||BigInt(takaToMinor(draftCommissionPct)??'10001')>10000n||
      !/^[a-f0-9]{64}$/.test(draftTermsHash)||
      !draftFrom||!draftTo||!Number.isFinite(Date.parse(draftFrom))||
      !Number.isFinite(Date.parse(draftTo))||Date.parse(draftFrom)>=Date.parse(draftTo))){
      setActionError('চুক্তির সংস্করণ, মেয়াদ, প্রকৃত PDF SHA-256 ও টাকার অঙ্ক যাচাই করুন।');return;
    }
    if(dialog.kind==='territory-grant'&&(
      !uuid.test(territoryId)||!grantFrom||!grantTo||
      !Number.isFinite(Date.parse(grantFrom))||!Number.isFinite(Date.parse(grantTo))||
      Date.parse(grantFrom)<Date.now()-60000||Date.parse(grantFrom)>=Date.parse(grantTo)
    )){setActionError('সঠিক অনুমোদিত এলাকা ও বৈধ শুরু/শেষ সময় নির্বাচন করুন।');return;}
    const current=dialog;
    const original=recoveryRef.current;
    if(original&&(!canRetryDealerMutation(original,{scope:sessionScope,accessKey,authorized:!denied})||
      original.action.id!==current.id||original.action.kind!==current.kind)){
      setActionError('অন্য সেশনের বা অন্য রেকর্ডের অনিশ্চিত অনুরোধ রয়েছে। নতুন পরিবর্তন বন্ধ।');
      return;
    }
    if(!original){
      const commandGuard=createCommandGuard<MutationPayload,MutationResult>(async body=>{
        if(current.kind==='register')return dealerAdminCommands.register({
          displayName:body.displayName??'',legalName:body.legalName??'',
          phone:body.phone??'',...(body.email?{email:body.email}:{}),
          reason:body.reason,requestKey:body.requestKey
        });
        if(current.kind==='contract-draft')return dealerAdminCommands.draftContract(current.id,{
          version:body.version??0,termStart:body.termStart??'',termEnd:body.termEnd??'',
          termsHash:body.termsHash??'',feeQuoteMinor:body.feeQuoteMinor??'',
          commissionBps:body.commissionBps??-1,status:'DRAFT',
          reason:body.reason,requestKey:body.requestKey
        });
        if(current.kind==='territory-grant')return dealerAdminCommands.grantTerritory(current.id,{
          territoryId:body.territoryId??'',effectiveFrom:body.effectiveFrom??'',
          effectiveTo:body.effectiveTo??'',exclusive:body.exclusive??false,
          reason:body.reason,requestKey:body.requestKey
        });
        if(current.kind==='approve')return dealerAdminCommands.approve(current.id,{
          reason:body.reason,userId:body.userId??'',requestKey:body.requestKey
        });
        if(current.kind==='suspend')return dealerAdminCommands.suspend(current.id,{
          reason:body.reason,requestKey:body.requestKey
        });
        return dealerAdminCommands.decide(current.id,{
          reason:body.reason,requestKey:body.requestKey,
          decision:current.kind==='application-approve'?'APPROVE':'REJECT'
        });
      },result=>{
        if(current.kind==='register')return result.status==='PENDING'&&
          typeof result.dealerId==='string'&&uuid.test(result.dealerId);
        if(current.kind==='contract-draft')return result.dealerId===current.id&&
          result.status==='DRAFT'&&
          typeof result.contractId==='string'&&uuid.test(result.contractId)&&
          result.version===Number(draftVersion);
        if(current.kind==='territory-grant')return result.dealerId===current.id&&
          result.territoryId===territoryId&&
          typeof result.grantId==='string'&&uuid.test(result.grantId);
        if(current.kind==='approve')return result.dealerId===current.id&&result.status==='ACTIVE';
        if(current.kind==='suspend')return result.dealerId===current.id&&result.status==='SUSPENDED';
        return result.applicationId===current.id&&result.status===
          (current.kind==='application-approve'?'APPROVED':'REJECTED');
      });
      recoveryRef.current={
        scope:sessionScope,accessKey,action:current,
        body:{reason:reason.trim(),...(current.kind==='approve'?{userId:userId.trim()}: {}),
          ...(current.kind==='register'?{
            displayName:displayName.trim(),legalName:legalName.trim(),phone:phone.trim(),
            ...(email.trim()?{email:email.trim()}: {})
          }: {}),
          ...(current.kind==='contract-draft'?{
            version:Number(draftVersion),termStart:new Date(draftFrom).toISOString(),
            termEnd:new Date(draftTo).toISOString(),termsHash:draftTermsHash,
            feeQuoteMinor:takaToMinor(draftQuoteTaka)!,commissionBps:Number(takaToMinor(draftCommissionPct)!)
          }:{}),
          ...(current.kind==='territory-grant'?{
            territoryId,effectiveFrom:new Date(grantFrom).toISOString(),
            effectiveTo:new Date(grantTo).toISOString(),exclusive:grantExclusive
          }: {})},
        guard:commandGuard
      };
      notifyRecovery();
    }
    const operation=recoveryRef.current!;
    setPendingBusy(true);setActionError('');
    try{
      await operation.guard.execute(operation.body);
      if(recoveryRef.current===operation){recoveryRef.current=null;notifyRecovery();}
      setDialog(null);setSelectedId(null);reload();
      setNotice('সার্ভার অনুরোধটি নিশ্চিত করেছে। তালিকা রিফ্রেশ করে পরিবর্তন দেখুন।');
    }catch(e){handleError(e,setActionError);}
    finally{setPendingBusy(false);}
  }
  function changeFilter(next:DealerFilter){
    setFilter(next);setDealerPageNumber(0);setDealerCursors([undefined]);setSearch('');
    setSelectedId(null);
  }
  function nextDealerPage(){
    if(!dealerPage?.hasNext||!dealerPage.nextCursor||dealerBusy)return;
    setDealerCursors(previous=>[...previous.slice(0,dealerPageNumber+1),dealerPage.nextCursor!]);
    setDealerPageNumber(p=>p+1);setSelectedId(null);
  }
  function nextApplicationPage(){
    if(!applicationPage?.hasNext||!applicationPage.nextCursor||applicationBusy)return;
    setApplicationCursors(previous=>[...previous.slice(0,applicationPageNumber+1),applicationPage.nextCursor!]);
    setApplicationPageNumber(p=>p+1);
  }
  function openDetail(id:string){
    if(!uuid.test(id))return;
    setSelectedId(id);setContracts(null);setContractHasNext(false);
  }

  if(!authorized||denied)return <section className="od-root" aria-label={t('dealerAdmin.title')}>
    <ErrorNotice message={t(denied?'dealerAdmin.denied':'dealerAdmin.sessionUnverified')}/>
  </section>;

  return <section className="od-root" aria-label={t('dealerAdmin.title')}>
    <header className="od-header">
      <div><div className="od-kicker"><Handshake size={17} aria-hidden="true"/> Ozzyl Billing · Platform Admin</div>
        <h1>{t('dealerAdmin.title')}</h1>
        <p>{t('dealerAdmin.desc')}</p></div>
      <button type="button" className="od-secondary" onClick={reload} disabled={pendingBusy}>
        <RefreshCw size={16} aria-hidden="true"/> {t('dealerAdmin.refresh')}</button>
    </header>
    {!enableWrites&&<div className="od-notice" role="status">
      <ShieldCheck size={18} aria-hidden="true"/>
      {t('dealerAdmin.writesDisabled')}
    </div>}
    {notice&&<div role="status" className="od-success"><CheckCircle2 size={18}/>{notice}</div>}
    {unresolved&&<div role="alert" className="od-warning od-recovery">
      <ShieldAlert size={19} aria-hidden="true"/>
      <span>{scopedPending
        ? t('dealerAdmin.unresolvedOwn')
        : t('dealerAdmin.unresolvedOther')}</span>
      {scopedPending&&enableWrites&&!denied&&<button type="button" className="od-secondary"
        onClick={reopenOriginal}>{t('dealerAdmin.recover')}</button>}
    </div>}
    <div className="od-tabs" role="group" aria-label={t('dealerAdmin.tabMenu')}>
      {(['overview','dealers','applications','operations'] as const).map(t=>
        <button type="button" key={t} className={tab===t?'od-tab od-tab-current':'od-tab'}
          aria-pressed={tab===t} onClick={()=>{setTab(t);setSelectedId(null);setNotice('');}}>
          {t==='overview'?<Users size={16}/>:t==='dealers'?<Store size={16}/>:
           t==='applications'?<FileText size={16}/>:<MapPinned size={16}/>}
          {tabLabel(t)}</button>)}
    </div>

    {tab==='overview'&&<section aria-label={t('dealerAdmin.summaryRegion')} className="od-section">
      <div className="od-section-heading"><h2>{t('dealerAdmin.currentRecords')}</h2><p>{t('dealerAdmin.metricNote')}</p></div>
      {overviewError&&<ErrorNotice message={overviewError} onRetry={reload}/>}
      {overviewBusy&&<p role="status">{t('dealerAdmin.loading')}</p>}
      <div className="od-metrics">
        <Metric label={t('dealerAdmin.totalDealers')} value={null} source={t('dealerAdmin.totalNotAvailable')}/>
        <Metric label={t('dealerAdmin.activeDealers')} value={overview?.active_dealers??null} source={t('dealerAdmin.activeSource')}/>
        <Metric label={t('dealerAdmin.shops')} value={overview?.attributed_shops??null} source={t('dealerAdmin.shopsSource')}/>
        <Metric label={t('dealerAdmin.leads')} value={overview?.submitted_leads??null} source={t('dealerAdmin.leadsSource')}/>
        <Metric label={t('dealerAdmin.totalApplications')} value={null} source={t('dealerAdmin.applicationSource')}/>
        <Metric label={t('dealerAdmin.paidShops')} value={null} source={t('dealerAdmin.paidSource')}/>
      </div>
      <Unavailable>{t('dealerAdmin.financeUnavailable')}</Unavailable>
    </section>}

    {tab==='dealers'&&<section aria-label={t('dealerAdmin.dealers')} className="od-section">
      <div className="od-section-heading"><h2>{t('dealerAdmin.dealers')}</h2>
        <p>{t('dealerAdmin.listDescription')}</p>
        <button type="button" className="od-primary" disabled={!enableWrites||unresolved||pendingBusy}
          onClick={showRegistration}>{t('dealerAdmin.newDealer')}</button>
      </div>
      <div className="od-toolbar">
        <label className="od-search"><Search size={17} aria-hidden="true"/>
          <span className="od-visually-hidden">{t('dealerAdmin.searchLabel')}</span>
          <input value={search} onChange={e=>setSearch(e.target.value)} maxLength={120}
            placeholder={t('dealerAdmin.searchPlaceholder')}/>
        </label>
        <label className="od-filter">{t('dealerAdmin.statusFilter')}
          <select value={filter} onChange={e=>changeFilter(e.target.value as DealerFilter)}>
            <option value="ALL">{t('dealerAdmin.all')}</option><option value="PENDING">{t('dealerAdmin.pending')}</option>
            <option value="ACTIVE">{t('dealerAdmin.active')}</option><option value="SUSPENDED">{t('dealerAdmin.suspended')}</option>
          </select>
        </label>
      </div>
      {dealerError&&<ErrorNotice message={dealerError} onRetry={reload}/>}
      {dealerBusy&&<p role="status">{t('dealerAdmin.listLoading')}</p>}
      {!dealerBusy&&dealerPage&&<div className="od-list">
        {visibleDealers.length===0&&<Empty>{t(search?'dealerAdmin.noName':'dealerAdmin.noDealers')}</Empty>}
        {visibleDealers.map(dealer=><article key={dealer.id} className="od-list-row">
          <div><strong>{dealer.display_name}</strong>
            <small>{t('dealerAdmin.registered')}: {date(dealer.created_at)}</small></div>
          <Status value={dealer.status}/>
          <div className="od-row-actions">
            <button type="button" className="od-secondary" onClick={()=>openDetail(dealer.id)}>{t('dealerAdmin.details')}</button>
            {dealer.status==='PENDING'&&<button type="button" className="od-primary"
              disabled={!enableWrites||unresolved} onClick={()=>showAction('approve',dealer.id,dealer.display_name)}>{t('dealerAdmin.approve')}</button>}
            {dealer.status==='ACTIVE'&&<button type="button" className="od-danger"
              disabled={!enableWrites||unresolved} onClick={()=>showAction('suspend',dealer.id,dealer.display_name)}>{t('dealerAdmin.suspend')}</button>}
          </div>
        </article>)}
      </div>}
      {dealerPage&&<nav aria-label={t('dealerAdmin.dealerPage')} className="od-pagination">
        <button type="button" className="od-secondary" disabled={dealerPageNumber===0||dealerBusy}
          onClick={()=>{setDealerPageNumber(p=>p-1);setSelectedId(null);}}>
          <ChevronLeft size={16}/> {t('dealerAdmin.previous')}</button>
        <span>{t('dealerAdmin.page')} {bn(dealerPageNumber+1)} · {t('dealerAdmin.noCount')}</span>
        <button type="button" className="od-secondary"
          disabled={!dealerPage.hasNext||dealerBusy||!dealerPage.nextCursor} onClick={nextDealerPage}>
          {t('dealerAdmin.next')} <ChevronRight size={16}/></button>
      </nav>}
      {selectedId&&<section className="od-detail" aria-label={t('dealerAdmin.detailRegion')}>
        <div className="od-detail-title"><h3>{t('dealerAdmin.detailTitle')}</h3>
          <button className="od-icon" aria-label={t('dealerAdmin.closeDetail')} onClick={()=>setSelectedId(null)}><X size={20}/></button></div>
        {detailBusy&&<p role="status">{t('dealerAdmin.privateLoading')}</p>}
        {detailError&&<ErrorNotice message={detailError} onRetry={reload}/>}
        {detail&&<dl className="od-facts">
          <div><dt>{t('dealerAdmin.name')}</dt><dd>{detail.display_name}</dd></div>
          <div><dt>{t('dealerAdmin.legalName')}</dt><dd>{detail.legal_name}</dd></div>
          <div><dt>{t('dealerAdmin.statusFilter')}</dt><dd><Status value={detail.status}/></dd></div>
          <div><dt>{t('dealerAdmin.phone')}</dt><dd>{detail.phone}</dd></div>
          <div><dt>{t('dealerAdmin.email')}</dt><dd>{detail.email??t('dealerAdmin.notProvided')}</dd></div>
          <div><dt>{t('dealerAdmin.created')}</dt><dd>{date(detail.created_at)}</dd></div>
        </dl>}
        <Unavailable>{t('dealerAdmin.readMissing')}</Unavailable>
        <section aria-label={t('dealerAdmin.grantsRegion')} className="od-private">
          <h4><MapPinned size={17}/> {t('dealerAdmin.grantsTitle')}</h4>
          {grantsError&&<ErrorNotice message={grantsError}/>}
          {grantsBusy&&<p role="status">{t('dealerAdmin.grantsLoading')}</p>}
          {!grantsBusy&&grants.length===0&&!grantsError&&<Empty>{t('dealerAdmin.grantsEmpty')}</Empty>}
          {grants.map(grant=><article key={grant.id} className="od-contract">
            <strong>{grant.display_name}</strong> <small>({grant.code})</small>
            <p>{date(grant.effective_from)} — {date(grant.effective_to)}
              {' · '}{t(grant.exclusive?'dealerAdmin.exclusive':'dealerAdmin.shared')} · <Status value={grant.status}/></p>
          </article>)}
          {grantsHasNext&&<button className="od-secondary" type="button"
            disabled={grantsBusy} onClick={()=>void moreGrants()}>{t('dealerAdmin.grantsMore')}</button>}
          {!contracts?.some(c=>c.status==='SIGNED')&&
            <Unavailable>{t('dealerAdmin.signedRequired')}</Unavailable>}
          <button type="button" className="od-primary"
            disabled={!enableWrites||unresolved||pendingBusy||detail?.status!=='ACTIVE'||
              !contracts?.some(c=>c.status==='SIGNED')||catalog.length===0}
            onClick={showGrant}>{t('dealerAdmin.grantsNew')}</button>
          <Unavailable>{t('dealerAdmin.grantsDisclaimer')}</Unavailable>
        </section>
        <section className="od-private" aria-label={t('dealerAdmin.privateContracts')}>
          <h4><FileText size={17}/> {t('dealerAdmin.privateContracts')}</h4>
          {!allowPrivateContracts&&<Unavailable>{t('dealerAdmin.privateDenied')}</Unavailable>}
          {allowPrivateContracts&&contractError&&<ErrorNotice message={contractError}/>}
          {allowPrivateContracts&&contracts===null&&!contractError&&<p role="status">{t('dealerAdmin.contractLoading')}</p>}
          {allowPrivateContracts&&contracts?.length===0&&<Empty>{t('dealerAdmin.contractEmpty')}</Empty>}
          {allowPrivateContracts&&contracts?.map(c=><div key={c.id} className="od-contract">
            <div><strong>{t('dealerAdmin.contractVersion')} {bn(c.version)}</strong><Status value={c.status}/></div>
            <p>{t('dealerAdmin.contractTerm')}: {date(c.term_start)} — {date(c.term_end)}</p>
            <p>{t('dealerAdmin.contractFee')}: <strong>{formatPrivateFee(c.fee_quote_minor)}</strong></p>
            <small>Contract ID: <code>{c.id}</code></small>
            <small>Terms SHA-256: <code>{c.terms_hash}</code></small>
          </div>)}
          {allowPrivateContracts&&contractHasNext&&<button type="button"
            className="od-secondary" disabled={contractPageBusy}
            onClick={()=>void moreContracts()}>{t('dealerAdmin.contractMore')}</button>}
          {allowPrivateContracts&&<button type="button" className="od-primary"
            disabled={!enableWrites||unresolved||pendingBusy||detail?.status==='SUSPENDED'}
            onClick={showContractDraft}>{t('dealerAdmin.contractNew')}</button>}
          <Unavailable>{t('dealerAdmin.contractDisclaimer')}</Unavailable>
        </section>
      </section>}
    </section>}

    {tab==='applications'&&<section aria-label={t('dealerAdmin.appReview')} className="od-section">
      <div className="od-section-heading"><h2>{t('dealerAdmin.appTitle')}</h2>
        <p>{t('dealerAdmin.appDescription')}</p></div>
      {applicationError&&<ErrorNotice message={applicationError} onRetry={reload}/>}
      {applicationBusy&&<p role="status">{t('dealerAdmin.appLoading')}</p>}
      {!applicationBusy&&applicationPage&&<div className="od-list">
        {applicationPage.applications.length===0&&<Empty>{t('dealerAdmin.noApplications')}</Empty>}
        {applicationPage.applications.map(app=><article key={app.id} className="od-application">
          <div><strong>{app.name}</strong><Status value={app.status}/></div>
          <dl><div><dt>{t('dealerAdmin.area')}</dt><dd>{app.preferred_area}</dd></div>
            <div><dt>{t('dealerAdmin.phone')}</dt><dd>{app.phone}</dd></div>
            <div><dt>{t('dealerAdmin.email')}</dt><dd>{app.email??t('dealerAdmin.notProvided')}</dd></div>
            <div><dt>{t('dealerAdmin.application')}</dt><dd>{date(app.created_at)}</dd></div>
            <div><dt>{t('dealerAdmin.privacyVersion')}</dt><dd>{app.privacy_version}</dd></div>
          </dl>
          {app.status==='PENDING'&&<div className="od-row-actions">
            <button type="button" className="od-primary" disabled={!enableWrites||unresolved}
              onClick={()=>showAction('application-approve',app.id,app.name)}>{t('dealerAdmin.acceptApplication')}</button>
            <button type="button" className="od-danger" disabled={!enableWrites||unresolved}
              onClick={()=>showAction('application-reject',app.id,app.name)}>{t('dealerAdmin.reject')}</button>
          </div>}
        </article>)}
      </div>}
      {applicationPage&&<nav aria-label={t('dealerAdmin.appPages')} className="od-pagination">
        <button type="button" className="od-secondary"
          disabled={applicationBusy||applicationPageNumber===0}
          onClick={()=>setApplicationPageNumber(p=>p-1)}><ChevronLeft size={16}/> {t('dealerAdmin.previous')}</button>
        <span>{t('dealerAdmin.page')} {bn(applicationPageNumber+1)} · {t('dealerAdmin.appNoCount')}</span>
        <button type="button" className="od-secondary" disabled={applicationBusy||!applicationPage.hasNext||
          !applicationPage.nextCursor} onClick={nextApplicationPage}>{t('dealerAdmin.next')} <ChevronRight size={16}/></button>
      </nav>}
      <Unavailable>{t('dealerAdmin.auditUnavailable')}</Unavailable>
    </section>}

    {tab==='operations'&&<section aria-label={t('dealerAdmin.opsRegion')} className="od-section">
      <div className="od-section-heading"><h2>{t('dealerAdmin.opsTitle')}</h2>
        <p>{t('dealerAdmin.opsDisclaimer')}</p></div>
      <div className="od-operation-grid">
        <article><MapPinned/><h3>{t('dealerAdmin.opsTerritory')}</h3>
          <Unavailable>{t('dealerAdmin.opsTerritoryText')}</Unavailable>
          <button type="button" className="od-secondary" onClick={()=>setTab('dealers')}>{t('dealerAdmin.opsPickDealer')}</button>
        </article>
        <article><Users/><h3>{t('dealerAdmin.opsLeads')}</h3>
          <Unavailable>{t('dealerAdmin.opsLeadsText')}</Unavailable>
          <button disabled type="button">{t('dealerAdmin.opsLeadBlocked')}</button>
        </article>
        <article><Store/><h3>{t('dealerAdmin.opsAttribution')}</h3>
          <Unavailable>{t('dealerAdmin.opsAttributionText')}</Unavailable>
          <button disabled type="button">{t('dealerAdmin.opsTransferBlocked')}</button>
        </article>
        <article><Wallet/><h3>{t('dealerAdmin.opsFinance')}</h3>
          <Unavailable>{t('dealerAdmin.opsFinanceText')}</Unavailable>
          <button disabled type="button">{t('dealerAdmin.opsPayoutBlocked')}</button>
        </article>
      </div>
      <React.Suspense fallback={<p role="status">কমিশন সেটিংস লোড হচ্ছে…</p>}>
        <ConfiguredCommissionSettingsPanel key={'commission-settings-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">ম্যানুয়াল payment evidence লোড হচ্ছে…</p>}>
        <ManualEvidenceAdminPanel key={sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Finance attestation permission যাচাই চলছে…</p>}>
        <ManualFinanceAttestationPanel key={'finance-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Allocation permission যাচাই চলছে…</p>}>
        <ManualAllocationCandidatePanel key={'allocation-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">কমিশন প্রিভিউ অনুমতি যাচাই হচ্ছে…</p>}>
        <CommissionEligibilityPreviewPanel key={'eligibility-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Clearing permission যাচাই হচ্ছে…</p>}>
        <ManualClearingCandidatePanel key={'clearing-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Owner-certified receipt অনুমতি যাচাই হচ্ছে…</p>}>
        <ManualSaasReceiptPanel key={'manual-receipt-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Refund/Net reconciliation অনুমতি যাচাই হচ্ছে…</p>}>
        <ManualSaasRefundPanel key={'manual-refund-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Paid subscription entitlement অনুমতি যাচাই হচ্ছে…</p>}>
        <SaasEntitlementPanel key={'saas-entitlement-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Refund case permission যাচাই হচ্ছে…</p>}>
        <SaasRefundReviewCasePanel key={'refund-case-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Settlement proof permission যাচাই হচ্ছে…</p>}>
        <SaasSettlementProofPanel key={'external-proof-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Evidence metadata permission যাচাই হচ্ছে…</p>}>
        <SaasSettlementEvidencePanel key={'evidence-metadata-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Independent review permission যাচাই হচ্ছে…</p>}>
        <SaasEvidenceIndependentReviewPanel key={'independent-review-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Provider risk permission যাচাই হচ্ছে…</p>}>
        <ProviderAuthRiskReadinessPanel key={'provider-auth-risk-'+sessionScope}
          enabled={enableWrites&&!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
      <React.Suspense fallback={<p role="status">Commission source blockers যাচাই হচ্ছে…</p>}>
        <CommissionReleaseAuditPanel key={'commission-audit-'+sessionScope}
          enabled={!denied&&!unresolved} sessionScope={sessionScope}/>
      </React.Suspense>
    </section>}

    {dialog&&<div className="od-overlay">
      <section ref={dialogElement} className="od-modal" role="dialog" aria-modal="true"
        aria-label={t('dealerAdmin.dialogRegion')} aria-describedby="od-dialog-guidance"
        tabIndex={-1} onKeyDown={containFocus}>
        <div className="od-detail-title"><h2>{t('dealerAdmin.dialogTitle')}</h2>
          <button type="button" className="od-icon" aria-label={t('dealerAdmin.dialogClose')} disabled={pendingBusy}
            onClick={dismissDialog}><X size={20}/></button></div>
        <p id="od-dialog-guidance">{t('dealerAdmin.dialogGuidance')}</p>
        <p><strong>{dialog.name}</strong> — {t(dialog.kind==='approve'?'dealerAdmin.actionApprove':
          dialog.kind==='suspend'?'dealerAdmin.actionSuspend':
          dialog.kind==='register'?'dealerAdmin.actionRegister':
          dialog.kind==='territory-grant'?'dealerAdmin.actionGrant':
          dialog.kind==='contract-draft'?'dealerAdmin.actionDraft':
          dialog.kind==='application-approve'?'dealerAdmin.actionApplicationApprove':'dealerAdmin.actionApplicationReject')}</p>
        <form onSubmit={e=>void submitAction(e)} className="od-action-form">
          {dialog.kind==='register'&&<>
            <label>{t('dealerAdmin.name')}
              <input ref={registerNameFocus} required value={displayName} minLength={2} maxLength={120}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setDisplayName(e.target.value)} autoComplete="off"/>
            </label>
            <label>{t('dealerAdmin.legalNameInput')}
              <input required value={legalName} minLength={2} maxLength={160}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setLegalName(e.target.value)} autoComplete="off"/>
            </label>
            <label>{t('dealerAdmin.contactNumber')}
              <input required value={phone} maxLength={14} inputMode="tel"
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setPhone(e.target.value)} placeholder="01XXXXXXXXX"/>
            </label>
            <label>{t('dealerAdmin.emailOptional')}
              <input type="email" value={email} maxLength={254}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setEmail(e.target.value)} autoComplete="off"/>
            </label>
          </>}
          {dialog.kind==='contract-draft'&&<>
            <label>{t('dealerAdmin.version')}
              <input type="number" inputMode="numeric" required min={1} max={999999}
                value={draftVersion} disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setDraftVersion(e.target.value)}/>
            </label>
            <label>{t('dealerAdmin.startLocal')}
              <input type="datetime-local" required value={draftFrom}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setDraftFrom(e.target.value)}/>
            </label>
            <label>{t('dealerAdmin.endLocal')}
              <input type="datetime-local" required value={draftTo}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setDraftTo(e.target.value)}/>
            </label>
            <label>{t('dealerAdmin.feeQuote')}
              <input type="text" inputMode="decimal" maxLength={18} required
                placeholder="1000.00" value={draftQuoteTaka}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setDraftQuoteTaka(e.target.value)}/>
            </label>
            <label>কমিশন (%) — প্রকাশিত নীতি ও চুক্তির সঙ্গে মিলতে হবে
              <input type="number" min={0} max={100} step="0.01" required
                value={draftCommissionPct}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setDraftCommissionPct(e.target.value)}/>
            </label>
            <label>{t('dealerAdmin.pdf')}
              <input type="file" accept=".pdf,application/pdf"
                disabled={pendingBusy||draftHashBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>void onDraftPdf(e)}/>
            </label>
            {draftHashBusy&&<p role="status">{t('dealerAdmin.pdfChecking')}</p>}
            {draftHashError&&<ErrorNotice message={draftHashError}/>}
            {draftTermsHash&&<p>{t('dealerAdmin.contractHash')}: <code className="od-hash">{draftTermsHash}</code></p>}
            <Unavailable>{t('dealerAdmin.draftWarning')}</Unavailable>
          </>}
          {dialog.kind==='territory-grant'&&<>
            <label>{t('dealerAdmin.selectTerritory')}
              <select value={territoryId} required
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setTerritoryId(e.target.value)}>
                <option value="">{t('dealerAdmin.chooseTerritory')}</option>
                {catalog.map(item=><option key={item.id} value={item.id}>{item.display_name} ({item.code})</option>)}
              </select>
            </label>
            {catalogError&&<ErrorNotice message={catalogError}/>}
            {catalogHasNext&&<button type="button" className="od-secondary"
              disabled={pendingBusy||catalogBusy} onClick={()=>void moreCatalog()}>{t('dealerAdmin.moreTerritories')}</button>}
            <label>{t('dealerAdmin.startLocalShort')}
              <input required type="datetime-local" value={grantFrom}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setGrantFrom(e.target.value)}/>
            </label>
            <label>{t('dealerAdmin.endLocalShort')}
              <input required type="datetime-local" value={grantTo}
                disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
                onChange={e=>setGrantTo(e.target.value)}/>
            </label>
            <label className="od-confirm"><input type="checkbox" checked={grantExclusive}
              disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
              onChange={e=>setGrantExclusive(e.target.checked)}/> {t('dealerAdmin.exclusiveGrant')}</label>
            <Unavailable>{t('dealerAdmin.grantWarning')}</Unavailable>
          </>}
          {dialog.kind==='approve'&&<label>{t('dealerAdmin.verifiedUuid')}
            <input required value={userId} onChange={e=>setUserId(e.target.value)}
              disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
              placeholder="Verified User UUID" autoComplete="off"/>
          </label>}
          <label>{t('dealerAdmin.reasonRequired')}
            <textarea ref={reasonFocus} required minLength={8} maxLength={500} rows={3} value={reason}
              disabled={pendingBusy||!!recoveryRef.current?.guard.hasPending}
              onChange={e=>setReason(e.target.value)} placeholder={t('dealerAdmin.reasonPlaceholder')}/>
          </label>
          <label className="od-confirm"><input type="checkbox" checked={confirmed}
            disabled={pendingBusy}
            onChange={e=>setConfirmed(e.target.checked)}/>
            {t('dealerAdmin.confirmRecords')}</label>
          {actionError&&<ErrorNotice message={actionError}/>}
          {recoveryRef.current?.guard.hasPending&&<p className="od-warning" role="status">
            {t('dealerAdmin.retryWarning')}
          </p>}
          <div className="od-row-actions">
            <button type="button" className="od-secondary" disabled={pendingBusy}
              onClick={dismissDialog}>{t(recoveryRef.current?.guard.hasPending?'dealerAdmin.returnReadOnly':'dealerAdmin.cancel')}</button>
            <button type="submit" className="od-primary" disabled={pendingBusy||!enableWrites||
              !confirmed||reason.trim().length<8||reason.trim().length>500||
              (dialog.kind==='approve'&&!uuid.test(userId.trim()))||
              (dialog.kind==='register'&&(
                displayName.trim().length<2||legalName.trim().length<2||
                !/^(?:01[3-9]\d{8}|\+8801[3-9]\d{8})$/.test(phone.trim())
              ))||
              (dialog.kind==='contract-draft'&&(
                !allowPrivateContracts||draftHashBusy||
                !/^[1-9]\d{0,5}$/.test(draftVersion)||
                takaToMinor(draftQuoteTaka)===null||takaToMinor(draftCommissionPct)===null||
                BigInt(takaToMinor(draftCommissionPct)??'10001')>10000n||!/^[a-f0-9]{64}$/.test(draftTermsHash)||
                !draftFrom||!draftTo||Date.parse(draftFrom)>=Date.parse(draftTo)
              ))||
              (dialog.kind==='territory-grant'&&(
                !uuid.test(territoryId)||!grantFrom||!grantTo||
                !(Date.parse(grantFrom)>Date.now()-60000&&Date.parse(grantFrom)<Date.parse(grantTo))
              ))}>
              {t(pendingBusy?'dealerAdmin.busy':recoveryRef.current?.guard.hasPending?'dealerAdmin.retrySame':'dealerAdmin.submit')}
            </button>
          </div>
        </form>
      </section>
    </div>}
  </section>;
}
