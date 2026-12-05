import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectOpeningEvidenceAudit,type OpeningEvidenceAuditSource} from '../shared/gl-opening-evidence-audit.js';
const line={source:'BANK',accountId:'11111111-1111-4111-8111-111111111111',
 accountRevision:'1',evidenceRef:'BANK-1',amountMinor:'12300',side:'DEBIT'} as const;
function item(change:Partial<OpeningEvidenceAuditSource>={}):OpeningEvidenceAuditSource{
 return {lineIndex:0,line:{...line},fingerprintCount:'0',custodyCount:'0',
 bytesIntegrityCount:'0',bytesFailedCount:'0',latestReviewDecision:null,latestReviewAt:null,
 ...change};
}
test('GL04H fail-closed local evidence statuses never authorize posting',()=>{
 const blank=projectOpeningEvidenceAudit([item()]);
 assert.equal(blank.rows[0].status,'REFERENCE_MISSING');
 assert.equal(blank.attentionLines,1);
 assert.equal(blank.thirdPartyAuthenticityVerified,false);
 assert.equal(blank.openingSourceEligible,false);
 assert.equal(blank.canImportOpeningBalances,false);
 assert.equal(blank.canPostJournal,false);
 const absent=projectOpeningEvidenceAudit([item({fingerprintCount:'2'})]);
 assert.equal(absent.rows[0].status,'ORIGINAL_NOT_STORED');
 const partial=projectOpeningEvidenceAudit([item({fingerprintCount:'2',custodyCount:'1',bytesIntegrityCount:'1'})]);
 assert.equal(partial.rows[0].status,'ORIGINAL_PARTIAL');
 assert.equal(partial.verifiedByteLines,1);
 const intact=projectOpeningEvidenceAudit([item({fingerprintCount:'2',custodyCount:'2',bytesIntegrityCount:'2',
   latestReviewDecision:'REFERENCE_REVIEWED'})]);
 assert.equal(intact.rows[0].status,'LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED');
 assert.equal(intact.fullyStoredLines,1);
 assert.equal(intact.attentionLines,0);
 assert.equal(intact.evidenceVerified,false);
 const correction=projectOpeningEvidenceAudit([item({fingerprintCount:'1',custodyCount:'1',
   bytesIntegrityCount:'1',latestReviewDecision:'NEEDS_CORRECTION'})]);
 assert.equal(correction.rows[0].status,'CORRECTION_REQUESTED');
 const tampered=projectOpeningEvidenceAudit([item({fingerprintCount:'1',custodyCount:'1',
   bytesIntegrityCount:'0',bytesFailedCount:'1',latestReviewDecision:'REFERENCE_REVIEWED'})]);
 assert.equal(tampered.rows[0].status,'BYTE_INTEGRITY_FAILURE');
});
test('GL04H rejects unordered, impossible, overlimit or partial integrity receipts',()=>{
 for(const change of [
 {lineIndex:1},{fingerprintCount:'21'},{fingerprintCount:'-1'},
 {fingerprintCount:'0',custodyCount:'1'},
 {fingerprintCount:'1',custodyCount:'1',bytesIntegrityCount:'0',bytesFailedCount:'0'},
 {fingerprintCount:'1',custodyCount:'1',bytesIntegrityCount:'2'},
 {latestReviewDecision:'BANK_CONFIRMED' as any}
 ]){
   assert.throws(()=>projectOpeningEvidenceAudit([item(change)]));
 }
 assert.throws(()=>projectOpeningEvidenceAudit([]));
 assert.throws(()=>projectOpeningEvidenceAudit(Array.from({length:1001},()=>item())));
});
