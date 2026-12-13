import {hrFinanceProjectionTx} from '../hr/finance-period-projection.js';
import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {budgetPlanCreateSchema, type BudgetPlan} from './budget-schema.js';

type Actor={shopId:string; id:string; role:string};
function forbidden():never{ const e:any=new Error('FORBIDDEN'); e.statusCode=403; e.code='FORBIDDEN'; throw e; }

function mapRow(r:any):BudgetPlan{
  return {id:String(r.id),shopId:String(r.shop_id),name:String(r.name),periodStart:String(r.period_start).slice(0,10),periodEnd:String(r.period_end).slice(0,10),amountMinor:Number(r.amount_minor),status:r.status,note:r.note==null?null:String(r.note)};
}

export async function createBudgetPlan(actor:Actor,input:unknown):Promise<BudgetPlan>{
  if(actor.role!=='OWNER') forbidden();
  const data=budgetPlanCreateSchema.parse({...(input as any), shopId:actor.shopId});
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `INSERT INTO budget_plans(shop_id,name,period_start,period_end,amount_minor,status,note)
       VALUES($1,$2,$3::date,$4::date,$5,$6,$7)
       RETURNING id,shop_id,name,period_start::text,period_end::text,amount_minor,status,note`,
      [actor.shopId,data.name,data.periodStart,data.periodEnd,data.amountMinor,data.status,data.note??null]
    );
    return mapRow(q.rows[0]);
  });
}

export async function listBudgetPlans(shopId:string):Promise<BudgetPlan[]>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const q=await tx.query(`SELECT id,shop_id,name,period_start::text,period_end::text,amount_minor,status,note FROM budget_plans WHERE shop_id=$1 ORDER BY period_start DESC,id DESC LIMIT 500`,[shopId]);
    return q.rows.map(mapRow);
  }, {isolation:'REPEATABLE READ',readOnly:true});
}

export type BudgetVsActual = {budgetId:string;name:string;periodStart:string;periodEnd:string;budgetMinor:number;actualExpenseMinor:number;varianceMinor:number;actualSource:'expenses_active_spent_on'|'expenses_and_reviewed_payroll';glCertified:false};

export async function getBudgetVsActual(shopId:string,budgetId:string,bearer?:string):Promise<BudgetVsActual>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const b=await tx.query(`SELECT id,name,period_start::text,period_end::text,amount_minor FROM budget_plans WHERE shop_id=$1 AND id=$2`,[shopId,budgetId]);
    if(!b.rows[0]){ const e:any=new Error('BUDGET_NOT_FOUND'); e.statusCode=404; e.code='BUDGET_NOT_FOUND'; throw e; }
    const row=b.rows[0];
    const a=await tx.query(
      `SELECT COALESCE(SUM(amount_minor),0)::bigint AS actual_minor
         FROM expenses
        WHERE shop_id=$1 AND status='ACTIVE' AND spent_on >= $2::date AND spent_on <= $3::date`,
      [shopId,row.period_start,row.period_end]
    );
    if(bearer)await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[bearer]);
    const payroll=await hrFinanceProjectionTx(tx,shopId,row.period_start,row.period_end);
    const actualExact=payroll?BigInt(payroll.combinedExpenseMinor):BigInt(a.rows[0]?.actual_minor??0);
    const budgetExact=BigInt(row.amount_minor),varianceExact=budgetExact-actualExact;
    if([actualExact,budgetExact,varianceExact].some(n=>n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER)))throw Object.assign(new Error('BUDGET_AMOUNT_OVERFLOW'),{statusCode:409,code:'BUDGET_AMOUNT_OVERFLOW'});
    const actual=Number(actualExact),budgetMinor=Number(budgetExact);
    return {budgetId:String(row.id),name:String(row.name),periodStart:String(row.period_start).slice(0,10),periodEnd:String(row.period_end).slice(0,10),budgetMinor,actualExpenseMinor:actual,varianceMinor:budgetMinor-actual,actualSource:payroll?'expenses_and_reviewed_payroll':'expenses_active_spent_on',glCertified:false};
  }, {readOnly:true});
}
