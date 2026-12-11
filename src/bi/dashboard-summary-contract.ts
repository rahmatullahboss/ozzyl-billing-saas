/**
 * ERP-BI-01 / A09: read-only BI dashboard summary contract.
 *
 * Pure builder/validator only. No DB, no ledger mutation, no route wiring.
 * Money is integer minor units (string). Unknown must never be represented as zero.
 */
export type BiDashboardMetricKey = 'sales' | 'cash' | 'apDue' | 'arDue';

export type BiDashboardUnknownFlags = Readonly<Record<BiDashboardMetricKey, boolean>>;

export type BiDashboardSummaryInput = {
  from: string;
  to: string;
  salesMinor: unknown;
  cashMinor: unknown;
  apDueMinor: unknown;
  arDueMinor: unknown;
  unknown: Partial<Record<BiDashboardMetricKey, unknown>> | null | undefined;
};

export type BiDashboardSummary = {
  version: 1;
  scope: 'SHOP_READ_ONLY';
  from: string;
  to: string;
  salesMinor: string | null;
  cashMinor: string | null;
  apDueMinor: string | null;
  arDueMinor: string | null;
  unknown: BiDashboardUnknownFlags;
  ready: boolean;
  blockerCodes: readonly string[];
};

const METRICS: readonly BiDashboardMetricKey[] = ['sales', 'cash', 'apDue', 'arDue'];

const day = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v + 'T00:00:00Z')) &&
  new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;

const isIntegerMinorString = (v: unknown): v is string =>
  typeof v === 'string' && /^(0|-?[1-9]\d*)$/.test(v);

const isZeroMinor = (v: unknown): boolean => {
  if (v === 0) return true; // includes -0
  if (typeof v !== 'string') return false;
  return /^(0+|-0+)$/.test(v);
};

function normalizeUnknown(input: BiDashboardSummaryInput | null | undefined): {
  flags: BiDashboardUnknownFlags;
  valid: boolean;
} {
  const src = input?.unknown;
  if (!src || typeof src !== 'object' || Array.isArray(src)) {
    return { flags: { sales: true, cash: true, apDue: true, arDue: true }, valid: false };
  }
  let valid = true;
  const flags = {} as Record<BiDashboardMetricKey, boolean>;
  for (const key of METRICS) {
    const raw = (src as Record<string, unknown>)[key];
    if (typeof raw !== 'boolean') {
      flags[key] = true;
      valid = false;
    } else {
      flags[key] = raw;
    }
  }
  return { flags: flags as BiDashboardUnknownFlags, valid };
}

function readMetric(
  key: BiDashboardMetricKey,
  value: unknown,
  unknownFlag: boolean,
  blockers: string[],
): string | null {
  if (unknownFlag) {
    // Fail closed: unknown must be explicit null/missing, never a numeric zero/value.
    if (value === null || value === undefined) return null;
    if (isZeroMinor(value)) {
      blockers.push(`UNKNOWN_REPRESENTED_AS_ZERO_${key.toUpperCase()}`);
      return null;
    }
    blockers.push(`UNKNOWN_VALUE_MUST_BE_NULL_${key.toUpperCase()}`);
    return null;
  }

  // Known value: must be an integer minor-unit string. No floats, no coercion.
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
      blockers.push(`MONEY_NOT_INTEGER_${key.toUpperCase()}`);
      return null;
    }
    // Represent as canonical string; -0 is not possible for integer but guard anyway.
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (!isIntegerMinorString(value)) {
    blockers.push(`MONEY_NOT_INTEGER_${key.toUpperCase()}`);
    return null;
  }
  return value;
}

/**
 * Build a fail-closed BI dashboard summary. Invalid/unknown inputs never produce
 * ready=true and never fabricate zero for unknown metrics.
 */
export function buildBiDashboardSummary(
  input: BiDashboardSummaryInput | null | undefined,
): BiDashboardSummary {
  const blockers: string[] = [];
  const hasInput = !!input && typeof input === 'object' && !Array.isArray(input);
  const from = hasInput && day(input.from) ? input.from : '';
  const to = hasInput && day(input.to) ? input.to : '';
  if (!hasInput) blockers.push('INPUT_INVALID');
  if (!from || !to) blockers.push('DATE_RANGE_INVALID');
  else if (from > to) blockers.push('DATE_RANGE_INVALID');

  const unknownNorm = normalizeUnknown(hasInput ? input : null);
  if (!unknownNorm.valid) blockers.push('UNKNOWN_FLAGS_INVALID');

  const salesMinor = readMetric('sales', hasInput ? input.salesMinor : null, unknownNorm.flags.sales, blockers);
  const cashMinor = readMetric('cash', hasInput ? input.cashMinor : null, unknownNorm.flags.cash, blockers);
  const apDueMinor = readMetric('apDue', hasInput ? input.apDueMinor : null, unknownNorm.flags.apDue, blockers);
  const arDueMinor = readMetric('arDue', hasInput ? input.arDueMinor : null, unknownNorm.flags.arDue, blockers);

  // Any unknown metric means the summary is not ready for BI display as a complete total.
  for (const key of METRICS) {
    if (unknownNorm.flags[key]) blockers.push(`METRIC_UNKNOWN_${key.toUpperCase()}`);
  }

  const uniqueBlockers = [...new Set(blockers)];
  return {
    version: 1,
    scope: 'SHOP_READ_ONLY',
    from,
    to,
    salesMinor,
    cashMinor,
    apDueMinor,
    arDueMinor,
    unknown: unknownNorm.flags,
    ready: uniqueBlockers.length === 0,
    blockerCodes: uniqueBlockers,
  };
}

/**
 * Validate an already-built summary shape. Fails closed on any inconsistency,
 * including unknown represented as zero or unknown values carrying a numeric value.
 */
export function validateBiDashboardSummary(
  value: unknown,
): { ok: true; value: BiDashboardSummary } | { ok: false; blockerCodes: readonly string[] } {
  const blockers: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, blockerCodes: ['INPUT_INVALID'] };
  }
  const v = value as Record<string, unknown>;
  if (v.version !== 1) blockers.push('VERSION_INVALID');
  if (v.scope !== 'SHOP_READ_ONLY') blockers.push('SCOPE_INVALID');
  if (!day(v.from) || !day(v.to) || (typeof v.from === 'string' && typeof v.to === 'string' && v.from > v.to)) {
    blockers.push('DATE_RANGE_INVALID');
  }

  const unknownNorm = normalizeUnknown({
    from: '', to: '', salesMinor: null, cashMinor: null, apDueMinor: null, arDueMinor: null,
    unknown: v.unknown as any,
  });
  if (!unknownNorm.valid) blockers.push('UNKNOWN_FLAGS_INVALID');

  for (const key of METRICS) {
    const flag = unknownNorm.flags[key];
    const raw = v[`${key}Minor`];
    if (flag) {
      if (raw === null || raw === undefined) {
        // correct: unknown is explicitly null
      } else if (isZeroMinor(raw)) {
        blockers.push(`UNKNOWN_REPRESENTED_AS_ZERO_${key.toUpperCase()}`);
      } else {
        blockers.push(`UNKNOWN_VALUE_MUST_BE_NULL_${key.toUpperCase()}`);
      }
    } else {
      const isIntStr = isIntegerMinorString(raw);
      const isIntNum = typeof raw === 'number' && Number.isInteger(raw) && Number.isSafeInteger(raw);
      if (!isIntStr && !isIntNum) blockers.push(`MONEY_NOT_INTEGER_${key.toUpperCase()}`);
    }
  }

  const bc = Array.isArray(v.blockerCodes) ? v.blockerCodes.filter((x): x is string => typeof x === 'string') : null;
  if (!bc || bc.length !== (Array.isArray(v.blockerCodes) ? v.blockerCodes.length : -1)) {
    blockers.push('BLOCKER_CODES_INVALID');
  } else {
    const seen = new Set<string>();
    for (const b of bc) {
      if (seen.has(b)) { blockers.push('BLOCKER_CODES_DUPLICATE'); break; }
      seen.add(b);
    }
    const hasUnknown = METRICS.some((k) => unknownNorm.flags[k]);
    // When unknown flags are set, the summary must carry the corresponding blockers.
    for (const key of METRICS) {
      if (unknownNorm.flags[key] && !bc.includes(`METRIC_UNKNOWN_${key.toUpperCase()}`)) {
        blockers.push('UNKNOWN_BLOCKER_MISSING');
        break;
      }
    }
    // Fail closed: no actual issues => ready true and no blocker codes.
    // Any actual issue/unknown => ready false.
    const hasActualIssue = blockers.length > 0 || hasUnknown;
    if (hasActualIssue) {
      if (v.ready !== false) blockers.push('READY_FLAG_INVALID');
    } else {
      if (bc.length !== 0) blockers.push('BLOCKER_CODES_INVALID');
      if (v.ready !== true) blockers.push('READY_FLAG_INVALID');
    }
  }

  const unique = [...new Set(blockers)];
  if (unique.length > 0) return { ok: false, blockerCodes: unique };
  return { ok: true, value: v as unknown as BiDashboardSummary };
}

