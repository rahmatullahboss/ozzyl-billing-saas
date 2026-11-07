export const FINANCE_INVARIANT_SQL: Readonly<Record<string,string>>;
export interface FinanceIntegrityQueryable {
  query(sql:string):Promise<{rows:Array<{mismatches:number}>}>;
}
export function verifyRestoredFinanceIntegrity(
  client:FinanceIntegrityQueryable
):Promise<{integrityChecks:number;allZero:true}>;
