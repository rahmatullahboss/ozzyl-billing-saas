import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {g13Import,g13Match,g13Reversal,statementDigest,evaluateG13Match,
  type G13Match,type G13Source,type G13Line} from './g13-reconciliation-contract.js';

const uuid=z.string().uuid();
const shopParams=z.strictObject({shopId:uuid});
const batchParams=shopParams.extend({importId:uuid});
const matchParams=shopParams.extend({matchId:uuid});
const candidateParams=shopParams.extend({statementLineId:uuid});
const exceptionsQuery=z.strictObject({
  limit:z.coerce.number().int().min(1).max(50).optional(),
  offset:z.coerce.number().int().min(0).max(500).optional()
});
const KEY=/^[A-Za-z0-9_-]{16,100}$/;
function fail(status:number,code:string,message:string):never{
  throw new HttpError(status,code,message);
}
async function requireOwner(request:FastifyRequest,shopId:string,write=false):Promise<ShopActor>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন প্রয়োজন');
  const actor=await shopActor(request,shopId);
  if(!actor||actor.role!=='OWNER')fail(403,'OWNER_ONLY','শুধু দোকানের মালিক reconciliation দেখতে পারবেন');
  if(write&&!activeSubscription(actor))fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন সক্রিয় নয়');
  return actor;
}
async function recheckOwner(tx:PoolClient,actor:ShopActor,write:boolean){
  const r=await tx.query(`SELECT m.active,m.role,m.invite_revoked_at,
    s.active_until,s.subscription_mode,s.subscription_disabled_at
    FROM shops s JOIN memberships m ON m.shop_id=s.id AND m.user_id=$2
    WHERE s.id=$1`+(write?' FOR SHARE OF s,m':''),
    [actor.shopId,actor.id]);
  const x=r.rows[0];
  if(!x||!x.active||x.invite_revoked_at||x.role!=='OWNER')
    fail(403,'OWNER_ONLY','মালিকের অনুমতি প্রত্যাহার করা হয়েছে');
  if(write&&(x.subscription_disabled_at||
    (x.subscription_mode!=='ONGOING'&&new Date(x.active_until).getTime()<=Date.now())))
    fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন সক্রিয় নয়');
}
function idemKey(request:FastifyRequest):string{
  const v=request.headers['idempotency-key'];
  if(typeof v!=='string'||!KEY.test(v))fail(422,'IDEMPOTENCY_REQUIRED','নিরাপদ Request ID দিন');
  return v;
}
async function once<T extends object>(tx:PoolClient,actor:ShopActor,key:string,
  operation:'IMPORT'|'MATCH'|'REVERSE',payload:unknown,handler:()=>Promise<T>)
  :Promise<T&{replayed:boolean}>{
  const action='G13_'+operation;
  const hash=createHash('sha256').update(JSON.stringify({operation,payload})).digest('hex');
  const inserted=await tx.query(`INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash)
    VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING idem_key`,
    [actor.shopId,action,key,hash]);
  const r=await tx.query(`SELECT request_hash,response_json FROM idempotency_keys
    WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE`,
    [actor.shopId,action,key]);
  if(r.rows[0]?.request_hash!==hash)fail(409,'IDEMPOTENCY_MISMATCH','একই Request ID-তে ভিন্ন তথ্য');
  if(!inserted.rowCount){
    if(r.rows[0].response_json!==null)return {...r.rows[0].response_json,replayed:true};
    fail(409,'IDEMPOTENCY_PENDING','আগের অনুরোধ অসম্পূর্ণ');
  }
  const result=await handler();
  await tx.query(`UPDATE idempotency_keys SET response_json=$4::jsonb
    WHERE shop_id=$1 AND action=$2 AND idem_key=$3`,
    [actor.shopId,action,key,JSON.stringify(result)]);
  return {...result,replayed:false};
}
async function audit(tx:PoolClient,actor:ShopActor,action:string,id:string,detail:object){
  await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
    VALUES($1,$2,$3,$4,$5::jsonb)`,
    [actor.shopId,actor.id,action,id,JSON.stringify(detail)]);
}
type StatementRow={
 id:string;reference:string;amountMinor:string;feeMinor:string;direction:'IN'|'OUT';entryKind:'POSTED'|'PENDING'|'PARTIAL'|'FAILED'|'REVERSAL';
 reversesReference:string|null;settledOn:string;rail:'BANK'|'MOBILE';
 providerCode:string;accountLabel:string;
};
async function statementLine(tx:PoolClient,shopId:string,id:string,lock=false):Promise<StatementRow>{
  const r=await tx.query<StatementRow>(`SELECT l.id,l.provider_reference AS reference,
    l.amount_minor::text AS "amountMinor",l.fee_minor::text AS "feeMinor",l.direction,l.entry_kind AS "entryKind",
    l.reverses_reference AS "reversesReference",l.failure_code AS "failureCode",
    to_char(l.settled_on,'YYYY-MM-DD') AS "settledOn",
    i.rail,i.provider_code AS "providerCode",i.account_label AS "accountLabel"
    FROM g13_statement_lines l JOIN g13_statement_imports i
      ON i.shop_id=l.shop_id AND i.id=l.import_id
    WHERE l.shop_id=$1 AND l.id=$2`,
    [shopId,id]);
  if(!r.rowCount)fail(404,'STATEMENT_LINE_NOT_FOUND','Statement line পাওয়া যায়নি');
  return r.rows[0];
}
const sourceSql:Record<G13Match['sourceKind'],string>={
  INVOICE_PAYMENT:`SELECT method,reference,amount_minor::text AS "amountMinor",
    to_char(COALESCE(received_on,(received_at AT TIME ZONE 'Asia/Dhaka')::date),
      'YYYY-MM-DD') AS "eventOn"
    FROM invoice_payments WHERE shop_id=$1 AND id=$2`,
  REFUND_RECORD:`SELECT method,reference,amount_minor::text AS "amountMinor",
    to_char((recorded_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS "eventOn"
    FROM refund_records WHERE shop_id=$1 AND id=$2`,
  EXPENSE_PAYMENT:`SELECT method,reference,amount_minor::text AS "amountMinor",
    to_char(paid_on,'YYYY-MM-DD') AS "eventOn"
    FROM expense_payments WHERE shop_id=$1 AND id=$2`,
  SUPPLIER_PAYMENT:`SELECT method,reference,amount_minor::text AS "amountMinor",
    to_char((recorded_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS "eventOn"
    FROM purchase_supplier_payments WHERE shop_id=$1 AND id=$2`,
  SUPPLIER_REFUND_RECEIPT:`SELECT method,reference,amount_minor::text AS "amountMinor",
    to_char((received_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS "eventOn"
    FROM purchase_supplier_refund_receipts WHERE shop_id=$1 AND id=$2`
};
async function evaluate(tx:PoolClient,shopId:string,body:G13Match,lock=false){
  const line=await statementLine(tx,shopId,body.statementLineId,lock);
  if(BigInt(body.amountMinor)!==BigInt(line.amountMinor))
    fail(409,'RECONCILIATION_AMOUNT_MISMATCH','Submitted amount must equal immutable statement amount');
  const source=await tx.query(sourceSql[body.sourceKind],
    [shopId,body.sourceId]);
  if(!source.rowCount)fail(404,'SOURCE_NOT_FOUND','এই দোকানের financial source পাওয়া যায়নি');
  const count=await tx.query<{n:string}>(`SELECT COUNT(*)::text n
    FROM g13_statement_lines l JOIN g13_statement_imports i
      ON i.shop_id=l.shop_id AND i.id=l.import_id
    WHERE l.shop_id=$1 AND i.provider_code=$2 AND i.rail=$3
      AND i.account_label=$4 AND l.entry_kind='POSTED'
      AND upper(btrim(l.provider_reference))=upper(btrim($5))`,
    [shopId,line.providerCode,line.rail,line.accountLabel,line.reference]);
  const reversed=await tx.query(`SELECT 1 FROM g13_statement_lines l
    JOIN g13_statement_imports i ON i.shop_id=l.shop_id AND i.id=l.import_id
    WHERE l.shop_id=$1 AND i.provider_code=$2 AND i.rail=$3 AND i.account_label=$4
      AND l.entry_kind='REVERSAL'
      AND upper(btrim(l.reverses_reference))=upper(btrim($5)) LIMIT 1`,
    [shopId,line.providerCode,line.rail,line.accountLabel,line.reference]);
  const record=source.rows[0] as Omit<G13Source,'kind'|'id'>;
  const result=evaluateG13Match({
    reference:line.reference,direction:line.direction,entryKind:line.entryKind,
    reversesReference:line.reversesReference,amountMinor:line.amountMinor,
    feeMinor:line.feeMinor,settledOn:line.settledOn
  } satisfies G13Line,line.rail,{
    ...record,kind:body.sourceKind,id:body.sourceId
  },BigInt(count.rows[0].n)>1n);
  return {...result,eligible:result.eligible&&!reversed.rowCount,
    reason:reversed.rowCount?'REVERSAL':result.reason,
    sourceEventOn:record.eventOn,settledOn:line.settledOn,
    evidenceClass:'OPERATOR_IMPORTED_UNVERIFIED' as const};
}
function pgGuard(error:unknown):never{
  const code=(error as {code?:string})?.code;
  if(code==='23505')fail(409,'RECONCILIATION_DUPLICATE','এই evidence বা source আগে match হয়েছে');
  if(code==='23514')fail(409,'RECONCILIATION_CONFLICT','Statement বা financial source মিলছে না');
  if(code==='23503')fail(422,'RECONCILIATION_SOURCE_INVALID','অন্য দোকানের বা অনুপস্থিত evidence');
  if(code==='42501')fail(403,'RECONCILIATION_DENIED','অধিকার নেই');
  throw error;
}
export function registerG13ReconciliationRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/reconciliation/statements',async request=>{
    const {shopId}=shopParams.parse(request.params),actor=await requireOwner(request,shopId);
    return scopedTx(shopId,async tx=>{
      await recheckOwner(tx,actor,false);
      const r=await tx.query(`SELECT i.id,i.provider_code AS "providerCode",i.rail,
        i.account_label AS "accountLabel",i.statement_sha256 AS "statementSha256",
        to_char(i.period_start,'YYYY-MM-DD') AS "periodStart",
        to_char(i.period_end,'YYYY-MM-DD') AS "periodEnd",
        i.imported_at AS "importedAt",i.evidence_class AS "evidenceClass",
        (SELECT count(*)::int FROM g13_statement_lines l WHERE l.shop_id=i.shop_id
          AND l.import_id=i.id) AS "lineCount"
        FROM g13_statement_imports i WHERE i.shop_id=$1
        ORDER BY i.imported_at DESC,i.id DESC LIMIT 50`,[shopId]);
      return {statements:r.rows,providerVerified:false,autoTransferEnabled:false};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  // Read-only Owner exception queue. This is NOT a provider-confirmed settlement
  // dashboard; the evidence remains operator supplied. Cap the scan to 50 latest
  // imported batches, and compute duplicate/reversal state across ALL imports.
  app.get('/api/shops/:shopId/reconciliation/exceptions',async request=>{
    const {shopId}=shopParams.parse(request.params);
    const actor=await requireOwner(request,shopId);
    const {limit=25,offset=0}=exceptionsQuery.parse(request.query);
    return scopedTx(shopId,async tx=>{
      await recheckOwner(tx,actor,false);
      const q=await tx.query(`WITH recent_imports AS MATERIALIZED (
          SELECT id,shop_id,provider_code,rail,account_label,imported_at
          FROM g13_statement_imports WHERE shop_id=$1
          ORDER BY imported_at DESC,id DESC LIMIT 50
        ), classified AS (
          SELECT l.id AS "statementLineId",i.id AS "importId",
            l.row_no AS "rowNo",i.imported_at AS "importedAt",
            i.provider_code AS "providerCode",i.rail,
            i.account_label AS "accountLabel",l.provider_reference AS reference,
            l.direction,l.entry_kind AS "entryKind",
            l.reverses_reference AS "reversesReference",l.failure_code AS "failureCode",
            l.amount_minor::text AS "amountMinor",l.fee_minor::text AS "feeMinor",
            to_char(l.settled_on,'YYYY-MM-DD') AS "settledOn",
            m.id AS "matchId",m.source_kind AS "sourceKind",m.source_id AS "sourceId",
            d.reference_count AS "referenceOccurrenceCount",
            rv.reported_reversal AS "operatorReportedReversal",
            CASE
              WHEN l.entry_kind='REVERSAL' THEN 'REPORTED_REVERSAL_LINE'
              WHEN l.entry_kind='FAILED' THEN 'OPERATOR_REPORTED_FAILURE'
              WHEN l.entry_kind='PENDING' THEN 'OPERATOR_REPORTED_PENDING'
               WHEN l.entry_kind='PARTIAL' THEN 'OPERATOR_REPORTED_PARTIAL'
              WHEN rv.reported_reversal THEN 'REPORTED_REVERSAL_EXCEPTION'
              WHEN d.reference_count>1 THEN 'DUPLICATE_REFERENCE_EXCEPTION'
              WHEN m.id IS NOT NULL AND v.id IS NOT NULL THEN 'MATCH_REVERSED'
              WHEN m.id IS NOT NULL THEN 'MANUAL_MATCH_UNVERIFIED'
              ELSE 'UNMATCHED'
            END AS "reconciliationStatus"
          FROM recent_imports i JOIN g13_statement_lines l
            ON l.shop_id=i.shop_id AND l.import_id=i.id
          LEFT JOIN g13_match_events m ON m.shop_id=l.shop_id
            AND m.statement_line_id=l.id AND m.event_kind='MATCH'
          LEFT JOIN g13_match_events v ON v.shop_id=m.shop_id
            AND v.original_match_id=m.id AND v.event_kind='MATCH_REVERSED'
          LEFT JOIN LATERAL (
            SELECT count(*)::int AS reference_count
            FROM g13_statement_lines l2 JOIN g13_statement_imports i2
              ON i2.shop_id=l2.shop_id AND i2.id=l2.import_id
            WHERE l2.shop_id=l.shop_id AND i2.provider_code=i.provider_code
              AND i2.rail=i.rail AND i2.account_label=i.account_label
              AND l2.entry_kind='POSTED'
              AND upper(btrim(l2.provider_reference))=upper(btrim(l.provider_reference))
          ) d ON true
          LEFT JOIN LATERAL (
            SELECT EXISTS(SELECT 1 FROM g13_statement_lines l2
              JOIN g13_statement_imports i2
                ON i2.shop_id=l2.shop_id AND i2.id=l2.import_id
              WHERE l2.shop_id=l.shop_id AND i2.provider_code=i.provider_code
                AND i2.rail=i.rail AND i2.account_label=i.account_label
                AND l2.entry_kind='REVERSAL'
                AND upper(btrim(l2.reverses_reference))=upper(btrim(l.provider_reference))
            ) AS reported_reversal
          ) rv ON true
        )
        SELECT * FROM classified
        WHERE "reconciliationStatus"<>'MANUAL_MATCH_UNVERIFIED'
        ORDER BY "importedAt" DESC,"importId" DESC,"rowNo" DESC
        LIMIT $2 OFFSET $3`,[shopId,limit+1,offset]);
      return {exceptions:q.rows.slice(0,limit),hasMore:q.rows.length>limit,
        limit,offset,scope:'LATEST_50_IMPORTED_STATEMENTS',
        evidenceClass:'OPERATOR_IMPORTED_UNVERIFIED',
        providerVerified:false,settlementConfirmed:false,payoutExecuted:false};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/reconciliation/statements/:importId',async request=>{
    const {shopId,importId}=batchParams.parse(request.params);
    const actor=await requireOwner(request,shopId);
    return scopedTx(shopId,async tx=>{
      await recheckOwner(tx,actor,false);
      const b=await tx.query(`SELECT id,provider_code AS "providerCode",rail,
        account_label AS "accountLabel",statement_sha256 AS "statementSha256",
        to_char(period_start,'YYYY-MM-DD') AS "periodStart",
        to_char(period_end,'YYYY-MM-DD') AS "periodEnd",imported_at AS "importedAt",
        evidence_class AS "evidenceClass"
        FROM g13_statement_imports WHERE shop_id=$1 AND id=$2`,[shopId,importId]);
      if(!b.rowCount)fail(404,'STATEMENT_NOT_FOUND','Statement পাওয়া যায়নি');
      const lines=await tx.query(`SELECT l.id,l.row_no AS "rowNo",
        l.provider_reference AS reference,l.direction,l.entry_kind AS "entryKind",
        l.reverses_reference AS "reversesReference",l.failure_code AS "failureCode",
        l.amount_minor::text AS "amountMinor",l.fee_minor::text AS "feeMinor",
         to_char(l.settled_on,'YYYY-MM-DD') AS "settledOn",
        m.id AS "matchId",m.source_kind AS "sourceKind",m.source_id AS "sourceId",
        (m.id IS NOT NULL AND v.id IS NULL AND NOT rv.reported_reversal
          AND d.reference_count=1) AS "activeManualMatch",
        rv.reported_reversal AS "operatorReportedReversal",
        d.reference_count AS "referenceOccurrenceCount",
        CASE
          WHEN l.entry_kind='REVERSAL' THEN 'REPORTED_REVERSAL_LINE'
          WHEN l.entry_kind='FAILED' THEN 'OPERATOR_REPORTED_FAILURE'
          WHEN l.entry_kind='PENDING' THEN 'OPERATOR_REPORTED_PENDING'
               WHEN l.entry_kind='PARTIAL' THEN 'OPERATOR_REPORTED_PARTIAL'
          WHEN rv.reported_reversal THEN 'REPORTED_REVERSAL_EXCEPTION'
          WHEN d.reference_count>1 THEN 'DUPLICATE_REFERENCE_EXCEPTION'
          WHEN m.id IS NOT NULL AND v.id IS NOT NULL THEN 'MATCH_REVERSED'
          WHEN m.id IS NOT NULL THEN 'MANUAL_MATCH_UNVERIFIED'
          ELSE 'UNMATCHED'
        END AS "reconciliationStatus"
        FROM g13_statement_lines l
        LEFT JOIN g13_match_events m ON m.shop_id=l.shop_id AND m.statement_line_id=l.id
          AND m.event_kind='MATCH'
        LEFT JOIN g13_match_events v ON v.shop_id=m.shop_id AND v.original_match_id=m.id
          AND v.event_kind='MATCH_REVERSED'
        LEFT JOIN LATERAL (
          SELECT EXISTS(SELECT 1 FROM g13_statement_lines l2
            JOIN g13_statement_imports i2 ON i2.shop_id=l2.shop_id AND i2.id=l2.import_id
            WHERE l2.shop_id=l.shop_id AND i2.provider_code=$3 AND i2.rail=$4
              AND i2.account_label=$5 AND l2.entry_kind='REVERSAL'
              AND upper(btrim(l2.reverses_reference))=upper(btrim(l.provider_reference))
          ) AS reported_reversal
        ) rv ON true
        LEFT JOIN LATERAL (
          SELECT count(*)::int AS reference_count FROM g13_statement_lines l2
            JOIN g13_statement_imports i2 ON i2.shop_id=l2.shop_id AND i2.id=l2.import_id
            WHERE l2.shop_id=l.shop_id AND i2.provider_code=$3 AND i2.rail=$4
              AND i2.account_label=$5 AND l2.entry_kind='POSTED'
              AND upper(btrim(l2.provider_reference))=upper(btrim(l.provider_reference))
        ) d ON true
        WHERE l.shop_id=$1 AND l.import_id=$2 ORDER BY l.row_no`,
        [shopId,importId,b.rows[0].providerCode,b.rows[0].rail,b.rows[0].accountLabel]);
      return {statement:b.rows[0],lines:lines.rows,providerVerified:false,
        matchStatus:'OPERATOR_STATEMENT_ONLY'};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/reconciliation/statements',
    {config:{rateLimit:{max:10,timeWindow:'1 hour'}}},async(request,reply)=>{
      const {shopId}=shopParams.parse(request.params),actor=await requireOwner(request,shopId,true);
      const body=g13Import.parse(request.body),key=idemKey(request),digest=statementDigest(body);
      try{
        const result=await scopedTx(shopId,async tx=>{
          await recheckOwner(tx,actor,true);
          return once(tx,actor,key,'IMPORT',body,async()=>{
            const r=await tx.query(`INSERT INTO g13_statement_imports(
              shop_id,provider_code,rail,account_label,statement_sha256,
              period_start,period_end,imported_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
              RETURNING id,imported_at AS "importedAt"`,
              [shopId,body.providerCode,body.rail,body.accountLabel,
                digest,body.periodStart,body.periodEnd,actor.id]);
            const importId=r.rows[0].id as string;
            for(const [index,line] of body.lines.entries()){
              await tx.query(`INSERT INTO g13_statement_lines(shop_id,import_id,row_no,
                provider_reference,direction,entry_kind,reverses_reference,failure_code,amount_minor,fee_minor,settled_on)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
                [shopId,importId,index+1,line.reference,line.direction,line.entryKind,
                  line.reversesReference,line.failureCode??null,line.amountMinor,line.feeMinor,line.settledOn]);
            }
            await audit(tx,actor,'G13_STATEMENT_IMPORTED',importId,{
              providerCode:body.providerCode,rail:body.rail,accountLabel:body.accountLabel,
              statementSha256:digest,rowCount:body.lines.length,
              evidenceClass:'OPERATOR_IMPORTED_UNVERIFIED'});
            return {importId,importedAt:r.rows[0].importedAt,
              lineCount:body.lines.length,statementSha256:digest,
              evidenceClass:'OPERATOR_IMPORTED_UNVERIFIED' as const,providerVerified:false as const,
              paymentPosted:false as const,payoutExecuted:false as const};
          });
        });
        return reply.code(result.replayed?200:201).send(result);
      }catch(e){return pgGuard(e);}
    });
  app.post('/api/shops/:shopId/reconciliation/preview',async request=>{
    const {shopId}=shopParams.parse(request.params),actor=await requireOwner(request,shopId);
    const body=g13Match.parse(request.body);
    return scopedTx(shopId,async tx=>{
      await recheckOwner(tx,actor,false);
      return evaluate(tx,shopId,body,false);
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/reconciliation/matches',
    {config:{rateLimit:{max:15,timeWindow:'1 hour'}}},async(request,reply)=>{
      const {shopId}=shopParams.parse(request.params),actor=await requireOwner(request,shopId,true);
      const body=g13Match.parse(request.body),key=idemKey(request);
      try{
        const result=await scopedTx(shopId,async tx=>{
          await recheckOwner(tx,actor,true);
          return once(tx,actor,key,'MATCH',body,async()=>{
            const preview=await evaluate(tx,shopId,body,true);
            if(!preview.eligible)fail(409,'RECONCILIATION_'+preview.reason,
              'Source, provider reference, rail, direction অথবা amount মিলছে না');
            const m=await tx.query(`INSERT INTO g13_match_events(shop_id,statement_line_id,
              source_kind,source_id,event_kind,amount_minor,reviewed_by,review_reason)
              VALUES($1,$2,$3,$4,'MATCH',$5,$6,$7)
              RETURNING id,reviewed_at AS "reviewedAt"`,
              [shopId,body.statementLineId,body.sourceKind,body.sourceId,
                body.amountMinor,actor.id,body.reviewReason]);
            const matchId=m.rows[0].id as string;
            await audit(tx,actor,'G13_MANUAL_MATCH_REVIEWED',matchId,{
              statementLineId:body.statementLineId,sourceKind:body.sourceKind,
              sourceId:body.sourceId,amountMinor:body.amountMinor,feeMinor:preview.feeMinor,
              sourceEventOn:preview.sourceEventOn,settledOn:preview.settledOn,
              crossDate:preview.crossDate,providerVerified:false});
            return {matchId,reviewedAt:m.rows[0].reviewedAt,
              amountMinor:body.amountMinor,feeMinor:preview.feeMinor,crossDate:preview.crossDate,
              evidenceClass:'MANUAL_MATCH_NOT_PROVIDER_VERIFIED' as const,
              providerVerified:false as const,paymentPosted:false as const,payoutExecuted:false as const};
          });
        });
        return reply.code(result.replayed?200:201).send(result);
      }catch(e){return pgGuard(e);}
    });
  app.post('/api/shops/:shopId/reconciliation/matches/:matchId/reverse',
    {config:{rateLimit:{max:10,timeWindow:'1 hour'}}},async(request,reply)=>{
      const {shopId,matchId}=matchParams.parse(request.params);
      const actor=await requireOwner(request,shopId,true);
      const body=g13Reversal.parse(request.body),key=idemKey(request);
      try{
        const result=await scopedTx(shopId,async tx=>{
          await recheckOwner(tx,actor,true);
          return once(tx,actor,key,'REVERSE',{matchId,...body},async()=>{
            const source=await tx.query(`SELECT * FROM g13_match_events
              WHERE shop_id=$1 AND id=$2 AND event_kind='MATCH'`,
              [shopId,matchId]);
            if(!source.rowCount)fail(404,'MATCH_NOT_FOUND','Match পাওয়া যায়নি');
            const x=source.rows[0];
            const r=await tx.query(`INSERT INTO g13_match_events(shop_id,statement_line_id,
              source_kind,source_id,event_kind,original_match_id,amount_minor,
              reviewed_by,review_reason)
              VALUES($1,$2,$3,$4,'MATCH_REVERSED',$5,$6,$7,$8)
              RETURNING id,reviewed_at AS "reviewedAt"`,
              [shopId,x.statement_line_id,x.source_kind,x.source_id,matchId,
                String(x.amount_minor),actor.id,body.reviewReason]);
            await audit(tx,actor,'G13_MANUAL_MATCH_REVERSED',r.rows[0].id,{
              originalMatchId:matchId,sourceKind:x.source_kind,sourceId:x.source_id,
              providerVerified:false});
            return {reversalId:r.rows[0].id,originalMatchId:matchId,
              reviewedAt:r.rows[0].reviewedAt,providerVerified:false as const,
              originalPaymentUnchanged:true as const};
          });
        });
        return reply.code(result.replayed?200:201).send(result);
      }catch(e){return pgGuard(e);}
    });
}
