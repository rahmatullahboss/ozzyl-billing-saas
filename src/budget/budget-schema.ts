import {z} from 'zod';
export const BUDGET_STATUSES = ['draft','active','closed'] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{
  const [y,m,d]=v.split('-').map(Number);
  if(!y||!m||!d) return false; return new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10)===v;
}, 'Invalid calendar date');
export const budgetPlanCreateSchema = z.strictObject({
  shopId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  periodStart: isoDate,
  periodEnd: isoDate,
  amountMinor: z.number().int().safe().min(0).max(1_000_000_000_000),
  status: z.enum(BUDGET_STATUSES),
  note: z.string().trim().min(1).max(300).optional(),
}).refine(v=>v.periodEnd>=v.periodStart,{message:'periodEnd must be >= periodStart',path:['periodEnd']});
export type BudgetPlanCreate = z.infer<typeof budgetPlanCreateSchema>;
export type BudgetPlan = {id:string;shopId:string;name:string;periodStart:string;periodEnd:string;amountMinor:number;status:(typeof BUDGET_STATUSES)[number];note:string|null};
