/**
 * Pharmacy dispensing gate for the shared Fastify checkout.
 * Trusted fields MUST come from server-side verified policy, membership and
 * prescription evidence, never client form booleans or merchant OTC toggles.
 *
 * This pure policy is not a prescription verification workflow. Until A00 has
 * approved and connected authoritative evidence, all dispensing must fail.
 */
export type MedicineLegalClass='OTC'|'PRESCRIPTION'|'RESTRICTED'|'UNKNOWN';
export type TrustedDispensingEvidence=Readonly<{
 globalPharmacyApproved:boolean;
 shopPharmacyEnabled:boolean;
 linkedToShopCatalog:boolean;
 dgdaRegistryEvidenceVerified:boolean;
 legalClass:MedicineLegalClass;
 legalClassEvidenceVerified:boolean;
 operatorAuthorized:boolean;
 prescriptionWorkflowApproved:boolean;
 prescriptionVerifiedForSale:boolean;
 restrictedRuleApproved:boolean;
}>;
export class PharmacyDispensingDenied extends Error{
 readonly code:string;
 constructor(code:string){super(code);this.name='PharmacyDispensingDenied';this.code=code;}
}
const deny=(code:string):never=>{throw new PharmacyDispensingDenied(code)};
export function assertPharmacyDispensable(e:TrustedDispensingEvidence):void{
 if(!e.globalPharmacyApproved||!e.shopPharmacyEnabled)
  deny('PHARMACY_NOT_APPROVED');
 if(!e.linkedToShopCatalog)deny('MEDICINE_NOT_LINKED');
 // A medicine in the HMS catalog (or on MedEx) is NOT registered/verified OTC.
 if(!e.dgdaRegistryEvidenceVerified)deny('DGDA_IDENTITY_NOT_VERIFIED');
 if(!e.legalClassEvidenceVerified||!['OTC','PRESCRIPTION','RESTRICTED'].includes(e.legalClass))
  deny('MEDICINE_CLASS_NOT_APPROVED');
 if(!e.operatorAuthorized)deny('DISPENSER_NOT_AUTHORIZED');
 if(e.legalClass==='OTC')return;
 if(!e.prescriptionWorkflowApproved||!e.prescriptionVerifiedForSale)
  deny('PRESCRIPTION_VERIFICATION_REQUIRED');
 if(e.legalClass==='RESTRICTED'&&!e.restrictedRuleApproved)
  deny('RESTRICTED_MEDICINE_NOT_APPROVED');
}
