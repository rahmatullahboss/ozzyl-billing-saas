/** Coordinator software-only release authorization.
 * A human-owned, POST-deploy physical device UAT remains separately OPEN.
 * This never asserts the hardware was tested or certifies a production GO.
 */
export function cashRefundExecutorProvisionAuthorization(env){
 const correctAction=env?.OZZYL_CASH_REFUND_PROVISION==='APPLY_AFTER_ALL_PRODUCTION_GATES_GO';
 const fullGo=env?.OZZYL_A00_RELEASE_GATES_COMPLETE==='true';
 const softwareOnly=env?.OZZYL_A00_SOFTWARE_RELEASE_GATES_COMPLETE==='true'&&
   env?.OZZYL_OWNER_HARDWARE_UAT_RESPONSIBILITY==='OWNER_POSTDEPLOY';
 return {
  allowed:correctAction&&(fullGo||softwareOnly),
  pathway:!correctAction?'INVALID_ACTION':fullGo?'FULL_RELEASE_GATES':
   softwareOnly?'OWNER_HARDWARE_DEFERRED_SOFTWARE_GATES':'NOT_AUTHORIZED',
  hardwareCertified:false,
  productionGo:false
 };
}
