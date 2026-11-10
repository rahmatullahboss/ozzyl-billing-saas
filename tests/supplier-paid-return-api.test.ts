import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

/** Only executes against a generated localhost PG18 QA database, NEVER persistent data. */
test('039 supplier paid-return: real Fastify/PG18 money, Owner, RLS and immutable evidence', {
  skip:process.env.OZZYL_INTEGRATION_QA!=='1',timeout:90_000
},async t=>{
  const {config}=await import('../src/config.js');
  const ownerURL=new URL(config.ownerUrl),appURL=new URL(config.databaseUrl);
  for(const u of [ownerURL,appURL]){
    assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,'55492');
    assert.match(u.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
  }
  assert.equal(ownerURL.pathname,appURL.pathname);
  assert.equal(config.production,false);
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const admin=new pg.Client({connectionString:ownerURL.toString()});
  const directApp=new pg.Client({connectionString:appURL.toString()});
  await admin.connect();await directApp.connect();
  const api=await buildApp();await api.ready();
  const tag=randomUUID().slice(0,10);
  async function member(label:string){
    const id=randomUUID(),token=randomUUID()+randomUUID();
    await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!TEST_ONLY!',now())",
      [id,'spr039-'+tag+'-'+label+'@example.invalid',label]);
    await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
      [sessionTokenHash(token),id]);
    return {id,cookie:cookieName+'='+token};
  }
  async function shop(label:string,userId:string){
    const id=randomUUID();
    await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
      [id,'spr039-'+label+'-'+tag,label,userId]);
    await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,userId]);
    return id;
  }
  const send=(user:{cookie:string},shopId:string,method:'GET'|'POST'|'PATCH',route:string,body?:unknown,key?:string)=>
    api.inject({method,url:'/api/shops/'+shopId+route,headers:{
      cookie:user.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
    },...(body===undefined?{}:{payload:body as object})});
  try{
    const owner=await member('owner'),foreign=await member('foreign'),cashier=await member('cashier');
    const a=await shop('a',owner.id),b=await shop('b',foreign.id);
    await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a,cashier.id]);
    const pr=await admin.query(`INSERT INTO catalog_products
      (shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
      VALUES($1,$2,$3,1200,true,true,0,'PCS') RETURNING id`,
      [a,'Supplier 039 '+tag,'SP39-'+tag]);
    const productId=pr.rows[0].id as string;
    const supplier=await send(owner,a,'POST','/suppliers',{
      name:'039 Supplier '+tag,phone:null,contact:null,address:null
    });
    assert.equal(supplier.statusCode,201,supplier.body);
    const supplierId=supplier.json().supplier.id as string;
    async function createReceipt(cost:number,count=10){
      const draft=await send(owner,a,'POST','/purchases',{
        supplierId,reference:'PAID-039',note:null,lines:[{
          productId,packageLabel:'box',packQuantity:String(count),
          contentQuantity:'1',unitCostMinor:cost
        }]
      },randomUUID());
      assert.equal(draft.statusCode,201,draft.body);
      const orderId=draft.json().orderId as string;
      assert.equal((await send(owner,a,'POST','/purchases/'+orderId+'/confirm',{})).statusCode,200);
      const detail=await send(owner,a,'GET','/purchases/'+orderId);
      const lineId=detail.json().order.lines[0].purchaseOrderLineId as string;
      const receipt=await send(owner,a,'POST','/purchases/'+orderId+'/receipts',{
        reference:'039-DELIVERY',lines:[{purchaseOrderLineId:lineId,receivePacks:String(count)}]
      },randomUUID());
      assert.equal(receipt.statusCode,201,receipt.body);
      const payableId=receipt.json().payableId as string;
      const payables=await send(owner,a,'GET','/purchases/'+orderId+'/payables');
      const receiptLineId=payables.json().payables[0].lines[0].receiptLineId as string;
      return {orderId,payableId,receiptLineId};
    }
    const s=await createReceipt(1000);
    const pay=await send(owner,a,'POST','/purchase-payables/'+s.payableId+'/payments',
      {amountMinor:7500,method:'MANUAL_BANK',reference:'MANUAL-PAID'},randomUUID());
    assert.equal(pay.statusCode,201,pay.body);
    const body={purchaseReceiptLineId:s.receiptLineId,returnBaseUnits:'4',
      reason:'Four defective physical items',reference:'039-RETURN'};
    await t.test('split 4000 into 2500 AP offset and 1500 refund claim, exactly once',async()=>{
      const key=randomUUID();
      const both=await Promise.all([
        send(owner,a,'POST','/purchase-payables/'+s.payableId+'/returns',body,key),
        send(owner,a,'POST','/purchase-payables/'+s.payableId+'/returns',body,key)
      ]);
      assert.deepEqual(both.map(x=>x.statusCode).sort(),[200,201],both.map(x=>x.body).join('\n'));
      assert.equal(both[0].json().returnId,both[1].json().returnId);
      assert.equal(both[0].json().creditMinor,'4000');
      assert.equal(both[0].json().apOffsetMinor,'2500');
      assert.equal(both[0].json().refundReceivableMinor,'1500');
      assert.equal(both[0].json().remainingDueMinor,'0');
      assert.equal(both[0].json().receivedMoney,false);
      assert.equal((await send(owner,a,'POST','/purchase-payables/'+s.payableId+'/returns',
        {...body,reason:'DIFFERENT'},key)).statusCode,409);
      const view=await send(owner,a,'GET','/purchases/'+s.orderId+'/payables');
      assert.equal(view.statusCode,200,view.body);
      const ledger=view.json().payables[0];
      assert.equal(ledger.creditedMinor,'4000');
      assert.equal(ledger.apOffsetMinor,'2500');
      assert.equal(ledger.refundReceivableMinor,'1500');
      assert.equal(ledger.refundDueMinor,'1500');
      assert.equal(ledger.dueMinor,'0');
      assert.equal(ledger.paidMinor,'7500');
      assert.equal(ledger.returns[0].creditNoteStatus,'AWAITING_NOTE');
      assert.equal((await admin.query(`SELECT count(*)::int AS n FROM stock_movements
        WHERE shop_id=$1 AND kind='SUPPLIER_RETURN'`,[a])).rows[0].n,1);
      assert.equal((await admin.query(`SELECT stock_on_hand::text FROM catalog_products
        WHERE shop_id=$1 AND id=$2`,[a,productId])).rows[0].stock_on_hand,'6');
      assert.equal((await admin.query(`SELECT count(*)::int AS n FROM purchase_supplier_return_allocations
        WHERE shop_id=$1 AND payable_id=$2`,[a,s.payableId])).rows[0].n,1);
      assert.equal((await admin.query(`SELECT count(*)::int AS n FROM purchase_supplier_refund_receivables
        WHERE shop_id=$1 AND payable_id=$2`,[a,s.payableId])).rows[0].n,1);
    });
    const paidView=await send(owner,a,'GET','/purchases/'+s.orderId+'/payables');
    const item=paidView.json().payables[0].returns[0] as {returnId:string;receivableId:string;allocationId:string};
    const refundRoute='/supplier-refund-receivables/'+item.receivableId+'/receipts';
    const noteRoute='/purchase-supplier-returns/'+item.returnId+'/credit-notes';
    await t.test('Owner-only endpoint and foreign-shop guessed UUIDs cannot read or post',async()=>{
      assert.equal((await send(cashier,a,'GET','/purchases/'+s.orderId+'/payables')).statusCode,403);
      assert.equal((await send(cashier,a,'POST',noteRoute,{
        supplierNoteReference:'CN-039',status:'ACKNOWLEDGED',issuedOn:null,detail:null
      },randomUUID())).statusCode,403);
      assert.equal((await send(cashier,a,'POST',refundRoute,{
        amountMinor:'10',method:'CASH',reference:'RECEIVED',receivedAt:new Date().toISOString()
      },randomUUID())).statusCode,403);
      assert.equal((await send(foreign,b,'POST',noteRoute,{
        supplierNoteReference:'CN-039',status:'ACKNOWLEDGED',issuedOn:null,detail:null
      },randomUUID())).statusCode,404);
      assert.equal((await send(foreign,b,'POST',refundRoute,{
        amountMinor:'10',method:'CASH',reference:'RECEIVED',receivedAt:new Date().toISOString()
      },randomUUID())).statusCode,404);
    });
    await t.test('Supplier credit note is independent from refund, idempotent, append-only dispute',async()=>{
      const note={supplierNoteReference:'CN-039',status:'ACKNOWLEDGED',issuedOn:null,detail:null};
      const key=randomUUID();
      const first=await send(owner,a,'POST',noteRoute,note,key);
      assert.equal(first.statusCode,201,first.body);
      assert.equal(first.json().receivedMoney,false);
      assert.equal((await send(owner,a,'POST',noteRoute,note,key)).statusCode,200);
      assert.equal((await send(owner,a,'POST',noteRoute,{...note,status:'DISPUTED'},key)).statusCode,409);
      const next=await send(owner,a,'POST',noteRoute,{...note,status:'DISPUTED'},randomUUID());
      assert.equal(next.statusCode,201,next.body);
      assert.equal((await send(owner,a,'POST',noteRoute,note,randomUUID())).statusCode,409);
      const view=await send(owner,a,'GET','/purchases/'+s.orderId+'/payables');
      assert.equal(view.json().payables[0].returns[0].creditNoteStatus,'DISPUTED');
      assert.equal(view.json().payables[0].refundReceivedMinor,'0');
      assert.equal(view.json().payables[0].refundDueMinor,'1500');
    });
    await t.test('Partial refund evidence 1000, replay 200, remaining 500, no money auto-post',async()=>{
      const body={amountMinor:'1000',method:'MANUAL_BANK',
        reference:'BANK-MANUAL-039',receivedAt:new Date().toISOString()};
      const key=randomUUID();
      const first=await send(owner,a,'POST',refundRoute,body,key);
      assert.equal(first.statusCode,201,first.body);
      assert.equal(first.json().remainingRefundDueMinor,'500');
      assert.equal(first.json().bankPosted,false);
      assert.equal(first.json().drawerPosted,false);
      assert.equal(first.json().recordedOnly,true);
      assert.equal((await send(owner,a,'POST',refundRoute,body,key)).statusCode,200);
      assert.equal((await send(owner,a,'POST',refundRoute,{...body,amountMinor:'999'},key)).statusCode,409);
      assert.equal((await send(owner,a,'POST',refundRoute,{...body,amountMinor:'501'},randomUUID())).statusCode,422);
      const view=await send(owner,a,'GET','/purchases/'+s.orderId+'/payables');
      assert.equal(view.json().payables[0].refundReceivedMinor,'1000');
      assert.equal(view.json().payables[0].refundDueMinor,'500');
      assert.equal(view.json().payables[0].dueMinor,'0');
      const count=async(sql:string)=>Number((await admin.query(sql,[a])).rows[0].n);
      assert.equal(await count('SELECT count(*)::int AS n FROM expenses WHERE shop_id=$1'),0);
      assert.equal(await count('SELECT count(*)::int AS n FROM cash_drawer_events WHERE shop_id=$1'),0);
      assert.equal(await count('SELECT count(*)::int AS n FROM invoice_payments WHERE shop_id=$1'),0);
    });
    await t.test('distinct concurrent refund receipts cannot over-allocate',async()=>{
      const request=(key:string)=>send(owner,a,'POST',refundRoute,{
        amountMinor:'400',method:'CASH',reference:'CASH-039-'+key,receivedAt:new Date().toISOString()
      },key);
      const both=await Promise.all([request(randomUUID()),request(randomUUID())]);
      assert.deepEqual(both.map(x=>x.statusCode).sort(),[201,422],both.map(x=>x.body).join('\n'));
      const view=await send(owner,a,'GET','/purchases/'+s.orderId+'/payables');
      assert.equal(view.json().payables[0].refundReceivedMinor,'1400');
      assert.equal(view.json().payables[0].refundDueMinor,'100');
      assert.equal((await send(owner,a,'POST',refundRoute,{
        amountMinor:'100',method:'CASH',reference:'FINAL-039',receivedAt:new Date().toISOString()
      },randomUUID())).statusCode,201);
      assert.equal((await send(owner,a,'POST',refundRoute,{
        amountMinor:'1',method:'CASH',reference:'EXCESS-039',receivedAt:new Date().toISOString()
      },randomUUID())).statusCode,422);
    });
    await t.test('AP-only physical return accepts a credit note without a refund receivable',async()=>{
      const ap=await createReceipt(501,2);
      const ret=await send(owner,a,'POST','/purchase-payables/'+ap.payableId+'/returns',{
        purchaseReceiptLineId:ap.receiptLineId,returnBaseUnits:'1',
        reason:'One damaged AP-only item',reference:'AP-CREDIT'
      },randomUUID());
      assert.equal(ret.statusCode,201,ret.body);
      assert.equal(ret.json().refundReceivableMinor,'0');
      assert.equal(ret.json().apOffsetMinor,'501');
      assert.equal(ret.json().refundReceivableId,null);
      const note=await send(owner,a,'POST','/purchase-supplier-returns/'+ret.json().returnId+'/credit-notes',{
        supplierNoteReference:'AP-NOTE-039',status:'ACKNOWLEDGED',issuedOn:null,detail:null
      },randomUUID());
      assert.equal(note.statusCode,201,note.body);
      assert.equal(note.json().receivableId,null);
    });
    await t.test('fully paid receipt returns create 100% receivable and no negative AP',async()=>{
      const full=await createReceipt(277,3);
      const pay=await send(owner,a,'POST','/purchase-payables/'+full.payableId+'/payments',
        {amountMinor:831,method:'CASH',reference:'ALREADY-PAID'},randomUUID());
      assert.equal(pay.statusCode,201,pay.body);
      assert.equal(pay.json().remainingDueMinor,'0');
      const fullReturn=await send(owner,a,'POST','/purchase-payables/'+full.payableId+'/returns',{
        purchaseReceiptLineId:full.receiptLineId,returnBaseUnits:'2',
        reason:'Paid stock quality rejection',reference:'FULLY-PAID-039'
      },randomUUID());
      assert.equal(fullReturn.statusCode,201,fullReturn.body);
      assert.equal(fullReturn.json().creditMinor,'554');
      assert.equal(fullReturn.json().apOffsetMinor,'0');
      assert.equal(fullReturn.json().refundReceivableMinor,'554');
      assert.equal(fullReturn.json().remainingDueMinor,'0');
      assert.ok(fullReturn.json().refundReceivableId);
      const view=await send(owner,a,'GET','/purchases/'+full.orderId+'/payables');
      assert.equal(view.json().payables[0].dueMinor,'0');
      assert.equal(view.json().payables[0].refundDueMinor,'554');
      assert.equal(view.json().payables[0].paidMinor,'831');
    });
    await t.test('wrong source/payable, over-return and fully reserved stock fail atomically',async()=>{
      const ap=await createReceipt(101,2);
      assert.equal((await send(owner,a,'POST','/purchase-payables/'+ap.payableId+'/returns',{
        purchaseReceiptLineId:s.receiptLineId,returnBaseUnits:'1',
        reason:'Wrong payable receipt line',reference:null
      },randomUUID())).statusCode,422);
      assert.equal((await send(owner,a,'POST','/purchase-payables/'+ap.payableId+'/returns',{
        purchaseReceiptLineId:ap.receiptLineId,returnBaseUnits:'3',
        reason:'Over receiving quantity',reference:null
      },randomUUID())).statusCode,422);
      await admin.query('UPDATE catalog_products SET reserved_pieces=stock_on_hand WHERE shop_id=$1 AND id=$2',[a,productId]);
      assert.equal((await send(owner,a,'POST','/purchase-payables/'+ap.payableId+'/returns',{
        purchaseReceiptLineId:ap.receiptLineId,returnBaseUnits:'1',
        reason:'Reserved physical unit',reference:null
      },randomUUID())).statusCode,422);
      await admin.query('UPDATE catalog_products SET reserved_pieces=0 WHERE shop_id=$1 AND id=$2',[a,productId]);
    });
    await t.test('FORCE RLS / composite FK and immutable history deny cross-shop SQL spoof',async()=>{
      for(const table of ['purchase_supplier_return_allocations','purchase_supplier_refund_receivables',
        'purchase_supplier_credit_note_events','purchase_supplier_refund_receipts']){
        const r=await admin.query('SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass',
          ['public.'+table]);
        assert.equal(r.rows[0].relrowsecurity,true,table+' RLS');
        assert.equal(r.rows[0].relforcerowsecurity,true,table+' FORCE');
        const grant=await admin.query(`SELECT has_table_privilege('ozzyl_app',$1,'UPDATE') AS update,
          has_table_privilege('ozzyl_app',$1,'DELETE') AS delete`,['public.'+table]);
        assert.equal(grant.rows[0].update,false,table+' UPDATE denied');
        assert.equal(grant.rows[0].delete,false,table+' DELETE denied');
      }
      await directApp.query('BEGIN');
      try{
        await directApp.query("SELECT set_config('app.shop_id',$1,true)",[b]);
        assert.equal((await directApp.query('SELECT count(*)::int AS n FROM purchase_supplier_refund_receivables WHERE id=$1',
          [item.receivableId])).rows[0].n,0);
        await assert.rejects(directApp.query(`INSERT INTO purchase_supplier_refund_receipts
          (shop_id,receivable_id,amount_minor,method,reference,received_at,recorded_by)
          VALUES($1,$2,1,'CASH','FORGED',now(),$3)`,[b,item.receivableId,foreign.id]),/foreign key|violates row-level security|permission denied|SUPPLIER_039_CLAIM_NOT_FOUND/);
      }finally{await directApp.query('ROLLBACK').catch(()=>{});}
      await directApp.query('BEGIN');
      try{
        await directApp.query("SELECT set_config('app.shop_id',$1,true)",[a]);
        await assert.rejects(directApp.query('UPDATE purchase_supplier_refund_receipts SET amount_minor=1 WHERE shop_id=$1',[a]),/permission denied/);
      }finally{await directApp.query('ROLLBACK').catch(()=>{});}
      // SQL-forgery probes use separate transactions because PostgreSQL aborts a
      // statement's surrounding transaction after a constraint violation.
      async function directDeny(sql:string,args:unknown[],pattern:RegExp){
        await directApp.query('BEGIN');
        try{
          await directApp.query("SELECT set_config('app.shop_id',$1,true)",[a]);
          await assert.rejects(directApp.query(sql,args),pattern);
        }finally{await directApp.query('ROLLBACK').catch(()=>{});}
      }
      await directDeny(`INSERT INTO purchase_supplier_return_allocations
        (shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by)
        VALUES($1,$2,$3,1,1,$4)`,[a,item.returnId,s.payableId,owner.id],/SUPPLIER_039_INVALID_AP_SPLIT/);
      await directDeny(`INSERT INTO purchase_supplier_refund_receivables
        (shop_id,return_allocation_id,payable_id,supplier_id,amount_minor,created_by)
        VALUES($1,$2,$3,$4,1,$5)`,[a,item.allocationId,s.payableId,supplierId,owner.id],/SUPPLIER_039_INVALID_CLAIM_AMOUNT/);
      await directDeny(`INSERT INTO purchase_supplier_refund_receipts
        (shop_id,receivable_id,amount_minor,method,reference,received_at,recorded_by)
        VALUES($1,$2,2000,'CASH','FORGED-MONEY',now(),$3)`,
        [a,item.receivableId,owner.id],/SUPPLIER_039_REFUND_OVER_RECEIPT/);
    });
    await t.test('application generic role cannot forge 038 privileged physical CASH posting',async()=>{
      const f=await admin.query("SELECT oid::regprocedure::text AS signature FROM pg_proc WHERE proname='confirm_physical_cash_refund' LIMIT 1");
      assert.ok(f.rowCount);
      const permission=await admin.query('SELECT has_function_privilege($1,$2,$3) AS allowed',
        ['ozzyl_app','public.'+f.rows[0].signature,'EXECUTE']);
      assert.equal(permission.rows[0].allowed,false,'038 privileged posting must stay denied');
    });
    await t.test('inactive Owner session fails new refund and note writes',async()=>{
      await admin.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[a,owner.id]);
      assert.equal((await send(owner,a,'POST',noteRoute,{
        supplierNoteReference:'NOT_ALLOWED',status:'ACKNOWLEDGED',issuedOn:null,detail:null
      },randomUUID())).statusCode,403);
      assert.equal((await send(owner,a,'POST',refundRoute,{
        amountMinor:'1',method:'CASH',reference:'NOT_ALLOWED',receivedAt:new Date().toISOString()
      },randomUUID())).statusCode,403);
    });
  }finally{
    await api.close();await admin.end();await directApp.end();
  }
});
