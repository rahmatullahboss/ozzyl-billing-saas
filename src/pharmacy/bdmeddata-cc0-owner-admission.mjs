/** Explicit owner adoption of only the reviewed publicly licensed v5 snapshot.
 * Not an independent review, not a regulatory approval, not reusable for other sources.
 */
import {createHash} from 'node:crypto';
import {SNAPSHOT} from './bdmeddata-admission.mjs';
export const CC0_EVIDENCE_SHA='96102fa0845cca25c404e822f1eed4b86cd6e357cf9e5d56194440ec4d3371a6';
export const CC0_OWNER_DECISION='OPS04_OWNER_CC0_V5_REFERENCE_20261213';
export function verifyCc0OwnerAdmission(metadataBytes,{ownerApproved,decision}={}){
 if(ownerApproved!=='yes'||decision!==CC0_OWNER_DECISION)throw Error('BDMEDDATA_CC0_OWNER_DECISION_REQUIRED');
 if(!Buffer.isBuffer(metadataBytes)||metadataBytes.length>1024*1024||createHash('sha256').update(metadataBytes).digest('hex')!==CC0_EVIDENCE_SHA)throw Error('BDMEDDATA_CC0_EVIDENCE_MISMATCH');
 const m=JSON.parse(metadataBytes.toString('utf8'));
 if(m.id!==SNAPSHOT.datasetId||m.currentVersionNumber!==SNAPSHOT.version||m.licenseName!==SNAPSHOT.license)throw Error('BDMEDDATA_CC0_METADATA_MISMATCH');
 return {basis:'PUBLISHED_CC0_OWNER_ADOPTION',decision:CC0_OWNER_DECISION,evidenceSha256:CC0_EVIDENCE_SHA,
 dataset:SNAPSHOT.dataset,datasetId:SNAPSHOT.datasetId,version:SNAPSHOT.version,candidateSha256:SNAPSHOT.candidateSha256,
 usageScope:'OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE',independentReview:false,upstreamRightsIndependentlyConfirmed:false,
 currentRegistrationVerified:false,pricePublicationAllowed:false,dispensingEnabled:false};
}
