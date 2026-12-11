export type BiMoneyBasis = 'integer_minor' | 'decimal_string' | 'count';
export type BiDateBasis =
  | 'issue_date_window'
  | 'recorded_event_date_window'
  | 'all_time_snapshot'
  | 'asia_dhaka_window'
  | 'accounting_period'
  | 'source_event_date';
export type BiSourceClass = 'operational' | 'posted_gl' | 'mixed_read_only';

export type BiMetricDefinition = {
  id: string;
  label: string;
  sourceClass: BiSourceClass;
  endpointOrModule: string;
  dateBasis: BiDateBasis;
  moneyBasis: BiMoneyBasis;
  ownerOnly: boolean;
  shopScoped: boolean;
  unknownNotZero: boolean;
  notes: string;
};

// Canonical dictionary for existing read-only BI/report anchors.
// This file does not compute money, does not grant access, and does not certify GL.
export const BI_METRIC_DICTIONARY: readonly BiMetricDefinition[] = [
  {
    id: 'sales.issued_posted_total',
    label: 'Issued posted sales total',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/reports',
    dateBasis: 'issue_date_window',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'POSTED invoices only; excludes void from issued total. Same repeatable-read snapshot as other report fields.'
  },
  {
    id: 'cashflow.recorded_collection_refund_net',
    label: 'Recorded collection/refund/net',
    sourceClass: 'operational',
    endpointOrModule: 'src/report-cashflow.ts',
    dateBasis: 'recorded_event_date_window',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Recorded evidence only; MANUAL_BANK/MANUAL_MOBILE are not provider-confirmed settlement. EXCHANGE_CREDIT is noncash and excluded from net cash.'
  },
  {
    id: 'reports.events_csv',
    label: 'Owner event-date export',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/reports/events.csv',
    dateBasis: 'recorded_event_date_window',
    moneyBasis: 'decimal_string',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Exact BIGINT decimal strings; refund recorded evidence != provider settlement; internal allocation rows are distinct.'
  },
  {
    id: 'reports.snapshot_export_csv',
    label: 'Issue-date invoice snapshot export',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/reports/export.csv',
    dateBasis: 'issue_date_window',
    moneyBasis: 'decimal_string',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Invoice snapshot + movement snapshot from same PG snapshot.'
  },
  {
    id: 'analytics.retail_margin_verified',
    label: 'Retail margin/valuation (verified only)',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/retail/analytics/insights',
    dateBasis: 'asia_dhaka_window',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'POSTED only, net-of-discount allocation, partial returns subtracted. Unknown/missing cost remains unknown; EXCHANGE_CREDIT not revenue.'
  },
  {
    id: 'intelligence.product',
    label: 'Product intelligence',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/retail/product-intelligence',
    dateBasis: 'asia_dhaka_window',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Read-only owner report; no-data is not zero.'
  },
  {
    id: 'intelligence.customer',
    label: 'Customer intelligence',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/customers/intelligence',
    dateBasis: 'asia_dhaka_window',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Read-only owner report; repeatable-read semantics.'
  },
  {
    id: 'g16.branch_finance_summary',
    label: 'G16 branch finance summary',
    sourceClass: 'operational',
    endpointOrModule: 'src/branch/g16-reports.ts',
    dateBasis: 'source_event_date',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Canonical source-event parity; historical NULL branch is unattributed, never estimated. Finance visibility may be schema/policy gated.'
  },
  {
    id: 'gl.posted_journal_projection',
    label: 'Posted GL journal projection',
    sourceClass: 'posted_gl',
    endpointOrModule: 'src/retail/gl-journal-report.ts',
    dateBasis: 'accounting_period',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Read-only immutable posted journals only. Not certified general ledger; operational cash/sales outside GL entries must remain explicit.'
  },
  {
    id: 'ap.aging_outstanding_receipt_age',
    label: 'AP aging outstanding (receipt-age only)',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/ap-aging',
    dateBasis: 'all_time_snapshot',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Read-only outstanding = original-paid-AP offset; bucketed by receipt age. Due-date terms not modeled (UNKNOWN_RECEIPT_AGE_ONLY). Not GL posting/certified subledger.'
  },
  {
    id: 'ar.aging_outstanding_issue_date',
    label: 'AR aging outstanding (issue-date only)',
    sourceClass: 'operational',
    endpointOrModule: 'src/retail/ar-aging-contract.ts',
    dateBasis: 'all_time_snapshot',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Pure contract only (no endpoint yet). Outstanding bucketed by invoice issue-date age; due terms not modeled (UNKNOWN_TERMS_ISSUE_DATE_AGE_ONLY).'
  },
  {
    id: 'ap.supplier_ledger_read_only',
    label: 'Supplier ledger (read-only)',
    sourceClass: 'operational',
    endpointOrModule: '/api/shops/:shopId/suppliers/:supplierId/ledger',
    dateBasis: 'all_time_snapshot',
    moneyBasis: 'integer_minor',
    ownerOnly: true,
    shopScoped: true,
    unknownNotZero: true,
    notes: 'Read-only payable/payment/AP-offset ledger rows by supplier. Due-date terms not modeled (UNKNOWN_RECEIPT_AGE_ONLY). Not GL posting/certified subledger.'
  }
] as const;

export function getBiMetricDefinition(id: string): BiMetricDefinition | undefined {
  return BI_METRIC_DICTIONARY.find((metric) => metric.id === id);
}

export function listBiMetricDefinitions(): readonly BiMetricDefinition[] {
  return BI_METRIC_DICTIONARY;
}

export function assertBiMetricDictionaryUnique(ids: readonly string[] = BI_METRIC_DICTIONARY.map((m) => m.id)): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Error(`BI_METRIC_DICTIONARY_DUPLICATE:${id}`);
    seen.add(id);
  }
}

export const BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE = {
  reports: '/api/shops/:shopId/reports',
  'report-cashflow': 'src/report-cashflow.ts',
  'report-event-export': '/api/shops/:shopId/reports/events.csv',
  'retail-analytics': '/api/shops/:shopId/retail/analytics/insights',
  'product-intelligence': '/api/shops/:shopId/retail/product-intelligence',
  'customer-intelligence': '/api/shops/:shopId/customers/intelligence',
  'g16-finance': 'src/branch/g16-reports.ts',
  'gl-journal-report': 'src/retail/gl-journal-report.ts',
  'ap-aging': '/api/shops/:shopId/ap-aging',
  'ar-aging': 'src/retail/ar-aging-contract.ts',
  'supplier-ledger': '/api/shops/:shopId/suppliers/:supplierId/ledger'
} as const;

export type BiKnownAnchor = keyof typeof BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE;

export function getBiMetricDefinitionByEndpointOrModule(
  endpointOrModule: string
): BiMetricDefinition | undefined {
  return BI_METRIC_DICTIONARY.find((metric) => metric.endpointOrModule === endpointOrModule);
}

export function assertBiMetricDictionaryCoverage(
  anchors: readonly BiKnownAnchor[] = Object.keys(BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE) as BiKnownAnchor[],
  anchorMap: Readonly<Record<string, string>> = BI_KNOWN_ANCHOR_ENDPOINT_OR_MODULE
): void {
  for (const anchor of anchors) {
    const endpointOrModule = anchorMap[anchor];
    const metric = endpointOrModule ? getBiMetricDefinitionByEndpointOrModule(endpointOrModule) : undefined;
    if (!metric) {
      throw new Error(`BI_METRIC_DICTIONARY_MISSING_ANCHOR:${anchor}:${endpointOrModule ?? ''}`);
    }
  }
}
