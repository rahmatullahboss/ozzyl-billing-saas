import type {PoolClient} from 'pg';

/** Inspect the exact installed original evidence relations; absence is not
 * equivalent to zero previous exchanges. This does not admit or enable G10. */
export async function readG10SchemaReadiness(tx:PoolClient){
  const result=await tx.query<{allocation:boolean;cash_split:boolean;executor:boolean}>(`
    SELECT to_regclass('public.g10_exchange_allocations') IS NOT NULL AS allocation,
      to_regclass('public.g10_exchange_cash_refund_links') IS NOT NULL AS cash_split,
      to_regrole('ozzyl_exchange_writer') IS NOT NULL AS executor`);
  const row=result.rows[0];
  return {allocation:row?.allocation===true,cashSplit:row?.cash_split===true,executor:row?.executor===true};
}
export function requireG10AllocationSchema(schema:Awaited<ReturnType<typeof readG10SchemaReadiness>>){
  if(!schema.allocation||!schema.executor)
    throw Object.assign(new Error('G10 allocation schema not installed'),{statusCode:503,code:'G10_ALLOCATION_SCHEMA_UNAVAILABLE'});
}
export function requireG10CashSplitSchema(schema:Awaited<ReturnType<typeof readG10SchemaReadiness>>){
  requireG10AllocationSchema(schema);
  if(!schema.cashSplit)
    throw Object.assign(new Error('G10 cash split schema not installed'),{statusCode:503,code:'G10_CASH_SPLIT_SCHEMA_UNAVAILABLE'});
}
