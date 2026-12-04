import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {assertV11FreshStorefrontQa} from './v11-fresh-storefront-qa-identity.js';

/**
 * Current-schema financial report acceptance: no privileged backdating.
 * Migration 237 protects immutable issued_at; events must be recorded through
 * the canonical Owner APIs with their actual event day.
 */
test('V11 current report: cash collection, recorded refund, expense date, CSV and tenant RLS',
  {skip:process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA!=='YES',timeout:60000},
  async t=>{
    const {config}=await import('../src/config.js');
    assert.equal(config.production,false);
    assertV11FreshStorefrontQa(new URL(config.ownerUrl),new URL(config.databaseUrl));
    const {buildApp}=await import('../src/app.js');
    const {pool,scopedTx}=await import('../src/db.js');
    const db=new pg.Client({connectionString:config.ownerUrl});
    await db.connect();
    const app=await buildApp();
    t.after(async()=>{await app.close();await pool.end();await db.end();});
    const tag=randomUUID().replaceAll('-','').slice(0,12);
    const actor=async(label:string,shopId?:string)=>{
      const id=randomUUID(),shop=shopId??randomUUID(),token=randomUUID()+randomUUID();
      await db.query(
        "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA_ONLY!',now())",
        [id,'v11-report-'+tag+'-'+label+'@example.invalid',label]);
      if(!shopId)await db.query(
        "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [shop,'v11-report-'+tag+'-'+label,label,id]);
      await db.query(
        "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)",
        [shop,id,shopId?'CASHIER':'OWNER']);
      await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [createHash('sha256').update(token).digest('hex'),id]);
      return {id,shop,cookie:'ozzyl_session='+token};
    };
    const owner=await actor('A'),other=await actor('B'),cashier=await actor('cashier',owner.shop);
    const url=(shop:string,suffix:string)=>'/api/shops/'+shop+suffix;
    const send=(who:typeof owner,method:'GET'|'POST',suffix:string,payload?:object,key?:string,shop=owner.shop)=>
      app.inject({method,url:url(shop,suffix),payload,
        headers:{cookie:who.cookie,'x-ozzyl-client':'1','content-type':'application/json',
          ...(key?{'idempotency-key':key}:{})}});
    const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
    const yesterday=new Date(Date.now()-18*3600_000).toISOString().slice(0,10);

    const billInput={customer:{name:'V11 Synthetic Customer',phone:'01712345678'},
      lines:[{description:'V11 reporting product',quantity:'1',unitPriceMinor:10000}],
      payments:[{method:'CASH',amountMinor:10000}]};
    const billKey=randomUUID();
    const bill=await send(owner,'POST','/bills',billInput,billKey);
    assert.equal(bill.statusCode,201,bill.body);
    const billId=bill.json().id as string;
    const repeated=await send(owner,'POST','/bills',billInput,billKey);
    assert.equal(repeated.statusCode,200,repeated.body);
    assert.equal(repeated.json().id,billId);
    const beforeRefund=await send(owner,'GET','/reports?from='+today+'&to='+today);
    assert.equal(beforeRefund.statusCode,200,beforeRefund.body);
    assert.equal(Number(beforeRefund.json().collectedMinor),10000);
    assert.equal(Number(beforeRefund.json().grossIssuedMinor),10000);

    const refundInput={confirmed:true,reason:'V11 synthetic inspected refund',
      method:'MANUAL_BANK',expectedAmountMinor:10000};
    const refundKey=randomUUID();
    assert.equal((await send(other,'POST','/bills/'+billId+'/refund',
      refundInput,randomUUID(),owner.shop)).statusCode,403);
    const refunded=await send(owner,'POST','/bills/'+billId+'/refund',refundInput,refundKey);
    assert.equal(refunded.statusCode,201,refunded.body);
    assert.equal(refunded.json().recordedOnly,true);
    assert.equal(refunded.json().externalReversalExecuted,false);
    const replayRefund=await send(owner,'POST','/bills/'+billId+'/refund',refundInput,refundKey);
    assert.equal(replayRefund.statusCode,200,replayRefund.body);
    assert.equal(replayRefund.json().replayed,true);
    assert.equal((await send(owner,'POST','/bills/'+billId+'/refund',refundInput,randomUUID())).statusCode,409);

    // Valid cross-day dimensions: spend was incurred yesterday while the
    // payment was ACTUALLY recorded with an explicit current paidOn today.
    const cat=await send(owner,'POST','/expense-categories',{name:'V11 synthetic QA overhead'},randomUUID());
    assert.equal(cat.statusCode,201,cat.body);
    const expensePayload={
      categoryId:cat.json().category.id,title:'V11 synthetic overhead',
      amountMinor:1500,spentOn:yesterday,
      initialPayment:{amountMinor:1500,method:'CASH',paidOn:today}
    };
    const expenseKey=randomUUID();
    const expense=await send(owner,'POST','/expenses',expensePayload,expenseKey);
    assert.equal(expense.statusCode,201,expense.body);
    assert.equal((await send(owner,'POST','/expenses',expensePayload,expenseKey)).statusCode,200);
    const incurred=await send(owner,'GET','/expense-reports?from='+yesterday+'&to='+yesterday);
    assert.equal(incurred.statusCode,200,incurred.body);
    assert.equal(Number(incurred.json().incurredMinor),1500);
    assert.equal(Number(incurred.json().paidMinor),0);
    const paidToday=await send(owner,'GET','/expense-reports?from='+today+'&to='+today);
    assert.equal(paidToday.statusCode,200,paidToday.body);
    assert.equal(Number(paidToday.json().paidMinor),1500);

    const report=await send(owner,'GET','/reports?from='+today+'&to='+today);
    assert.equal(report.statusCode,200,report.body);
    assert.equal(Number(report.json().grossIssuedMinor),10000);
    assert.equal(Number(report.json().collectedMinor),10000);
    assert.equal(Number(report.json().refundRecordedMinor),10000);
    assert.equal(Number(report.json().recordedFlow.netMinor),0);
    assert.equal(Number(report.json().outstandingMinor),0);

    // Same canonical reporting API supports monthly windows; do not create a
    // separate monthly finance source or recalculate money in the frontend.
    const monthStart=today.slice(0,7)+'-01';
    const monthly=await send(owner,'GET',
      '/reports?from='+monthStart+'&to='+today);
    assert.equal(monthly.statusCode,200,monthly.body);
    assert.equal(Number(monthly.json().grossIssuedMinor),10000);
    assert.equal(Number(monthly.json().collectedMinor),10000);
    assert.equal(Number(monthly.json().refundRecordedMinor),10000);
    assert.equal(Number(monthly.json().recordedFlow.netMinor),0);
    const monthExpense=await send(owner,'GET',
      '/expense-reports?from='+monthStart+'&to='+today);
    assert.equal(monthExpense.statusCode,200,monthExpense.body);
    assert.equal(Number(monthExpense.json().paidMinor),1500);
    assert.equal(Number(monthExpense.json().incurredMinor),yesterday>=monthStart?1500:0);

    const events=await send(owner,'GET','/reports/events.csv?from='+today+'&to='+today);
    assert.equal(events.statusCode,200,events.body);
    for(const kind of ['COLLECTION','REFUND_RECORDED','EXPENSE_PAID'])
      assert.match(events.body,new RegExp('"'+kind+'"'));
    assert.match(events.body,/NOT_EXECUTED_BY_APP/);
    const csv=await send(owner,'GET','/reports/export.csv?from='+today+'&to='+today);
    assert.equal(csv.statusCode,200,csv.body);
    assert.match(csv.body,/"ISSUED_INVOICE"/);
    assert.match(csv.body,/"COLLECTION"/);
    assert.match(csv.body,/"REFUND_RECORDED"/);

    for(const suffix of ['/reports?from='+today+'&to='+today,
      '/reports/events.csv?from='+today+'&to='+today,
      '/reports/export.csv?from='+today+'&to='+today,
      '/expense-reports?from='+today+'&to='+today]){
      assert.equal((await send(cashier,'GET',suffix)).statusCode,403,
        'Cashier may not view Owner finance '+suffix);
      assert.equal((await send(other,'GET',suffix,undefined,undefined,owner.shop)).statusCode,403,
        'Another merchant may not view Owner finance '+suffix);
    }
    const foreign=await send(other,'GET','/reports/events.csv?from='+today+'&to='+today,
      undefined,undefined,other.shop);
    assert.equal(foreign.statusCode,200,foreign.body);
    assert.doesNotMatch(foreign.body,/V11 reporting product|V11 Synthetic Customer/);
    await scopedTx(other.shop,async tx=>{
      const rows=await tx.query('SELECT id FROM invoices WHERE shop_id=$1',[owner.shop]);
      assert.equal(rows.rowCount,0,'Forced RLS must isolate source invoices');
    },{isolation:'REPEATABLE READ',readOnly:true});

    const history=await db.query('SELECT count(*)::int AS n FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',
      [owner.shop,billId]);
    assert.equal(history.rows[0].n,1);
    const refundRows=await db.query('SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',
      [owner.shop,billId]);
    assert.equal(refundRows.rows[0].n,1);
    const expensePayments=await db.query('SELECT count(*)::int AS n FROM expense_payments WHERE shop_id=$1 AND expense_id=$2',
      [owner.shop,expense.json().expense.id]);
    assert.equal(expensePayments.rows[0].n,1);
  });
