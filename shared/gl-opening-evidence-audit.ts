import type {OpeningDraftLine} from './gl-opening-draft.js';

// GL-04H: read-only internal custody and integrity status, NEVER a statement
// that a bank/counterparty confirmed amounts or that a journal may be posted.
export type OpeningEvidenceAuditStatus=
  'CORRECTION_REQUESTED'|'BYTE_INTEGRITY_FAILURE'|'REFERENCE_MISSING'|
  'ORIGINAL_NOT_STORED'|'ORIGINAL_PARTIAL'|'LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED';
export type OpeningEvidenceAuditSource={
  lineIndex:number;line:OpeningDraftLine;fingerprintCount:string;custodyCount:string;
  bytesIntegrityCount:string;bytesFailedCount:string;
  latestReviewDecision:'REFERENCE_REVIEWED'|'NEEDS_CORRECTION'|null;
  latestReviewAt:string|null;
};
export type OpeningEvidenceAuditRow=OpeningEvidenceAuditSource&{
  status:OpeningEvidenceAuditStatus;
};
function safeCount(v:string,upper:number):number{
  if(!/^(0|[1-9]\d*)$/.test(v)||Number(v)>upper||!Number.isSafeInteger(Number(v)))
    throw Error('G17_EVIDENCE_COUNT_UNSAFE');
  return Number(v);
}
export function projectOpeningEvidenceAudit(rows:OpeningEvidenceAuditSource[]){
  if(rows.length<1||rows.length>1000)throw Error('G17_EVIDENCE_LINES_INVALID');
  let referenceLines=0,fullyStoredLines=0,attentionLines=0,verifiedByteLines=0;
  const result:OpeningEvidenceAuditRow[]=rows.map((source,i)=>{
    if(source.lineIndex!==i||!source.line||!source.line.source||!source.line.evidenceRef)
      throw Error('G17_EVIDENCE_LINE_OR_ORDER_INVALID');
    const fingerprints=safeCount(source.fingerprintCount,20);
    const custody=safeCount(source.custodyCount,20);
    const intact=safeCount(source.bytesIntegrityCount,20);
    const failed=safeCount(source.bytesFailedCount,20);
    if(custody>fingerprints||intact>custody||failed>custody||
      intact+failed!==custody||
      (source.latestReviewDecision!==null&&!['REFERENCE_REVIEWED','NEEDS_CORRECTION'].includes(source.latestReviewDecision)))
      throw Error('G17_EVIDENCE_INTEGRITY_COUNT_CONFLICT');
    if(fingerprints>0)referenceLines++;
    if(custody>0&&intact===custody)verifiedByteLines++;
    if(fingerprints>0&&intact===fingerprints)fullyStoredLines++;
    const status:OpeningEvidenceAuditStatus=
      failed>0?'BYTE_INTEGRITY_FAILURE':
      source.latestReviewDecision==='NEEDS_CORRECTION'?'CORRECTION_REQUESTED':
      fingerprints===0?'REFERENCE_MISSING':
      custody===0?'ORIGINAL_NOT_STORED':
      intact<fingerprints?'ORIGINAL_PARTIAL':
      'LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED';
    if(status!=='LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED')attentionLines++;
    return {...source,status};
  });
  return {
    mode:'OPENING_EVIDENCE_INTEGRITY_ONLY' as const,
    scope:'CURRENT_SAVED_REVISION' as const,
    totalLines:result.length,referenceLines,verifiedByteLines,fullyStoredLines,attentionLines,
    rows:result,
    sourceAmountsIndependentlyVerified:false as const,
    thirdPartyAuthenticityVerified:false as const,
    evidenceVerified:false as const,
    openingSourceEligible:false as const,
    canImportOpeningBalances:false as const,
    canPostJournal:false as const
  };
}
