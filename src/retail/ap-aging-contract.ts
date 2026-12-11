export type ApAgingBucket = 'CURRENT_0_30' | 'DAYS_31_60' | 'DAYS_61_90' | 'DAYS_90_PLUS';

export type ApAgingInput = {
  payableId: string;
  supplierId: string;
  receiptDate: string; // ISO date YYYY-MM-DD
  originalMinor: number;
  paidMinor: number;
  creditMinor: number;
};

export type ApAgingRow = ApAgingInput & {
  outstandingMinor: number;
  ageDays: number;
  bucket: ApAgingBucket;
};

export type ApAgingSummary = {
  asOfDate: string;
  dueDateMode: 'UNKNOWN_RECEIPT_AGE_ONLY';
  totalOutstandingMinor: number;
  buckets: Record<ApAgingBucket, number>;
  rows: ApAgingRow[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function parseIsoDate(value: string, label: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`AP_AGING_INVALID_DATE:${label}`);
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) throw new Error(`AP_AGING_INVALID_DATE:${label}`);
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new Error(`AP_AGING_INVALID_DATE:${label}`);
  }
  return ms;
}

function assertMinor(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new Error(`AP_AGING_INVALID_MINOR:${label}`);
  }
  return value;
}

export function apAgingBucket(ageDays: number): ApAgingBucket {
  if (!Number.isInteger(ageDays) || ageDays < 0) throw new Error('AP_AGING_INVALID_AGE_DAYS');
  if (ageDays <= 30) return 'CURRENT_0_30';
  if (ageDays <= 60) return 'DAYS_31_60';
  if (ageDays <= 90) return 'DAYS_61_90';
  return 'DAYS_90_PLUS';
}

export function computeApAging(inputs: readonly ApAgingInput[], asOfDate: string): ApAgingSummary {
  const asOfMs = parseIsoDate(asOfDate, 'asOfDate');
  const rows: ApAgingRow[] = inputs.map((input, index) => {
    if (!input.payableId || !input.supplierId) throw new Error(`AP_AGING_MISSING_ID:${index}`);
    const receiptMs = parseIsoDate(input.receiptDate, `receiptDate:${index}`);
    if (receiptMs > asOfMs) throw new Error(`AP_AGING_RECEIPT_AFTER_AS_OF:${index}`);
    const originalMinor = assertMinor(input.originalMinor, `originalMinor:${index}`);
    const paidMinor = assertMinor(input.paidMinor, `paidMinor:${index}`);
    const creditMinor = assertMinor(input.creditMinor, `creditMinor:${index}`);
    if (paidMinor + creditMinor > originalMinor) throw new Error(`AP_AGING_OVERSETTLED:${index}`);
    const outstandingMinor = originalMinor - paidMinor - creditMinor;
    const ageDays = Math.floor((asOfMs - receiptMs) / DAY_MS);
    return {
      ...input,
      originalMinor,
      paidMinor,
      creditMinor,
      outstandingMinor,
      ageDays,
      bucket: apAgingBucket(ageDays)
    };
  });

  const buckets: Record<ApAgingBucket, number> = {
    CURRENT_0_30: 0,
    DAYS_31_60: 0,
    DAYS_61_90: 0,
    DAYS_90_PLUS: 0
  };
  let totalOutstandingMinor = 0;
  for (const row of rows) {
    buckets[row.bucket] += row.outstandingMinor;
    totalOutstandingMinor += row.outstandingMinor;
  }
  return {
    asOfDate,
    dueDateMode: 'UNKNOWN_RECEIPT_AGE_ONLY',
    totalOutstandingMinor,
    buckets,
    rows
  };
}
