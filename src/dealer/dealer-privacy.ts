import type {PoolClient} from 'pg';
import {HttpError} from '../http-error.js';

/**
 * Operator-only retention helper: NOT a server route, scheduler or authorization grant.
 * A00 must verify legal approval, appropriate operator DB role, backup expiration and
 * migration state independently before any invocation. The app role has no DELETE grant.
 * Only PENDING/REJECTED expired inquiries are in scope; approved/legal-hold cases stay blocked.
 * A caller supplies an owner-role transaction and records deletion evidence outside PII logs.
 */
export type PurgeApproval={
  approvedPolicyVersion:string;
  approvalReference:string;
  expectedOperatorRole:string;
  maxRows:number;
};
type PurgeTx=Pick<PoolClient,'query'>;
const consentVersion='dealer-inquiry-v1-2026-11-07';
const blocked=()=>{throw new HttpError(503,'PURGE_NOT_APPROVED','ডেটা অপসারণের অনুমোদিত নীতি প্রয়োজন');};
function checkApproval(approval:PurgeApproval){
  if(approval.approvedPolicyVersion!==consentVersion ||
    !/^[A-Za-z0-9_./-]{16,160}$/.test(approval.approvalReference) ||
    !/^[a-z_][a-z0-9_]{2,62}$/.test(approval.expectedOperatorRole) ||
    approval.expectedOperatorRole==='ozzyl_app' ||
    !Number.isInteger(approval.maxRows) || approval.maxRows<1 || approval.maxRows>100)blocked();
}
async function verifyOperator(tx:PurgeTx,approval:PurgeApproval){
  const role=await tx.query('SELECT current_user AS operator_role');
  if(role.rows[0]?.operator_role!==approval.expectedOperatorRole)blocked();
}
const whereEligible=`
  a.purge_after <= now()
  AND a.status IN ('PENDING','REJECTED')
  AND NOT EXISTS (
    SELECT 1 FROM dealer_application_receipts r
    WHERE r.application_id=a.id AND r.purge_after>now()
  )`;
/** Non-PII count for an approved operator; no implicit deletion or PII output. */
export async function previewExpiredDealerApplications(tx:PurgeTx,approval:PurgeApproval){
  checkApproval(approval);
  await verifyOperator(tx,approval);
  const r=await tx.query(
    `SELECT count(*)::integer AS total
       FROM dealer_applications a WHERE ${whereEligible}`);
  return {eligibleCount:Number(r.rows[0]?.total??0),maximumBatch:approval.maxRows};
}
/**
 * Explicit single-batch purge only after operator-proven policy signoff.
 * Each SQL statement atomically locks a bounded ordered set and removes dependent
 * receipts through the FK's ON DELETE CASCADE. Repeating it is idempotent.
 * Never expose this function through a Fastify route or call it automatically.
 * It does not delete backups; A00 must complete the independent backup policy.
 */
/**
 * Rate-limit HMAC buckets are pseudonymous abuse-control metadata, not a
 * lawful permanent contact database. Explicit operator-only expired cleanup.
 * No scheduler, public endpoint, or POS login gets DELETE capability.
 */
export async function purgeExpiredDealerRateBuckets(tx:PurgeTx,approval:PurgeApproval){
  checkApproval(approval);
  await verifyOperator(tx,approval);
  const r=await tx.query(`
    WITH candidates AS (
      SELECT fingerprint,period_start
      FROM public.dealer_public_inquiry_rate_buckets
      WHERE expires_at<clock_timestamp()
      ORDER BY expires_at,fingerprint,period_start
      LIMIT $1 FOR UPDATE SKIP LOCKED
    ),removed AS (
      DELETE FROM public.dealer_public_inquiry_rate_buckets b
      USING candidates c
      WHERE b.fingerprint=c.fingerprint AND b.period_start=c.period_start
      RETURNING b.fingerprint
    )
    SELECT count(*)::integer AS count FROM removed
  `,[approval.maxRows]);
  return {deletedCount:Number(r.rows[0]?.count??0),maximumBatch:approval.maxRows};
}

export async function purgeExpiredDealerApplications(tx:PurgeTx,approval:PurgeApproval){
  checkApproval(approval);
  await verifyOperator(tx,approval);
  const r=await tx.query(
    `WITH candidates AS (
       SELECT a.id FROM dealer_applications a
       WHERE ${whereEligible}
       ORDER BY a.purge_after,a.id
       LIMIT $1 FOR UPDATE OF a SKIP LOCKED
     ), removed AS (
       DELETE FROM dealer_applications a USING candidates c
       WHERE a.id=c.id RETURNING a.id
     )
     SELECT count(*)::integer AS count FROM removed`,[approval.maxRows]);
  return {deletedCount:Number(r.rows[0]?.count??0),maximumBatch:approval.maxRows};
}
