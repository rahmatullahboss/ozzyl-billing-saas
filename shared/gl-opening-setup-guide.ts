/**
 * GL-04K: presentation-only next action for the existing Opening Draft.
 * Reuses the existing account candidates, money parser and draft preflight.
 * Never fills a field, manufactures a zero, or grants journal authority.
 */
import {openingAccountCandidates,parseOpeningTaka,
  type OpeningAccount,type OpeningSource} from './gl-opening-draft.js';

export type GuideRow={
  source:OpeningSource;key:number;accountId:string;accountRevision:string;
  evidenceRef:string;taka:string;side:'DEBIT'|'CREDIT'
};
export type GuideStep=
  'LOADING'|'FISCAL_REQUIRED'|'DATE_REQUIRED'|'CHART_REQUIRED'|
  'START_LINE'|'CHOOSE_ACCOUNT'|'ENTER_AMOUNT'|'FIX_AMOUNT'|'ENTER_REFERENCE'|
  'FIX_DRAFT'|'SAVE_DRAFT'|'SAVED_REVIEW';
export type GuideField='account'|'amount'|'evidence';
export type OpeningSetupGuide={
  mode:'OPENING_START_GUIDE_ONLY';step:GuideStep;
  source:OpeningSource|null;field:GuideField|null;rowKey:number|null;
  startedLines:number;validLines:number;draftRevision:string|null;
  editingSavedRevision:boolean;canImportOpeningBalances:false;canPostJournal:false;
  independentSourceVerified:false;
};

const starterSources:OpeningSource[]=['CASH','BANK','RECEIVABLE_POS','INVENTORY',
  'SUPPLIER_PAYABLE','MOBILE','RECEIVABLE_LEGACY','TAX_LIABILITY','OTHER_LIABILITY','EQUITY'];

function started(r:GuideRow){return Boolean(r.accountId||r.taka.trim()||r.evidenceRef.trim());}
function result(step:GuideStep,input:{
  source?:OpeningSource|null;field?:GuideField|null;rowKey?:number|null;
  startedLines:number;validLines:number;draftRevision:string|null;editingSavedRevision:boolean
}):OpeningSetupGuide{
  return {mode:'OPENING_START_GUIDE_ONLY',step,source:input.source??null,
    field:input.field??null,rowKey:input.rowKey??null,
    startedLines:input.startedLines,validLines:input.validLines,
    draftRevision:input.draftRevision,editingSavedRevision:input.editingSavedRevision,
    canImportOpeningBalances:false,canPostJournal:false,
    independentSourceVerified:false};
}
/** All conditions are display hints; the existing canonical draft controls save. */
export function openingSetupGuide(input:{
  loaded:boolean;hasFiscalPolicy:boolean;validDate:boolean;
  accounts:readonly OpeningAccount[];rows:readonly GuideRow[];
  canSaveDraft:boolean;matchesSaved:boolean;savedRevision:string|null;
}):OpeningSetupGuide{
 const {loaded,hasFiscalPolicy,validDate,accounts,rows,canSaveDraft,
   matchesSaved,savedRevision}=input;
 const entries=rows.filter(started);
 const activeCount=entries.filter(r=>{
   const account=openingAccountCandidates(accounts,r.source).find(a=>a.id===r.accountId);
   return !!account&&account.revision===r.accountRevision&&
     parseOpeningTaka(r.taka)!==null&&r.evidenceRef.trim().length>0;
 }).length;
 const base={startedLines:entries.length,validLines:activeCount,draftRevision:savedRevision,
   editingSavedRevision:!!savedRevision&&!matchesSaved};
 if(!loaded)return result('LOADING',base);
 if(!hasFiscalPolicy)return result('FISCAL_REQUIRED',base);
 if(!validDate)return result('DATE_REQUIRED',base);
 if(entries.length===0){
   const candidate=starterSources.find(source=>openingAccountCandidates(accounts,source).length>0);
   if(!candidate)return result('CHART_REQUIRED',base);
   const row=rows.find(r=>r.source===candidate);
   return result('START_LINE',{...base,source:candidate,field:'account',rowKey:row?.key??null});
 }
 for(const r of entries){
   const account=openingAccountCandidates(accounts,r.source).find(a=>a.id===r.accountId);
   if(!account||account.revision!==r.accountRevision)
     return result('CHOOSE_ACCOUNT',{...base,source:r.source,field:'account',rowKey:r.key});
   if(r.taka.trim()==='')
     return result('ENTER_AMOUNT',{...base,source:r.source,field:'amount',rowKey:r.key});
   if(parseOpeningTaka(r.taka)===null)
     return result('FIX_AMOUNT',{...base,source:r.source,field:'amount',rowKey:r.key});
   if(r.evidenceRef.trim()==='')
     return result('ENTER_REFERENCE',{...base,source:r.source,field:'evidence',rowKey:r.key});
 }
 if(!canSaveDraft&&!matchesSaved)return result('FIX_DRAFT',base);
 if(matchesSaved)return result('SAVED_REVIEW',base);
 return result('SAVE_DRAFT',base);
}
