export type SupplierStatementKind = 'PAYABLE_CHARGE' | 'SUPPLIER_PAYMENT' | 'AP_OFFSET';

export type SupplierStatementPayableRow = {
  payableId: string;
  eventDate: string; // YYYY-MM-DD
  originalMinor: number;
  orderId?: string;
  receiptId?: string;
};

export type SupplierStatementPaymentRow = {
  paymentId: string;
  payableId: string;
  eventDate: string;
  amountMinor: number;
  method?: string;
  reference?: string | null;
};

export type SupplierStatementReturnAllocationRow = {
  allocationId: string;
  payableId: string;
  eventDate: string;
  apOffsetMinor: number;
  returnId?: string;
};

export type SupplierStatementLine = {
  seq: number;
  eventDate: string;
  kind: SupplierStatementKind;
  sourceId: string;
  payableId: string;
  debitMinor: number;
  creditMinor: number;
  runningDueMinor: number;
  orderId?: string;
  receiptId?: string;
  returnId?: string;
  method?: string;
  reference?: string | null;
};

export type SupplierStatement = {
  supplierId: string;
  asOfDate: string | null;
  openingDueMinor: number;
  totalChargeMinor: number;
  totalPaymentMinor: number;
  totalApOffsetMinor: number;
  closingDueMinor: number;
  lineCount: number;
  lines: SupplierStatementLine[];
};

export type BuildSupplierStatementInput = {
  supplierId: string;
  asOfDate?: string | null;
  openingDueMinor?: number;
  payables?: readonly SupplierStatementPayableRow[];
  payments?: readonly SupplierStatementPaymentRow[];
  allocations?: readonly SupplierStatementReturnAllocationRow[];
};

function parseIsoDate(value: string, label: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`SUPPLIER_STATEMENT_INVALID_DATE:${label}`);
  }
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) throw new Error(`SUPPLIER_STATEMENT_INVALID_DATE:${label}`);
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new Error(`SUPPLIER_STATEMENT_INVALID_DATE:${label}`);
  }
  return value;
}

function assertMinor(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new Error(`SUPPLIER_STATEMENT_INVALID_MINOR:${label}`);
  }
  return value;
}

function assertPositiveMinor(value: number, label: string): number {
  const n = assertMinor(value, label);
  if (n <= 0) throw new Error(`SUPPLIER_STATEMENT_NON_POSITIVE_MINOR:${label}`);
  return n;
}

function assertId(value: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`SUPPLIER_STATEMENT_MISSING_ID:${label}`);
  }
  return value;
}

const KIND_ORDER: Record<SupplierStatementKind, number> = {
  PAYABLE_CHARGE: 0,
  AP_OFFSET: 1,
  SUPPLIER_PAYMENT: 2,
};

type DraftLine = Omit<SupplierStatementLine, 'seq' | 'runningDueMinor'>;

export function buildSupplierStatement(input: BuildSupplierStatementInput): SupplierStatement {
  const supplierId = assertId(input.supplierId, 'supplierId');
  const asOfDate = input.asOfDate == null ? null : parseIsoDate(input.asOfDate, 'asOfDate');
  const openingDueMinor = assertMinor(input.openingDueMinor ?? 0, 'openingDueMinor');

  const payables = input.payables ?? [];
  const payments = input.payments ?? [];
  const allocations = input.allocations ?? [];

  const knownPayables = new Set<string>();
  const seenSource = new Set<string>();
  const drafts: DraftLine[] = [];

  for (let i = 0; i < payables.length; i++) {
    const row = payables[i];
    const payableId = assertId(row.payableId, `payables[${i}].payableId`);
    if (knownPayables.has(payableId)) throw new Error(`SUPPLIER_STATEMENT_DUPLICATE_PAYABLE:${payableId}`);
    knownPayables.add(payableId);
    const eventDate = parseIsoDate(row.eventDate, `payables[${i}].eventDate`);
    if (asOfDate && eventDate > asOfDate) throw new Error(`SUPPLIER_STATEMENT_DATE_AFTER_AS_OF:payables[${i}]`);
    drafts.push({
      eventDate,
      kind: 'PAYABLE_CHARGE',
      sourceId: payableId,
      payableId,
      debitMinor: assertPositiveMinor(row.originalMinor, `payables[${i}].originalMinor`),
      creditMinor: 0,
      orderId: row.orderId,
      receiptId: row.receiptId,
    });
  }

  for (let i = 0; i < payments.length; i++) {
    const row = payments[i];
    const paymentId = assertId(row.paymentId, `payments[${i}].paymentId`);
    const sourceKey = `SUPPLIER_PAYMENT:${paymentId}`;
    if (seenSource.has(sourceKey)) throw new Error(`SUPPLIER_STATEMENT_DUPLICATE_SOURCE:${sourceKey}`);
    seenSource.add(sourceKey);
    const payableId = assertId(row.payableId, `payments[${i}].payableId`);
    if (knownPayables.size > 0 && !knownPayables.has(payableId)) {
      throw new Error(`SUPPLIER_STATEMENT_UNKNOWN_PAYABLE:payments[${i}]:${payableId}`);
    }
    const eventDate = parseIsoDate(row.eventDate, `payments[${i}].eventDate`);
    if (asOfDate && eventDate > asOfDate) throw new Error(`SUPPLIER_STATEMENT_DATE_AFTER_AS_OF:payments[${i}]`);
    drafts.push({
      eventDate,
      kind: 'SUPPLIER_PAYMENT',
      sourceId: paymentId,
      payableId,
      debitMinor: 0,
      creditMinor: assertPositiveMinor(row.amountMinor, `payments[${i}].amountMinor`),
      method: row.method,
      reference: row.reference ?? null,
    });
  }

  for (let i = 0; i < allocations.length; i++) {
    const row = allocations[i];
    const allocationId = assertId(row.allocationId, `allocations[${i}].allocationId`);
    const sourceKey = `AP_OFFSET:${allocationId}`;
    if (seenSource.has(sourceKey)) throw new Error(`SUPPLIER_STATEMENT_DUPLICATE_SOURCE:${sourceKey}`);
    seenSource.add(sourceKey);
    const payableId = assertId(row.payableId, `allocations[${i}].payableId`);
    if (knownPayables.size > 0 && !knownPayables.has(payableId)) {
      throw new Error(`SUPPLIER_STATEMENT_UNKNOWN_PAYABLE:allocations[${i}]:${payableId}`);
    }
    const eventDate = parseIsoDate(row.eventDate, `allocations[${i}].eventDate`);
    if (asOfDate && eventDate > asOfDate) throw new Error(`SUPPLIER_STATEMENT_DATE_AFTER_AS_OF:allocations[${i}]`);
    drafts.push({
      eventDate,
      kind: 'AP_OFFSET',
      sourceId: allocationId,
      payableId,
      debitMinor: 0,
      creditMinor: assertPositiveMinor(row.apOffsetMinor, `allocations[${i}].apOffsetMinor`),
      returnId: row.returnId,
    });
  }

  drafts.sort((a, b) => {
    if (a.eventDate !== b.eventDate) return a.eventDate < b.eventDate ? -1 : 1;
    const ko = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    if (ko !== 0) return ko;
    if (a.sourceId !== b.sourceId) return a.sourceId < b.sourceId ? -1 : 1;
    return a.payableId < b.payableId ? -1 : a.payableId > b.payableId ? 1 : 0;
  });

  let running = openingDueMinor;
  let totalChargeMinor = 0;
  let totalPaymentMinor = 0;
  let totalApOffsetMinor = 0;
  const lines: SupplierStatementLine[] = drafts.map((d, idx) => {
    running = running + d.debitMinor - d.creditMinor;
    if (!Number.isInteger(running) || running < 0 || running > Number.MAX_SAFE_INTEGER) {
      throw new Error(`SUPPLIER_STATEMENT_INVALID_RUNNING_BALANCE:${d.kind}:${d.sourceId}`);
    }
    if (d.kind === 'PAYABLE_CHARGE') totalChargeMinor += d.debitMinor;
    if (d.kind === 'SUPPLIER_PAYMENT') totalPaymentMinor += d.creditMinor;
    if (d.kind === 'AP_OFFSET') totalApOffsetMinor += d.creditMinor;
    return { seq: idx + 1, ...d, runningDueMinor: running };
  });

  return {
    supplierId,
    asOfDate,
    openingDueMinor,
    totalChargeMinor,
    totalPaymentMinor,
    totalApOffsetMinor,
    closingDueMinor: running,
    lineCount: lines.length,
    lines,
  };
}
