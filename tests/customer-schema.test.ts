import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkoutCustomer,createCustomerInput,orderPhone,updateCustomerInput} from '../src/customer-schema.js';


const localNumber=['017','24567893'].join('');
const normalized='+88'+localNumber;
test('Customer phone: accepts only supported Bangladesh mobile and normalizes',()=>{
  assert.equal(orderPhone.parse(localNumber),normalized);
  assert.equal(orderPhone.parse(normalized),normalized);
  assert.equal(orderPhone.parse(' '+localNumber.slice(0,3)+' '+localNumber.slice(3)+' '),normalized);
  for(const input of ['', '12345', '01234567890', '+8801012345678', '01900abc123']){
    assert.equal(orderPhone.safeParse(input).success,false,input);
  }
});
test('Customer create and checkout: mandatory name/phone; optional address',()=>{
  assert.deepEqual(createCustomerInput.parse({name:'  ক্রেতা  ',phone:localNumber}),{name:'ক্রেতা',phone:normalized,address:null});
  assert.equal(checkoutCustomer.safeParse({name:'',phone:localNumber}).success,false);
  assert.equal(checkoutCustomer.safeParse({name:'Valid'}).success,false);
  assert.equal(checkoutCustomer.safeParse({name:'Valid',phone:localNumber,address:'X'.repeat(261)}).success,false);
  assert.equal(checkoutCustomer.safeParse({name:'Valid',phone:localNumber,address:'  দক্ষিণ বাজার  '}).data?.address,'দক্ষিণ বাজার');
  assert.equal(updateCustomerInput.safeParse({name:'Someone',address:null,active:false}).success,true);
});
test('Selected customer identity preserves shop-specific UUID validation',()=>{
  assert.equal(checkoutCustomer.safeParse({id:'not-a-uuid',name:'QA Buyer',phone:localNumber}).success,false);
  assert.equal(checkoutCustomer.safeParse({name:'QA Buyer',phone:localNumber}).success,true);
});
