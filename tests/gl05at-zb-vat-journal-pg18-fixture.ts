/** GL05AT-ZB synthetic source+journal QA: only disposable canonical PG18.
 * Uses ZY's REAL authenticated G16 sale/return stock transitions and adds
 * actual original tracked GL+COGS evidence, then exercises private same-XID
 * VAT finance posting with atomic fault rollback. No real merchant data.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

type Ctx={shop:string;invoice:string;product:string;line:string;actor:string;token:string};
export async function makeVatFinanceJournalPg18(
 db:pg.Client,ctx:Ctx
):Promise<{prepareOpening:()=>Promise<void>;prepareOriginal:()=>Promise<void>;postReturn:(id:string,part:1|2)=>Promise<void>}>{
 if(process.env.NODE_ENV!=='test'||process.env.GL05AT_ZB_POSITIVE_QA!=='YES'
  ||process.env.GL05AT_ZA_LOCAL_QA!=='YES'||process.env.GL05AT_ZB_LOCAL_QA!=='YES')
  throw Error('GL05AT_ZB_POSITIVE_DISPOSABLE_ONLY');
 const {shop,invoice,product,line,actor,token}=ctx;
 await db.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
 const accts=[
  {id:randomUUID(),code:'AR-ZB',kind:'ASSET',key:'RECEIVABLE'},
  {id:randomUUID(),code:'REV-ZB',kind:'REVENUE',key:'SALES_REVENUE'},
  {id:randomUUID(),code:'TAX-ZB',kind:'LIABILITY',key:'SALES_TAX_PAYABLE'},
  {id:randomUUID(),code:'INV-ZB',kind:'ASSET',key:'INVENTORY_ASSET'},
  {id:randomUUID(),code:'COGS-ZB',kind:'EXPENSE',key:'COGS_EXPENSE'}
 ];
 let opening=randomUUID();
 const period=(await db.query(
  "SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')::date::text p")).rows[0].p;
 const post=(doc:string)=>db.query(
  'SELECT * FROM public.g17_post_tracked_partial_vat_pair_candidate($1,$2,$3)',
  [shop,invoice,doc]);
 async function prepareOpening(){
  opening=(await db.query("INSERT INTO public.cogs_opening_evidence("+
   "shop_id,product_id,physical_base,approved_asset_minor,"+
   "approved_by,evidence_reference) "+
   "VALUES($1,$2,5,100,$3,'GL05AT ZB signed synthetic original cost') "+
   "RETURNING id",[shop,product,actor])).rows[0].id;
 }
 async function prepareOriginal(){
  for(const a of accts){
   await db.query("INSERT INTO public.gl_chart_accounts(shop_id,id,code,name,"+
    "kind,created_by) VALUES($1,$2,$3,$4,$5,$6)",
    [shop,a.id,a.code,a.code+' Account',a.kind,actor]);
  }
  const slots=Object.fromEntries(accts.map(a=>[a.key,{
   accountId:a.id,accountRevision:'1'
  }]));
  await db.query("INSERT INTO public.gl_fiscal_policies("+
    "shop_id,fiscal_year_start_month,configured_by) VALUES($1,1,$2)",[shop,actor]);
  await db.query("INSERT INTO public.gl_payment_mapping_revisions("+
    "shop_id,revision,request_id,slots,configured_by) VALUES($1,1,$2,$3,$4)",
    [shop,randomUUID(),JSON.stringify(slots),actor]);
  await db.query("INSERT INTO public.gl_accounting_periods("+
   "shop_id,period_start,status,revision,last_request_id,changed_by) "+
   "VALUES($1,$2,'OPEN',1,$3,$4)",[shop,period,randomUUID(),actor]);
  const sale=(await db.query("SELECT id,created_at,before_pieces,after_pieces,"+
    "delta_pieces FROM public.stock_movements WHERE shop_id=$1 "+
    "AND invoice_line_id=$2 AND kind='SALE'",[shop,line])).rows;
  assert.equal(sale.length,1,'ZB_REAL_G16_ORIGINAL_SALE_REQUIRED');
  assert.deepEqual([String(sale[0].before_pieces),String(sale[0].after_pieces),
   String(sale[0].delta_pieces)],['5','3','-2']);
  const saleCost=(await db.query(
   "SELECT e.cost_minor::text cost,e.asset_before::text old_asset,"+
   "e.asset_after::text new_asset,e.unknown_before::text unknown_before,"+
   "e.unknown_after::text unknown_after "+
   "FROM public.cogs_stock_events e WHERE e.shop_id=$1 "+
   "AND e.stock_movement_id=$2",[shop,sale[0].id])).rows;
  assert.equal(saleCost.length,1,'ZB_REAL_G16_AUTO_SALE_COGS_SOURCE_REQUIRED');
  assert.deepEqual(saleCost[0],{cost:'40',old_asset:'100',new_asset:'60',
   unknown_before:'0',unknown_after:'0'});
  const prior=(await db.query(
   'SELECT * FROM public.g17_post_tracked_original_pair_engine($1,$2)',
   [shop,invoice])).rows;
  assert.equal(prior.length,1,'ZB_ORIGINAL_JOURNAL_PAIR_RETURNED');
  const count=(await db.query("SELECT count(*)::int n FROM gl_journal_entries "+
   "WHERE shop_id=$1 AND source_kind IN "+
   "('TRACKED_INVOICE_ISSUED','TRACKED_SALE_COGS_VERIFIED')",
   [shop])).rows[0].n;
  assert.equal(count,2,'ZB_ORIGINAL_REVENUE_TAX_AND_COST_ACTUALLY_BOOKED');
  console.log('GL05AT_ZB_REAL_ORIGINAL_VAT_AND_COGS_JOURNAL_PAIR_PASS');
 }
 async function insertReturnCost(doc:string,part:1|2){
  const m=(await db.query(
    "SELECT id,created_at,before_pieces,after_pieces,delta_pieces "+
    "FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$2 "+
    "AND kind='RETURN' AND order_partial_return_id=$3",[shop,line,doc])).rows;
  assert.equal(m.length,1,'ZB_REAL_G16_RETURN_MOVEMENT_REQUIRED');
  const expectedBefore=part===1?3:4,expectedAsset=part===1?60:80;
  assert.deepEqual([String(m[0].before_pieces),String(m[0].after_pieces),
    String(m[0].delta_pieces)],
    [String(expectedBefore),String(expectedBefore+1),'1']);
  const returnCost=(await db.query(
   "SELECT e.cost_minor::text cost,e.asset_before::text old_asset,"+
   "e.asset_after::text new_asset,e.unknown_before::text unknown_before,"+
   "e.unknown_after::text unknown_after "+
   "FROM public.cogs_stock_events e WHERE e.shop_id=$1 "+
   "AND e.stock_movement_id=$2",[shop,m[0].id])).rows;
  assert.equal(returnCost.length,1,'ZB_REAL_G16_AUTO_RETURN_COGS_SOURCE_REQUIRED');
  assert.deepEqual(returnCost[0],{cost:'20',
    old_asset:String(expectedAsset),new_asset:String(expectedAsset+20),
    unknown_before:'0',unknown_after:'0'});

 }
 async function postReturn(doc:string,part:1|2){
  await insertReturnCost(doc,part);
  const proof=(await db.query(
    'SELECT * FROM public.g17_lock_vat_partial_finance_source_candidate($1,$2,$3)',
    [shop,invoice,doc])).rows[0];
  assert.equal(proof.net_credit_minor,'100','ZB_SIGNED_REVENUE_SOURCE_NET_100');
  assert.equal(proof.vat_credit_minor,'10','ZB_SIGNED_TAX_SOURCE_VAT_10');
  assert.equal(proof.total_credit_minor,'110','ZB_SIGNED_COMBINED_110');
  assert.equal(proof.restored_cost_minor,'20','ZB_GENUINE_COGS_RETURN_20');
  assert.match(proof.source_digest,/^[0-9a-f]{64}$/);
  if(part===1){
   await assert.rejects(post(doc),(e:{code?:string;message?:string})=>
    e.code==='42501'&&String(e.message).includes('G17_ZB_STATUTORY_VAT_POLICY_NOT_ADOPTED'),
    'ZB_POLICY_DEFAULT_OFF_WITH_REAL_OWNER_AND_PROVEN_SOURCE');
   await db.query("INSERT INTO g17_vat_partial_finance_policy_candidate("+
    "shop_id,enabled,original_tax_policy_version,credit_note_policy_digest,"+
    "authorized_by,authorized_at) VALUES($1,true,3,$2,$3,now())",
    [shop,'a'.repeat(64),actor]);
   // Real PostgreSQL trigger failure AFTER GL05AM COGS INSERT forces entire
   // attempted VAT + COGS pair to roll back to the caller's SAVEPOINT.
   await db.query('BEGIN');
   try{
    await db.query('SAVEPOINT zb_atomic_fault');
    await db.query("CREATE FUNCTION public.zb_qa_reject_vat_journal() "+
      "RETURNS trigger LANGUAGE plpgsql AS $fault$ BEGIN "+
      "IF NEW.source_kind='TRACKED_PARTIAL_VAT_REVENUE_CREDIT' "+
      "THEN RAISE EXCEPTION 'ZB_QA_INJECTED_REVENUE_VAT_FAILURE' "+
      "USING ERRCODE='23514'; END IF; RETURN NEW; END $fault$");
    await db.query("CREATE TRIGGER zz_zb_revenue_fault BEFORE INSERT "+
      "ON public.gl_journal_entries FOR EACH ROW "+
      "EXECUTE FUNCTION public.zb_qa_reject_vat_journal()");
    await assert.rejects(post(doc),(e:{code?:string})=>e.code==='23514',
      'ZB_REVENUE_VAT_JOURNAL_INJECTED_FAILURE');
    await db.query('ROLLBACK TO SAVEPOINT zb_atomic_fault');
    const stranded=(await db.query("SELECT count(*)::int n FROM gl_journal_entries "+
      "WHERE shop_id=$1 AND source_kind='TRACKED_PARTIAL_COGS_RESTORED' "+
      "AND source_id=$2",[shop,doc])).rows[0].n;
    assert.equal(stranded,0,'ZB_NO_STRANDED_COGS_ON_REVENUE_FAILURE');
    await db.query('COMMIT');
   }catch(e){await db.query('ROLLBACK');throw e;}
  }
  const first=(await post(doc)).rows[0];
  assert.equal(first.exact_replay,false,'ZB_FIRST_ATOMIC_PAIR_POSTED');
  const replay=(await post(doc)).rows[0];
  assert.equal(replay.exact_replay,true,'ZB_EXACT_REPLAY');
  assert.equal(replay.cogs_journal_id,first.cogs_journal_id);
  assert.equal(replay.revenue_vat_journal_id,first.revenue_vat_journal_id);
  if(part===1){
   // Hold the canonical invoice lock in one transaction. A second
   // authenticated Owner's competing private replay must fail boundedly,
   // never wait indefinitely or create a duplicate posting.
   const ownerUrl=process.env.DATABASE_OWNER_URL;
   assert.ok(ownerUrl?.startsWith('postgres://')||
    ownerUrl?.startsWith('postgresql://'),'DISPOSABLE_OWNER_URL_REQUIRED');
   const concurrent=new pg.Client({connectionString:ownerUrl});
   await concurrent.connect();
   try{
    await concurrent.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
    await concurrent.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
    await db.query('BEGIN');
    try{
     await db.query("SELECT id FROM public.invoices WHERE shop_id=$1 "+
      "AND id=$2 FOR UPDATE",[shop,invoice]);
     await assert.rejects(
      concurrent.query("SELECT * FROM "+
       "public.g17_post_tracked_partial_vat_pair_candidate($1,$2,$3)",
       [shop,invoice,doc]),
      (e:{code?:string})=>['40001','55P03'].includes(e.code??''),
      'ZB_CONCURRENT_REPLAY_MUST_NOT_DOUBLE_POST');
    }finally{await db.query('ROLLBACK');}
   }finally{await concurrent.end();}
   assert.equal((await post(doc)).rows[0].exact_replay,true,
    'ZB_CONCURRENT_DENIAL_NO_MUTATION');
   console.log('GL05AT_ZB_CONCURRENT_REPLAY_LOCK_DENIED_PASS');
  }
  const money=(await db.query("SELECT lines,debit_minor::text debit "+
    "FROM gl_journal_entries WHERE shop_id=$1 AND "+
    "source_kind='TRACKED_PARTIAL_VAT_REVENUE_CREDIT' "+
    "AND source_id=$2",[shop,invoice+':'+doc])).rows[0];
  assert.equal(money.debit,'110');
  assert.deepEqual(money.lines.map((l:any)=>[
    l.lineId,l.side,l.amountMinor]).sort((a:any,b:any)=>a[0].localeCompare(b[0])),
   [['partial-receivable-credit','CREDIT','110'],
    ['partial-revenue-reduction','DEBIT','100'],
    ['partial-vat-liability-reduction','DEBIT','10']]);
  if(part===2){
   const totals=(await db.query("SELECT source_kind,count(*)::int n,"+
     "sum(debit_minor)::text total FROM gl_journal_entries "+
     "WHERE shop_id=$1 AND source_kind IN "+
     "('TRACKED_PARTIAL_VAT_REVENUE_CREDIT','TRACKED_PARTIAL_COGS_RESTORED') "+
     "GROUP BY source_kind",[shop])).rows;
   assert.deepEqual(totals.sort((a:any,b:any)=>a.source_kind.localeCompare(b.source_kind)),[
    {source_kind:'TRACKED_PARTIAL_COGS_RESTORED',n:2,total:'40'},
    {source_kind:'TRACKED_PARTIAL_VAT_REVENUE_CREDIT',n:2,total:'220'}
   ]);
   await db.query("SELECT set_config('app.shop_id',$1,false)",[randomUUID()]);
   await assert.rejects(post(doc),(e:{code?:string})=>e.code==='42501',
    'ZB_CROSS_TENANT_JOURNAL_REPLAY_DENIED');
   await db.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
   await db.query("SELECT set_config('app.g17_bearer_token',$1,false)",['invalid']);
   await assert.rejects(post(doc),(e:{code?:string})=>e.code==='42501',
    'ZB_INVALID_OWNER_SESSION_DENIED');
   await db.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
   console.log('GL05AT_ZB_REAL_G16_VAT_ATOMIC_JOURNAL_PAIR_AND_REPLAY_PASS');
   await db.query('RESET app.g17_bearer_token');
  }
 }
 return {prepareOpening,prepareOriginal,postReturn};
}
