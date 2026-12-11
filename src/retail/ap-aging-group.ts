import type {ApAgingSummary, ApAgingBucket} from './ap-aging-contract.js';

export type SupplierApAgingGroup = {
  supplierId: string;
  totalOutstandingMinor: number;
  buckets: Record<ApAgingBucket, number>;
  payableCount: number;
};

export function groupApAgingBySupplier(summary: ApAgingSummary): SupplierApAgingGroup[] {
  const map = new Map<string, SupplierApAgingGroup>();
  for (const row of summary.rows) {
    const g = map.get(row.supplierId) ?? {
      supplierId: row.supplierId,
      totalOutstandingMinor: 0,
      buckets: {CURRENT_0_30:0,DAYS_31_60:0,DAYS_61_90:0,DAYS_90_PLUS:0},
      payableCount: 0
    };
    g.totalOutstandingMinor += row.outstandingMinor;
    g.buckets[row.bucket] += row.outstandingMinor;
    g.payableCount += 1;
    map.set(row.supplierId, g);
  }
  return [...map.values()].sort((a,b)=>b.totalOutstandingMinor-a.totalOutstandingMinor || a.supplierId.localeCompare(b.supplierId));
}
