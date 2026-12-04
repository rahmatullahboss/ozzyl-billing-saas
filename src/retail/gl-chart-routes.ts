import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';

/** V11-09: Owner-only nonposting CoA configuration. PostgreSQL does the
 * mandatory cryptographic Owner proof and revocation check a second time. */
const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid});
const code=z.string().regex(/^[A-Z][A-Z0-9.-]{1,23}$/);
const kind=z.enum(['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE']);
const body=z.strictObject({
  id:uuid,code,name:z.string().trim().min(2).max(120),
  kind,active:z.boolean(),
  expectedRevision:z.number().int().safe().min(0).max(9007199254740990)
});
const fiscalBody=z.strictObject({
  fiscalYearStartMonth:z.number().int().min(1).max(12),
  expectedRevision:z.number().int().safe().min(0).max(9007199254740990)
});
type FiscalRow={
  fiscalYearStartMonth:number;timezone:'Asia/Dhaka';
  cadence:'MONTHLY';revision:string;
};
type ChartRow={
  id:string;code:string;name:string;kind:z.infer<typeof kind>;
  active:boolean;revision:string;createdAt:string;updatedAt:string
};
function ownerToken(request:FastifyRequest){
  const raw=request.cookies[cookieName];
  if(!raw||raw.length>256)throw new HttpError(401,'G17_UNAUTHENTICATED','লগইন প্রয়োজন');
  return raw;
}
async function assertOwner(request:FastifyRequest,shopId:string){
  ownerToken(request);
  if(!await actorFromRequest(request))
    throw new HttpError(401,'G17_UNAUTHENTICATED','লগইন প্রয়োজন');
  const actor=await shopActor(request,shopId);
  if(!actor||actor.role!=='OWNER')
    throw new HttpError(403,'G17_OWNER_ONLY','Chart of Accounts শুধু দোকানের মালিক পরিচালনা করতে পারবেন');
  if(!activeSubscription(actor))
    throw new HttpError(403,'G17_SUBSCRIPTION_INACTIVE','সাবস্ক্রিপশন সক্রিয় নয়');
}
async function authTransaction<T>(request:FastifyRequest,shopId:string,
  fn:(tx:PoolClient)=>Promise<T>,readOnly=false){
  return scopedTx(shopId,async tx=>{
    await tx.query("SELECT set_config('app.g17_bearer_token',$1,true)",[ownerToken(request)]);
    return fn(tx);
  },readOnly?{isolation:'REPEATABLE READ',readOnly:true}:{});
}
const selected='id,code,name,kind,active,revision::text AS revision,'+
  'created_at AS "createdAt",updated_at AS "updatedAt"';
function errorMapping(error:unknown):never{
  const code=(error as {code?:string})?.code;
  if(code==='42501')throw new HttpError(403,'G17_OWNER_REVOKED','মালিকের সেশন/অনুমতি পরিবর্তিত হয়েছে');
  if(code==='23505')throw new HttpError(409,'G17_DUPLICATE_ACCOUNT','অন্য account-এর code/identity আগে থেকেই আছে');
  if(code==='40001')throw new HttpError(409,'G17_STALE_REVISION','অন্য পরিবর্তন আগে হয়েছে; তালিকা refresh করুন');
  if(code==='23514'||code==='22001'||code==='22003')
    throw new HttpError(422,'G17_INVALID_ACCOUNT','Account-এর তথ্য অনুমোদিত সীমার বাইরে');
  throw error;
}
export function registerGlChartRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/accounting/chart',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    try{
      const accounts=await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<ChartRow>(`SELECT ${selected}
          FROM public.g17_chart_accounts_list($1::uuid)`,[shopId]);
        return rows.rows;
      },true);
      return {
        mode:'CHART_CONFIG_ONLY' as const,
        noBalance:true as const,noJournalPosting:true as const,
        fiscalPeriodPolicyChecked:false as const,accounts
      };
    }catch(error){return errorMapping(error);}
  });
  app.post('/api/shops/:shopId/accounting/chart',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const input=body.parse(request.body);
    try{
      const account=await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<ChartRow>(`SELECT ${selected}
          FROM public.g17_chart_account_put($1::uuid,$2::uuid,$3::text,$4::text,
            $5::text,$6::boolean,$7::bigint)`,[
          shopId,input.id,input.code,input.name,input.kind,input.active,
          input.expectedRevision
        ]);
        if(rows.rowCount!==1)throw new Error('G17_CHART_INCONSISTENT');
        return rows.rows[0];
      });
      reply.code(input.expectedRevision===0?201:200);
      return {mode:'CHART_CONFIG_ONLY' as const,noBalance:true as const,
        noJournalPosting:true as const,account};
    }catch(error){return errorMapping(error);}
  });
  // V11-10: Calendar policy configuration only. Never changes financial
  // reporting filters or enables a financial posting/close workflow.
  app.get('/api/shops/:shopId/accounting/fiscal-calendar',
    {config:{rateLimit:{max:16,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    try{
      return await authTransaction(request,shopId,async tx=>{
        const rows=await tx.query<FiscalRow>(`SELECT
          fiscal_year_start_month AS "fiscalYearStartMonth",
          timezone_name AS timezone,period_cadence AS cadence,
          revision::text AS revision
          FROM public.g17_fiscal_policy_get($1::uuid)`,[shopId]);
        const date=await tx.query<{todayDhaka:string}>(`SELECT to_char(
          now() AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') AS "todayDhaka"`);
        return {mode:'FISCAL_CONFIG_ONLY' as const,configured:rows.rowCount===1,
          policy:rows.rows[0]??null,todayDhaka:date.rows[0].todayDhaka,
          canOpenPeriod:false as const,canClosePeriod:false as const,
          canPostJournal:false as const,financeReportsChanged:false as const};
      },true);
    }catch(error){return errorMapping(error);}
  });
  app.put('/api/shops/:shopId/accounting/fiscal-calendar',
    {config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async(request,reply)=>{
    reply.header('Cache-Control','private, no-store');
    const {shopId}=params.parse(request.params);
    await assertOwner(request,shopId);
    const input=fiscalBody.parse(request.body);
    try{
      const policy=await authTransaction(request,shopId,async tx=>{
        const r=await tx.query<FiscalRow>(`SELECT
          fiscal_year_start_month AS "fiscalYearStartMonth",
          timezone_name AS timezone,period_cadence AS cadence,
          revision::text AS revision
          FROM public.g17_fiscal_policy_put($1::uuid,$2::smallint,$3::bigint)`,
          [shopId,input.fiscalYearStartMonth,input.expectedRevision]);
        if(r.rowCount!==1)throw Error('G17_FISCAL_POLICY_INCONSISTENT');
        return r.rows[0];
      });
      return {mode:'FISCAL_CONFIG_ONLY' as const,policy,configured:true as const,
        canOpenPeriod:false as const,canClosePeriod:false as const,
        canPostJournal:false as const,financeReportsChanged:false as const};
    }catch(error){return errorMapping(error);}
  });
}
