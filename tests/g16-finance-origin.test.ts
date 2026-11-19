import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PoolClient} from 'pg';
import {g16ResolveFinanceOriginTx} from '../src/branch/g16-finance-origin.js';
import type {G16Principal} from '../src/branch/g16-common.js';

const SHOP='11111111-1111-4111-8111-111111111111';
const BRANCH='22222222-2222-4222-8222-222222222222';
const OTHER='33333333-3333-4333-8333-333333333333';
const ACTOR='44444444-4444-4444-8444-444444444444';
const LOCATION='55555555-5555-4555-8555-555555555555';
const SHIFT='66666666-6666-4666-8666-666666666666';
const p={actor:{id:ACTOR,shopId:SHOP,role:'OWNER'},sessionHash:'valid'} as G16Principal;
function txMock(opts:{branchShop?:string;sourceBranch?:string|null;shiftBranch?:string|null;
    shiftStatus?:string;shiftCashier?:string;scope?:string}={}){
  const sql:string[]=[];
  const tx={query:async(q:string,values?:unknown[])=>{
    sql.push(q);
    if(q.includes('current_setting'))return {rows:[{scope:opts.scope??SHOP}]};
    if(q.includes('g16_assert_actor')||q.includes('g16_lock_active_branch'))
      return {rows:[{}]};
    if(q.includes('FROM branches'))return {rows:[{id:BRANCH,shop_id:opts.branchShop??SHOP,
      code:'A',name:'Branch A',active:true,revision:'1'}]};
    if(q.includes('FROM inventory_locations'))return {rows:[{id:LOCATION,shop_id:SHOP,
      branch_id:opts.sourceBranch===undefined?BRANCH:opts.sourceBranch,
      active:true,code:'L',name:'L',kind:'SALEABLE'}]};
    if(q.includes('FROM cash_shifts'))return {rows:[{branch_id:opts.shiftBranch===undefined?BRANCH:opts.shiftBranch,
      cashier_user_id:opts.shiftCashier??ACTOR,status:opts.shiftStatus??'OPEN'}]};
    return {rows:[]};
  }} as unknown as PoolClient;
  return {tx,sql};
}
test('invoice issue uses actual stock source, no invoice-time inference',async()=>{
  const {tx}=txMock();
  assert.equal(await g16ResolveFinanceOriginTx(tx,p,{kind:'INVOICE_ISSUE',
    branchId:BRANCH,stockKind:'STOCK_TRACKED',sourceLocationIds:[LOCATION,LOCATION]}),BRANCH);
  await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock().tx,p,
    {kind:'INVOICE_ISSUE',branchId:BRANCH,stockKind:'STOCK_TRACKED',
      sourceLocationIds:[]}),/G16_FIN_TRACKED_SOURCE_REQUIRED/);
  await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock({sourceBranch:OTHER}).tx,p,
    {kind:'INVOICE_ISSUE',branchId:BRANCH,stockKind:'STOCK_TRACKED',sourceLocationIds:[LOCATION]}),
    /G16_FIN_MIXED_OR_SHARED_SOURCE_BRANCH/);
  await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock({sourceBranch:null}).tx,p,
    {kind:'INVOICE_ISSUE',branchId:BRANCH,stockKind:'STOCK_TRACKED',sourceLocationIds:[LOCATION]}),
    /G16_FIN_MIXED_OR_SHARED_SOURCE_BRANCH/);
});
test('cash collection or refund must match the currently open, own drawer',async()=>{
  const source={kind:'COLLECTION' as const,branchId:BRANCH,method:'CASH',cashShiftId:SHIFT};
  assert.equal(await g16ResolveFinanceOriginTx(txMock().tx,p,source),BRANCH);
  for(const opts of [{shiftBranch:OTHER},{shiftStatus:'CLOSED'},{shiftCashier:OTHER}]){
    await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock(opts).tx,p,source));
  }
  await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock().tx,p,
    {kind:'REFUND',branchId:BRANCH,method:'CASH'}),/G16_FIN_CASH_SHIFT_REQUIRED/);
  await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock().tx,p,
    {kind:'COLLECTION',branchId:BRANCH,method:'MANUAL_BANK',cashShiftId:SHIFT}),
    /G16_FIN_NONCASH_DRAWER_FORBIDDEN/);
});
test('void requires active owner and explicit handling branch',async()=>{
  assert.equal(await g16ResolveFinanceOriginTx(txMock().tx,p,
    {kind:'VOID',branchId:BRANCH}),BRANCH);
  const cashier={...p,actor:{...p.actor,role:'CASHIER'}} as G16Principal;
  // Unit mock is not an owner oracle: the owner flag must reach SQL enforcement.
  const sql:string[]=[];
  const tx={query:async(q:string)=>{sql.push(q);
    if(q.includes('current_setting'))return {rows:[{scope:SHOP}]};
    if(q.includes('g16_assert_actor'))throw Object.assign(new Error('owner denied'),{code:'42501'});
    return {rows:[]};
  }} as unknown as PoolClient;
  await assert.rejects(()=>g16ResolveFinanceOriginTx(tx,cashier,
    {kind:'VOID',branchId:BRANCH}),/G16_OWNER_ONLY/);
  assert.ok(sql.some(q=>q.includes('g16_assert_actor')));
});
test('tenant mismatch fails closed before source queries',async()=>{
  await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock({scope:OTHER}).tx,p,
    {kind:'SHIFT_OPEN',branchId:BRANCH}),/G16_TENANT_CONTEXT_MISMATCH/);
});
test('cash shift adjustments inherit the actual shift branch',async()=>{
  assert.equal(await g16ResolveFinanceOriginTx(txMock().tx,p,
    {kind:'SHIFT_EVENT',branchId:BRANCH,cashShiftId:SHIFT}),BRANCH);
  assert.equal(await g16ResolveFinanceOriginTx(txMock({shiftCashier:OTHER}).tx,p,
    {kind:'SHIFT_EVENT',branchId:BRANCH,cashShiftId:SHIFT}),BRANCH);
  await assert.rejects(()=>g16ResolveFinanceOriginTx(txMock({shiftBranch:OTHER}).tx,p,
    {kind:'SHIFT_EVENT',branchId:BRANCH,cashShiftId:SHIFT}),
    /G16_FIN_SHIFT_BRANCH_MISMATCH/);
});
