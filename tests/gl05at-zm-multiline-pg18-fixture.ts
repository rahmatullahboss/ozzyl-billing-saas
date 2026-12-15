/** GL05AT-ZM: independent multi-line, split-rounding, atomic PG18 QA fixture.
 * Called only inside the existing disposable GL05L owner-authenticated database.
 * All generated finance and stock rows are rolled back; no merchant source.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type pg from 'pg';

export async function runMultiLinePartialPairPg18(
 db:pg.Client,shop:string,actor:string,product:string,
 location:string,branch:string,sourceEvidenceId:string,foreignShop:string,
 discountMinor:0|10=0,paidMinor:0|200|500=0
):Promise<void>{
 const invoice=randomUUID(),handover=randomUUID(),netTotal=800-discountMinor;
 const lines=[
  {id:randomUUID(),handoverLine:randomUUID(),sale:randomUUID(),cost:randomUUID(),
   gross:401,originBefore:6,originAfter:4,assetBefore:140,assetAfter:100},
  {id:randomUUID(),handoverLine:randomUUID(),sale:randomUUID(),cost:randomUUID(),
   gross:399,originBefore:4,originAfter:2,assetBefore:100,assetAfter:60}
 ];
 const allDocs=[{id:randomUUID(),timestamp:'2020-05-04T08:10:00Z',
    amounts:discountMinor===0?[200,199]:[197,197],
    before:[2,3],asset:[60,80],total:discountMinor===0?399:394},
   {id:randomUUID(),timestamp:'2020-05-04T08:20:00Z',
    amounts:discountMinor===0?[201,200]:[198,198],
    before:[4,5],asset:[100,120],total:discountMinor===0?401:396}];
 const docs=paidMinor>0?allDocs.slice(0,1):allDocs;
 const paymentId=paidMinor>0?randomUUID():null;
 const post=(doc:string)=>db.query(
  'SELECT * FROM public.g17_post_tracked_partial_zero_tax_pair($1,$2,$3)',
  [shop,invoice,doc]);
 await db.query('BEGIN');
 try{
  await db.query(`INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,
   status,voided_at,tracked_order,discount_minor)
   VALUES($1,$2,'2020-05-04T08:00:00Z',$3,$4,'POSTED',NULL,true,$5)`,
   [invoice,shop,netTotal,paidMinor,discountMinor]);
  await db.query('UPDATE invoices SET issue_branch_id=$2 WHERE id=$1',[invoice,branch]);
  if(paymentId){
   await db.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,
      amount_minor,received_at,method,received_on,collected_branch_id)
     VALUES($1,$2,$3,$4,'2020-05-04T08:00:08Z','CASH','2020-05-04',$5)`,
     [paymentId,shop,invoice,paidMinor,branch]);
  }
  await db.query(`INSERT INTO invoice_handovers(id,shop_id,invoice_id,
   actor_user_id,handover_branch_id,handed_over_on,recorded_at)
   VALUES($1,$2,$3,$4,$5,'2020-05-04','2020-05-04T08:00:04Z')`,
   [handover,shop,invoice,actor,branch]);
  for(const [index,line] of lines.entries()){
   await db.query(`INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor,
    product_id,quantity,unit_code,requires_delivery,delivered_quantity,
    reserved_pieces,source_location_id,line_no)
    VALUES($1,$2,$3,$4,$5,2,'PCS',true,2,0,$6,$7)`,
    [line.id,shop,invoice,line.gross,product,location,index+1]);
   await db.query(`INSERT INTO invoice_handover_lines(id,shop_id,invoice_id,
    handover_id,invoice_line_id,quantity) VALUES($1,$2,$3,$4,$5,2)`,
    [line.handoverLine,shop,invoice,handover,line.id]);
   await db.query(`INSERT INTO stock_movements(id,shop_id,product_id,
    invoice_line_id,handover_line_id,location_id,actor_user_id,kind,
    before_pieces,after_pieces,delta_pieces,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,'SALE',$8,$9,-2,$10)`,
    [line.sale,shop,product,line.id,line.handoverLine,location,actor,
     line.originBefore,line.originAfter,
     `2020-05-04T08:00:0${5+index}Z`]);
   await db.query(`INSERT INTO location_stock_events(shop_id,product_id,
    source_kind,source_id,location_id,actor_user_id,
    before_physical_base,delta_physical_base,after_physical_base,
    before_reserved_base,delta_reserved_base,after_reserved_base)
    VALUES($1,$2,'HANDOVER',$3,$4,$5,$6,-2,$7,2,-2,0)`,
    [shop,product,line.handoverLine,location,actor,
     line.originBefore,line.originAfter]);
   await db.query(`INSERT INTO cogs_stock_events(id,shop_id,product_id,
    stock_movement_id,kind,invoice_line_id,recorded_at,valuation_version,
    on_hand_before,on_hand_after,physical_base,asset_before,asset_after,
    unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence)
    SELECT $1,$2,$3,$4,'SALE',$5,$6,2,$7,$8,-2,$9,$10,0,0,40,NULL,
     source_evidence FROM cogs_stock_events WHERE id=$11`,
    [line.cost,shop,product,line.sale,line.id,
     `2020-05-04T08:00:0${5+index}Z`,
     line.originBefore,line.originAfter,line.assetBefore,line.assetAfter,
     sourceEvidenceId]);
  }
  const original=(await db.query('SELECT * FROM public.g17_post_tracked_original_pair_engine($1,$2)',
   [shop,invoice])).rows[0];
  assert.equal(original.exact_replay,false,'MULTI_ORIGINAL_BOOKED_ONCE');
  assert.equal((await db.query('SELECT * FROM public.g17_post_tracked_original_pair_engine($1,$2)',
   [shop,invoice])).rows[0].exact_replay,true);
  const originalCost=await db.query(`SELECT debit_minor::text amount FROM gl_journal_entries
   WHERE shop_id=$1 AND source_kind='TRACKED_SALE_COGS_VERIFIED' AND source_id=$2`,
   [shop,invoice]);
  assert.equal(originalCost.rows[0].amount,'80','MULTI_LINE_ORIGINAL_COGS_80');
  if(paymentId){
   const payment=(await db.query(
    'SELECT * FROM public.g17_post_tracked_recorded_payment_private($1,$2)',
    [shop,paymentId])).rows[0];
   assert.equal(payment.exact_replay,false,'TRACKED_PAYMENT_FIRST_POST');
   assert.equal((await db.query(
    'SELECT * FROM public.g17_post_tracked_recorded_payment_private($1,$2)',
    [shop,paymentId])).rows[0].exact_replay,true,'TRACKED_PAYMENT_EXACT_REPLAY');
   const paymentJournal=await db.query(`SELECT debit_minor::text debit,
     credit_minor::text credit FROM gl_journal_entries
     WHERE shop_id=$1 AND source_kind='TRACKED_PAYMENT_RECORDED'
      AND source_id=$2`,[shop,invoice+':'+paymentId]);
   assert.deepEqual(paymentJournal.rows[0],
    {debit:String(paidMinor),credit:String(paidMinor)});
  }

  for(const [docIndex,doc] of docs.entries()){
   await db.query(`INSERT INTO invoice_order_partial_returns(id,shop_id,
    invoice_id,credit_minor,refund_minor,recorded_at,actor_user_id)
    VALUES($1,$2,$3,$4,0,$5,$6)`,
    [doc.id,shop,invoice,doc.total,doc.timestamp,actor]);
   for(const [lineIndex,line] of lines.entries()){
    const move=randomUUID(),cost=randomUUID(),credit=doc.amounts[lineIndex];
    const before=doc.before[lineIndex],assetBefore=doc.asset[lineIndex];
    await db.query(`INSERT INTO invoice_order_partial_return_lines(shop_id,
     invoice_id,partial_return_id,invoice_line_id,restocked_pieces,
     received_quantity,unhanded_quantity,credit_minor,inspected,restockable,
     quantity,released_pieces)
     VALUES($1,$2,$3,$4,1,1,0,$5,true,true,1,0)`,
     [shop,invoice,doc.id,line.id,credit]);
    const eventTime=`2020-05-04T08:${docIndex===0?'10':'20'}:0${lineIndex+1}Z`;
    await db.query(`INSERT INTO stock_movements(id,shop_id,product_id,
     invoice_line_id,order_partial_return_id,location_id,actor_user_id,
     kind,before_pieces,after_pieces,delta_pieces,created_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,'RETURN',$8,$9,1,$10)`,
     [move,shop,product,line.id,doc.id,location,actor,before,before+1,eventTime]);
    await db.query(`INSERT INTO location_stock_events(shop_id,product_id,
     source_kind,source_id,location_id,actor_user_id,
     before_physical_base,delta_physical_base,after_physical_base,
     before_reserved_base,delta_reserved_base,after_reserved_base)
     VALUES($1,$2,'RETURN',$3,$4,$5,$6,1,$7,0,0,0)`,
     [shop,product,move,location,actor,before,before+1]);
    await db.query(`INSERT INTO cogs_stock_events(id,shop_id,product_id,
     stock_movement_id,kind,invoice_line_id,recorded_at,valuation_version,
     on_hand_before,on_hand_after,physical_base,asset_before,asset_after,
     unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence)
     SELECT $1,$2,$3,$4,'RETURN',$5,$6,2,$7,$8,1,$9,$10,0,0,20,NULL,
      source_evidence FROM cogs_stock_events WHERE id=$11`,
     [cost,shop,product,move,line.id,eventTime,before,before+1,
      assetBefore,assetBefore+20,line.cost]);
   }
   if(docIndex===0){
    // Fault injection occurs AFTER the physical COGS writer but BEFORE
    // Revenue/AR journal persistence. PostgreSQL must discard both entries.
    await db.query('SAVEPOINT zm_atomic_revenue_fault');
    await db.query(`CREATE FUNCTION public.zm_qa_reject_revenue_insert()
      RETURNS trigger LANGUAGE plpgsql AS $fault$
      BEGIN
       IF NEW.source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT'
       THEN RAISE EXCEPTION 'GL05AT_ZM_SYNTHETIC_REVENUE_INSERT_DENIED'
         USING ERRCODE='23514'; END IF;
       RETURN NEW;
      END $fault$`);
    await db.query(`CREATE TRIGGER zz_zm_qa_revenue_insert_fault
      BEFORE INSERT ON public.gl_journal_entries
      FOR EACH ROW EXECUTE FUNCTION public.zm_qa_reject_revenue_insert()`);
    await assert.rejects(post(doc.id),{code:'23514'},
      'REVENUE_FAILURE_MUST_ROLL_BACK_COGS');
    await db.query('ROLLBACK TO SAVEPOINT zm_atomic_revenue_fault');
    const absent=await db.query(`SELECT count(*)::int n FROM gl_journal_entries
      WHERE shop_id=$1 AND source_kind='TRACKED_PARTIAL_COGS_RESTORED'
       AND source_id=$2`,[shop,doc.id]);
    assert.equal(absent.rows[0].n,0,'COGS_AND_REVENUE_ATOMIC_ROLLBACK');
   }
   if(paidMinor===500){
    await db.query('SAVEPOINT zp_paid_over_credit');
    await assert.rejects(post(doc.id),{code:'23514'},
     'PARTIAL_CREDIT_CANNOT_EXCEED_UNPAID_RECEIVABLE');
    await db.query('ROLLBACK TO SAVEPOINT zp_paid_over_credit');
    assert.equal((await db.query(`SELECT count(*)::int n FROM gl_journal_entries
     WHERE shop_id=$1 AND source_kind IN ('TRACKED_PARTIAL_COGS_RESTORED',
       'TRACKED_PARTIAL_ZERO_TAX_CREDIT')
       AND source_id IN ($2,$3)`,
      [shop,doc.id,invoice+':'+doc.id])).rows[0].n,0,
      'FAILED_AR_CEILING_LEAVES_NO_COGS_OR_REVENUE_JOURNAL');
    return;
   }
   if(paidMinor>0&&paymentId){
    await db.query('SAVEPOINT zp_retroactive_payment_writer');
    await assert.rejects(db.query(
     'SELECT * FROM public.g17_post_tracked_recorded_payment_private($1,$2)',
     [shop,paymentId]),{code:'23514'},'AFTER_RETURN_PAYMENT_WRITER_NOT_ALLOWED');
    await db.query('ROLLBACK TO SAVEPOINT zp_retroactive_payment_writer');
   }
   const posted=(await post(doc.id)).rows[0];
   assert.equal(posted.exact_replay,false,
     'MULTI_LINE_'+docIndex+'_ATOMIC_FIRST_POST');
   assert.equal((await post(doc.id)).rows[0].exact_replay,true);
   const money=await db.query(`SELECT debit_minor::text debit,credit_minor::text credit,
     source_id FROM gl_journal_entries WHERE shop_id=$1 AND
     source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT' AND source_id=$2`,
     [shop,invoice+':'+doc.id]);
   assert.deepEqual(money.rows[0],{debit:String(doc.total),credit:String(doc.total),
    source_id:invoice+':'+doc.id});
   const cost=await db.query(`SELECT debit_minor::text debit,credit_minor::text credit
    FROM gl_journal_entries WHERE shop_id=$1 AND
    source_kind='TRACKED_PARTIAL_COGS_RESTORED' AND source_id=$2`,
    [shop,doc.id]);
   assert.deepEqual(cost.rows[0],{debit:'40',credit:'40'});
  }
  assert.equal(docs.reduce((v,d)=>v+d.total,0),
   paidMinor>0?docs[0].total:netTotal,'DOCUMENT_DISCOUNTED_NET_PARITY');
  if(paidMinor>0){
   assert.ok(netTotal-docs[0].total>=paidMinor,'REFUND_FREE_PAID_AR_CEILING');
   await db.query('SAVEPOINT zp_original_paid_claim_mismatch');
   await db.query('UPDATE invoices SET paid_minor=paid_minor+1 WHERE id=$1',
    [invoice]);
   await assert.rejects(post(docs[0].id),
    (e:{code?:string})=>['23514','40001'].includes(e.code??''),
    'PAID_TOTAL_MUST_MATCH_BOOKED_SOURCE');
   await db.query('ROLLBACK TO SAVEPOINT zp_original_paid_claim_mismatch');
   await db.query('SAVEPOINT zp_unproven_payment_journal');
   const unbookedId=randomUUID();
   await db.query(`INSERT INTO invoice_payments(id,shop_id,invoice_id,
      amount_minor,received_at,method,received_on,collected_branch_id)
     VALUES($1,$2,$3,1,'2020-05-04T08:00:09Z','CASH','2020-05-04',$4)`,
     [unbookedId,shop,invoice,branch]);
   await db.query('UPDATE invoices SET paid_minor=paid_minor+1 WHERE id=$1',[invoice]);
   await assert.rejects(post(docs[0].id),{code:'40001'},
    'EXTRA_PAYMENT_WITHOUT_AUDITED_GL_MUST_REJECT');
   await db.query('ROLLBACK TO SAVEPOINT zp_unproven_payment_journal');
  }
  assert.equal((await db.query(`SELECT count(*)::int n FROM gl_journal_source_audit
   WHERE shop_id=$1 AND source_kind IN ('TRACKED_PARTIAL_ZERO_TAX_CREDIT',
   'TRACKED_PARTIAL_COGS_RESTORED') AND
   (source_id LIKE $2 OR source_id=ANY($3::text[]))`,
   [shop,invoice+':%',docs.map(d=>d.id)])).rows[0].n,docs.length*2,'EVERY_DOC_TWO_AUDITED_FINANCE_ENTRIES');

  await db.query('SAVEPOINT altered_line_credit');
  await db.query(`UPDATE invoice_order_partial_return_lines
   SET credit_minor=credit_minor+1 WHERE shop_id=$1 AND partial_return_id=$2
   AND invoice_line_id=$3`,[shop,docs[0].id,lines[0].id]);
  await assert.rejects(post(docs.at(-1)!.id),{code:'23514'},
   'ALTERED_EARLY_LINE_REJECTS_LATER_FINANCE');
  await db.query('ROLLBACK TO SAVEPOINT altered_line_credit');

  if(discountMinor>0){
   await db.query('SAVEPOINT modified_line_order');
   await db.query('UPDATE invoice_lines SET line_no=NULL WHERE id=$1',
     [lines[0].id]);
   await assert.rejects(post(docs.at(-1)!.id),
     (e:{code?:string})=>['23514','40001'].includes(e.code??''),
     'G16_DISCOUNTED_LINE_ORDER_MISSING_DENIED');
   await db.query('ROLLBACK TO SAVEPOINT modified_line_order');
   await db.query('SAVEPOINT modified_original_discount');
   await db.query('UPDATE invoices SET discount_minor=discount_minor+1 WHERE id=$1',
     [invoice]);
   await assert.rejects(post(docs.at(-1)!.id),
     (e:{code?:string})=>['23514','40001'].includes(e.code??''),
     'POSTED_DISCOUNT_SOURCE_CHANGE_DENIED');
   await db.query('ROLLBACK TO SAVEPOINT modified_original_discount');
  }

  await db.query('SAVEPOINT wrong_original_tax');
  await db.query(`INSERT INTO invoice_tax_snapshots(shop_id,invoice_id,
   subtotal_minor,tax_minor,total_minor,policy_version,rate_bps,calculation_mode)
   VALUES($1,$2,$3,1,$4,1,100,'EXCLUSIVE')`,[shop,invoice,netTotal-1,netTotal]);
  await assert.rejects(post(docs.at(-1)!.id),
   (e:{code?:string})=>['23514','40001'].includes(e.code??''),
   'TAXED_ORIGINAL_MUST_STAY_BLOCKED');
  await db.query('ROLLBACK TO SAVEPOINT wrong_original_tax');

  await db.query('SAVEPOINT forged_shop');
  await assert.rejects(db.query(
   'SELECT * FROM public.g17_post_tracked_partial_zero_tax_pair($1,$2,$3)',
   [foreignShop,invoice,docs[0].id]),{code:'42501'});
  await db.query('ROLLBACK TO SAVEPOINT forged_shop');
 }finally{
  await db.query('ROLLBACK');
 }
 assert.equal((await db.query(`SELECT count(*)::int n FROM gl_journal_entries
  WHERE shop_id=$1 AND source_id=ANY($2::text[])`,[shop,
   [invoice,...docs.map(d=>invoice+':'+d.id),...docs.map(d=>d.id),
     ...(paymentId?[invoice+':'+paymentId]:[])]] )).rows[0].n,0,
  'ALL_MULTI_LINE_SYNTHETIC_POSTINGS_ROLLED_BACK');
}
