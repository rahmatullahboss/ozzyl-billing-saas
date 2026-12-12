/** Test-only synthetic review key. Never load this into a real application config. */
import {generateKeyPairSync,sign} from 'node:crypto';
import {makeHmsRightsReviewPayload} from '../../src/pharmacy/hms-source-rights-review.mjs';

export function makeSyntheticHmsRightsReview(sha256,rows,changes={}){
 const approvedOn=new Date(Date.now()-86400000).toISOString().slice(0,10);
 const expiresOn=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
 const record={
  schemaVersion:1,dataset:'HMS_MASTER_DRUGS',
  rightsBasis:'INDEPENDENTLY_COLLECTED_PRIMARY_DATA',
  sourceOrigin:'SYNTHETIC QA ONLY, not a commercial grant',
  usageScope:'OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE',
  rightsDocumentReference:'SYNTHETIC_QA_NO_LICENCE_GRANTED',
  reviewerId:'SYNTHETIC_OFFLINE_TEST_REVIEWER',
  approvedOn,expiresOn,exportSha256:sha256,expectedSourceRows:rows,...changes
 };
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const signature=sign(null,makeHmsRightsReviewPayload(record),privateKey).toString('base64');
 const publicKeySpkiBase64=publicKey.export({format:'der',type:'spki'}).toString('base64');
 return {manifest:{...record,signature},publicKeySpkiBase64};
}
