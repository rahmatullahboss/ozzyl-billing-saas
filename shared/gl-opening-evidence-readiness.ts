import {openingSources,type OpeningDraftLine,type OpeningSource} from './gl-opening-draft.js';
import {projectOpeningEvidenceAudit,type OpeningEvidenceAuditRow} from './gl-opening-evidence-audit.js';
import type {compareOpeningSources} from './gl-opening-source-comparison.js';

export type ReadinessDraft={openingDate:string;fiscalPolicyRevision:string;revision:string;lines:OpeningDraftLine[]};
type Source=ReturnType<typeof compareOpeningSources>;
type Audit={mode:'OPENING_EVIDENCE_INTEGRITY_ONLY';scope:'CURRENT_SAVED_REVISION';
 draftRevision:string;rows:OpeningEvidenceAuditRow[];totalLines:number;referenceLines:number;
 verifiedByteLines:number;fullyStoredLines:number;attentionLines:number;
 sourceAmountsIndependentlyVerified:false;thirdPartyAuthenticityVerified:false;
 evidenceVerified:false;openingSourceEligible:false;canImportOpeningBalances:false;canPostJournal:false};
export type OwnerEvent={draftRevision:string;openingDate:string;fiscalRevision:string;
 lineIndex:number;line:OpeningDraftLine;documentId:string;amountMinor:string;
 sourceCutoffDate:string;decision:'OWNER_CONFIRMED'|'OWNER_WITHDRAWN'};
type OwnerResponse={mode:'OPENING_OWNER_SOURCE_ASSERTION_ONLY';draftRevision:string;
 ownerAttestationOnly:true;independentBankOrSupplierVerified:false;
 sourceAmountsIndependentlyVerified:false;evidenceVerified:false;
 sourceEligibleForPosting:false;canImportOpeningBalances:false;canPostJournal:false;latest:OwnerEvent[]};
function same(a:OpeningDraftLine,b:OpeningDraftLine):boolean{
 return !!a&&!!b&&a.source===b.source&&a.accountId===b.accountId&&
  a.accountRevision===b.accountRevision&&a.amountMinor===b.amountMinor&&
  a.evidenceRef===b.evidenceRef&&a.side===b.side;
}
const recorded=new Set<OpeningSource>(['RECEIVABLE_POS','INVENTORY','SUPPLIER_PAYABLE']);
function previousDay(day:string){
 const ms=Date.parse(day+'T00:00:00Z');
 if(!Number.isFinite(ms))throw Error('G17_READINESS_DATE_INVALID');
 return new Date(ms-86400000).toISOString().slice(0,10);
}
export function projectOpeningEvidenceReadiness(input:{
 draft:ReadinessDraft;source:Source;audit:Audit;owner:OwnerResponse;
}){
 const {draft,source,audit,owner}=input;
 if(!draft?.lines||!Array.isArray(draft.lines)||draft.lines.length<1||draft.lines.length>1000)
   throw Error('G17_READINESS_DRAFT_INVALID');
 if(source?.mode!=='OPENING_SOURCE_COMPARISON_ONLY'||source.scope!=='SHOP_ONLY'||
  source.draftRevision!==draft.revision||source.openingDate!==draft.openingDate||
  source.fiscalStale!==false||source.evidenceVerified!==false||
  source.canImportOpeningBalances!==false||source.canPostJournal!==false||
  !Array.isArray(source.rows)||source.rows.length!==openingSources.length||
  !openingSources.every(s=>source.rows.filter(r=>r.source===s).length===1))
   throw Error('G17_READINESS_SOURCE_UNTRUSTED');
 // Readiness is informational, yet a forged "matched" source-group receipt
 // must never overstate the recorded evidence. Check exact integer poisha and
 // preserve the distinction between independently recorded and external sources.
 for(const row of source.rows){
   if(!['MATCHED_RECORDED_TOTAL','AMOUNT_MISMATCH','SOURCE_UNKNOWN',
         'DRAFT_MISSING_OR_INVALID','EXTERNAL_EVIDENCE_REQUIRED'].includes(row.status))
     throw Error('G17_READINESS_SOURCE_STATUS_INVALID');
   if(!recorded.has(row.source)){
     if(row.status!=='EXTERNAL_EVIDENCE_REQUIRED'||row.recordedMinor!==null||
        row.differenceMinor!==null)throw Error('G17_READINESS_EXTERNAL_SOURCE_OVERCLAIM');
     continue;
   }
   if(row.status==='EXTERNAL_EVIDENCE_REQUIRED')
     throw Error('G17_READINESS_RECORDED_SOURCE_WRONG_TYPE');
   if(row.status==='MATCHED_RECORDED_TOTAL'||row.status==='AMOUNT_MISMATCH'){
     const minor=/^-?(0|[1-9][0-9]{0,19})$/;
     if(!row.proposedMinor||!row.recordedMinor||!row.differenceMinor||
        !minor.test(row.proposedMinor)||!minor.test(row.recordedMinor)||
        !minor.test(row.differenceMinor))
       throw Error('G17_READINESS_RECORDED_SOURCE_INCOMPLETE');
     const proposed=BigInt(row.proposedMinor),saved=BigInt(row.recordedMinor);
     const exact=proposed-saved;
     if(row.differenceMinor!==exact.toString()||
       (row.status==='MATCHED_RECORDED_TOTAL')!==(exact===0n))
       throw Error('G17_READINESS_RECORDED_SOURCE_FALSE_MATCH');
   }
 }
 if(audit?.mode!=='OPENING_EVIDENCE_INTEGRITY_ONLY'||
  audit.scope!=='CURRENT_SAVED_REVISION'||audit.draftRevision!==draft.revision||
  audit.sourceAmountsIndependentlyVerified!==false||
  audit.thirdPartyAuthenticityVerified!==false||audit.evidenceVerified!==false||
  audit.openingSourceEligible!==false||audit.canImportOpeningBalances!==false||
  audit.canPostJournal!==false||!Array.isArray(audit.rows)||
  audit.rows.length!==draft.lines.length||
  audit.rows.some((r,i)=>r.lineIndex!==i||!same(r.line,draft.lines[i])))
   throw Error('G17_READINESS_AUDIT_UNTRUSTED');
 const recomputed=projectOpeningEvidenceAudit(audit.rows);
 if(audit.totalLines!==recomputed.totalLines||
    audit.referenceLines!==recomputed.referenceLines||
    audit.verifiedByteLines!==recomputed.verifiedByteLines||
    audit.fullyStoredLines!==recomputed.fullyStoredLines||
    audit.attentionLines!==recomputed.attentionLines||
    audit.rows.some((r,i)=>r.status!==recomputed.rows[i].status))
   throw Error('G17_READINESS_AUDIT_RECEIPT_MISMATCH');
 if(owner?.mode!=='OPENING_OWNER_SOURCE_ASSERTION_ONLY'||
  owner.draftRevision!==draft.revision||owner.ownerAttestationOnly!==true||
  owner.independentBankOrSupplierVerified!==false||
  owner.sourceAmountsIndependentlyVerified!==false||owner.evidenceVerified!==false||
  owner.sourceEligibleForPosting!==false||owner.canImportOpeningBalances!==false||
  owner.canPostJournal!==false||!Array.isArray(owner.latest)||owner.latest.length>draft.lines.length)
   throw Error('G17_READINESS_OWNER_UNTRUSTED');
 const cutoff=previousDay(draft.openingDate);
 const ownerByLine=new Map<number,OwnerEvent>();
 for(const e of owner.latest){
   if(!Number.isInteger(e.lineIndex)||e.lineIndex<0||e.lineIndex>=draft.lines.length||
      ownerByLine.has(e.lineIndex)||!same(e.line,draft.lines[e.lineIndex])||
      e.draftRevision!==draft.revision||e.openingDate!==draft.openingDate||
      e.fiscalRevision!==draft.fiscalPolicyRevision||
      e.amountMinor!==draft.lines[e.lineIndex].amountMinor||
      e.sourceCutoffDate!==cutoff||!/^[-0-9a-f]{36}$/i.test(e.documentId)||
      !['OWNER_CONFIRMED','OWNER_WITHDRAWN'].includes(e.decision))
      throw Error('G17_READINESS_OWNER_LINE_MISMATCH');
   ownerByLine.set(e.lineIndex,e);
 }
 let ownerConfirmed=0,originalIntact=0,recordedLineMatched=0,requiresAttention=0;
 const lines=draft.lines.map((line,i)=>{
   const integrity=recomputed.rows[i].status;
   const reviewer=ownerByLine.get(i)?.decision??null;
   const comparison=source.rows.find(r=>r.source===line.source)!;
   if(recorded.has(line.source)&&comparison.status==='MATCHED_RECORDED_TOTAL')
     recordedLineMatched++;
   if(integrity==='LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED')originalIntact++;
   if(reviewer==='OWNER_CONFIRMED')ownerConfirmed++;
   const issue=integrity!=='LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED'||
     reviewer!=='OWNER_CONFIRMED'||
     (recorded.has(line.source)&&comparison.status!=='MATCHED_RECORDED_TOTAL');
   if(issue)requiresAttention++;
   return {lineIndex:i,source:line.source,evidenceRef:line.evidenceRef,
     integrity,ownerDecision:reviewer,comparisonStatus:comparison.status,
     proposedMinor:comparison.proposedMinor,recordedMinor:comparison.recordedMinor,
     issue};
 });
 return {mode:'OPENING_CONSOLIDATED_EVIDENCE_GAPS_ONLY' as const,
   draftRevision:draft.revision,totalLines:lines.length,
   ownerConfirmed,originalIntact,recordedLineMatched,requiresAttention,lines,
   independentSourceVerified:false as const,
   sourceEligibleForPosting:false as const,
   canImportOpeningBalances:false as const,canPostJournal:false as const};
}
