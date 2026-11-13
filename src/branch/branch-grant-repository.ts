import type {PoolClient} from 'pg';

/**
 * G16 B1 read-only boundary. Caller MUST already be in scopedTx(shopId)
 * with transaction-local app.shop_id. NOT a financial posting authorization.
 * No route is registered until A00 reserves/applies the reviewed SQL.
 */
type Reader=Pick<PoolClient,'query'>;
export type BranchReadGrant=Readonly<{
  shopId:string;branchId:string;userId:string;
  role:'OWNER'|'CASHIER';canRead:boolean;
}>;

export async function checkBranchReadGrantTx(tx:Reader,input:{
  shopId:string;branchId:string;userId:string;
}):Promise<BranchReadGrant>{
  const id=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  if(!id.test(input.shopId)||!id.test(input.branchId)||!id.test(input.userId))
    throw new Error('G16_INVALID_ID');
  // The transaction-local tenant context is mandatory; a caller-selected
  // shop_id must never override scopedTx's authenticated tenant boundary.
  const scope=await tx.query<{scope:string|null}>(
    "SELECT NULLIF(current_setting('app.shop_id',true),'') AS scope");
  if(scope.rows[0]?.scope!==input.shopId)throw new Error('G16_TENANT_CONTEXT_MISMATCH');
  // Separate checks intentionally constrain both identifiers by shop_id.
  // No cached owner role/branch picker state may authorize this access.
  const membership=await tx.query<{role:string}>(`
    SELECT m.role FROM memberships m
    WHERE m.shop_id=$1 AND m.user_id=$2 AND m.active=true
      AND m.invite_revoked_at IS NULL
  `,[input.shopId,input.userId]);
  const role=membership.rows[0]?.role;
  if(role!=='OWNER'&&role!=='CASHIER')throw new Error('G16_SHOP_ACCESS_DENIED');
  const branch=await tx.query<{id:string}>(`
    SELECT id FROM branches
    WHERE shop_id=$1 AND id=$2 AND active=true
  `,[input.shopId,input.branchId]);
  if(branch.rowCount!==1)throw new Error('G16_BRANCH_UNAVAILABLE');
  if(role==='CASHIER'){
    const grant=await tx.query<{branch_id:string}>(`
      SELECT branch_id FROM branch_memberships
      WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3 AND active=true
    `,[input.shopId,input.branchId,input.userId]);
    if(grant.rowCount!==1)throw new Error('G16_BRANCH_GRANT_REQUIRED');
  }
  return Object.freeze({...input,role,canRead:true});
}
