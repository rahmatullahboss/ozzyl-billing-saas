import type{PoolClient}from'pg';
import{g15OfflineDraftSetting,type G15OfflineDraftSetting}from'./g15-shop-setting-schema.js';
export type G15Auth={actorId:string;tokenHash:string;shopId:string};
type Stored={enabled:boolean;version:number};
function readResult(row:Record<string,unknown>|undefined):Stored{
 if(!row)throw Error('G15_NO_CANONICAL_POLICY_ROW');
 const version=Number(row.version);
 if(!Number.isSafeInteger(version)||version<0||typeof row.enabled!=='boolean')
  throw Error('G15_UNTRUSTED_POLICY_ROW');
 return {enabled:row.enabled,version};
}
export const g15DeploymentReady=()=>
 process.env.OZZYL_G12_HOLD_ENABLED==='true'&&process.env.OZZYL_G15_OFFLINE_ENABLED==='true';
export async function readG15Setting(tx:PoolClient,auth:G15Auth):Promise<G15OfflineDraftSetting>{
 const r=await tx.query(
  'SELECT enabled,version::text FROM public.g15_read_shop_offline_draft_preference($1::uuid,$2::text,$3::uuid)',
  [auth.actorId,auth.tokenHash,auth.shopId]);
 if(r.rows.length!==1)throw Error('G15_UNTRUSTED_POLICY_COUNT');
 const current=readResult(r.rows[0]);
 return g15OfflineDraftSetting.parse({...current,
   deploymentReady:g15DeploymentReady(),draftOnly:true,
   offlineFinancialPosting:false,automaticSync:false});
}
export async function writeG15Setting(
 tx:PoolClient,auth:G15Auth,request:{
  enabled:boolean;requestKey:string;expectedVersion:number
 }):Promise<G15OfflineDraftSetting>{
 if(!g15DeploymentReady())throw Error('G15_RELEASE_NOT_AUTHORIZED');
 const r=await tx.query(
  'SELECT enabled,version::text FROM public.g15_publish_shop_offline_draft_preference($1::uuid,$2::text,$3::uuid,$4::text,$5::bigint,$6::boolean)',
  [auth.actorId,auth.tokenHash,auth.shopId,request.requestKey,
   request.expectedVersion,request.enabled]);
 if(r.rows.length!==1)throw Error('G15_UNTRUSTED_POLICY_COUNT');
 const stored=readResult(r.rows[0]);
 return g15OfflineDraftSetting.parse({...stored,
  deploymentReady:true,draftOnly:true,offlineFinancialPosting:false,automaticSync:false});
}
