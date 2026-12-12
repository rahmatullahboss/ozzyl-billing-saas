/** A local catalog miss is necessary, but not sufficient, for an external request. */
export async function resolveMedicineFallback({localCount,requested,allowed,query,fetchCandidates}){
 if(localCount!==0)return {externalCandidates:[],fallbackStatus:'not_needed'};
 if(!allowed)return {externalCandidates:[],fallbackStatus:'disabled'};
 if(!requested)return {externalCandidates:[],fallbackStatus:'available'};
 try{
  return {externalCandidates:await fetchCandidates(query),fallbackStatus:'searched'};
 }catch{
  return {externalCandidates:[],fallbackStatus:'unavailable'};
 }
}
