import {HttpError} from '../http-error.js';
import type {ControlTx} from './dealer-repository.js';
import type {ManualFinanceInput} from './manual-finance-schema.js';

/** All finance authority records are owner-governed. Runtime has SELECT only. */
export async function hasManualFinanceAuthority(tx:ControlTx,actorId:string){
  const r=await tx.query('SELECT public.manual_saas_lock_finance_actor($1) AS allowed',[actorId]);
  return r.rows[0]?.allowed===true;
}
/** Manual statement evidence from a third independent actor.
 * This is NOT a verified SaaS collection or an accounting journal.
 */
export async function recordFinanceAttestation(tx:ControlTx,actorId:string,
    claimId:string,input:ManualFinanceInput){
  const r=await tx.query(
    'SELECT c.id,c.created_by,c.external_reference,c.amount_minor::text AS amount_minor,'+
    'v.id AS review_id,v.reviewer_id,v.decision,'+
    'v.reviewed_statement_sha256 AS reviewed_sha '+
    'FROM manual_saas_payment_claims c '+
    'LEFT JOIN manual_saas_payment_reviews v ON v.claim_id=c.id WHERE c.id=$1',[claimId]);
  if(!r.rowCount)throw new HttpError(404,'NOT_FOUND','মূল payment claim পাওয়া যায়নি');
  const c=r.rows[0];
  if(!c.review_id||c.decision!=='EVIDENCE_CHECKED')
    throw new HttpError(409,'EVIDENCE_NOT_READY','স্বাধীন Admin-এর প্রমাণ যাচাই আগে প্রয়োজন');
  if(actorId===c.created_by||actorId===c.reviewer_id)
    throw new HttpError(403,'SEPARATION_REQUIRED','Finance approver আগের দুই Admin হতে পারবেন না');
  if(c.external_reference!==input.settlementReference||
     c.amount_minor!==input.grossReceivedMinor||
     c.reviewed_sha!==input.statementSha256)
    throw new HttpError(409,'FINANCE_MISMATCH','Settlement reference ও টাকা claim-এর সঙ্গে মিলছে না');
  const posted=await tx.query(
    'INSERT INTO manual_saas_finance_attestations('+
    'claim_id,review_id,finance_actor_id,settlement_reference,gross_received_minor,'+
    'settlement_statement_sha256,statement_checked_at,reason) '+
    'VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
    [claimId,c.review_id,actorId,input.settlementReference,
      input.grossReceivedMinor,input.statementSha256,input.statementCheckedAt,input.reason]);
  return {claimId,attestationId:posted.rows[0].id as string,
    status:'MANUAL_STATEMENT_ATTESTED' as const,
    collectionVerified:false as const,commissionPosted:false as const};
}
/** Finance-only bounded queue. A reviewer-hash makes statement identity
 * explicit without disclosing or uploading the underlying document bytes. */
export async function listFinanceQueue(tx:ControlTx,cursor:string|undefined,limit:number){
  const r=await tx.query(
    'SELECT c.id,c.shop_id,c.payment_channel,c.external_reference,'+
    'c.amount_minor::text AS amount_minor,r.reviewed_statement_sha256,'+
    'r.created_at AS evidence_reviewed_at FROM manual_saas_payment_claims c '+
    'JOIN manual_saas_payment_reviews r ON r.claim_id=c.id '+
    "WHERE r.decision='EVIDENCE_CHECKED' "+
    'AND NOT EXISTS(SELECT 1 FROM manual_saas_finance_attestations f WHERE f.claim_id=c.id) '+
    'AND ($1::uuid IS NULL OR c.id>$1::uuid) ORDER BY c.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionVerified:false as const,commissionPosted:false as const};
}
export async function listFinanceAttestations(tx:ControlTx,cursor:string|undefined,limit:number){
  const r=await tx.query(
    'SELECT f.id,f.claim_id,c.shop_id,f.settlement_reference,'+
    'f.gross_received_minor::text AS gross_received_minor,'+
    'f.statement_checked_at,f.created_at '+
    'FROM manual_saas_finance_attestations f '+
    'JOIN manual_saas_payment_claims c ON c.id=f.claim_id '+
    'WHERE ($1::uuid IS NULL OR f.id>$1::uuid) ORDER BY f.id LIMIT $2',
    [cursor??null,limit+1]);
  const hasNext=r.rows.length>limit,items=r.rows.slice(0,limit);
  return {items,hasNext,nextCursor:hasNext?items.at(-1)?.id??null:null,
    collectionVerified:false as const,commissionPosted:false as const};
}
