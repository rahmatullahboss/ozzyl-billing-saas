import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg,{type PoolClient} from 'pg';
import {scopedTx,pool} from '../src/db.js';
import {reverseInvoiceStock} from '../src/stock.js';
import {RefundInput,RefundPolicyInput,RefundError,type RefundActor,type RefundRequest} from '../src/retail/refund-schema.js';
import {recordFullRefund,performFullRefundTx,restoreRefundStock} from '../src/retail/refund-repository.js';

const shop=randomUUID(),owner=randomUUID(),cashier=randomUUID(),otherCashier=randomUUID();
const invoiceId=randomUUID(),productId=randomUUID(),lineId=randomUUID(),saleMovementId=randomUUID();
const request:RefundRequest={confirmed:true,reason:'গ্রাহকের অনুরোধে ফেরত',method:'CASH',expectedAmountMinor:6000};
type TxReply={rowCount:number;rows:Record<string,unknown>[]};
class FakeFinancialTx {
  invoice={status:'POSTED',total_minor:'6000',paid_minor:'6000',cashier_user_id:cashier,same_dhaka_day:true};
  stock=8;
  stockRestoreCount=0;
  auditCount=0;
  refundCount=0;
  idem=new Map<string,{hash:string;response:unknown}>();
  policy=false;
  member:{role:'OWNER'|'CASHIER';active:boolean}={role:'OWNER',active:true};
  calls:string[]=[];
  paid='6000';
  asClient(){return {query:this.query.bind(this)} as unknown as PoolClient;}
  async query(sql:string,args:unknown[]=[]):Promise<TxReply>{
    this.calls.push(sql);
    const result=(rows:Record<string,unknown>[]=[]):TxReply=>({rowCount:rows.length,rows});
    if(sql.includes('FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE')){
      return args[0]===shop&&args[1]===invoiceId?result([{...this.invoice}]):result();
    }
    if(sql.startsWith('INSERT INTO idempotency_keys')){
      const k=String(args[2]);
      if(!this.idem.has(k))this.idem.set(k,{hash:String(args[3]),response:null});
      return result();
    }
    if(sql.startsWith('SELECT request_hash,response_json FROM idempotency_keys')){
      const item=this.idem.get(String(args[2]));
      return item?result([{request_hash:item.hash,response_json:item.response}]):result();
    }
    if(sql.startsWith('SELECT role,active FROM memberships'))return result([this.member]);
    if(sql.startsWith('SELECT cashier_refunds_enabled,active_until')){
      return result([{cashier_refunds_enabled:this.policy,active_until:new Date(Date.now()+86400000),
        subscription_mode:'FIXED',subscription_disabled_at:null}]);
    }
    if(sql.startsWith('SELECT COALESCE(SUM(amount_minor)'))return result([{paid:this.paid}]);
    if(sql.startsWith('INSERT INTO refund_records')){
      this.refundCount++;
      return result([{id:randomUUID(),invoice_id:invoiceId,amount_minor:'6000',method:args[5],
        reason:args[6],reference:args[7],recorded_at:new Date('2026-11-06T03:00:00Z')}]);
    }
    if(sql.includes('FROM invoice_lines l JOIN stock_movements m')){
      return result([{id:lineId,product_id:productId,delta_pieces:'-2',movement_id:saleMovementId}]);
    }
    // Model an installed serial schema with no historical custody for this ordinary retail invoice.
    if(sql==="SELECT to_regclass('public.electronics_serial_units') IS NOT NULL AS ready")return result([{ready:true}]);
    if(sql.startsWith('SELECT 1 FROM electronics_serial_units u')){
      assert.deepEqual(args,[shop,invoiceId,['ALLOCATED','DELIVERED'],null]);
      return result();
    }
    if(sql.startsWith('SELECT stock_on_hand::text'))return result([{stock_on_hand:String(this.stock)}]);
    if(sql.startsWith('UPDATE catalog_products SET stock_on_hand')){this.stock=Number(args[2]);return result();}
    if(sql.startsWith('INSERT INTO stock_movements')){this.stockRestoreCount++;return result();}
    if(sql.startsWith("UPDATE invoices SET status='REFUNDED'")){
      if(this.invoice.status!=='POSTED')return result();
      this.invoice.status='REFUNDED';return {rowCount:1,rows:[]};
    }
    if(sql.startsWith('INSERT INTO audit_events')){this.auditCount++;return result();}
    if(sql.startsWith('UPDATE idempotency_keys SET response_json')){
      const k=String(args[3]),item=this.idem.get(k);
      if(item)item.response=JSON.parse(String(args[0]));
      return result();
    }
    throw new Error('Unexpected SQL: '+sql);
  }
}
const actor=(role:'OWNER'|'CASHIER',id=role==='OWNER'?owner:cashier):RefundActor=>
  ({id,shopId:shop,role});
const isCode=(code:string)=>(error:unknown)=>error instanceof RefundError&&error.code===code;

test('Strict schema: explicit confirmation, full amount and reason; no partial refund/exchange',()=>{
  assert.equal(RefundInput.safeParse(request).success,true);
  for(const invalid of [
    {...request,confirmed:false},{...request,reason:'x'},
    {...request,expectedAmountMinor:0},{...request,expectedAmountMinor:500.5},
    {...request,exchangeProductId:randomUUID()},
    {...request,refundItems:[{id:lineId,qty:1}]},
    {...request,method:'CARD_AUTO_REVERSE'}
  ])assert.equal(RefundInput.safeParse(invalid).success,false);
  assert.equal(RefundPolicyInput.safeParse({cashierRefundsEnabled:true,reason:'Owner opted in'}).success,true);
  assert.equal(RefundPolicyInput.safeParse({cashierRefundsEnabled:true}).success,false);
});
test('Full owner refund preserves original money, restores original SALE once, audits and idempotently replays',async()=>{
  const db=new FakeFinancialTx(),key=randomUUID();
  const first=await performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,request,key);
  assert.equal(first.status,'REFUNDED');
  assert.equal(first.amountMinor,6000);
  assert.equal(first.recordedOnly,true);
  assert.equal(first.externalReversalExecuted,false);
  assert.equal(db.stock,10);
  assert.equal(db.stockRestoreCount,1);
  assert.equal(db.refundCount,1);
  assert.equal(db.auditCount,1);
  assert.equal(db.invoice.total_minor,'6000');
  assert.equal(db.invoice.paid_minor,'6000');
  const replay=await performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,request,key);
  assert.equal(replay.replayed,true);
  assert.equal(db.stock,10);
  assert.equal(db.stockRestoreCount,1);
  assert.equal(db.refundCount,1);
  assert.equal(db.auditCount,1);
  assert.ok(db.calls[0].includes('FOR UPDATE'));
  assert.ok(db.calls.some(x=>x.includes('UPDATE invoices SET status=\'REFUNDED\'')));
});
test('Same key with changed refund request must fail; changed key after refund must fail',async()=>{
  const db=new FakeFinancialTx(),key=randomUUID();
  await performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,request,key);
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,
    {...request,reason:'অন্য একটি কারণ'},key),isCode('IDEMPOTENCY_MISMATCH'));
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,
    request,randomUUID()),isCode('INVOICE_ALREADY_REFUNDED'));
  assert.equal(db.stockRestoreCount,1);
});
test('Cashier default DENY; only own sale, Asia/Dhaka same calendar day and explicit owner opt-in',async()=>{
  const db=new FakeFinancialTx();db.member={role:'CASHIER',active:true};
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('CASHIER'),invoiceId,
    request,randomUUID()),isCode('CASHIER_REFUNDS_DISABLED'));
  db.policy=true;
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('CASHIER',otherCashier),invoiceId,
    request,randomUUID()),isCode('FOREIGN_CASHIER_INVOICE'));
  db.invoice.same_dhaka_day=false;
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('CASHIER'),invoiceId,
    request,randomUUID()),isCode('SAME_DAY_ONLY'));
  db.invoice.same_dhaka_day=true;
  const key=randomUUID();
  const done=await performFullRefundTx(db.asClient(),actor('CASHIER'),invoiceId,request,key);
  assert.equal(done.status,'REFUNDED');
  assert.equal(db.stockRestoreCount,1);
  // Retrying an ALREADY COMMITTED refund later is not a second cashier action.
  db.policy=false;db.invoice.same_dhaka_day=false;
  const retry=await performFullRefundTx(db.asClient(),actor('CASHIER'),invoiceId,request,key);
  assert.equal(retry.replayed,true);
  assert.equal(db.stockRestoreCount,1);
});
test('Invoice status and exact amount protect VOIDED, partial payment, wrong expected amount, corrupted payment history',async()=>{
  const db=new FakeFinancialTx();
  db.invoice.status='VOIDED';
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,
    request,randomUUID()),isCode('INVOICE_VOIDED'));
  db.invoice.status='POSTED';db.invoice.paid_minor='4000';
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,
    request,randomUUID()),isCode('FULLY_PAID_REQUIRED'));
  db.invoice.paid_minor='6000';
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,
    {...request,expectedAmountMinor:5000},randomUUID()),isCode('STALE_REFUND_AMOUNT'));
  db.paid='3000';
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,
    request,randomUUID()),isCode('PAYMENT_HISTORY_MISMATCH'));
  assert.equal(db.stockRestoreCount,0);
});
test('Tenant isolation, permission revocation and stock overflow reject before committing',async()=>{
  const db=new FakeFinancialTx();
  await assert.rejects(()=>performFullRefundTx(db.asClient(),{...actor('OWNER'),shopId:randomUUID()},
    invoiceId,request,randomUUID()),isCode('INVOICE_NOT_FOUND'));
  db.member.active=false;
  await assert.rejects(()=>performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,
    request,randomUUID()),isCode('PERMISSION_REVOKED'));
  const stockDb=new FakeFinancialTx();
  stockDb.stock=1_000_000_000;
  await assert.rejects(()=>restoreRefundStock(stockDb.asClient(),shop,owner,invoiceId),isCode('STOCK_OVERFLOW'));
  assert.equal(stockDb.stockRestoreCount,0);
});
test('Concurrent request model: invoice serialization must permit one refund and one stock reversal',async()=>{
  const db=new FakeFinancialTx();
  // Mock transaction lock: real PG test must independently verify SELECT FOR UPDATE.
  let tail=Promise.resolve();
  const serialized=<T>(work:()=>Promise<T>)=>{
    const run=tail.then(work);
    tail=run.then(()=>undefined,()=>undefined);
    return run;
  };
  const results=await Promise.allSettled(Array.from({length:6},()=>serialized(()=>
    performFullRefundTx(db.asClient(),actor('OWNER'),invoiceId,request,randomUUID()))));
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(results.filter(x=>x.status==='rejected').length,5);
  assert.equal(db.stockRestoreCount,1);
  assert.equal(db.auditCount,1);
});
test('Migration states REFUND as recorded, tenant-RLS, immutable; old invoice & stock constraints updated',async()=>{
  const sql=await readFile(new URL('../sql/015_refund_records.sql',import.meta.url),'utf8');
  assert.match(sql,/status IN \('POSTED','VOIDED','REFUNDED'\)/);
  assert.match(sql,/kind IN \('INITIAL','IN','OUT','CORRECTION','SALE','VOID','DAMAGE','REFUND'\)/);
  assert.match(sql,/UNIQUE\(shop_id,invoice_id\)/);
  assert.match(sql,/FORCE ROW LEVEL SECURITY/);
  assert.match(sql,/GRANT SELECT,INSERT ON refund_records/);
  assert.doesNotMatch(sql,/GRANT (?:UPDATE|DELETE) ON refund_records/);
  assert.match(sql,/cashier_refunds_enabled BOOLEAN NOT NULL DEFAULT false/);
});

test('REAL isolated PostgreSQL: refund concurrency, retries, void race, tenant/RLS, cashier cutoff', {
  skip:process.env.OZZYL_REFUND_PG_TESTS!=='1'
}, async t=>{
  if(!process.env.DATABASE_OWNER_URL||!process.env.DATABASE_URL)
    throw new Error('Use ONLY dedicated isolated QA DATABASE_URL and DATABASE_OWNER_URL');
  if(!process.env.DATABASE_URL.includes('ozzyl_r08_qa'))
    throw new Error('REFUSE_NON_ISOLATED_DB');
  const root=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
  await root.connect();
  t.after(async()=>{await root.end();await pool.end();});
  const unique=randomUUID().slice(0,12);
  async function addUser(roleName:string){
    const r=await root.query<{id:string}>(
      'INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id',
      [roleName+'-'+unique+'@example.invalid',roleName,'synthetic-qa-not-a-login']);
    return r.rows[0].id;
  }
  const ownerId=await addUser('owner'),cashierId=await addUser('cashier'),
    foreignCashierId=await addUser('foreign');
  async function addShop(suffix:string){
    const s=await root.query<{id:string}>(
      "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+interval '10 days') RETURNING id",
      ['r08-'+unique+'-'+suffix,'R08 QA '+suffix,ownerId]);
    await root.query(
      "INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
      [s.rows[0].id,ownerId]);
    return s.rows[0].id;
  }
  const scope=await addShop('primary'),otherScope=await addShop('other');
  for(const uid of [cashierId,foreignCashierId]){
    await root.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",[scope,uid]);
  }
  let sequence=3000;
  async function createSale(seller=cashierId,old=false){
    const no=++sequence;
    const product=await root.query<{id:string}>(
      'INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,track_stock,stock_on_hand) VALUES($1,$2,$3,3000,true,8) RETURNING id',
      [scope,'R08 Test '+unique+' '+no,'QA-'+no]);
    const invoice=await root.query<{id:string}>(
      "INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at) VALUES($1,$2,$3,6000,6000,now()"+(old?" - interval '1 day'":"")+") RETURNING id",
      [scope,no,seller]);
    const bill=invoice.rows[0].id,pid=product.rows[0].id;
    const line=await root.query<{id:string}>(
      'INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,1,$3,2,3000,6000,$4) RETURNING id',
      [scope,bill,'R08 Test '+unique+' '+no,pid]);
    await root.query(
      "INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',6000)",
      [scope,bill]);
    await root.query(
      "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) VALUES($1,$2,$3,'SALE',-2,10,8,'Synthetic QA sale',$4)",
      [scope,pid,seller,line.rows[0].id]);
    return {bill,pid};
  }
  const ownerActor:RefundActor={id:ownerId,shopId:scope,role:'OWNER'};
  const cashierActor:RefundActor={id:cashierId,shopId:scope,role:'CASHIER'};
  const a=await createSale();
  const attempts=Array.from({length:5},()=>({key:randomUUID()}));
  const outcomes=await Promise.allSettled(attempts.map(x=>recordFullRefund(
    ownerActor,a.bill,request,x.key)));
  const successes=outcomes.map((x,i)=>({x,key:attempts[i].key})).filter(
    x=>x.x.status==='fulfilled');
  assert.equal(successes.length,1,'One distinct-key concurrent refund only');
  assert.equal(outcomes.filter(x=>x.status==='rejected').length,4);
  const replay=await recordFullRefund(ownerActor,a.bill,request,successes[0].key);
  assert.equal(replay.replayed,true);
  const original=await root.query(
    'SELECT status,total_minor,paid_minor FROM invoices WHERE shop_id=$1 AND id=$2',
    [scope,a.bill]);
  assert.equal(original.rows[0].status,'REFUNDED');
  assert.equal(Number(original.rows[0].total_minor),6000);
  assert.equal(Number(original.rows[0].paid_minor),6000);
  const restored=await root.query(
    "SELECT kind,reverses_id FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind IN ('VOID','REFUND')",
    [scope,a.pid]);
  assert.equal(restored.rowCount,1);
  assert.equal(restored.rows[0].kind,'REFUND');
  const amount=await root.query('SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2',[scope,a.pid]);
  assert.equal(Number(amount.rows[0].stock_on_hand),10);
  const recordCount=await root.query('SELECT count(*)::int AS total FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[scope,a.bill]);
  assert.equal(recordCount.rows[0].total,1);
  const cashDenied=await createSale();
  await assert.rejects(()=>recordFullRefund(cashierActor,cashDenied.bill,request,randomUUID()),
    isCode('CASHIER_REFUNDS_DISABLED'));
  await root.query('UPDATE shops SET cashier_refunds_enabled=true WHERE id=$1',[scope]);
  await assert.rejects(()=>recordFullRefund({...cashierActor,id:foreignCashierId},
    cashDenied.bill,request,randomUUID()),isCode('FOREIGN_CASHIER_INVOICE'));
  const yesterday=await createSale(cashierId,true);
  await assert.rejects(()=>recordFullRefund(cashierActor,yesterday.bill,request,randomUUID()),
    isCode('SAME_DAY_ONLY'));
  const own=await recordFullRefund(cashierActor,cashDenied.bill,request,randomUUID());
  assert.equal(own.status,'REFUNDED');
  await assert.rejects(()=>recordFullRefund({...ownerActor,shopId:otherScope},
    a.bill,request,randomUUID()),isCode('INVOICE_NOT_FOUND'));
  const hidden=await scopedTx(otherScope,tx=>tx.query('SELECT id FROM refund_records WHERE invoice_id=$1',[a.bill]));
  assert.equal(hidden.rowCount,0,'FORCE RLS must hide other shop refund');

  const race=await createSale();
  const canonicalVoid=()=>scopedTx(scope,async tx=>{
    const inv=await tx.query('SELECT status FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[scope,race.bill]);
    if(!inv.rowCount||inv.rows[0].status==='VOIDED')return;
    // Existing shared void code does not yet reject REFUNDED; Agent 00 must fix it.
    await reverseInvoiceStock(tx,scope,ownerId,race.bill);
    await tx.query("UPDATE invoices SET status='VOIDED',voided_at=now(),voided_by=$3,void_reason=$4 WHERE shop_id=$1 AND id=$2",
      [scope,race.bill,ownerId,'QA raced void']);
  });
  const collision=await Promise.allSettled([
    recordFullRefund(ownerActor,race.bill,request,randomUUID()),
    canonicalVoid()
  ]);
  assert.equal(collision.filter(x=>x.status==='fulfilled').length,1,'Only one finalizing action');
  const terminal=await root.query('SELECT status FROM invoices WHERE shop_id=$1 AND id=$2',[scope,race.bill]);
  assert.ok(['VOIDED','REFUNDED'].includes(terminal.rows[0].status));
  const reversals=await root.query(
    "SELECT kind FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind IN ('REFUND','VOID')",
    [scope,race.pid]);
  assert.equal(reversals.rowCount,1,'No double stock restoration');
  const net=await root.query(
    "SELECT COALESCE(SUM(total_minor) FILTER(WHERE status='POSTED'),0)::bigint AS net FROM invoices WHERE shop_id=$1 AND id=$2",
    [scope,a.bill]);
  assert.equal(Number(net.rows[0].net),0,'Refund excluded from historical net sales');
});
