export const DGDA_SYSTEM:string;
export const DGDA_ENDPOINT:string;
export type DgdaReview={status:'TRADE_NAME_MATCH_REVIEW_REQUIRED'|'TRADE_NAME_MISMATCH';source:'DGHS_OCL_DGDA';system:string;code:string;darCandidate:string;version:string;display:string;tradeNameMatch:boolean;productIdentityVerified:false;currentRegistrationVerified:false;missingEvidence:string[];registrationWriteAllowed:false;pricePublicationAllowed:false;dispensingAllowed:false};
export function dgdaLookupUrl(code:string):URL;
export function assessDgdaReference(code:string,brand:string,body:unknown):DgdaReview;
export function lookupDgdaReference(code:string,brand:string,options?:{fetchImpl?:typeof fetch}):Promise<DgdaReview>;
