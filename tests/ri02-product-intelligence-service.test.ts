import test from 'node:test';
import assert from 'node:assert/strict';
import {productIntelligenceWithinTx,ProductIntelligenceError}
  from '../src/retail/product-intelligence-service.js';
type Response={rowCount:number;rows:unknown[]};
const shop='10000000-0000-4000-8000-000000000001';
const actor='10000000-0000-4000-8000-000000000002';
const filter={windowDays:30 as const,page:1,pageSize:20,view:'ALL' as const,search:''};
test('transaction refuses cashier before any catalog query',async()=>{
  const statements:string[]=[];
  const tx={query:async(sql:string,params?:unknown[]):Promise<Response>=>{
    statements.push(sql);assert.deepEqual(params,[shop,actor]);return {rowCount:0,rows:[]};
  }};
  await assert.rejects(productIntelligenceWithinTx(tx as never,shop,actor,filter),
    (err:unknown)=>err instanceof ProductIntelligenceError&&err.statusCode===403);
  assert.equal(statements.length,1);
  assert.match(statements[0],/role='OWNER'/);
});
test('owner query uses explicit tenant, status, delivery, return and page evidence',async()=>{
  const statements:Array<{sql:string;params:unknown[]|undefined}>=[];
  const tx={query:async(sql:string,params?:unknown[]):Promise<Response>=>{
    statements.push({sql,params});
    if(statements.length===1)return {rowCount:1,rows:[{one:1}]};
    if(statements.length===2)return {rowCount:1,rows:[{as_of:'2026-11-09T18:00:00Z'}]};
    return {rowCount:1,rows:[{total:0,products:[]}]};
  }};
  const result=await productIntelligenceWithinTx(tx as never,shop,actor,filter);
  assert.equal(statements.length,3);
  assert.equal(result.from,'2026-10-12');assert.equal(result.to,'2026-11-10');
  assert.equal(result.total,0);
  const {sql,params}=statements[2];
  assert.deepEqual(params&&[params[0],params[1],params[4],params[5],params[6],params[7]],
    [shop,30,'','ALL',20,0]);
  assert.equal((params?.[2] as Date).toISOString(),'2026-10-11T18:00:00.000Z');
  assert.match(sql,/i\.shop_id=\$1::uuid/);
  assert.match(sql,/l\.shop_id=i\.shop_id/);
  assert.match(sql,/movement\.shop_id=l\.shop_id/);
  assert.match(sql,/i\.status='POSTED'/);
  assert.match(sql,/movement\.invoice_line_id=l\.id/);
  assert.match(sql,/i\.tracked_order THEN l\.delivered_quantity ELSE l\.quantity/);
  assert.match(sql,/stock_movements m/);
  assert.match(sql,/m\.created_at >=\$3::timestamptz/);
  assert.match(sql,/unbacked_lines/);
  assert.match(sql,/m\.kind IN \('RETURN','REFUND','VOID'\)/);
  assert.match(sql,/p\.track_stock=true/);
  assert.match(sql,/p\.stock_on_hand-p\.reserved_pieces/);
  assert.match(sql,/LIMIT \$7::int OFFSET \$8::int/);
  assert.doesNotMatch(sql,/\b(?:UPDATE|DELETE|INSERT)\s+(?:INTO|FROM|catalog)/i);
});
