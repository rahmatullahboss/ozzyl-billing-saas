import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {ManualClearingInput} from './manual-clearing-schema.js';

/** Independent manual clearing CANDIDATE, not receipt/PSP verification.
 * Only an owner-enrolled receiving account can be selected. The app can only
 * read accounts, never register one. The SQL source drives all money fields.
 */
export async function recordManualClearingCandidate(
  tx:ControlTx,actorId:string,input:ManualClearingInput
){
  const q=await tx.query(
    'INSERT INTO manual_saas_settlement_clearing_candidates('+
    'allocation_candidate_id,claim_id,finance_attestation_id,shop_id,'+
    'receiving_account_id,payment_channel,external_reference,gross_minor,'+
    'statement_sha256,observed_settled_at,checked_by,reason) '+
    'SELECT a.id,a.claim_id,a.finance_attestation_id,a.shop_id,d.id,'+
    'a.payment_channel,a.external_reference,a.amount_minor,'+
    'a.finance_statement_sha256,$4,$5,$6 '+
    'FROM manual_saas_subscription_allocation_candidates a '+
    'JOIN manual_saas_receiving_accounts d ON d.id=$2 '+
    'AND d.payment_channel=a.payment_channel AND d.enabled=true '+
    'WHERE a.id=$1 AND a.finance_statement_sha256=$3 '+
    'RETURNING id,shop_id,gross_minor::text AS gross_minor',
    [input.allocationCandidateId,input.receivingAccountId,input.statementSha256,
     input.observedSettledAt,actorId,input.reason]);
  if(!q.rowCount)throw new HttpError(409,'CLEARING_SOURCE_UNAVAILABLE',
    'Finance source, statement digest বা অনুমোদিত receiving account পাওয়া যায়নি');
  return {candidateId:q.rows[0].id as string,
    allocationCandidateId:input.allocationCandidateId,
    shopId:q.rows[0].shop_id as string,
    grossMinor:q.rows[0].gross_minor as string,
    status:'MANUAL_CLEARING_CANDIDATE' as const,
    collectionPosted:false as const,
    externalProviderVerified:false as const,
    earningPosted:false as const,
    payoutAuthorized:false as const};
}
export async function listReceivingAccounts(tx:ControlTx){
  const q=await tx.query(
    'SELECT id,payment_channel,masked_label '+
    'FROM manual_saas_receiving_accounts WHERE enabled=true ORDER BY id LIMIT 100');
  return {items:q.rows,sourceApprovedOnly:true as const,
    collectionPosted:false as const};
}
export async function listManualClearingCandidates(
  tx:ControlTx,cursor:string|undefined,limit:number
){
  const q=await tx.query(
    'SELECT s.id,s.allocation_candidate_id,s.shop_id,s.receiving_account_id,'+
    's.payment_channel,s.external_reference,s.gross_minor::text AS gross_minor,'+
    's.observed_settled_at,s.created_at FROM manual_saas_settlement_clearing_candidates s '+
    'WHERE ($1::uuid IS NULL OR s.id>$1::uuid) ORDER BY s.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=q.rows.length>limit,items=q.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionPosted:false as const,
    externalProviderVerified:false as const,
    earningPosted:false as const,payoutAuthorized:false as const};
}
