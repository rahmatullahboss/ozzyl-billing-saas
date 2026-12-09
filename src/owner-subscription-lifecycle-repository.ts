import type pg from 'pg';
import {ownerSubscriptionLifecycle,subscriptionPackageEvidence,type OwnerSubscriptionLifecycle}
 from './owner-subscription-lifecycle-schema.js';
type Auth={shopId:string;actorId:string;tokenHash:string};
const legacyPackageEvidence={state:'LEGACY_UNCHANGED' as const,activationId:null,
 planVersion:null,planId:null,featureKeys:null,ownerReviewedSource:false,
 providerAuthenticated:false as const,featureAccessApplied:false as const};
function readPackageEvidence(row:Record<string,unknown>){
 const version=row.plan_version===null?null:Number(row.plan_version);
 if(version!==null&&(!Number.isSafeInteger(version)||version<1))throw Error('PACKAGE_EVIDENCE_BAD_VERSION');
 const policy=subscriptionPackageEvidence.parse({
  state:row.evidence_state,activationId:row.activation_id,
  planVersion:version,planId:row.plan_id,featureKeys:row.feature_keys,
  ownerReviewedSource:row.owner_reviewed_source,
  providerAuthenticated:row.provider_authenticated,
  featureAccessApplied:row.feature_access_applied
 });
 if((policy.state!=='LINKED_ACTIVATION_REVIEW_ONLY'&&policy.featureKeys!==null)||
    (policy.state==='LINKED_ACTIVATION_REVIEW_ONLY'&&!policy.ownerReviewedSource))
  throw Error('PACKAGE_EVIDENCE_CONTRADICTORY');
 return policy;
}
function safeDate(value:unknown):string{
 const date=value instanceof Date?value:new Date(String(value));
 if(!Number.isFinite(date.getTime()))throw Error('SUBSCRIPTION_LIFECYCLE_SOURCE_INVALID_DATE');
 return date.toISOString();
}
export function parseOwnerLifecycle(
 shopId:string,row:Record<string,unknown>
):OwnerSubscriptionLifecycle{
 const mode=row.subscription_mode,kind=row.subscription_kind;
 if(mode!=='FIXED'&&mode!=='ONGOING')throw Error('SUBSCRIPTION_LIFECYCLE_MODE_INVALID');
 if(kind!=='TRIAL'&&kind!=='MANAGED')throw Error('SUBSCRIPTION_LIFECYCLE_KIND_INVALID');
 if(typeof row.subscription_disabled!=='boolean')throw Error('SUBSCRIPTION_LIFECYCLE_DISABLED_INVALID');
 const activeUntil=safeDate(row.active_until),asOf=safeDate(row.as_of);
 const remainingMs=Math.max(0,new Date(activeUntil).getTime()-new Date(asOf).getTime());
 const remainingDays=Math.ceil(remainingMs/86400000);
 const disabled=row.subscription_disabled;
 const active=mode==='ONGOING'||remainingMs>0;
 const status=disabled?'DISABLED':mode==='ONGOING'?'ONGOING':
  kind==='TRIAL'?(active?'TRIAL_ACTIVE':'TRIAL_EXPIRED'):
  active?'MANAGED_ACTIVE':'MANAGED_EXPIRED';
 const activation=row.last_activation_id===null?null:{
  id:String(row.last_activation_id),
  approvedAt:safeDate(row.last_activation_at),
  approvedUntil:safeDate(row.last_activation_until)
 };
 return ownerSubscriptionLifecycle.parse({
  shopId,subscriptionMode:mode,subscriptionKind:kind,
  trialDaysGranted:Number(row.trial_days_granted),
  activeUntil,asOf,disabled,status,remainingDays,
  latestApprovedActivation:activation,packageEvidence:legacyPackageEvidence,
  autoRenewalEnabled:false,providerPaymentVerified:false,
  pendingRequestDoesNotChangeSubscription:true,accessOrExpiryChanged:false
 });
}
export async function readOwnerSubscriptionLifecycle(
 tx:pg.PoolClient,auth:Auth
):Promise<OwnerSubscriptionLifecycle>{
 const res=await tx.query(
  'SELECT subscription_mode,subscription_kind,trial_days_granted,'+
  'active_until,subscription_disabled,as_of,last_activation_id,'+
  'last_activation_at,last_activation_until FROM '+
  'public.platform_owner_subscription_lifecycle($1::uuid,$2::text,$3::uuid)',
  [auth.actorId,auth.tokenHash,auth.shopId]);
 if(res.rows.length!==1)throw Error('SUBSCRIPTION_LIFECYCLE_SOURCE_COUNT_INVALID');
 const result=parseOwnerLifecycle(auth.shopId,res.rows[0]);
 const evidence=await tx.query('SELECT evidence_state,activation_id,plan_version,plan_id,'+
  'feature_keys,owner_reviewed_source,provider_authenticated,feature_access_applied '+
  'FROM public.platform_owner_subscription_package_evidence($1::uuid,$2::text,$3::uuid)',
  [auth.actorId,auth.tokenHash,auth.shopId]);
 if(evidence.rows.length!==1)throw Error('PACKAGE_EVIDENCE_SOURCE_COUNT_INVALID');
 return ownerSubscriptionLifecycle.parse({...result,
  packageEvidence:readPackageEvidence(evidence.rows[0])});
}
