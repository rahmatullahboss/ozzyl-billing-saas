import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {purgeExpiredHeldCartsForShop} from '../src/commerce/held-cart-expiry.js';

const SHOP='20000000-0000-4000-8000-000000000001';
test('G12 expiry purge validates bounded shop context before SQL',async()=>{
  const tx={query:async()=>{throw Error('QUERY_SHOULD_NOT_RUN');}} as unknown as PoolClient;
  for(const bad of ['', 'not-a-uuid']){
    await assert.rejects(purgeExpiredHeldCartsForShop(tx,bad,2),/G12_PURGE_SHOP_INVALID/);
  }
  for(const n of [0,-1,1.5,101,Number.NaN,Number.POSITIVE_INFINITY]){
    await assert.rejects(purgeExpiredHeldCartsForShop(tx,SHOP,n),/G12_PURGE_LIMIT_INVALID/);
  }
});
test('G12 expiry purge locks bounded expired rows and is tenant scoped',async()=>{
  let seen=0;
  const tx={query:async(sql:string,params:unknown[])=>{
    seen++;
    assert.match(sql,/FOR UPDATE SKIP LOCKED/i);
    assert.match(sql,/expires_at\s*<=\s*clock_timestamp\(\)/i);
    assert.match(sql,/DELETE FROM commerce_held_carts/i);
    assert.deepEqual(params,[SHOP,2]);
    return {rowCount:2,rows:[{id:'a'},{id:'b'}]};
  }} as unknown as PoolClient;
  const output=await purgeExpiredHeldCartsForShop(tx,SHOP,2);
  assert.deepEqual(output,{deleted:2});
  assert.equal(seen,1);
});
