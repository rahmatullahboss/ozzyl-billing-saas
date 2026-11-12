import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertPharmacyDispensable,PharmacyDispensingDenied} from '../src/pharmacy/dispensing-policy.ts';

const full={
 globalPharmacyApproved:true,shopPharmacyEnabled:true,
 linkedToShopCatalog:true,dgdaRegistryEvidenceVerified:true,
 legalClass:'OTC',legalClassEvidenceVerified:true,
 operatorAuthorized:true,prescriptionWorkflowApproved:false,
 prescriptionVerifiedForSale:false,restrictedRuleApproved:false
};
function denied(e,code){
 assert.throws(()=>assertPharmacyDispensable(e),
  x=>x instanceof PharmacyDispensingDenied&&x.code===code);
}
test('global OFF keeps an OTC medicine blocked even with all other evidence',()=>{
 denied({...full,globalPharmacyApproved:false},'PHARMACY_NOT_APPROVED');
 denied({...full,shopPharmacyEnabled:false},'PHARMACY_NOT_APPROVED');
});
test('HMS/MedEx identity alone never implies DGDA verification',()=>{
 denied({...full,dgdaRegistryEvidenceVerified:false},'DGDA_IDENTITY_NOT_VERIFIED');
 denied({...full,linkedToShopCatalog:false},'MEDICINE_NOT_LINKED');
});
test('unverified or unknown legal class and unlicensed operator fail closed',()=>{
 denied({...full,legalClassEvidenceVerified:false},'MEDICINE_CLASS_NOT_APPROVED');
 denied({...full,legalClass:'UNKNOWN'},'MEDICINE_CLASS_NOT_APPROVED');
 denied({...full,legalClass:'UNRECOGNIZED'},'MEDICINE_CLASS_NOT_APPROVED');
 denied({...full,operatorAuthorized:false},'DISPENSER_NOT_AUTHORIZED');
});
test('prescription medicine requires approved verification workflow AND proof for sale',()=>{
 denied({...full,legalClass:'PRESCRIPTION',prescriptionVerifiedForSale:true},
  'PRESCRIPTION_VERIFICATION_REQUIRED');
 denied({...full,legalClass:'PRESCRIPTION',prescriptionWorkflowApproved:true},
  'PRESCRIPTION_VERIFICATION_REQUIRED');
 assert.doesNotThrow(()=>assertPharmacyDispensable({
  ...full,legalClass:'PRESCRIPTION',prescriptionWorkflowApproved:true,prescriptionVerifiedForSale:true
 }));
});
test('restricted medicine requires separately approved rule and verified prescription',()=>{
 denied({...full,legalClass:'RESTRICTED',prescriptionWorkflowApproved:true,
  prescriptionVerifiedForSale:true},'RESTRICTED_MEDICINE_NOT_APPROVED');
 assert.doesNotThrow(()=>assertPharmacyDispensable({
  ...full,legalClass:'RESTRICTED',prescriptionWorkflowApproved:true,
  prescriptionVerifiedForSale:true,restrictedRuleApproved:true
 }));
});
test('only authoritative OTC + operator approvals may pass standalone policy',()=>{
 assert.doesNotThrow(()=>assertPharmacyDispensable(full));
});
