/**
 * F6 — bounded PostgreSQL transaction waits.
 *
 * Budgets apply only to the existing Fastify runtime pools. The owner-only
 * migrator, backup/restore tools, and external provider calls have separate
 * operational budgets. Do not retry a financial transaction from this module.
 *
 * PostgreSQL statement/lock/idle-in-transaction settings are transaction-local.
 */
export const DB_TRANSACTION_LIMITS = Object.freeze({
  poolAcquireMs: 5_000,
  writeStatementMs: 30_000,
  reportStatementMs: 45_000,
  lockMs: 5_000,
  idleInTransactionMs: 60_000
});

const NODE_TRANSPORT_ERRORS=new Set([
  'ECONNRESET','EPIPE','ECONNREFUSED','ETIMEDOUT','ENOTFOUND',
  'EHOSTUNREACH','ENETUNREACH','EAI_AGAIN','ERR_STREAM_DESTROYED',
  'EPERM','EBADF','ENXIO','EACCES'
]);

function codeOf(error:unknown):string|null{
  if(!error || typeof error!=='object')return null;
  const code=(error as {code?:unknown}).code;
  return typeof code==='string'?code:null;
}

/**
 * A PostgreSQL ERROR response with a non-connection SQLSTATE confirms COMMIT
 * did not succeed. Connection exceptions do not: the server may have committed
 * before its acknowledgement was lost. Never automatically replay in that case.
 */
export function isConfirmedCommitRejection(error:unknown):boolean{
  const code=codeOf(error);
  if(code===null || NODE_TRANSPORT_ERRORS.has(code) ||
    !/^[0-9A-Z]{5}$/.test(code) || code.startsWith('08') ||
    ['57P01','57P02','57P03'].includes(code))return false;
  // Some Node transport codes (e.g. EPIPE or EBADF) also have 5 characters.
  // Only explicit known PostgreSQL failures, or a server Error response with
  // PostgreSQL severity, may conclusively prove COMMIT was rejected.
  if(['40001','40P01','23503','23505','23514','57014','55P03'].includes(code))
    return true;
  return !!error && typeof error==='object' &&
    (error as {severity?:unknown}).severity==='ERROR';
}

export function isBrokenDatabaseConnection(error:unknown):boolean{
  const code=codeOf(error);
  return !!code && (code.startsWith('08') ||
    ['57P01','57P02','57P03'].includes(code) || NODE_TRANSPORT_ERRORS.has(code));
}

/**
 * The caller MUST re-submit the exact original idempotency key and request hash
 * and first inspect canonical persisted evidence. This error is not a
 * confirmation of rollback or of success.
 */
export function uncertainCommitError(cause:unknown):Error & {code:string}{
  return Object.assign(new Error(
    'Database commit outcome is unknown; verify original idempotency evidence before any retry'
  ),{code:'DB_COMMIT_OUTCOME_UNKNOWN',cause});
}
