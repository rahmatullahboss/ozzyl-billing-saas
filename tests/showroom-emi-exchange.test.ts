import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../src/auth.js';
import {reconcileExchangeEmiInTx} from '../src/commerce/exchange-emi-settlement.js';

const shop=randomUUID(),owner=randomUUID(),old=randomUUID(),replacement=randomUUID(),
  oldPlan=randomUUID(),allocation=randomUUID();
const actor={shopId:shop,id:owner,role:'OWNER'} as ShopActor;
const input={originalInvoiceId:old,replacementInvoiceId:replacement};
const result=(rows:any[])=>({rows,rowCount:rows.length});
function fixture(options:{oldPlan?:boolean;fullReplacement?:boolean;forgedCredit?:boolean;
  originalDue?:number;duplicateOriginalPlan?:boolean;wrongActor?:boolean;
  emiSchemaReady?:boolean;corruptCancellationReceipt?:boolean;
  corruptReplacementInvoiceReceipt?:boolean;omitEmiEvent?:boolean}={}){
  const statements:string[]=[],audits:any[]=[],emiEvents:unknown[][]=[];
  const oldActive=options.oldPlan??false;
  let newTerms:{frequency:string;firstDueOn:string;installmentCount:number}|null=null;
  let status:'ACTIVE'|'CANCELLED'='ACTIVE';
  let newEmiId:string|null=null;
  const total=1000,paid=200;
  const oldDue=options.originalDue??0;
  const oldCredit=1000-oldDue;
  const replacementPaid=options.fullReplacement?1000:200;
  const tx={async query(sql:string,args:unknown[]=[]){
    statements.push(sql);
    if(sql.includes('JOIN memberships m ON m.shop_id=s.id'))
      return result([{role:'OWNER',active:true,active_until:new Date('2099-01-01'),
        subscription_mode:'ONGOING',subscription_disabled_at:null}]);
    if(sql.includes('FROM invoices i WHERE i.shop_id=$1 AND i.id=$2')){
      const isOld=args[1]===old;
      assert.equal(args[0],shop);
      return result([{id:isOld?old:replacement,total_minor:String(total),
        paid_minor:isOld?String(paid):String(replacementPaid),
        payment_sum:isOld?String(paid):String(replacementPaid),
        legacy_credit:'0',partial_credit:isOld?String(oldCredit):'0',
        refund_sum:isOld?String(Math.max(0,paid-oldDue)):'0',
        status:'POSTED',tracked_order:true,delivery_stage:'FULFILLED'}]);
    }
    if(sql.includes('FROM g10_exchange_allocations a')){
      assert.deepEqual(args,[shop,old,replacement]);
      return result([{id:allocation,allocated_minor:'200',
        refund_minor:options.forgedCredit?'201':'200',
        payment_minor:'200',return_credit_minor:String(oldCredit),
        actor_user_id:options.wrongActor?randomUUID():owner}]);
    }
    if(sql.includes("to_regclass('showroom_emi_plans')"))
      return result([{installed:options.emiSchemaReady!==false}]);
    if(sql.includes("to_regclass('public.commerce_shop_capabilities')"))
      return result([{ready:true}]);
    if(sql.includes('SELECT commerce_shop_capability_active('))
      return result([{active:true}]);
    if(sql.startsWith('INSERT INTO showroom_emi_plans')){
      newEmiId=randomUUID();
      newTerms={frequency:String(args[5]),firstDueOn:String(args[6]),
        installmentCount:Number(args[7])};
      return result([{id:newEmiId}]);
    }
    if(sql.startsWith('INSERT INTO showroom_emi_revisions')||
       sql.startsWith('INSERT INTO showroom_emi_installments'))return result([{id:randomUUID()}]);
    if(sql.includes('SELECT current_revision FROM showroom_emi_plans'))
      return result([{current_revision:1}]);
    if(sql.includes('FROM showroom_emi_plans')&&sql.includes("status='ACTIVE'")){
      if(args[1]===old&&oldActive&&status==='ACTIVE')
        return result(options.duplicateOriginalPlan?[{id:oldPlan},{id:randomUUID()}]:[{id:oldPlan}]);
      if(args[1]===replacement&&newEmiId)return result([{id:newEmiId}]);
      return result([]);
    }
    if(sql.includes('FROM showroom_emi_plans')&&sql.includes('id=$2')){
      if(args[1]===oldPlan)return result([{id:oldPlan,invoice_id:old,current_revision:1,
        status:options.corruptCancellationReceipt&&status==='CANCELLED'?'ACTIVE':status,
        original_total_minor:'1000',original_paid_minor:'200',original_principal_minor:'800',
        original_frequency:'MONTHLY',original_first_due_on:'2026-11-20',
        original_installment_count:2}]);
      if(newEmiId&&args[1]===newEmiId)return result([{id:newEmiId,
        invoice_id:options.corruptReplacementInvoiceReceipt?randomUUID():replacement,
        current_revision:1,status:'ACTIVE',original_total_minor:'1000',
        original_paid_minor:'200',original_principal_minor:'800',
        original_frequency:newTerms?.frequency??'MONTHLY',
        original_first_due_on:newTerms?.firstDueOn??'2027-01-15',
        original_installment_count:newTerms?.installmentCount??2}]);
      return result([]);
    }
    if(sql.includes('FROM showroom_emi_revisions'))
      return result([{frequency:newEmiId&&args[1]===newEmiId?newTerms?.frequency:'MONTHLY',
        first_due_on:newEmiId&&args[1]===newEmiId?newTerms?.firstDueOn:'2026-11-20',
        installment_count:newEmiId&&args[1]===newEmiId?newTerms?.installmentCount:2,
        principal_minor:'800',paid_baseline_minor:'200'}]);
    if(sql.includes('FROM showroom_emi_installments'))
      return result([{installment_no:1,due_on:'2026-11-20',due_minor:'400'},
        {installment_no:2,due_on:'2026-12-20',due_minor:'400'}]);
    if(sql.startsWith("UPDATE showroom_emi_plans SET status='CANCELLED'")){
      status='CANCELLED';return result([{status}]);
    }
    if(sql.startsWith('INSERT INTO showroom_emi_events')){
      if(!options.omitEmiEvent)emiEvents.push(args);
      return result([{id:randomUUID()}]);
    }
    if(sql.includes('SELECT COUNT(*)::int AS n')&&
       sql.includes('FROM showroom_emi_events')){
      const matched=emiEvents.filter(e=>
        e[0]===args[0]&&e[1]===args[2]&&e[2]===args[1]&&
        e[3]===args[3]&&e[4]===args[4]);
      return result([{n:matched.length}]);
    }
    if(sql.startsWith('INSERT INTO audit_events')){
      audits.push({action:args[2],detail:JSON.parse(String(args[4]))});return result([{id:randomUUID()}]);
    }
    throw Error('Unexpected SQL '+sql.slice(0,150));
  }} as unknown as PoolClient;
  return {tx,statements,audits};
}

test('legacy G10 exchange works when optional EMI schema is not installed; signed EMI cannot be discarded',async()=>{
  const legacy=fixture({emiSchemaReady:false});
  const result=await reconcileExchangeEmiInTx(legacy.tx,actor,input);
  assert.equal(result.originalEmiPlanId,null);
  assert.equal(result.replacementEmiPlanId,null);
  assert.equal(result.externalPaymentTransferExecuted,false);
  assert.ok(!legacy.statements.some(sql=>sql.includes('FROM showroom_emi_plans')));
  const signed=fixture({emiSchemaReady:false});
  await assert.rejects(()=>reconcileExchangeEmiInTx(signed.tx,actor,{
    ...input,replacementAgreement:{frequency:'MONTHLY',firstDueOn:'2027-01-15',
      installmentCount:4,reason:'Signed owner approved replacement'}
  }),(e:any)=>e.code==='G10_EMI_SCHEMA_UNAVAILABLE');
  assert.ok(!signed.statements.some(sql=>sql.includes('INSERT INTO showroom_emi_plans')));
});
test('exchange without active EMI reads only original canonical allocation and money',async()=>{
  const h=fixture(),r=await reconcileExchangeEmiInTx(h.tx,actor,input);
  assert.equal(r.externalPaymentTransferExecuted,false);
  assert.equal(r.originalAgreementAction,'NONE');
  assert.equal(r.replacementEmiPlanId,null);
  assert.equal(r.replacementRemainingDueMinor,'800');
  assert.equal(h.audits.length,0);
});
test('partial-paid original EMI with replacement due requires new signed terms, no partial posting',async()=>{
  const h=fixture({oldPlan:true});
  await assert.rejects(()=>reconcileExchangeEmiInTx(h.tx,actor,input),
    (e:any)=>e.code==='G10_EMI_REPLACEMENT_AGREEMENT_REQUIRED');
  assert.equal(h.audits.length,0);
  assert.ok(!h.statements.some(s=>s.startsWith('UPDATE showroom_emi_plans')));
});
test('original EMI full financial return with fully paid replacement closes original history without fake remaining',async()=>{
  const h=fixture({oldPlan:true,fullReplacement:true});
  const r=await reconcileExchangeEmiInTx(h.tx,actor,input);
  assert.equal(r.originalAgreementAction,'CANCELLED');
  assert.equal(r.originalRemainingDueMinor,'0');
  assert.equal(r.replacementRemainingDueMinor,'0');
  assert.equal(r.externalPaymentTransferExecuted,false);
  assert.equal(h.audits.filter(a=>a.action==='EXCHANGE_EMI_RECONCILED').length,1);
  const event=h.audits.find(a=>a.action==='EXCHANGE_EMI_RECONCILED');
  assert.equal(event.detail.allocationId,allocation);
  assert.equal(event.detail.noExternalPaymentTransfer,true);
});
test('signed replacement EMI becomes one original plan with only canonical invoice money',async()=>{
  const earlier=process.env.OZZYL_SHOWROOM_EMI_ENABLED;
  process.env.OZZYL_SHOWROOM_EMI_ENABLED='true';
  try{
    const h=fixture(),signed={frequency:'MONTHLY' as const,firstDueOn:'2027-01-15',
      installmentCount:2,reason:'Owner approved replacement installment schedule'};
    const result=await reconcileExchangeEmiInTx(h.tx,actor,{
      ...input,replacementAgreement:signed
    });
    assert.ok(result.replacementEmiPlanId);
    assert.equal(result.replacementRemainingDueMinor,'800');
    assert.equal(result.originalAgreementAction,'NONE');
    assert.equal(result.externalPaymentTransferExecuted,false);
    assert.equal(h.statements.filter(s=>s.startsWith('INSERT INTO showroom_emi_plans')).length,1);
    assert.equal(h.statements.filter(s=>s.startsWith('INSERT INTO showroom_emi_revisions')).length,1);
    assert.equal(h.statements.filter(s=>s.startsWith('INSERT INTO showroom_emi_installments')).length,2);
    assert.ok(!h.statements.some(s=>s.startsWith('INSERT INTO invoice_payments')||
      s.startsWith('INSERT INTO refund_records')));
    assert.equal(h.audits.filter(a=>a.action==='EXCHANGE_EMI_RECONCILED').length,1);
  }finally{
    if(earlier===undefined)delete process.env.OZZYL_SHOWROOM_EMI_ENABLED;
    else process.env.OZZYL_SHOWROOM_EMI_ENABLED=earlier;
  }
});

test('original signed EMI cancellation requires a matching original writer receipt',async()=>{
  const h=fixture({oldPlan:true,fullReplacement:true,corruptCancellationReceipt:true});
  await assert.rejects(()=>reconcileExchangeEmiInTx(h.tx,actor,input),
    (e:any)=>e.code==='G10_EMI_ORIGINAL_CANCELLATION_RECEIPT_MISMATCH');
  assert.equal(h.audits.filter(a=>a.action==='EXCHANGE_EMI_RECONCILED').length,0);
});
test('missing same-transaction immutable EMI event prevents an exchange success receipt',async()=>{
  const h=fixture({oldPlan:true,fullReplacement:true,omitEmiEvent:true});
  await assert.rejects(()=>reconcileExchangeEmiInTx(h.tx,actor,input),
    (e:any)=>e.code==='G10_EMI_ORIGINAL_EVENT_RECEIPT_MISSING');
  assert.equal(h.audits.filter(a=>a.action==='EXCHANGE_EMI_RECONCILED').length,0);
});
test('signed replacement EMI must belong to the actual replacement invoice',async()=>{
  const existing=process.env.OZZYL_SHOWROOM_EMI_ENABLED;
  process.env.OZZYL_SHOWROOM_EMI_ENABLED='true';
  try{
    const h=fixture({corruptReplacementInvoiceReceipt:true});
    await assert.rejects(()=>reconcileExchangeEmiInTx(h.tx,actor,{
      ...input,replacementAgreement:{frequency:'MONTHLY',firstDueOn:'2027-01-15',
        installmentCount:2,reason:'Owner signed exact replacement schedule'}
    }),(e:any)=>e.code==='G10_EMI_REPLACEMENT_AGREEMENT_RECEIPT_MISMATCH');
    assert.equal(h.audits.filter(a=>a.action==='EXCHANGE_EMI_RECONCILED').length,0);
  }finally{
    if(existing===undefined)delete process.env.OZZYL_SHOWROOM_EMI_ENABLED;
    else process.env.OZZYL_SHOWROOM_EMI_ENABLED=existing;
  }
});
test('wrong actor, forged credit and duplicate active original EMI reject without issuing money',async()=>{
  for(const [opts,expected] of [
    [{wrongActor:true},'G10_EMI_CANONICAL_EXCHANGE_PROOF_REQUIRED'],
    [{forgedCredit:true},'G10_EMI_CANONICAL_EXCHANGE_AMOUNT_MISMATCH'],
    [{oldPlan:true,duplicateOriginalPlan:true},'G10_EMI_MULTIPLE_ACTIVE_PLANS']
  ] as const){
    const h=fixture(opts);
    await assert.rejects(()=>reconcileExchangeEmiInTx(h.tx,actor,input),
      (e:any)=>e.code===expected);
    assert.equal(h.audits.length,0);
  }
  const h=fixture();
  await assert.rejects(()=>reconcileExchangeEmiInTx(h.tx,
    {...actor,role:'CASHIER'},input),(e:any)=>e.code==='G10_EMI_OWNER_REQUIRED');
  assert.equal(h.statements.length,0);
});
