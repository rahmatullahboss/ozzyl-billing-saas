import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {verifyExchangeEmiReceiptTx} from '../src/commerce/exchange-emi-receipt-proof.js';

const shop=randomUUID(),owner=randomUUID(),oldInvoice=randomUUID(),
  newInvoice=randomUUID(),returnId=randomUUID(),allocationId=randomUUID(),
  originalPlanId=randomUUID(),replacementPlanId=randomUUID();
const allocation={id:allocationId,allocated_minor:'200',actor_user_id:owner};
const original={
  originalInvoiceId:oldInvoice,originalReturnEventId:returnId,
  replacementInvoiceId:newInvoice,internalCreditAppliedMinor:'200'
};
const emi={
  allocationId,originalInvoiceId:oldInvoice,replacementInvoiceId:newInvoice,
  originalEmiPlanId:originalPlanId,originalAgreementAction:'CANCELLED',
  replacementEmiPlanId:replacementPlanId,originalRemainingDueMinor:'0',
  replacementRemainingDueMinor:'800',internalCreditMinor:'200',
  externalPaymentTransferExecuted:false
} as const;
const ledger={
  ...emi,noExternalPaymentTransfer:true
} as Record<string,unknown>;
delete ledger.externalPaymentTransferExecuted;

function qa(opts:{atomic?:Record<string,unknown>|null;reconciled?:Record<string,unknown>|null;
  auditShop?:string;auditActor?:string}={}){
  const atomic=opts.atomic===undefined?emi:opts.atomic;
  const planAudit=opts.reconciled===undefined?ledger:opts.reconciled;
  const sqls:string[]=[];
  const client={async query(sql:string,args:unknown[]){
    sqls.push(sql);
    if(sql.includes("action='EXCHANGE_ATOMIC_POSTED'")){
      assert.equal(args[0],shop);assert.equal(args[1],oldInvoice);
      assert.equal(args[2],returnId);assert.equal(args[3],newInvoice);
      if(opts.auditShop&&opts.auditShop!==args[0])return {rows:[],rowCount:0};
      if(opts.auditActor&&opts.auditActor!==args[4])return {rows:[],rowCount:0};
      if(atomic===null)return {rows:[],rowCount:0};
      return {rows:[{matches:JSON.stringify(atomic)===JSON.stringify(JSON.parse(String(args[5])))}],rowCount:1};
    }
    if(sql.includes("action='EXCHANGE_EMI_RECONCILED'")){
      assert.deepEqual(args.slice(0,4),[shop,owner,oldInvoice,allocationId]);
      if(planAudit===null)return {rows:[],rowCount:0};
      return {rows:[{matches:JSON.stringify(planAudit)===JSON.stringify(JSON.parse(String(args[4])))}],rowCount:1};
    }
    throw Error('Unexpected receipt SQL '+sql);
  }} as unknown as PoolClient;
  return {tx:client,sqls};
}

test('new cache requires original atomic audit and signed reconciliation for actual EMI plans',async()=>{
  const h=qa();
  await verifyExchangeEmiReceiptTx(h.tx,shop,{...original,emi},allocation);
  assert.equal(h.sqls.length,2,'original atomic + EMI event, never payment writer');
  assert.ok(h.sqls.every(s=>s.includes('SELECT')));
});

test('old immutable receipts without EMI remain readable; silently stripped new EMI is rejected',async()=>{
  const previous=qa({atomic:null,reconciled:null});
  await verifyExchangeEmiReceiptTx(previous.tx,shop,original,allocation);
  assert.equal(previous.sqls.length,1);
  const stripped=qa();
  await assert.rejects(verifyExchangeEmiReceiptTx(stripped.tx,shop,original,allocation),
    (e:any)=>e.code==='G10_EMI_RECEIPT_AUDIT_MISMATCH');
});

test('forged plan IDs, money, actor, shop, missing audit and changed original EMI event are denied',async()=>{
  for(const variation of [
    {receipt:{...original,emi:{...emi,originalEmiPlanId:randomUUID()}},qa:qa()},
    {receipt:{...original,emi:{...emi,internalCreditMinor:'300'}},qa:qa()},
    {receipt:{...original,emi},qa:qa({atomic:null})},
    {receipt:{...original,emi},qa:qa({auditActor:randomUUID()})},
    {receipt:{...original,emi},qa:qa({auditShop:randomUUID()})},
    {receipt:{...original,emi},qa:qa({reconciled:null})},
    {receipt:{...original,emi},qa:qa({reconciled:{...ledger,noExternalPaymentTransfer:false}})}
  ]){
    await assert.rejects(verifyExchangeEmiReceiptTx(
      variation.qa.tx,shop,variation.receipt,allocation),
      (e:any)=>e.code==='G10_EMI_RECEIPT_AUDIT_MISMATCH');
  }
});

test('new committed receipt with neither original nor replacement EMI requires only the original atomic audit',async()=>{
  const noPlan={...emi,originalEmiPlanId:null,originalAgreementAction:'NONE',
    replacementEmiPlanId:null};
  const h=qa({atomic:noPlan,reconciled:null});
  await verifyExchangeEmiReceiptTx(h.tx,shop,{...original,emi:noPlan},allocation);
  assert.equal(h.sqls.length,1);
});
