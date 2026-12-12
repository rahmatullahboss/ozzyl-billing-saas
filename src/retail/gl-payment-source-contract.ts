/**
 * Future payment -> GL source admission contract (pure, no SQL, no routes).
 * Defines fail-closed admission rules for a candidate payment source before any
 * mapping resolution, journal proposal, posting, or runtime activation.
 * A later posting slice must repeat validation in its own locked transaction.
 */

export type PaymentGlSourceCandidate = {
  shopId: unknown;
  sourceKey: unknown;
  mappingId: unknown;
  currency: unknown;
  debitMinor: unknown;
  creditMinor: unknown;
};

export type PaymentSourceContractReasonCode =
  | 'SHOP_ID_INVALID'
  | 'SOURCE_KEY_INVALID'
  | 'MAPPING_ID_INVALID'
  | 'CURRENCY_NOT_BDT'
  | 'AMOUNT_INVALID'
  | 'AMOUNT_NOT_POSITIVE'
  | 'AMOUNTS_UNBALANCED'
  | 'PAYMENT_SOURCE_NOT_ADMITTED';

export type PaymentSourceContractDecision = {
  mode: 'PAYMENT_SOURCE_ADMISSION_CONTRACT_ONLY';
  status: 'BLOCKED';
  canPost: false;
  shopId: string | null;
  sourceKey: string | null;
  mappingId: string | null;
  currency: 'BDT' | null;
  debitMinor: string | null;
  creditMinor: string | null;
  reasonCodes: PaymentSourceContractReasonCode[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SOURCE_KEY = /^[0-9a-f]{64}$/;
const MINOR = /^(0|[1-9]\d{0,18})$/;
const MAX_MINOR = 9_223_372_036_854_775_807n;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isSourceKey = (value: unknown): value is string => typeof value === 'string' && SOURCE_KEY.test(value);
const isMinor = (value: unknown): value is string =>
  typeof value === 'string' && MINOR.test(value) && BigInt(value) <= MAX_MINOR;

function blocked(
  shopId: string | null,
  sourceKey: string | null,
  mappingId: string | null,
  currency: 'BDT' | null,
  debitMinor: string | null,
  creditMinor: string | null,
  reasonCodes: PaymentSourceContractReasonCode[],
): PaymentSourceContractDecision {
  return {
    mode: 'PAYMENT_SOURCE_ADMISSION_CONTRACT_ONLY',
    status: 'BLOCKED',
    canPost: false,
    shopId,
    sourceKey,
    mappingId,
    currency,
    debitMinor,
    creditMinor,
    reasonCodes: [...new Set(reasonCodes)],
  };
}

/**
 * Assesses a future payment -> GL source candidate.
 * Fail-closed by default: even a structurally valid candidate is not admitted
 * for posting by this contract slice (no posting/runtime activation here).
 */
export function assessPaymentSourceContract(candidate: PaymentGlSourceCandidate): PaymentSourceContractDecision {
  const reasonCodes: PaymentSourceContractReasonCode[] = [];

  const shopId = isUuid(candidate.shopId) ? candidate.shopId : null;
  if (!shopId) reasonCodes.push('SHOP_ID_INVALID');

  const sourceKey = isSourceKey(candidate.sourceKey) ? candidate.sourceKey : null;
  if (!sourceKey) reasonCodes.push('SOURCE_KEY_INVALID');

  const mappingId = isUuid(candidate.mappingId) ? candidate.mappingId : null;
  if (!mappingId) reasonCodes.push('MAPPING_ID_INVALID');

  const currency = candidate.currency === 'BDT' ? 'BDT' : null;
  if (currency === null) reasonCodes.push('CURRENCY_NOT_BDT');

  const debitIsMinor = isMinor(candidate.debitMinor);
  const creditIsMinor = isMinor(candidate.creditMinor);
  const debitMinor = debitIsMinor ? candidate.debitMinor as string : null;
  const creditMinor = creditIsMinor ? candidate.creditMinor as string : null;

  if (!debitIsMinor || !creditIsMinor) {
    reasonCodes.push('AMOUNT_INVALID');
  } else {
    const debit = BigInt(candidate.debitMinor as string);
    const credit = BigInt(candidate.creditMinor as string);
    if (debit === 0n || credit === 0n) reasonCodes.push('AMOUNT_NOT_POSITIVE');
    if (debit !== credit) reasonCodes.push('AMOUNTS_UNBALANCED');
  }

  // Fail-closed: this slice defines admission rules only; it never authorizes posting.
  reasonCodes.push('PAYMENT_SOURCE_NOT_ADMITTED');

  return blocked(shopId, sourceKey, mappingId, currency, debitMinor, creditMinor, reasonCodes);
}
