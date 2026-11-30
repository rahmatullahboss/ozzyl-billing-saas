/** A00 disposable PostgreSQL 18 ONLY: same-tenant VALID-FK evidence forgery regression. */
import assert from 'node:assert/strict';
import pg from 'pg';
for (const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS']) {
  if (process.env[k]) throw Error('EXISTING_DATABASE_DENIED_'+k);
}
if (process.env.NODE_ENV==='production'||process.env.A00_PHARMACY_PROVENANCE_DISPOSABLE_QA!=='YES'||
    !/^55\d{3}$/.test(process.env.G16_QA_PORT??'')) throw Error('DISPOSABLE_ONLY');
const db=new pg.Client({connectionString:'postgres://postgres@127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa'});
type Source={shop_id:string;location_event_id:string;invoice_line_id:string;product_id:string;location_id:string;source_delta:string;forged_batch_id:string};
const insert=`INSERT INTO public.pharmacy_g16_reservation_evidence
(shop_id,location_event_id,invoice_line_id,product_id,batch_id,location_id,delta_reserved_base)
VALUES($1,$2,$3,$4,$5,$6,1)`;
async function totals(source:Source){
  const r=await db.query<{n:string;physical:string}>(`
  SELECT (SELECT sum(delta_reserved_base)::text FROM public.pharmacy_g16_reservation_evidence
    WHERE shop_id=$1 AND location_event_id=$2) AS n,
    (SELECT delta_reserved_base::text FROM public.location_stock_events
    WHERE shop_id=$1 AND id=$2) AS physical`,[source.shop_id,source.location_event_id]);
  return r.rows[0];
}
try{
 await db.connect();
 const info=(await db.query(`SELECT current_database() AS db,current_setting('server_version_num')::int AS v,
  (SELECT count(*)::int FROM schema_migrations) AS ledger,
  has_table_privilege('ozzyl_g16_bill_poster','public.pharmacy_g16_reservation_evidence','INSERT') AS bill_insert,
  has_table_privilege('ozzyl_g16_pharmacy_claim_attr_writer','public.pharmacy_g16_reservation_evidence','INSERT') AS private_insert,
  pg_has_role('ozzyl_g16_bill_poster','ozzyl_g16_pharmacy_claim_attr_writer','MEMBER') AS member`)).rows[0];
 assert.deepEqual([info.db,Math.floor(info.v/10000),info.ledger,info.bill_insert,info.private_insert,info.member],
   ['g16qa',18,87,false,true,false]);
 const source=(await db.query<Source>(`
  SELECT e.shop_id,e.location_event_id,e.invoice_line_id,e.product_id,e.location_id,
   s.delta_reserved_base::text AS source_delta,b.id AS forged_batch_id
  FROM public.pharmacy_g16_reservation_evidence e
  JOIN public.location_stock_events s ON s.shop_id=e.shop_id AND s.id=e.location_event_id
  JOIN public.pharmacy_batches b ON b.shop_id=e.shop_id AND b.product_id=e.product_id
  WHERE s.source_kind='RESERVE' AND s.delta_reserved_base>1
    AND NOT EXISTS(SELECT 1 FROM public.pharmacy_g16_reservation_evidence prev
        WHERE prev.shop_id=e.shop_id AND prev.location_event_id=e.location_event_id AND prev.batch_id=b.id)
  ORDER BY e.location_event_id,b.id LIMIT 1`)).rows[0];
 assert.ok(source,'A genuine RESERVE event plus another valid same-shop/product batch is required');
 const args=[source.shop_id,source.location_event_id,source.invoice_line_id,source.product_id,source.forged_batch_id,source.location_id];
 const baseline=await totals(source);
 assert.equal(baseline.n,baseline.physical,'Original claim attribution must equal stock event delta before attack');
 // RED CONTROL: transaction-local restoration of the OLD broad INSERT grant
 // permits the same valid-reference forgery; then roll back all changes/grants.
 await db.query('BEGIN');
 try{
   await db.query('GRANT INSERT ON public.pharmacy_g16_reservation_evidence TO ozzyl_g16_bill_poster');
   await db.query(`SELECT set_config('app.shop_id',$1,true)`,[source.shop_id]);
   await db.query('SET LOCAL ROLE ozzyl_g16_bill_poster');
   await db.query(insert,args);
   await db.query('SET CONSTRAINTS ALL IMMEDIATE');
   const changed=await totals(source);
   assert.equal(BigInt(changed.n),BigInt(baseline.n)+1n,'Old broad grant must reproduce phantom claim');
   assert.equal(changed.physical,baseline.physical);
   console.log('PASS RED CONTROL: prior broad bill-poster INSERT permits a valid-FK phantom claim; rolled back');
 }finally{await db.query('ROLLBACK');}
 assert.deepEqual(await totals(source),baseline,'Red-control rollback must restore immutable source totals');
 assert.equal((await db.query(`SELECT has_table_privilege('ozzyl_g16_bill_poster',
  'public.pharmacy_g16_reservation_evidence','INSERT') AS allowed`)).rows[0].allowed,false);
 // GREEN CONTROL: unchanged valid IDs and exact same role/tenant must be
 // rejected by privileged table ACL *before* FK or claim-state checks.
 for(const [role,tenant] of [
   ['ozzyl_g16_bill_poster',source.shop_id],
   ['ozzyl_app',source.shop_id],
   ['ozzyl_g16_correction_writer',source.shop_id],
   ['ozzyl_g16_bill_poster','00000000-0000-0000-0000-000000000001']
 ]){
   await db.query('BEGIN');
   try{
     await db.query(`SELECT set_config('app.shop_id',$1,true)`,[tenant]);
     await db.query('SET LOCAL ROLE '+role);
     await assert.rejects(db.query(insert,args),(e:unknown)=>(e as {code?:string}).code==='42501',
       role+' must deny exact valid-reference forged claim');
     console.log('PASS GREEN CONTROL',role,tenant===source.shop_id?'SAME_TENANT':'FOREIGN_TENANT','42501');
   }finally{await db.query('ROLLBACK');}
 }
 assert.deepEqual(await totals(source),baseline,'No forged claim may survive any negative case');
 assert.equal((await db.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,87);
 console.log('A00_PHARMACY_CLAIM_PROVENANCE_PASS valid-FK RED/green role denial, stock event conservation, private NOLOGIN owner, ledger 87');
}finally{await db.end();}
