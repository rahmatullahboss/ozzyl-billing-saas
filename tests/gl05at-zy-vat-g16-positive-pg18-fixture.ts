/** GL05AT-ZY — real app-login G16, tracked sale, handover, R09 VAT return.
 * ISOLATED disposable canonical PG18 ONLY. Synthetic VAT policy ON for test,
 * no Production permission or merchant data; no GL writer or external payout.
 */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import type pg from 'pg';

export async function runPositiveVatG16Pg18(
 owner:pg.Client, app:pg.Client,actor:string,token:string,
):Promise<void>{
 if(process.env.NODE_ENV!=='test'||process.env.GL05AT_ZY_LOCAL_QA!=='YES'
   ||process.env.GL05AT_ZX_LOCAL_QA!=='YES')
  throw Error('GL05AT_ZY_DISPOSABLE_TEST_ONLY');
 const shop=randomUUID(),branch=randomUUID(),location=randomUUID(),
  product=randomUUID(),invoice=randomUUID(),line=randomUUID(),name='VAT G16 synthetic PCS';
 const session=createHash('sha256').update(token).digest('hex');
 await owner.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 const impl='public.g16_apply_original_vat_partial_return_candidate(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)';
 const scoped=async<T>(fn:()=>Promise<T>)=>{
  await app.query('BEGIN');
  try{
   await app.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   const v=await fn();
   await app.query('COMMIT');
   return v;
  }catch(e){
   await app.query('ROLLBACK');
   throw e;
  }
 };
 // Initial catalog opening is created with SHADOW authority, as in
 // the verified G16 STOCK02 fixture. All subsequent real business stock
 // transitions use app login + ACTIVE G16 guarded writers.
 await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
    VALUES($1,$2,'GL05AT ZY synthetic',$3,now()+interval '30 days')`,
   [shop,'gl05at-zy-'+shop.slice(0,8),actor]);
 await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
  VALUES($1,$2,'OWNER',true)`,[shop,actor]);
 await owner.query(`INSERT INTO branches(shop_id,id,code,name,created_by)
  VALUES($1,$2,'VATZY','VAT Test Branch',$3)`,[shop,branch,actor]);
 await owner.query(`INSERT INTO inventory_locations(shop_id,id,branch_id,code,
   name,kind,created_by)
  VALUES($1,$2,$3,'VATSALE','VAT Test Sale','SALEABLE',$4)`,
   [shop,location,branch,actor]);
 await owner.query(`INSERT INTO g16_shop_authority(shop_id,mode,epoch,
  source_watermark,count_digest,approved_by,approved_at)
  VALUES($1,'SHADOW',1,'SYNTHETIC','SYNTHETIC',$2,now())`,
  [shop,actor]);
 await owner.query(`INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,
   active,track_stock,stock_on_hand,reserved_pieces,unit_code)
  VALUES($1,$2,$3,100,true,true,5,0,'PCS')`,[shop,product,name]);
 await owner.query(`INSERT INTO location_stock(shop_id,location_id,product_id,
   physical_base,reserved_base) VALUES($1,$2,$3,5,0)`,[shop,location,product]);
 await owner.query(`INSERT INTO location_stock_events(shop_id,location_id,product_id,
   source_kind,source_id,before_physical_base,delta_physical_base,
   after_physical_base,before_reserved_base,delta_reserved_base,
   after_reserved_base,actor_user_id)
   VALUES($1,$2,$3,'CUTOVER',$4,0,5,5,0,0,0,$5)`,
   [shop,location,product,randomUUID(),actor]);
 await owner.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1",[shop]);
 await owner.query(`INSERT INTO g16_vat_partial_return_policy_candidate(
  shop_id,enabled,algorithm,original_tax_policy_version,authorized_by,authorized_at)
  VALUES($1,true,'R09_EXCLUSIVE_G16_CUMULATIVE_V1',3,$2,now())`,
  [shop,actor]);
 const financeQA=process.env.GL05AT_ZB_POSITIVE_QA==='YES'
   ?await (await import('./gl05at-zb-vat-journal-pg18-fixture.js'))
     .makeVatFinanceJournalPg18(owner,{shop,invoice,product,line,actor,token})
   :null;
 await financeQA?.prepareOpening();
 await owner.query('GRANT EXECUTE ON FUNCTION '+impl+' TO ozzyl_app');
 try{
  await scoped(async()=>{
   await app.query(`INSERT INTO invoices(shop_id,id,invoice_no,cashier_user_id,
    status,total_minor,paid_minor,discount_minor,tracked_order,issue_branch_id,
    delivery_stage,handover_method)
    VALUES($1,$2,104005,$3,'POSTED',220,0,0,true,$4,'PENDING','TAKE_NOW')`,
    [shop,invoice,actor,branch]);
   await app.query(`INSERT INTO invoice_lines(shop_id,id,invoice_id,line_no,
     description,quantity,unit_price_minor,total_minor,product_id,
     requires_delivery,unit_code)
     VALUES($1,$2,$3,1,$4,2,100,200,$5,true,'PCS')`,
     [shop,line,invoice,name,product]);
   await app.query(`SELECT g16_apply_original_tracked_order_line(
    $1,$2,$3,$4,$5,$6,'OWNER',1,'RESERVE',NULL,NULL)`,
    [shop,invoice,line,location,actor,session]);
  });
  await owner.query(`INSERT INTO invoice_tax_snapshots(shop_id,invoice_id,
    subtotal_minor,tax_minor,total_minor,rate_bps,policy_version,calculation_mode)
    VALUES($1,$2,200,20,220,1000,3,'EXCLUSIVE')`,[shop,invoice]);
  await scoped(async()=>{
   const h=(await app.query(`INSERT INTO invoice_handovers(shop_id,invoice_id,
    handed_over_on,actor_user_id,handover_branch_id)
    VALUES($1,$2,current_date,$3,$4) RETURNING id`,
    [shop,invoice,actor,branch])).rows[0].id;
   await app.query(`SELECT g16_apply_original_tracked_order_line(
    $1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,'2')`,
    [shop,invoice,line,location,actor,session,h]);
  });
  const before=(await owner.query(`SELECT p.stock_on_hand::text as global,
   l.physical_base::text as local, l.reserved_base::text as reserved
   FROM catalog_products p JOIN location_stock l
    ON l.shop_id=p.shop_id AND l.product_id=p.id
   WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0];
  assert.deepEqual(before,{global:'3',local:'3',reserved:'0'},
    'ORIGINAL_REAL_G16_SALE_MUST_DECREMENT_PHYSICAL');
  await financeQA?.prepareOriginal();
  const ret=async(opts:{creditMinor?:number;restockable?:boolean;
   forgedVat?:string}={})=>scoped(async()=>{
   const doc=randomUUID(),creditMinor=opts.creditMinor??110;
   await app.query(`INSERT INTO invoice_order_partial_returns(shop_id,id,
    invoice_id,actor_user_id,credit_minor,refund_minor,reason,recorded_only)
    VALUES($1,$2,$3,$4,$5,0,'Synthetic VAT return receipt',true)`,
    [shop,doc,invoice,actor,creditMinor]);
   const payload=[{invoiceLineId:line,quantity:'1',unhandedQuantity:'0',
     receivedQuantity:'1',inspected:true,restockable:opts.restockable??true,
     creditMinor:String(creditMinor),returnLocationId:location,
     ...(opts.forgedVat?{vatCreditMinor:opts.forgedVat}:{})}];
   const result=(await app.query(`SELECT public.g16_apply_original_vat_partial_return_candidate(
    $1,$2,$3,$4,$5,1,NULL,$6::jsonb) AS result`,
    [shop,invoice,doc,actor,session,JSON.stringify(payload)])).rows[0].result;
   return {doc,result};
  });
  const first=await ret();
  await financeQA?.postReturn(first.doc,1);
  assert.equal(first.result.canPostJournal,false,'VAT_RETURN_WRITER_NO_GL');
  assert.equal(first.result.taxAdjustmentPosted,false);
  assert.equal(first.result.independentRefundSettlementVerified,false);
  assert.equal(first.result.allReturned,false);
  const allocation=async()=>owner.query(`SELECT q.credit_minor::text credit,
   a.net_credit_minor::text net,a.vat_credit_minor::text vat,
   a.total_credit_minor::text total,
   a.original_tax_policy_version::text policy,
   a.tax_snapshot_digest
   FROM invoice_order_partial_return_lines q
   JOIN g16_vat_partial_return_allocations_candidate a
    ON a.shop_id=q.shop_id AND a.invoice_id=q.invoice_id
     AND a.partial_return_id=q.partial_return_id
     AND a.invoice_line_id=q.invoice_line_id
   WHERE q.shop_id=$1 AND q.invoice_id=$2
   ORDER BY a.created_at,a.partial_return_id`,[shop,invoice]);
  const firstRows=await allocation();
  assert.equal(firstRows.rowCount,1);
  assert.deepEqual(
   firstRows.rows.map(x=>[x.credit,x.net,x.vat,x.total,x.policy]),
   [['110','100','10','110','3']]);
  assert.match(firstRows.rows[0].tax_snapshot_digest,/^[0-9a-f]{64}$/);
  await assert.rejects(ret({creditMinor:109}),
   (e:{code?:string})=>e.code==='23514',
   'FORGED_DOCUMENT_CREDIT_DENIED_AT_CANONICAL_WRITER');
  await assert.rejects(ret({forgedVat:'999'}),
   (e:{code?:string;message?:string})=>
    e.code==='23514'&&String(e.message).includes(
     'G16_VAT_RETURN_CLIENT_TAX_OVERRIDE_FORBIDDEN'),
   'CLIENT_SUPPLIED_VAT_CREDIT_DENIED');
  await assert.rejects(ret({restockable:false}),
   (e:{code?:string})=>e.code==='23514',
   'UNRESTOCKABLE_RETURN_NOT_IN_VAT_SCOPE');
  assert.equal((await allocation()).rowCount,1,
   'DENIED_RETURNS_INSERT_NO_SIGNED_ALLOCATION');
  const afterDenials=(await owner.query(`SELECT p.stock_on_hand::text global,
    l.physical_base::text local FROM catalog_products p
    JOIN location_stock l ON l.shop_id=p.shop_id AND l.product_id=p.id
    WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0];
  assert.deepEqual(afterDenials,{global:'4',local:'4'},
   'DENIED_RETURNS_CANNOT_MUTATE_PHYSICAL_STOCK');
  const second=await ret();
  await financeQA?.postReturn(second.doc,2);
  assert.equal(second.result.allReturned,true);
  const all=await allocation();
  assert.equal(all.rowCount,2);
  assert.deepEqual(all.rows.map(x=>[x.net,x.vat,x.total]).sort(),
   [['100','10','110'],['100','10','110']]);
  const after=(await owner.query(`SELECT p.stock_on_hand::text as global,
   l.physical_base::text as local,l.reserved_base::text as reserved
   FROM catalog_products p JOIN location_stock l
    ON l.shop_id=p.shop_id AND l.product_id=p.id
   WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0];
  assert.deepEqual(after,{global:'5',local:'5',reserved:'0'},
   'FULL_RETURN_REAL_G16_RESTOCK_ORIGINAL_5');
  const movement=(await owner.query(`SELECT m.kind,count(*)::int n,
    sum(m.delta_pieces)::text delta FROM stock_movements m
    WHERE m.shop_id=$1 AND m.invoice_line_id=$2 GROUP BY m.kind`,
    [shop,line])).rows;
  assert.deepEqual(movement.sort((a:any,b:any)=>a.kind.localeCompare(b.kind)),
   [{kind:'RETURN',n:2,delta:'2'},{kind:'SALE',n:1,delta:'-2'}].sort(
    (a,b)=>a.kind.localeCompare(b.kind)));
  console.log('GL05AT_ZY_REAL_G16_VAT_STOCK_RETURN_SOURCE_PASS');
 }finally{
  await owner.query('REVOKE ALL ON FUNCTION '+impl+' FROM ozzyl_app');
  await owner.query('RESET app.shop_id');
 }
 const acl=(await owner.query(
  "SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') AS allowed",[impl]
 )).rows[0];
 assert.deepEqual(acl,{allowed:false},'NO_APP_PRIVATE_VAT_SOURCE_EXECUTE_AFTER_QA');
}
