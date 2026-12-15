import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hasPreparedRestaurantFoodSourceTx} from '../src/restaurant-prepared-financial-guard.js';

const shop='00000000-0000-4000-8000-000000000001';
const invoice='00000000-0000-4000-8000-000000000002';

function db(found:boolean){
 const recorded:{sql:string;params:unknown[]}[]=[];
 const tx={query:async(sql:string,params:unknown[])=>{
  recorded.push({sql,params});
  return {rows:[{found}]};
 }};
 return {tx,recorded};
}
test('prepared raw ingredient movement blocks ordinary refunds even if GL or SOLD disposition missing',async()=>{
 const {tx,recorded}=db(true);
 assert.equal(await hasPreparedRestaurantFoodSourceTx(tx as any,shop,invoice),true);
 assert.deepEqual(recorded[0].params,[shop,invoice]);
 assert.match(recorded[0].sql,/restaurant_ticket_bill_links/);
 assert.match(recorded[0].sql,/restaurant_preparation_batches/);
 assert.doesNotMatch(recorded[0].sql,/restaurant_preparation_dispositions/);
 assert.doesNotMatch(recorded[0].sql,/restaurant_preparation_journal_links/);
});
test('unrelated ordinary retail invoice does not trip the prepared-food fence',async()=>{
 const {tx}=db(false);
 assert.equal(await hasPreparedRestaurantFoodSourceTx(tx as any,shop,invoice),false);
});
test('missing authoritative query row cannot grant prepared-restaurant exemption',async()=>{
 const tx={query:async()=>({rows:[]})};
 assert.equal(await hasPreparedRestaurantFoodSourceTx(tx as any,shop,invoice),false);
});
