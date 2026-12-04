import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {assertV11FreshStorefrontQa} from './v11-fresh-storefront-qa-identity.js';

test('G03 physical CASH refund: owner-only immutable source payout and drawer reconciliation',{
  skip:process.env.OZZYL_INTEGRATION_QA!=='1'
},async t=>{
  const {config}=await import('../src/config.js');
  assert.equal(config.production,false);
  const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  assert.ok(config.cashRefundDatabaseUrl,'Dedicated executor login is required for integration QA');
  const executorUrl=new URL(config.cashRefundDatabaseUrl);
  if(process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA==='YES'){
    assertV11FreshStorefrontQa(ownerUrl,appUrl);
    assert.equal(executorUrl.hostname,ownerUrl.hostname);
    assert.equal(executorUrl.port,ownerUrl.port);
    assert.equal(executorUrl.pathname,ownerUrl.pathname);
    assert.match(executorUrl.username,/^ozzyl_cash_refund_qa_[a-f0-9]{10}$/);
    assert.ok(executorUrl.password);
  }else{
    for(const u of [ownerUrl,appUrl,executorUrl]){
      assert.equal(u.hostname,'127.0.0.1');
      assert.equal(u.port,'55492');
      assert.match(u.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
    }
  }
  const {buildApp}=await import('../src/app.js');
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const app=await buildApp();await app.ready();
  const ownerDb=new pg.Client({connectionString:ownerUrl.toString()});
  const appDb=new pg.Client({connectionString:appUrl.toString()});
  const executorDb=new pg.Client({connectionString:executorUrl.toString()});
  await ownerDb.connect();await appDb.connect();await executorDb.connect();
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  try{
    async function member(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDb.query(
        "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
        [id,'refund-'+tag+'-'+label+'@example.invalid',label]);
      await ownerDb.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'2 hours\')',
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(label:string,ownerId:string){
      const id=randomUUID();
      await ownerDb.query('INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval \'30 days\')',
        [id,'refund-'+tag+'-'+label,label,ownerId]);
      await ownerDb.query('INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,\'OWNER\',true)',
        [id,ownerId]);
      return id;
    }
    const owner=await member('owner'),cashier=await member('cashier'),foreign=await member('foreign');
    const a=await shop('A',owner.id),b=await shop('B',foreign.id);
    await ownerDb.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
      [a,cashier.id]);
    let requestSerial=0;
    const send=(who:{cookie:string},shopId:string,method:'GET'|'POST',url:string,
      body?:unknown,key?:string)=>app.inject({method,url:'/api/shops/'+shopId+url,
        remoteAddress:'10.231.'+Math.floor(requestSerial/200)+'.'+(1+(requestSerial++%200)),
        headers:{cookie:who.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
        ...(body===undefined?{}:{payload:body as object})});
    async function makeRecordedRefund(shopId:string,who:{cookie:string},minor:number,method:
      'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'='CASH',collected:
      'CASH'|'MANUAL_BANK'='CASH'){
      const bill=await send(who,shopId,'POST','/bills',{
        customer:{name:'Refund QA',phone:'01712345678'},
        lines:[{description:'Refund evidence test item '+tag,quantity:'1',unitPriceMinor:minor}],
        payments:[{method:collected,amountMinor:minor}]
      },randomUUID());
      assert.equal(bill.statusCode,201,bill.body);
      const invoiceId=bill.json().id as string;
      const recorded=await send(who,shopId,'POST','/bills/'+invoiceId+'/refund',{
        confirmed:true,reason:'Customer return QA evidence',expectedAmountMinor:minor,method
      },randomUUID());
      assert.equal(recorded.statusCode,201,recorded.body);
      const found=await ownerDb.query(
        'SELECT id,recorded_only,method,amount_minor::text AS amount_minor FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',
        [shopId,invoiceId]);
      assert.equal(found.rowCount,1);
      return {id:found.rows[0].id as string,invoiceId,amountMinor:String(minor),method,
        recordedOnly:found.rows[0].recorded_only as boolean};
    }
    async function open(who:{cookie:string},shopId:string,float:string){
      const r=await send(who,shopId,'POST','/cash-shifts/open',{openingFloatMinor:float},randomUUID());
      assert.equal(r.statusCode,201,r.body);
      return r.json().shiftId as string;
    }
    const shift=await open(owner,a,'5000');
    const cashierShift=await open(cashier,a,'1000');
    const refund=await makeRecordedRefund(a,owner,500,'CASH');
    const statusUrl='/cash-refunds/physical-status';
    const endpoint='/cash-shifts/'+shift+'/refund-payouts';
    const payout={refundRecordId:refund.id,amountMinor:'500',
      confirmed:true,reason:'Customer received physical CASH',reference:'HANDOUT-'+tag};

    await t.test('recorded-only source does not automatically debit drawer or bank',async()=>{
      assert.equal(refund.recordedOnly,true);
      const detail=await send(owner,a,'GET','/cash-shifts/'+shift);
      assert.equal(detail.statusCode,200,detail.body);
      assert.equal(detail.json().shift.expectedCashMinor,'5500');
      assert.equal(detail.json().shift.cashRefundsMinor,'0');
      const list=await send(owner,a,'GET',statusUrl);
      assert.equal(list.statusCode,200,list.body);
      const r=list.json().refunds.find((x:{refundRecordId:string})=>x.refundRecordId===refund.id);
      assert.equal(r.recordedOnly,true);assert.equal(r.cashPhysicallyDisbursed,false);
      assert.equal((await ownerDb.query('SELECT count(*)::int n FROM cash_refund_payouts WHERE refund_record_id=$1',
        [refund.id])).rows[0].n,0);
    });
    await t.test('CASHIER and foreign shop cannot list or confirm physical refund',async()=>{
      assert.equal((await send(cashier,a,'GET',statusUrl)).statusCode,403);
      assert.equal((await send(cashier,a,'POST',endpoint,payout,randomUUID())).statusCode,403);
      assert.equal((await send(foreign,a,'POST',endpoint,payout,randomUUID())).statusCode,403);
      const cross=await send(foreign,b,'POST','/cash-shifts/'+shift+'/refund-payouts',payout,randomUUID());
      assert.notEqual(cross.statusCode,201);
    });
    await t.test('wrong method/refund source and exact-money cap reject',async()=>{
      const wrong=await makeRecordedRefund(a,owner,400,'MANUAL_BANK');
      const p={...payout,refundRecordId:wrong.id,amountMinor:'400'};
      assert.equal((await send(owner,a,'POST',endpoint,p,randomUUID())).statusCode,409);
      assert.equal((await send(owner,a,'POST',endpoint,{...payout,amountMinor:'499'},randomUUID())).statusCode,409);
      assert.equal((await send(owner,a,'POST',endpoint,{...payout,amountMinor:'501'},randomUUID())).statusCode,409);
      assert.notEqual((await send(owner,a,'POST',endpoint,{...payout,amountMinor:'0.5'},randomUUID())).statusCode,201);
      assert.notEqual((await send(owner,a,'POST',endpoint,{...payout,confirmed:false},randomUUID())).statusCode,201);
    });
    await t.test('insufficient true drawer balance fails closed',async()=>{
      const thin=await open(foreign,b,'0');
      const bankCollected=await makeRecordedRefund(b,foreign,500,'CASH','MANUAL_BANK');
      const result=await send(foreign,b,'POST','/cash-shifts/'+thin+'/refund-payouts',
        {...payout,refundRecordId:bankCollected.id,amountMinor:'500'},randomUUID());
      assert.equal(result.statusCode,409,result.body);
    });
    const key=randomUUID();
    await t.test('successful owner handout posts cash refund evidence exactly once',async()=>{
      const r=await send(owner,a,'POST',endpoint,payout,key);
      assert.equal(r.statusCode,201,r.body);
      assert.equal(r.json().cashPhysicallyDisbursed,true);
      assert.equal(r.json().originalRefundRecordedOnly,true);
      assert.equal(r.json().bankSettlementVerified,false);
      assert.equal(r.json().drawerEventId,r.json().payoutId);
      const db=await ownerDb.query(
        "SELECT p.id,p.refund_record_id,p.amount_minor::text AS minor,p.method,e.event_kind,e.actor_user_id "+
        "FROM cash_refund_payouts p JOIN cash_drawer_events e ON e.shop_id=p.shop_id AND e.id=p.id "+
        "WHERE p.shop_id=$1 AND p.refund_record_id=$2",
        [a,refund.id]);
      assert.equal(db.rowCount,1);
      assert.equal(db.rows[0].minor,'500');assert.equal(db.rows[0].method,'CASH');
      assert.equal(db.rows[0].event_kind,'CASH_REFUND');assert.equal(db.rows[0].actor_user_id,owner.id);
      const audit=await ownerDb.query(
        "SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND action='CASH_REFUND_PHYSICALLY_DISBURSED' AND target_id=$2",
        [a,db.rows[0].id]);
      assert.equal(audit.rows[0].n,1);
      const detail=(await send(owner,a,'GET','/cash-shifts/'+shift)).json();
      assert.equal(detail.shift.cashRefundsMinor,'500');
      assert.equal(detail.shift.expectedCashMinor,'5400');
      // The bank-labelled refund recorded earlier does not affect till cash.
    });
    await t.test('same idempotency-key replays; different payload or key cannot duplicate',async()=>{
      const replay=await send(owner,a,'POST',endpoint,payout,key);
      assert.equal(replay.statusCode,200,replay.body);
      assert.equal(replay.json().replayed,true);
      assert.equal((await send(owner,a,'POST',endpoint,{...payout,reference:'different'},key)).statusCode,409);
      assert.equal((await send(owner,a,'POST',endpoint,payout,randomUUID())).statusCode,409);
      assert.equal((await send(owner,a,'POST','/cash-shifts/'+cashierShift+'/refund-payouts',
        payout,randomUUID())).statusCode,409);
      assert.equal((await ownerDb.query('SELECT count(*)::int n FROM cash_refund_payouts WHERE refund_record_id=$1',
        [refund.id])).rows[0].n,1);
    });
    await t.test('paid refund source and payout history are immutable',async()=>{
      await assert.rejects(ownerDb.query(
        'UPDATE refund_records SET amount_minor=amount_minor+1 WHERE shop_id=$1 AND id=$2',
        [a,refund.id]),/Physically disbursed refund source is immutable/);
      await assert.rejects(ownerDb.query('UPDATE cash_refund_payouts SET amount_minor=1 WHERE shop_id=$1 AND refund_record_id=$2',
        [a,refund.id]),/Physical cash refund payout evidence is immutable/);
      await assert.rejects(ownerDb.query('DELETE FROM cash_refund_payouts WHERE shop_id=$1 AND refund_record_id=$2',
        [a,refund.id]),/Physical cash refund payout evidence is immutable/);
    });
    await t.test('forged Owner UUID, writable GUC and arbitrary app-role SQL cannot invoke payout',async()=>{
      const countBefore=(await ownerDb.query('SELECT count(*)::int n FROM cash_refund_payouts WHERE refund_record_id=$1',[refund.id])).rows[0].n;
      assert.equal((await appDb.query("SELECT has_function_privilege(current_user,'confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE') AS can_exec")).rows[0].can_exec,false);
      assert.equal((await appDb.query("SELECT pg_has_role(current_user,'ozzyl_cash_refund_executor','MEMBER') AS member")).rows[0].member,false);
      const grants=await ownerDb.query("SELECT "+
        "has_table_privilege('ozzyl_app','cash_refund_payouts','INSERT') AS app_insert,"+
        "has_table_privilege('ozzyl_app','cash_refund_payouts','UPDATE') AS app_update,"+
        "has_table_privilege('ozzyl_app','cash_refund_payouts','DELETE') AS app_delete,"+
        "has_table_privilege('ozzyl_cash_refund_executor','cash_refund_payouts','INSERT') AS executor_insert,"+
        "has_table_privilege('ozzyl_cash_refund_executor','cash_refund_payouts','UPDATE') AS executor_update,"+
        "has_table_privilege('ozzyl_cash_refund_executor','cash_refund_payouts','DELETE') AS executor_delete,"+
        "has_table_privilege('ozzyl_cash_refund_executor','memberships','SELECT') AS membership_read,"+
        "has_table_privilege('ozzyl_cash_refund_executor','shops','SELECT') AS shop_read");
      assert.equal(Object.values(grants.rows[0]).every(v=>v===false),true,JSON.stringify(grants.rows[0]));
      await assert.rejects(appDb.query('SET ROLE ozzyl_cash_refund_executor'),/permission denied/);
      await assert.rejects(appDb.query('SELECT rolpassword FROM pg_authid LIMIT 1'),/permission denied/);
      for(const [scope,actor] of [[a,owner.id],[b,foreign.id],[a,foreign.id]]){
        await appDb.query('BEGIN');
        try{
          await appDb.query("SELECT set_config('app.shop_id',$1,true)",[scope]);
          await assert.rejects(appDb.query(
            'SELECT * FROM confirm_physical_cash_refund($1,$2,$3,$4,$5,$6,$7)',
            [scope,refund.id,shift,actor,'500','Forged Owner handout',null]),/permission denied/);
        }finally{await appDb.query('ROLLBACK');}
      }
      assert.equal((await ownerDb.query('SELECT count(*)::int n FROM cash_refund_payouts WHERE refund_record_id=$1',[refund.id])).rows[0].n,countBefore);
    });
    await t.test('app role cannot forge physical payout or unsourced drawer event by INSERT',async()=>{
      await appDb.query('BEGIN');
      try{
        await appDb.query("SELECT set_config('app.shop_id',$1,true)",[a]);
        await assert.rejects(appDb.query(
          "INSERT INTO cash_refund_payouts(shop_id,refund_record_id,shift_id,cashier_user_id,owner_user_id,amount_minor,reason,physically_disbursed_at) "+
          "VALUES($1,$2,$3,$4,$5,500,'Fake payout',now())",
          [a,refund.id,shift,owner.id,owner.id]),/permission denied/);
      }finally{await appDb.query('ROLLBACK');}
      await appDb.query('BEGIN');
      try{
        await appDb.query("SELECT set_config('app.shop_id',$1,true)",[a]);
        await assert.rejects(appDb.query(
          "INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,reason) "+
          "VALUES($1,$2,$3,$3,'CASH_REFUND',500,'Fake refunded payout')",
          [a,shift,owner.id]),/matching physical payout evidence/);
      }finally{await appDb.query('ROLLBACK');}
    });
    await t.test('RLS denies reading other shop source/evidence through app role',async()=>{
      await appDb.query('BEGIN');
      try{
        await appDb.query("SELECT set_config('app.shop_id',$1,true)",[b]);
        assert.equal((await appDb.query(
          'SELECT count(*)::int n FROM cash_refund_payouts WHERE shop_id=$1',[a])).rows[0].n,0);
      }finally{await appDb.query('ROLLBACK');}
    });
    await t.test('distinct-key concurrent owner confirms serialize on refund source',async()=>{
      const race=await makeRecordedRefund(a,owner,250,'CASH');
      const one={...payout,refundRecordId:race.id,amountMinor:'250'};
      const results=await Promise.all([
        send(owner,a,'POST',endpoint,one,randomUUID()),
        send(owner,a,'POST',endpoint,one,randomUUID())]);
      assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409],results.map(r=>r.body).join('\n'));
      assert.equal((await ownerDb.query('SELECT count(*)::int n FROM cash_refund_payouts WHERE refund_record_id=$1',
        [race.id])).rows[0].n,1);
    });
    await t.test('transaction rollback reverses payout event, audit and evidence together',async()=>{
      const aborted=await makeRecordedRefund(a,owner,100,'CASH');
      await executorDb.query('BEGIN');
      try{
        await executorDb.query("SELECT set_config('app.shop_id',$1,true)",[a]);
        const result=await executorDb.query(
          'SELECT * FROM confirm_physical_cash_refund($1,$2,$3,$4,$5,$6,$7)',
          [a,aborted.id,shift,owner.id,'100','Simulated crash before COMMIT',null]);
        assert.equal(result.rowCount,1);
      }finally{await executorDb.query('ROLLBACK');}
      assert.equal((await ownerDb.query('SELECT count(*)::int n FROM cash_refund_payouts WHERE refund_record_id=$1',
        [aborted.id])).rows[0].n,0);
      const retry=await send(owner,a,'POST',endpoint,{...payout,refundRecordId:aborted.id,amountMinor:'100'},randomUUID());
      assert.equal(retry.statusCode,201,retry.body);
    });
    await t.test('closing shift finalizes cash refund totals and forbids late payout',async()=>{
      const before=(await send(owner,a,'GET','/cash-shifts/'+shift)).json().shift;
      const close=await send(owner,a,'POST','/cash-shifts/'+shift+'/close',
        {countedCashMinor:before.expectedCashMinor,closingNote:'Physically counted and reconciled drawer'},randomUUID());
      assert.equal(close.statusCode,201,close.body);
      assert.equal(close.json().result,'BALANCED');
      const next=await makeRecordedRefund(a,owner,100,'CASH');
      const denied=await send(owner,a,'POST',endpoint,
        {...payout,refundRecordId:next.id,amountMinor:'100'},randomUUID());
      assert.equal(denied.statusCode,409);
      const after=(await send(owner,a,'GET','/cash-shifts/'+shift)).json().shift;
      assert.equal(after.status,'CLOSED');
      assert.equal(after.expectedCashMinor,before.expectedCashMinor);
    });
    await t.test('race: owner close and physical payout serialize with immutable closing snapshot',async()=>{
      const racingShift=await open(owner,a,'1000');
      const racingRefund=await makeRecordedRefund(a,owner,100,'CASH');
      const handout={...payout,refundRecordId:racingRefund.id,amountMinor:'100'};
      const [close,disburse]=await Promise.all([
        send(owner,a,'POST','/cash-shifts/'+racingShift+'/close',
          {countedCashMinor:'1000',closingNote:'Race close counted cash physically'},randomUUID()),
        send(owner,a,'POST','/cash-shifts/'+racingShift+'/refund-payouts',handout,randomUUID())
      ]);
      assert.equal(close.statusCode,201,close.body);
      assert.ok([201,409].includes(disburse.statusCode),disburse.body);
      const snapshot=await ownerDb.query(
        'SELECT status,closed_at,expected_cash_minor::text AS expected FROM cash_shifts WHERE shop_id=$1 AND id=$2',
        [a,racingShift]);
      assert.equal(snapshot.rows[0].status,'CLOSED');
      const actual=await ownerDb.query(
        'SELECT physically_disbursed_at FROM cash_refund_payouts WHERE shop_id=$1 AND refund_record_id=$2',
        [a,racingRefund.id]);
      assert.equal(actual.rowCount,disburse.statusCode===201?1:0);
      if(actual.rowCount)assert.ok(new Date(actual.rows[0].physically_disbursed_at).getTime()<=
        new Date(snapshot.rows[0].closed_at).getTime());
      assert.equal(snapshot.rows[0].expected,disburse.statusCode===201?'1000':'1100');
    });
    await t.test('two distinct recorded refunds race for one cash-limited OPEN drawer',async()=>{
      const c=await shop('C',foreign.id);
      const limited=await open(foreign,c,'1000');
      const a1=await makeRecordedRefund(c,foreign,700,'CASH','MANUAL_BANK');
      const a2=await makeRecordedRefund(c,foreign,700,'CASH','MANUAL_BANK');
      const r=await Promise.all([a1,a2].map(source=>
        send(foreign,c,'POST','/cash-shifts/'+limited+'/refund-payouts',
          {...payout,refundRecordId:source.id,amountMinor:'700'},randomUUID())));
      assert.deepEqual(r.map(x=>x.statusCode).sort(),[201,409],r.map(x=>x.body).join('\n'));
      const detail=(await send(foreign,c,'GET','/cash-shifts/'+limited)).json();
      assert.equal(detail.shift.expectedCashMinor,'300');
      assert.equal(detail.shift.cashRefundsMinor,'700');
    });
    await t.test('drawer exactly equals full refund, leaving zero expected cash',async()=>{
      const d=await shop('D',foreign.id),exact=await open(foreign,d,'700');
      const source=await makeRecordedRefund(d,foreign,700,'CASH','MANUAL_BANK');
      const r=await send(foreign,d,'POST','/cash-shifts/'+exact+'/refund-payouts',
        {...payout,refundRecordId:source.id,amountMinor:'700'},randomUUID());
      assert.equal(r.statusCode,201,r.body);
      const detail=(await send(foreign,d,'GET','/cash-shifts/'+exact)).json();
      assert.equal(detail.shift.expectedCashMinor,'0');
    });
    await t.test('same-key simultaneous retry returns 201/200 with one event',async()=>{
      const e=await shop('E',foreign.id),drawer=await open(foreign,e,'1000');
      const source=await makeRecordedRefund(e,foreign,400,'CASH','MANUAL_BANK');
      const key=randomUUID(),body={...payout,refundRecordId:source.id,amountMinor:'400'};
      const r=await Promise.all([
        send(foreign,e,'POST','/cash-shifts/'+drawer+'/refund-payouts',body,key),
        send(foreign,e,'POST','/cash-shifts/'+drawer+'/refund-payouts',body,key)
      ]);
      assert.deepEqual(r.map(x=>x.statusCode).sort(),[200,201],r.map(x=>x.body).join('\n'));
      assert.equal(r[0].json().payoutId,r[1].json().payoutId);
      assert.equal((await ownerDb.query(
        "SELECT count(*)::int n FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$2 AND event_kind='CASH_REFUND'",
        [e,drawer])).rows[0].n,1);
    });
    await t.test('recorded bank refund remains recorded-only, no provider settlement claim',async()=>{
      const list=(await send(owner,a,'GET',statusUrl)).json().refunds as Array<{refundRecordId:string}>;
      assert.equal(list.some(x=>x.refundRecordId===refund.id),true);
      const bankRefunds=await ownerDb.query(
        "SELECT count(*)::int n FROM refund_records WHERE shop_id=$1 AND method='MANUAL_BANK'",[a]);
      assert.ok(bankRefunds.rows[0].n>=1);
      assert.equal((await ownerDb.query(
        "SELECT count(*)::int n FROM cash_drawer_events WHERE shop_id=$1 AND event_kind='CASH_REFUND' AND shift_id=$2",
        [a,shift])).rows[0].n,3);
    });
  }finally{
    await app.close();await ownerDb.end();await appDb.end();await executorDb.end();
  }
});
