import type pg from 'pg';
import {subscriptionPlanSet,type SubscriptionPlanPublish} from './subscription-plan-settings-schema.js';
const status={paymentVerified:false as const,renewalApplied:false as const,entitlementsChanged:false as const};
const int=(v:unknown)=>{
 const s=String(v);
 if(!/^(0|[1-9]\d{0,15})$/.test(s)||!Number.isSafeInteger(Number(s)))throw Error('INVALID_PLAN_VERSION_READBACK');
 return Number(s);
};
function decode(v:unknown){
 if(v===null||v===undefined)return null;
 const row=v as Record<string,unknown>;
 const version=int(row.version),effectiveFromMs=int(row.effective_from_ms);
 if(version<1)throw Error('INVALID_PLAN_VERSION_READBACK');
 return {version,effectiveFromMs,plans:subscriptionPlanSet.parse(row.plans)};
}
type Identity={actorId:string;tokenHash:string};
export async function readSubscriptionPlanSettings(tx:pg.PoolClient,identity:Identity,nowMs:number){
 const r=await tx.query(
  'SELECT (SELECT row_to_json(a) FROM public.platform_read_subscription_plan_set($1,$2,$3) a) AS active,'+
  ' (SELECT row_to_json(h) FROM public.platform_read_subscription_plan_set($1,$2,$4) h) AS head',
  [identity.actorId,identity.tokenHash,nowMs,Number.MAX_SAFE_INTEGER]);
 const row=r.rows[0];
 if(!row)throw Error('INVALID_PLAN_READBACK');
 return {active:decode(row.active),head:decode(row.head),...status};
}
export async function publishSubscriptionPlanSettings(tx:pg.PoolClient,identity:Identity,input:SubscriptionPlanPublish){
 const r=await tx.query('SELECT public.platform_publish_subscription_plan_set($1,$2,$3,$4,$5,$6,$7::jsonb)::text AS version',
 [identity.actorId,identity.tokenHash,input.expectedVersion,input.effectiveFromMs,
  input.requestKey,input.reason,JSON.stringify(input.plans)]);
 const version=int(r.rows[0]?.version);
 if(version!==input.expectedVersion+1)throw Error('INVALID_PLAN_PUBLISH_READBACK');
 return {version,effectiveFromMs:input.effectiveFromMs,...status};
}
