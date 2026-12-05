import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openingSources,type OpeningDraftLine} from '../shared/gl-opening-draft.js';
import {projectOpeningEvidenceAudit} from '../shared/gl-opening-evidence-audit.js';
import {projectOpeningEvidenceReadiness} from '../shared/gl-opening-evidence-readiness.js';

const bank:OpeningDraftLine={source:'BANK',accountId:'11111111-1111-4111-8111-111111111111',
 accountRevision:'1',evidenceRef:'BANK-2020',amountMinor:'34500',side:'DEBIT'};
const ar:OpeningDraftLine={...bank,source:'RECEIVABLE_POS',
 evidenceRef:'POS-AR',amountMinor:'400',accountId:'22222222-2222-4222-8222-222222222222'};
const draft={openingDate:'2020-04-01',fiscalPolicyRevision:'2',revision:'7',lines:[bank,ar]};
const comparison={
 mode:'OPENING_SOURCE_COMPARISON_ONLY' as const,scope:'SHOP_ONLY' as const,
 openingDate:draft.openingDate,draftRevision:draft.revision,fiscalStale:false,
 cutoffAt:null,recordedInvoiceCount:null,inventoryEvidence:null,payablesEvidence:null,
 rows:openingSources.map(source=>({
  source,status:(source==='RECEIVABLE_POS'?'MATCHED_RECORDED_TOTAL':
    source==='INVENTORY'||source==='SUPPLIER_PAYABLE'?'SOURCE_UNKNOWN':'EXTERNAL_EVIDENCE_REQUIRED') as
    'MATCHED_RECORDED_TOTAL'|'SOURCE_UNKNOWN'|'EXTERNAL_EVIDENCE_REQUIRED',
  proposedMinor:source==='RECEIVABLE_POS'?'400':null,
  recordedMinor:source==='RECEIVABLE_POS'?'400':null,
  differenceMinor:source==='RECEIVABLE_POS'?'0':null
 })),
 preflightComplete:false,evidenceVerified:false as const,
 canImportOpeningBalances:false as const,canPostJournal:false as const
};
const audit={
 ...projectOpeningEvidenceAudit([
  {lineIndex:0,line:bank,fingerprintCount:'1',custodyCount:'1',bytesIntegrityCount:'1',
   bytesFailedCount:'0',latestReviewDecision:'REFERENCE_REVIEWED' as const,latestReviewAt:null},
  {lineIndex:1,line:ar,fingerprintCount:'0',custodyCount:'0',bytesIntegrityCount:'0',
   bytesFailedCount:'0',latestReviewDecision:null,latestReviewAt:null}
 ]),draftRevision:'7'
};
const owner={
 mode:'OPENING_OWNER_SOURCE_ASSERTION_ONLY' as const,ownerAttestationOnly:true as const,
 independentBankOrSupplierVerified:false as const,
 sourceAmountsIndependentlyVerified:false as const,evidenceVerified:false as const,
 sourceEligibleForPosting:false as const,canImportOpeningBalances:false as const,
 canPostJournal:false as const,draftRevision:'7',
 latest:[{draftRevision:'7',openingDate:'2020-04-01',fiscalRevision:'2',
  lineIndex:0,line:bank,documentId:'33333333-3333-4333-8333-333333333333',
  amountMinor:'34500',sourceCutoffDate:'2020-03-31',decision:'OWNER_CONFIRMED' as const}]
};
function run(changes:Record<string,unknown>={}){
 return projectOpeningEvidenceReadiness({draft,source:comparison,audit,owner,...changes});
}
test('GL04J reconciles three existing Owner-only sources, zero financial authority',()=>{
 const output=run();
 assert.equal(output.mode,'OPENING_CONSOLIDATED_EVIDENCE_GAPS_ONLY');
 assert.equal(output.totalLines,2);
 assert.equal(output.originalIntact,1);
 assert.equal(output.ownerConfirmed,1);
 assert.equal(output.recordedLineMatched,1);
 assert.equal(output.requiresAttention,1);
 assert.equal(output.lines[0].issue,false);
 assert.equal(output.lines[0].comparisonStatus,'EXTERNAL_EVIDENCE_REQUIRED');
 assert.equal(output.lines[1].issue,true);
 assert.equal(output.lines[1].comparisonStatus,'MATCHED_RECORDED_TOTAL');
 assert.equal(output.independentSourceVerified,false);
 assert.equal(output.sourceEligibleForPosting,false);
 assert.equal(output.canImportOpeningBalances,false);
 assert.equal(output.canPostJournal,false);
});
test('GL04J fails closed on stale, forged, incomplete and overclaim receipts',()=>{
 const failures=[
  {source:{...comparison,draftRevision:'6'}},
  {source:{...comparison,canPostJournal:true}},
  {source:{...comparison,rows:comparison.rows.slice(1)}},
  {source:{...comparison,rows:[...comparison.rows,comparison.rows[0]]}},
  {source:{...comparison,rows:comparison.rows.map(r=>r.source==='RECEIVABLE_POS'?
    {...r,recordedMinor:'300'}:r)}},
  {source:{...comparison,rows:comparison.rows.map(r=>r.source==='RECEIVABLE_POS'?
    {...r,differenceMinor:null}:r)}},
  {audit:{...audit,rows:[{...audit.rows[0],line:{...bank,amountMinor:'100'}},audit.rows[1]]}},
  {audit:{...audit,rows:[{...audit.rows[0],status:'REFERENCE_MISSING'},audit.rows[1]]}},
  {audit:{...audit,fullyStoredLines:2}},
  {owner:{...owner,sourceEligibleForPosting:true}},
  {owner:{...owner,draftRevision:'8'}},
  {owner:{...owner,latest:[{...owner.latest[0],line:{...bank,amountMinor:'1'}}]}},
  {owner:{...owner,latest:[{...owner.latest[0],sourceCutoffDate:'2020-04-01'}]}},
  {owner:{...owner,latest:[owner.latest[0],owner.latest[0]]}},
  {draft:{...draft,revision:'6'}}
 ];
 for(const change of failures)assert.throws(()=>run(change),JSON.stringify(Object.keys(change)));
});
test('GL04J withdrawal and local byte failure never produce verified eligibility',()=>{
 const withdrawn=run({owner:{...owner,latest:[{...owner.latest[0],decision:'OWNER_WITHDRAWN'}]}});
 assert.equal(withdrawn.ownerConfirmed,0);
 assert.equal(withdrawn.requiresAttention,2);
 const badAudit={
  ...projectOpeningEvidenceAudit([
   {lineIndex:0,line:bank,fingerprintCount:'1',custodyCount:'1',
    bytesIntegrityCount:'0',bytesFailedCount:'1',
    latestReviewDecision:'REFERENCE_REVIEWED' as const,latestReviewAt:null},
   {lineIndex:1,line:ar,fingerprintCount:'0',custodyCount:'0',
    bytesIntegrityCount:'0',bytesFailedCount:'0',latestReviewDecision:null,latestReviewAt:null}
  ]),draftRevision:'7'
 };
 const compromised=run({audit:badAudit});
 assert.equal(compromised.originalIntact,0);
 assert.equal(compromised.requiresAttention,2);
 assert.equal(compromised.canPostJournal,false);
});
