import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {HttpError} from '../http-error.js';
import {g16AssertBranchGrant,type G16BranchAction} from '../../shared/g16-branch-warehouse-contract.js';

export const g16Fail=(code:string,status=409):never=>{
  throw new HttpError(status,code,'G16: '+code);
};
export type G16Tx=PoolClient;
export type G16Principal=Readonly<{
  actor:ShopActor;sessionHash:string;
}>;
export type G16Branch={id:string;shop_id:string;code:string;name:string;active:boolean;revision:string};
export type G16Location={id:string;shop_id:string;branch_id:string|null;code:string;name:string;kind:'SALEABLE'|'WAREHOUSE'|'QUARANTINE';active:boolean};
export const positiveBase=(value:number):number=>{
  if(!Number.isSafeInteger(value)||value<=0||value>1000000000)
    g16Fail('G16_INVALID_BASE_QUANTITY',422);
  return value;
};
export const validKey=(key:unknown):string=>{
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    g16Fail('G16_IDEMPOTENCY_REQUIRED',422);
  return key as string;
};
export async function g16PrincipalTx(tx:G16Tx,principal:G16Principal,ownerOnly=false):Promise<void>{
  const {actor,sessionHash}=principal;
  const context=await tx.query<{scope:string|null}>(
    "SELECT NULLIF(current_setting('app.shop_id',true),'') AS scope");
  if(context.rows[0]?.scope!==actor.shopId)g16Fail('G16_TENANT_CONTEXT_MISMATCH',403);
  try{
    await tx.query('SELECT public.g16_assert_actor($1,$2,$3,$4,$5)',
      [actor.shopId,actor.id,sessionHash,actor.role,ownerOnly]);
  }catch(error){
    if((error as {code?:string}).code==='42501')
      g16Fail(ownerOnly?'G16_OWNER_ONLY':'G16_SESSION_OR_MEMBERSHIP_REVOKED',403);
    throw error;
  }
}
export async function g16BranchTx(
  tx:G16Tx,principal:G16Principal,branchId:string,action:G16BranchAction
):Promise<G16Branch>{
  // The ordinary app role has SELECT but not row-lock privileges on G16
  // tables. Use a restricted DB definer to hold the grant lock until commit.
  try{
    await tx.query('SELECT public.g16_lock_active_branch($1,$2,$3,$4)',
      [principal.actor.shopId,branchId,principal.actor.id,principal.actor.role]);
  }catch(error){
    if((error as {code?:string}).code==='42501')
      g16Fail('G16_BRANCH_GRANT_REQUIRED',403);
    throw error;
  }
  const r=await tx.query<G16Branch>(`SELECT * FROM branches
    WHERE shop_id=$1 AND id=$2`,[principal.actor.shopId,branchId]);
  const branch=r.rows[0];
  if(!branch||!branch.active)g16Fail('G16_BRANCH_INACTIVE',403);
  let grant:{active:boolean;shop_id:string;branch_id:string;user_id:string}|undefined;
  if(principal.actor.role==='CASHIER'){
    const g=await tx.query<{active:boolean;shop_id:string;branch_id:string;user_id:string}>(`
      SELECT shop_id,branch_id,user_id,active FROM branch_memberships
      WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3`,
      [principal.actor.shopId,branchId,principal.actor.id]);
    grant=g.rows[0];
  }
  g16AssertBranchGrant({
    shopId:principal.actor.shopId,
    branchId,branchShopId:branch.shop_id,userId:principal.actor.id,
    role:principal.actor.role,
    membershipActive:true,subscriptionActive:true,branchActive:branch.active,
    grantActive:grant?.active===true,
    grantShopId:grant?.shop_id,grantBranchId:grant?.branch_id,grantUserId:grant?.user_id
  },action);
  return branch;
}
export async function g16LocationTx(
  tx:G16Tx,principal:G16Principal,locationId:string,action:G16BranchAction
):Promise<G16Location>{
  const {rows:roles}=await tx.query<{role:string}>('SELECT session_user AS role');
  const lock=roles[0]?.role==='ozzyl_app'?'':' FOR SHARE';
  const result=await tx.query<G16Location>(`SELECT * FROM inventory_locations
    WHERE shop_id=$1 AND id=$2`+lock,[principal.actor.shopId,locationId]);
  const loc=result.rows[0];
  if(!loc||!loc.active)g16Fail('G16_LOCATION_INACTIVE',403);
  if(!loc.branch_id){
    if(principal.actor.role!=='OWNER')g16Fail('G16_SHARED_WAREHOUSE_OWNER_ONLY',403);
  }else await g16BranchTx(tx,principal,loc.branch_id,action);
  return loc;
}
export async function g16AuthorityTx(tx:G16Tx,shopId:string,mode:'ACTIVE'|'SHADOW'):Promise<number>{
  const r=await tx.query<{mode:string;epoch:string}>(`
    SELECT mode,epoch::text FROM g16_shop_authority
    WHERE shop_id=$1 FOR SHARE`,[shopId]);
  if(!r.rows[0]||r.rows[0].mode!==mode)g16Fail('G16_AUTHORITY_NOT_'+mode);
  return Number(r.rows[0].epoch);
}
export async function g16Once<T extends object>(
  tx:G16Tx,principal:G16Principal,action:string,key:string,body:unknown,
  operation:()=>Promise<T>,
  authorizeReplay?:()=>Promise<unknown>
):Promise<T&{replayed:boolean}>{
  const digest=createHash('sha256').update(JSON.stringify({action,body})).digest('hex');
  const shopId=principal.actor.shopId;
  await tx.query(`INSERT INTO g16_command_replays(shop_id,action,request_key,actor_user_id,request_digest)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
    [shopId,action,key,principal.actor.id,digest]);
  const claim=await tx.query<{actor_user_id:string;request_digest:string;response_json:T|null}>(`
    SELECT actor_user_id,request_digest,response_json FROM g16_command_replays
    WHERE shop_id=$1 AND action=$2 AND request_key=$3 FOR UPDATE`,[shopId,action,key]);
  const row=claim.rows[0];
  if(!row||row.actor_user_id!==principal.actor.id||row.request_digest!==digest)
    g16Fail('G16_IDEMPOTENCY_MISMATCH');
  if(row.response_json){
    // A committed receipt is not a current branch grant. Recheck access
    // before returning its stored response without replaying any movement.
    if(authorizeReplay)await authorizeReplay();
    return {...row.response_json,replayed:true};
  }
  const response=await operation();
  const done=await tx.query(`UPDATE g16_command_replays SET response_json=$4::jsonb
    WHERE shop_id=$1 AND action=$2 AND request_key=$3 AND response_json IS NULL RETURNING action`,
    [shopId,action,key,JSON.stringify(response)]);
  if(done.rowCount!==1)g16Fail('G16_IDEMPOTENCY_COMMIT_CONFLICT');
  return {...response,replayed:false};
}
export async function g16Audit(
  tx:G16Tx,principal:G16Principal,action:string,targetId:string,detail:object
):Promise<void>{
  await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
    VALUES($1,$2,$3,$4,$5::jsonb)`,
    [principal.actor.shopId,principal.actor.id,action,targetId,JSON.stringify(detail)]);
}
