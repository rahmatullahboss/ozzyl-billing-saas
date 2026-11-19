import type {G16Tx,G16Principal} from './g16-common.js';
import {g16Fail} from './g16-common.js';
import {g16ResolveFinanceOriginTx,type G16FinanceOrigin} from './g16-finance-origin.js';
import {g16RuntimeEnabled} from './g16-immediate-sale.js';

/**
 * Pure source resolver for the ORIGINAL invoice/payment/void transaction.
 * No new ledger, no second connection, no money updates. The original
 * writer's BEFORE INSERT/UPDATE guards remain the final DB authority.
 *
 * Unsupported or unproven ACTIVE source fails closed. Historic legacy
 * flows stay untouched while G16 runtime/authority is OFF.
 */
export async function g16OriginalPostingBranchTx(
  tx:G16Tx,shopId:string,principal:G16Principal|undefined,
  source:G16FinanceOrigin|undefined
):Promise<string|null>{
  if(!g16RuntimeEnabled()){
    if(source)g16Fail('G16_FIN_RUNTIME_DISABLED',403);
    return null;
  }
  const mode=await tx.query<{mode:string}>(`
    SELECT mode FROM g16_shop_authority WHERE shop_id=$1`,[shopId]);
  if(mode.rows[0]?.mode!=='ACTIVE'){
    if(source)g16Fail('G16_FIN_NOT_ACTIVE',409);
    return null;
  }
  if(!principal)return g16Fail('G16_FIN_SESSION_REQUIRED',401);
  if(principal.actor.shopId!==shopId||!principal.sessionHash)
    return g16Fail('G16_FIN_SESSION_REQUIRED',401);
  if(!source)return g16Fail('G16_FIN_EVENT_BRANCH_REQUIRED',422);
  return g16ResolveFinanceOriginTx(tx,principal,source);
}
