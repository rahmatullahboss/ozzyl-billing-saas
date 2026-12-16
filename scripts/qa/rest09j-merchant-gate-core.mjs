/** REST-09J: pure, fail-closed Merchant UAT readiness assessment.
 * Aggregate presence never establishes a single eligible Shop or real UAT.
 * No imports, I/O, credentials, network or Production mutations.
 */
export const requiredCountFields=Object.freeze([
 'schemaMigrations','shops','enabledRestaurantShops','g16ActiveShops',
 'publishedRecipes','saleableLocations','glChartAccounts','restaurantTickets',
 'financeEvents','enabledPreparedShops','enabledRefundShops'
]);
export function assessRestaurantMerchantUat(snapshot){
 if(!snapshot||typeof snapshot!=='object')throw Error('MERCHANT_AUDIT_SNAPSHOT_MISSING');
 for(const field of requiredCountFields)
  if(!Number.isSafeInteger(snapshot[field])||snapshot[field]<0)
   throw Error('MERCHANT_AUDIT_COUNT_UNTRUSTED_'+field);
 for(const field of ['appHealthy','apiReady','backupPaired','g16RuntimeEnabled'])
  if(typeof snapshot[field]!=='boolean')
   throw Error('MERCHANT_AUDIT_FLAG_UNTRUSTED_'+field);
 const blockers=[];
 if(!snapshot.appHealthy)blockers.push('PRODUCTION_APP_NOT_HEALTHY');
 if(!snapshot.apiReady)blockers.push('PRODUCTION_API_NOT_READY');
 if(snapshot.schemaMigrations<336)blockers.push('REST09_SCHEMA_NOT_APPLIED');
 if(!snapshot.backupPaired)blockers.push('PAIRED_BACKUP_RESTORE_EVIDENCE_NOT_FRESH');
 // The global G16 release switch is independently guarded and historically
 // held for comprehensive inventory/finance parity. Never enable it here.
 if(!snapshot.g16RuntimeEnabled)blockers.push('G16_RUNTIME_RELEASE_DISABLED');
 if(snapshot.enabledRestaurantShops===0)blockers.push('NO_OWNER_ENABLED_RESTAURANT_SHOP');
 if(snapshot.g16ActiveShops===0)blockers.push('NO_G16_ACTIVE_SHOP');
 if(snapshot.publishedRecipes===0)blockers.push('NO_PUBLISHED_RESTAURANT_RECIPE');
 if(snapshot.saleableLocations===0)blockers.push('NO_ACTIVE_SALEABLE_LOCATION');
 if(snapshot.glChartAccounts===0)blockers.push('NO_CANONICAL_GL_CHART');
 if(snapshot.restaurantTickets===0)blockers.push('NO_GENUINE_RESTAURANT_TICKET_EVIDENCE');
 // Aggregate counts can't tell if every item belongs to the SAME Shop.
 // A real authenticated Owner + original transaction/GL/stock verification
 // must take place separately, even when all counts become positive.
 return {
  status:blockers.length?'REST09_MERCHANT_UAT_HOLD':'REST09_MERCHANT_UAT_EVIDENCE_REVIEW_REQUIRED',
  blockers,
  merchantUatComplete:false,
  automaticMerchantActivation:false,
  financialPostingTriggered:false,
  aggregatePresenceIsNotProof:true,
  nextAuthority:'Shop Owner + independent G16 and Finance release gate'
 };
}
