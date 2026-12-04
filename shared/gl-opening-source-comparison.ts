import {assessOpeningBalanceEvidence,type OpeningEvidenceInput} from './gl-opening-evidence.js';
import {checkOpeningDraft,openingSources,type OpeningAccount,type OpeningDraftLine,type OpeningSource} from './gl-opening-draft.js';

export type SourceComparisonStatus='MATCHED_RECORDED_TOTAL'|'AMOUNT_MISMATCH'|'DRAFT_MISSING_OR_INVALID'|'SOURCE_UNKNOWN'|'EXTERNAL_EVIDENCE_REQUIRED';
export type SourceComparison={source:OpeningSource;status:SourceComparisonStatus;proposedMinor:string|null;recordedMinor:string|null;differenceMinor:string|null};
export type HistoricalAssetEvidence={
  basis:'SHOP_GLOBAL_TRACKED_COHORT'|'RECORDED_RECEIPTS_LESS_PAYMENTS_AND_AP_OFFSETS';
  cutoffAt:string;complete:boolean;exactMinor:string|null;
  knownCount:string|null;unknownCount:string|null;
  totalCount?:string;scannedCount?:string;scanLimit?:number;
  scanState?:'COMPLETE_SCAN'|'TOO_LARGE'|'SCAN_BUDGET_EXCEEDED';
};
const validMinor=(v:string)=>/^(0|[1-9][0-9]{0,18})$/.test(v)&&BigInt(v)<=9223372036854775807n;
const expectedCutoff=(date:string)=>{
  const d=new Date(date+'T00:00:00+06:00');
  return Number.isFinite(d.getTime())?d.toISOString():null;
};
function verifiedTotal(e:HistoricalAssetEvidence|null|undefined,basis:HistoricalAssetEvidence['basis'],cutoff:string|null){
  if(!e||!cutoff||e.basis!==basis||e.cutoffAt!==cutoff||!e.complete||e.unknownCount!=='0'||
    e.knownCount===null||!/^\d+$/.test(e.knownCount)||e.exactMinor===null||!validMinor(e.exactMinor))return null;
  if(basis==='SHOP_GLOBAL_TRACKED_COHORT'&&e.scanState!==undefined&&
    (e.scanState!=='COMPLETE_SCAN'||e.totalCount!==e.scannedCount||e.knownCount!==e.totalCount))return null;
  return e.exactMinor;
}
/** Amount equality is not proof of individual sources or approval to post. */
export function compareOpeningSources(input:{openingDate:string;revision:string;fiscalStale:boolean;lines:OpeningDraftLine[];accounts:OpeningAccount[];source:OpeningEvidenceInput|null;inventory?:HistoricalAssetEvidence|null;payables?:HistoricalAssetEvidence|null}){
  const {openingDate,revision,fiscalStale,lines,accounts,source,inventory,payables}=input;
  const evidence=assessOpeningBalanceEvidence(source);
  const cutoff=expectedCutoff(openingDate);
  const totals={
    RECEIVABLE_POS:evidence.asOfDhakaDay===openingDate?evidence.recordedSystemReceivablesMinor:null,
    INVENTORY:verifiedTotal(inventory,'SHOP_GLOBAL_TRACKED_COHORT',cutoff),
    SUPPLIER_PAYABLE:verifiedTotal(payables,'RECORDED_RECEIPTS_LESS_PAYMENTS_AND_AP_OFFSETS',cutoff),
  };
  const preflight=checkOpeningDraft(accounts,lines);
  const rows:SourceComparison[]=openingSources.map(group=>{
    const entries=lines.filter(line=>line.source===group);
    let amount:bigint|null=entries.length?0n:null;
    for(const line of entries){
      if(amount===null||!validMinor(line.amountMinor)||!['DEBIT','CREDIT'].includes(line.side)){amount=null;break;}
      amount+=BigInt(line.amountMinor)*(group==='EQUITY'&&line.side==='DEBIT'?-1n:1n);
    }
    const proposed=amount===null?null:amount.toString();
    if(group!=='RECEIVABLE_POS'&&group!=='INVENTORY'&&group!=='SUPPLIER_PAYABLE')
      return {source:group,status:'EXTERNAL_EVIDENCE_REQUIRED',proposedMinor:proposed,recordedMinor:null,differenceMinor:null};
    const recorded=totals[group];
    const invalid=fiscalStale||preflight.blockers.some(b=>b==='DUPLICATE_CHART_ACCOUNT'||b==='TOO_MANY_DRAFT_LINES'||b==='TOTAL_OUT_OF_RANGE'||b.endsWith(':'+group));
    if(invalid||proposed===null)return {source:group,status:'DRAFT_MISSING_OR_INVALID',proposedMinor:proposed,recordedMinor:recorded,differenceMinor:null};
    if(recorded===null)return {source:group,status:'SOURCE_UNKNOWN',proposedMinor:proposed,recordedMinor:null,differenceMinor:null};
    const difference=(BigInt(proposed)-BigInt(recorded)).toString();
    return {source:group,status:difference==='0'?'MATCHED_RECORDED_TOTAL':'AMOUNT_MISMATCH',proposedMinor:proposed,recordedMinor:recorded,differenceMinor:difference};
  });
  return {mode:'OPENING_SOURCE_COMPARISON_ONLY' as const,openingDate,draftRevision:revision,scope:'SHOP_ONLY' as const,fiscalStale,
    cutoffAt:evidence.asOfDhakaDay===openingDate?evidence.cutoffAt:null,
    recordedInvoiceCount:evidence.asOfDhakaDay===openingDate?evidence.recordedInvoiceCount:null,
    inventoryEvidence:inventory??null,payablesEvidence:payables??null,
    rows,preflightComplete:preflight.complete,evidenceVerified:false as const,canImportOpeningBalances:false as const,canPostJournal:false as const};
}
