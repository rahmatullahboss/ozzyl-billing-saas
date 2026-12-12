export type SyntheticRightsManifest = {
 schemaVersion:1;dataset:'HMS_MASTER_DRUGS';
 rightsBasis:'INDEPENDENTLY_COLLECTED_PRIMARY_DATA'|'DIRECT_WRITTEN_COMMERCIAL_GRANT';
 sourceOrigin:string;usageScope:'OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE';
 rightsDocumentReference:string;reviewerId:string;
 approvedOn:string;expiresOn:string;exportSha256:string;expectedSourceRows:number;signature:string
};
export function makeSyntheticHmsRightsReview(sha256:string,rows:number,changes?:Record<string,unknown>):
 {manifest:SyntheticRightsManifest;publicKeySpkiBase64:string;signRowProvenance:(rows:Record<string,unknown>[],overrides?:Record<string,unknown>)=>Record<string,unknown>};
