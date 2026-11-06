import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createOrderInput,laterPaymentInput,handoverInput,orderDate,orderListQuery,validateOrderRange} from '../src/order-delivery-schema.js';
import {calculateLines,quantityMills} from '../src/money.js';

const lineId=randomUUID(),valid={
  customer:{name:'Test User',phone:'01712345678'},
  lines:[{description:'Steel',quantity:'5',unitPriceMinor:20000,requiresDelivery:true}],
  handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-16',initialPayments:[]
};
test('strict dates reject impossible days',()=>{
  assert.equal(orderDate.parse('2024-02-29'),'2024-02-29');
  for(const d of ['2026-02-29','2026-02-30','2026-13-01','2026-11-31','2026/11/06'])
    assert.equal(orderDate.safeParse(d).success,false,d);
});
test('strict money, exact integer poisha, no unsafe quantity',()=>{
  const result=calculateLines([{description:'Steel',quantity:'1.125',unitPriceMinor:1001}]);
  assert.equal(result.totalMinor,1126);
  assert.equal(quantityMills('1.125'),1125n);
  for(const amount of [-1,0.3,NaN,Infinity,Number.MAX_SAFE_INTEGER,'100'])
    assert.equal(laterPaymentInput.safeParse({amountMinor:amount,method:'CASH',receivedOn:'2026-11-06'}).success,false);
  assert.equal(createOrderInput.safeParse({...valid,lines:[{...valid.lines[0],quantity:'0.0001'}]}).success,false);
});
test('reject unknown fields, forged shop identity and invalid payment/delivery methods',()=>{
  assert.equal(createOrderInput.safeParse({...valid,shopId:randomUUID()}).success,false);
  assert.equal(createOrderInput.safeParse({...valid,initialPayments:[{amountMinor:100,method:'CARD',receivedOn:'2026-11-06'}]}).success,false);
  assert.equal(createOrderInput.safeParse({...valid,handoverMethod:'SHIP_LATER',expectedDeliveryOn:null}).success,false);
  assert.equal(createOrderInput.safeParse({...valid,handoverMethod:'TAKE_NOW',expectedDeliveryOn:'2026-11-16'}).success,false);
  assert.equal(createOrderInput.safeParse({...valid,initialPayments:Array(4).fill({amountMinor:100,method:'CASH',receivedOn:'2026-11-06'})}).success,false);
  assert.equal(handoverInput.safeParse({items:[{invoiceLineId:lineId,quantity:'1'},{invoiceLineId:lineId,quantity:'1'}],handedOverOn:'2026-11-06'}).success,false);
});
test('normalize Bangladesh phones, prevent invalid customer',()=>{
  assert.equal(createOrderInput.parse(valid).customer.phone,'+8801712345678');
  assert.equal(createOrderInput.safeParse({...valid,customer:{name:'',phone:'01712345678'}}).success,false);
  assert.equal(createOrderInput.safeParse({...valid,customer:{name:'Someone',phone:'01234567890'}}).success,false);
});
test('owner filtering / dates bounds',()=>{
  assert.equal(orderListQuery.parse({limit:'10'}).limit,10);
  assert.throws(()=>validateOrderRange('2026-11-16','2026-11-06'));
  assert.throws(()=>validateOrderRange('2024-01-01','2026-11-06'));
});
