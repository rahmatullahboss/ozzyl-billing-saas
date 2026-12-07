import type {ControlTx} from './dealer-repository.js';
import {configuredCommissionRules,type ConfiguredCommissionPublishInput,type ConfiguredCommissionPreviewInput} from './configured-commission-schema.js';
import {previewConfiguredCommission} from './configured-commission-policy.js';

type AdminIdentity={actorId:string;tokenHash:string};
const boundary={collectionVerified:false as const,earningPosted:false as const,payoutAuthorized:false as const};
function safeNumber(value:unknown):number{
 const s=String(value);
 if(!/^(0|[1-9]\d{0,15})$/.test(s)||!Number.isSafeInteger(Number(s)))throw new Error('INVALID_COMMISSION_POLICY_READBACK');
 return Number(s);
}
function decode(row:Record<string,unknown>|undefined){
 if(!row)return null;
 const version=safeNumber(row.version),effectiveFromMs=safeNumber(row.effective_from_ms);
 if(version<1)throw new Error('INVALID_COMMISSION_POLICY_VERSION');
 return {version,effectiveFromMs,rules:configuredCommissionRules.parse(row.rules)};
}
export async function readConfiguredCommissionSettings(tx:ControlTx,admin:AdminIdentity,nowMs:number){
 // Both views in a single statement, so active and head share a snapshot.
 const result=await tx.query(
  'SELECT (SELECT row_to_json(a) FROM public.dealer_read_commission_policy_set($1,$2,$3) a) AS active, '+
  '(SELECT row_to_json(h) FROM public.dealer_read_commission_policy_set($1,$2,$4) h) AS head',
  [admin.actorId,admin.tokenHash,nowMs,Number.MAX_SAFE_INTEGER]);
 const row=result.rows[0];
 if(!row)throw new Error('INVALID_COMMISSION_POLICY_READBACK');
 return {active:decode(row.active??undefined),head:decode(row.head??undefined),...boundary};
}
export async function publishConfiguredCommissionSettings(tx:ControlTx,admin:AdminIdentity,input:ConfiguredCommissionPublishInput){
 const result=await tx.query('SELECT public.dealer_publish_commission_policy_set($1,$2,$3,$4,$5,$6,$7::jsonb)::text AS version',
  [admin.actorId,admin.tokenHash,input.expectedVersion,input.effectiveFromMs,input.requestKey,input.reason,JSON.stringify(input.rules)]);
 const version=safeNumber(result.rows[0]?.version);
 if(version!==input.expectedVersion+1)throw new Error('INVALID_COMMISSION_PUBLISH_READBACK');
 return {version,effectiveFromMs:input.effectiveFromMs,...boundary};
}
export async function previewStoredCommissionSettings(tx:ControlTx,admin:AdminIdentity,input:ConfiguredCommissionPreviewInput){
 const result=await tx.query('SELECT version,effective_from_ms,rules FROM public.dealer_read_commission_policy_set($1,$2,$3)',
  [admin.actorId,admin.tokenHash,input.settledAtMs]);
 const policy=decode(result.rows[0]);
 return previewConfiguredCommission((policy?.rules??[]).map(rule=>({...rule,version:policy!.version,effectiveFromMs:policy!.effectiveFromMs})),input);
}
