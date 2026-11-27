import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {assertG16OriginalStockFlowSupportedTx} from '../src/branch/g16-stock-compatibility.js';

const withFlag=async(value:string,fn:()=>Promise<void>)=>{
  const former=process.env.OZZYL_G16_RUNTIME_ENABLED;
  process.env.OZZYL_G16_RUNTIME_ENABLED=value;
  try{await fn();}finally{
    if(former===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
    else process.env.OZZYL_G16_RUNTIME_ENABLED=former;
  }
};
const sql=(mode:string)=>{
  let calls=0;
  const tx={
    query:async(statement:string,params:unknown[])=>{
      calls++;
      assert.match(statement,/SELECT mode FROM g16_shop_authority/);
      assert.deepEqual(params,['shop-a']);
      return {rows:[{mode}],rowCount:1};
    }
  } as unknown as PoolClient;
  return {tx,get calls(){return calls;}};
};
test('G16 flag OFF: original LEGACY writers stay unchanged, no G16 schema query',async()=>{
  const stub=sql('ACTIVE');
  await withFlag('false',async()=>{
    for(const op of ['TRACKED_ORDER','STOCK_CYCLE_COUNT','SUPPLIER_RETURN','MANUAL_STOCK_ADJUSTMENT'] as const)
      await assertG16OriginalStockFlowSupportedTx(stub.tx,'shop-a',op);
  });
  assert.equal(stub.calls,0);
});
test('G16 flag ON with LEGACY authority still allows original stock writers',async()=>{
  const stub=sql('LEGACY');
  await withFlag('true',async()=>{
    for(const op of ['TRACKED_ORDER','STOCK_CYCLE_COUNT','SUPPLIER_RETURN','MANUAL_STOCK_ADJUSTMENT'] as const)
      await assertG16OriginalStockFlowSupportedTx(stub.tx,'shop-a',op);
  });
  assert.equal(stub.calls,4);
});
test('G16 ACTIVE blocks legacy tracked reserve, handover and collection paths',async()=>{
  await withFlag('true',async()=>{
    await assert.rejects(
      assertG16OriginalStockFlowSupportedTx(sql('ACTIVE').tx,'shop-a','TRACKED_ORDER'),
      (err:unknown)=>(err as {code?:string}).code==='G16_TRACKED_ORDER_LOCATION_WRITER_REQUIRED');
  });
});
test('G16 ACTIVE blocks unscoped physical counts instead of inventing locations',async()=>{
  await withFlag('true',async()=>{
    await assert.rejects(
      assertG16OriginalStockFlowSupportedTx(sql('ACTIVE').tx,'shop-a','STOCK_CYCLE_COUNT'),
      (err:unknown)=>(err as {code?:string}).code==='G16_LOCATION_CYCLE_COUNT_REQUIRED');
  });
});
test('G16 ACTIVE returns 409 for legacy manual stock adjustment before any write or cached replay',async()=>{
 const stub=sql('ACTIVE');
 await withFlag('true',async()=>{
  await assert.rejects(
   assertG16OriginalStockFlowSupportedTx(stub.tx,'shop-a','MANUAL_STOCK_ADJUSTMENT'),
   (err:unknown)=>(err as {code?:string;statusCode?:number}).code==='G16_MANUAL_STOCK_LOCATION_WRITER_REQUIRED'
    && (err as {statusCode?:number}).statusCode===409);
 });
 assert.equal(stub.calls,1);
});

test('G16 ACTIVE blocks legacy supplier return without custody evidence',async()=>{
  await withFlag('true',async()=>{
    await assert.rejects(
      assertG16OriginalStockFlowSupportedTx(sql('ACTIVE').tx,'shop-a','SUPPLIER_RETURN'),
      (err:unknown)=>(err as {code?:string}).code==='G16_SUPPLIER_RETURN_LOCATION_WRITER_REQUIRED');
  });
});
