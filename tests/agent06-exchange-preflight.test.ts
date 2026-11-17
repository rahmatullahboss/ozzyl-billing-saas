import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
  ExchangePreflightError,previewVerifiedExchange,type VerifiedExchangeEvidence
} from '../src/commerce/exchange-preflight.js';

const shop=randomUUID(),foreignShop=randomUUID();
const invoiceId=randomUUID(),lineId=randomUUID(),replacementId=randomUUID();
const intent=()=>({
  originalInvoiceId:invoiceId,originalInvoiceLineId:lineId,
  returnedQuantity:'1',expectedReturnCreditBeforeMinor:'0',
  replacementProductId:replacementId,replacementQuantity:'1',
  expectedReplacementUnitPriceMinor:8000,confirmed:true as const,
  reason:'Customer exchanged a verified item'
});
const evidence=(x:Partial<VerifiedExchangeEvidence>={}):VerifiedExchangeEvidence=>({
  requestShopId:shop,originalShopId:shop,originalInvoiceId:invoiceId,originalInvoiceLineId:lineId,
  originalStatus:'POSTED',originalPaidMinor:'5000',originalTotalMinor:'5000',
  originalCreditBeforeMinor:'0',originalRefundBeforeMinor:'0',
  originalUnitCode:'PCS',originalDeliveredBaseUnits:1,originalPreviouslyReturnedBaseUnits:0,
  originalReturnable:true,verifiedReturnedCreditMinor:'5000',
  replacementShopId:shop,replacementProductId:replacementId,replacementActive:true,
  replacementUnitCode:'PCS',replacementUnitPriceMinor:8000,
  replacementStockTracked:true,replacementAvailableBaseUnits:1,...x
});
function reject(code:string,fn:()=>unknown){
  assert.throws(fn,(e:unknown)=>e instanceof ExchangePreflightError&&e.code===code);
}
test('G10 returns preview only; extra payment is not a verified collection',()=>{
  const r=previewVerifiedExchange(intent(),evidence());
  assert.equal(r.postingAllowed,false);
  assert.equal(r.atomicPostingRequired,true);
  assert.deepEqual(r.difference,{
    differenceMinor:'3000',additionalCollectionMinor:'3000',
    manualRefundDueMinor:'0',action:'EXTRA_COLLECTION'
  });
});
test('G10 exact price decrease is a manual refund obligation, not executed transfer',()=>{
  const r=previewVerifiedExchange(
    {...intent(),expectedReplacementUnitPriceMinor:2000},
    evidence({replacementUnitPriceMinor:2000})
  );
  assert.deepEqual(r.difference,{
    differenceMinor:'-3000',additionalCollectionMinor:'0',
    manualRefundDueMinor:'3000',action:'MANUAL_REFUND_DUE'
  });
});
test('G10 customer may exchange at same value with zero difference',()=>{
  const r=previewVerifiedExchange({...intent(),expectedReplacementUnitPriceMinor:5000},
    evidence({replacementUnitPriceMinor:5000}));
  assert.equal(r.difference.action,'EVEN');
  assert.equal(r.difference.differenceMinor,'0');
});
test('G10 blocks wrong-shop original and replacement without leaking financial info',()=>{
  reject('EXCHANGE_SCOPE_DENIED',()=>previewVerifiedExchange(intent(),evidence({originalShopId:foreignShop})));
  reject('EXCHANGE_SCOPE_DENIED',()=>previewVerifiedExchange(intent(),evidence({replacementShopId:foreignShop})));
  reject('EXCHANGE_ORIGINAL_UNAVAILABLE',()=>previewVerifiedExchange({...intent(),originalInvoiceId:randomUUID()},evidence()));
  reject('EXCHANGE_ORIGINAL_UNAVAILABLE',()=>previewVerifiedExchange({...intent(),originalInvoiceLineId:randomUUID()},evidence()));
});
test('G10 blocks unpaid, partial-paid, previously refunded or already returned evidence',()=>{
  reject('EXCHANGE_ORIGINAL_NOT_SETTLED',()=>previewVerifiedExchange(intent(),evidence({originalPaidMinor:'2000'})));
  reject('EXCHANGE_ALREADY_ADJUSTED',()=>previewVerifiedExchange(intent(),evidence({originalRefundBeforeMinor:'100'})));
  reject('EXCHANGE_ALREADY_ADJUSTED',()=>previewVerifiedExchange(intent(),evidence({originalCreditBeforeMinor:'1'})));
  reject('EXCHANGE_RETURN_QUANTITY',()=>previewVerifiedExchange(intent(),evidence({originalPreviouslyReturnedBaseUnits:1})));
  reject('EXCHANGE_ORIGINAL_UNAVAILABLE',()=>previewVerifiedExchange(intent(),evidence({originalStatus:'REFUNDED'})));
  reject('EXCHANGE_ORIGINAL_UNAVAILABLE',()=>previewVerifiedExchange(intent(),evidence({originalReturnable:false})));
});
test('G10 reads prior fully refunded partial batches but rejects stale version and over-return',()=>{
  const prior=evidence({originalDeliveredBaseUnits:3,
    originalPreviouslyReturnedBaseUnits:2,
    originalCreditBeforeMinor:'3000',originalRefundBeforeMinor:'3000',
    verifiedReturnedCreditMinor:'2000'});
  const request={...intent(),expectedReturnCreditBeforeMinor:'3000'};
  const quote=previewVerifiedExchange(request,prior);
  assert.equal(quote.returnedCreditMinor,'2000');
  assert.equal(quote.difference.additionalCollectionMinor,'6000');
  reject('EXCHANGE_STALE_RETURN',()=>previewVerifiedExchange(intent(),prior));
  reject('EXCHANGE_RETURN_QUANTITY',()=>previewVerifiedExchange({...request,returnedQuantity:'2'},prior));
  reject('EXCHANGE_ALREADY_ADJUSTED',()=>previewVerifiedExchange(request,
    {...prior,originalRefundBeforeMinor:'2999'}));
});
test('G10 stale return version, price change and product disable are hard conflicts',()=>{
  reject('EXCHANGE_STALE_RETURN',()=>previewVerifiedExchange({...intent(),expectedReturnCreditBeforeMinor:'1'},evidence()));
  reject('EXCHANGE_STALE_PRICE',()=>previewVerifiedExchange(intent(),evidence({replacementUnitPriceMinor:9999})));
  reject('EXCHANGE_REPLACEMENT_UNAVAILABLE',()=>previewVerifiedExchange(intent(),evidence({replacementActive:false})));
  reject('EXCHANGE_REPLACEMENT_UNAVAILABLE',()=>previewVerifiedExchange(intent(),evidence({replacementProductId:randomUUID()})));
});
test('G10 last-item stock reserved elsewhere prevents preview from appearing valid',()=>{
  reject('EXCHANGE_STOCK_SHORTAGE',()=>previewVerifiedExchange(intent(),evidence({replacementAvailableBaseUnits:0})));
  reject('EXCHANGE_STOCK_SHORTAGE',()=>previewVerifiedExchange({...intent(),replacementQuantity:'2'},evidence({replacementAvailableBaseUnits:1})));
});
test('G10 over-return and fractional piece deny before any compensating change',()=>{
  reject('EXCHANGE_RETURN_QUANTITY',()=>previewVerifiedExchange({...intent(),returnedQuantity:'2'},evidence()));
  reject('EXCHANGE_RETURN_QUANTITY',()=>previewVerifiedExchange({...intent(),returnedQuantity:'0.5'},evidence()));
});
test('G10 supports measured replacement with existing base-unit conversion',()=>{
  const result=previewVerifiedExchange({...intent(),replacementQuantity:'0.5'},
    evidence({replacementUnitCode:'KG',replacementAvailableBaseUnits:500}));
  assert.equal(result.replacementTotalMinor,'4000');
  reject('EXCHANGE_STOCK_SHORTAGE',()=>previewVerifiedExchange({...intent(),replacementQuantity:'0.5'},
    evidence({replacementUnitCode:'KG',replacementAvailableBaseUnits:499})));
});
test('G10 rejects forged direct payment/refund/settlement payloads',()=>{
  for(const field of ['payment','refundExecuted','originalCreditMinor','postedInvoiceId','stockRestored']){
    assert.throws(()=>previewVerifiedExchange({...intent(),[field]:true},evidence()));
  }
});
test('G10 rejects invalid or manipulated server financial evidence',()=>{
  reject('EXCHANGE_FINANCIAL_EVIDENCE_INVALID',()=>previewVerifiedExchange(intent(),evidence({verifiedReturnedCreditMinor:'9000'})));
  reject('EXCHANGE_FINANCIAL_EVIDENCE_INVALID',()=>previewVerifiedExchange(intent(),evidence({originalTotalMinor:'not-amount'})));
  reject('EXCHANGE_FINANCIAL_EVIDENCE_INVALID',()=>previewVerifiedExchange(intent(),evidence({originalPaidMinor:'9007199254740993'})));
});
