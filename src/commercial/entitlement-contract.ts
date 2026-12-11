/**
 * Commercial SaaS entitlement contract (pure, fail-closed).
 *
 * This module defines plan/feature entitlement shapes and evaluation only.
 * It does NOT read/write a database, does NOT mutate activation state, and does
 * NOT grant access by default. Unknown plans/features and malformed records are
 * denied.
 */

export const ENTITLEMENT_SOURCES = ['manual', 'admin', 'system'] as const;
export type EntitlementSource = (typeof ENTITLEMENT_SOURCES)[number];

export type EntitlementEvaluationReason =
  | 'entitled'
  | 'disabled'
  | 'unknown_plan'
  | 'unknown_feature'
  | 'invalid_input'
  | 'invalid_record';

export interface EntitlementLimit {
  key: string;
  value: number;
}

export interface EntitlementRecord {
  planCode: string;
  featureKey: string;
  enabled: boolean;
  limits?: ReadonlyArray<EntitlementLimit>;
  source: EntitlementSource;
}

export interface EntitlementEvaluationInput {
  planCode: string;
  featureKey: string;
  entitlements: ReadonlyArray<EntitlementRecord>;
}

export interface EntitlementEvaluationResult {
  planCode: string;
  featureKey: string;
  entitled: boolean;
  enabled: boolean;
  reason: EntitlementEvaluationReason;
  source?: EntitlementSource;
  limits?: ReadonlyArray<EntitlementLimit>;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isEntitlementSource(value: unknown): value is EntitlementSource {
  return typeof value === 'string' && (ENTITLEMENT_SOURCES as readonly string[]).includes(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidLimit(value: unknown): value is EntitlementLimit {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const limit = value as Record<string, unknown>;
  return isNonEmptyString(limit.key) && isFiniteNumber(limit.value);
}

function isValidLimits(value: unknown): value is ReadonlyArray<EntitlementLimit> | undefined {
  if (value === undefined) return true;
  return Array.isArray(value) && value.every(isValidLimit);
}

function normalizeKey(value: unknown): string | null {
  if (!isNonEmptyString(value)) return null;
  return value.trim();
}

function isValidRecord(value: unknown): value is EntitlementRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    isNonEmptyString(record.planCode) &&
    isNonEmptyString(record.featureKey) &&
    typeof record.enabled === 'boolean' &&
    isEntitlementSource(record.source) &&
    isValidLimits(record.limits)
  );
}

function denied(
  planCode: string,
  featureKey: string,
  reason: Exclude<EntitlementEvaluationReason, 'entitled'>,
  record?: EntitlementRecord
): EntitlementEvaluationResult {
  return {
    planCode,
    featureKey,
    entitled: false,
    enabled: false,
    reason,
    ...(record && isEntitlementSource(record.source) ? { source: record.source } : {}),
    ...(record && isValidLimits(record.limits) && record.limits !== undefined ? { limits: record.limits } : {})
  };
}

export function evaluateEntitlement(input: EntitlementEvaluationInput): EntitlementEvaluationResult {
  const planCode = normalizeKey((input as { planCode?: unknown })?.planCode);
  const featureKey = normalizeKey((input as { featureKey?: unknown })?.featureKey);
  if (!planCode || !featureKey) {
    return denied(planCode ?? '', featureKey ?? '', 'invalid_input');
  }

  const entitlements = (input as { entitlements?: unknown })?.entitlements;
  if (!Array.isArray(entitlements)) {
    return denied(planCode, featureKey, 'invalid_input');
  }

  const planRecords: EntitlementRecord[] = [];
  for (const entry of entitlements) {
    if (!isValidRecord(entry)) {
      // A malformed record for the requested plan/feature is fail-closed.
      const maybe = entry as Record<string, unknown> | null | undefined;
      const entryPlan = normalizeKey(maybe?.planCode);
      const entryFeature = normalizeKey(maybe?.featureKey);
      if (entryPlan === planCode && entryFeature === featureKey) {
        return denied(planCode, featureKey, 'invalid_record');
      }
      continue;
    }
    if (entry.planCode.trim() === planCode) {
      planRecords.push({ ...entry, planCode: entry.planCode.trim(), featureKey: entry.featureKey.trim() });
    }
  }

  if (planRecords.length === 0) {
    return denied(planCode, featureKey, 'unknown_plan');
  }

  const matches = planRecords.filter((record) => record.featureKey === featureKey);
  if (matches.length === 0) {
    return denied(planCode, featureKey, 'unknown_feature');
  }
  if (matches.length > 1) {
    // Ambiguous duplicate definitions must not grant access.
    return denied(planCode, featureKey, 'invalid_record');
  }

  const record = matches[0];
  if (record.enabled !== true) {
    return denied(planCode, featureKey, 'disabled', record);
  }

  return {
    planCode,
    featureKey,
    entitled: true,
    enabled: true,
    reason: 'entitled',
    source: record.source,
    ...(record.limits !== undefined ? { limits: record.limits } : {})
  };
}
