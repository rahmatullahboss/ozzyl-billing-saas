import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {attestG16PreparedRestaurantMenuTx} from '../src/restaurant-g16-prepared-checkout.js';
const shop='00000000-0000-4000-8000-000000000001',
 user='00000000-0000-4000-8000-000000000002',
 location='00000000-0000-4000-8000-000000000003',
 branch='00000000-0000-4000-8000-000000000004',
 invoice='00000000-0000-4000-8000-000000000005',
 ticket='00000000-0000-4000-8000-000000000006',
 line1='00000000-0000-4000-8000-000000000007',
 line2='00000000-0000-4000-8000-000000000008',
 menu1='00000000-0000-4000-8000-000000000009',
 menu2='00000000-0000-4000-8000-000000000010';
const actor={id:user,role:'OWNER' as const};
const lines=[{invoiceLineId:line1,productId:menu1},{invoiceLineId:line2,productId:menu2}];
const finance={branchId:branch,sourceLocationId:location};
const hash='a'.repeat(64);
const row=(id:string,product:string)=>({
 id,product_id:product,track_stock:false,line_xid:'42',invoice_xid:'42',
 cashier_user_id:user,status:'POSTED',issue_branch_id:branch,
 unit_code:'PCS',selling_unit_id:null,bundle_base_factor:null,
 scale_base_units:null,serial_profile:false
});
function fixture(overrides:Record<string,any>={}){
 const state:any={mode:'ACTIVE',epoch:'1',activeBranch:branch,ticketStatus:'BILL_REQUESTED',
  prepLocations:[{id:'batch',source_location_id:location,missing_gl:'0'}],
  postedLines:[row(line1,menu1),row(line2,menu2)],stockMovementCount:'0',...overrides};
 const calls:string[]=[];
 const tx={query:async (sql:string,params?:unknown[])=>{
  calls.push(sql.trim().slice(0,115));
  if(sql.includes('FROM g16_shop_authority'))return {rows:[{mode:state.mode,epoch:state.epoch}]};
  if(sql.includes('g16_assert_actor'))return {rows:[{g16_assert_actor:true}]};
  if(sql.includes('FROM inventory_locations l'))return {rows:state.activeBranch?[{branch_id:state.activeBranch}]:[]};
  if(sql.includes('g16_lock_active_branch'))return {rows:[{g16_lock_active_branch:true}]};
  if(sql.includes('FROM restaurant_tickets'))return {rows:[{status:state.ticketStatus}]};
  if(sql.includes('FROM restaurant_preparation_batches b'))return {rows:state.prepLocations};
  if(sql.includes('FROM invoice_lines l'))return {rows:state.postedLines};
  if(sql.includes('pg_current_xact_id'))return {rows:[{xid:'42'}]};
  if(sql.includes('FROM stock_movements'))return {rows:[{count:state.stockMovementCount}]};
  throw Error('Unmocked SQL: '+sql);
 }};
 return {tx,calls};
}
async function run(o:Record<string,any>={},incoming=lines,locationId:string|undefined=location,
 financeSource:typeof finance|null=finance){
 const {tx,calls}=fixture(o);
 const result=await attestG16PreparedRestaurantMenuTx(tx as any,shop,actor,hash,invoice,
   locationId,financeSource,ticket,incoming);
 return {result,calls};
}
const rejectCode=(promise:Promise<unknown>,expected:RegExp)=>
 assert.rejects(promise,(error:unknown)=>Boolean(error&&typeof error==='object'&&
  'code' in error&&expected.test(String((error as {code:unknown}).code))));
const old=process.env.OZZYL_G16_RUNTIME_ENABLED;
after(()=>{if(old===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
 else process.env.OZZYL_G16_RUNTIME_ENABLED=old;});
test('G16 runtime OFF denies prepared payment-origin attestation',async()=>{
 delete process.env.OZZYL_G16_RUNTIME_ENABLED;
 await rejectCode(run(),/RESTAURANT_G16_SOURCE_REQUIRED/);
});
test('fully prepared untracked Menu lines attest canonical origin without posting stock',async()=>{
 process.env.OZZYL_G16_RUNTIME_ENABLED='true';
 const {result,calls}=await run();
 assert.deepEqual(result,{sourceLocationId:location,authorityEpoch:'1',
  actorId:user,actorRole:'OWNER',sessionHash:hash,invoiceId:invoice});
 assert.ok(calls.some(x=>x.includes('stock_movements')));
 assert.ok(!calls.some(x=>/^INSERT|^UPDATE|^DELETE/.test(x)));
});
test('foreign or inactive location and missing GL batch fail closed',async()=>{
 process.env.OZZYL_G16_RUNTIME_ENABLED='true';
 await rejectCode(run({activeBranch:undefined}),/LOCATION_OR_BRANCH_CHANGED/);
 await rejectCode(run({activeBranch:'other'}),/LOCATION_OR_BRANCH_CHANGED/);
 await rejectCode(run({prepLocations:[{id:'a',source_location_id:location,missing_gl:'1'}]}),/PREP_LOCATION_OR_GL_UNVERIFIED/);
 await rejectCode(run({prepLocations:[]}),/PREP_LOCATION_OR_GL_UNVERIFIED/);
});
test('duplicate invoice lines and mismatched payment source fail closed',async()=>{
 process.env.OZZYL_G16_RUNTIME_ENABLED='true';
 await rejectCode(run({},[lines[0],lines[0]]),/INVOICE_LINE_IDENTITY_INVALID/);
 await rejectCode(run({},lines,undefined),/SOURCE_REQUIRED/);
 await rejectCode(run({},lines,location,{branchId:branch,sourceLocationId:'other'}),/SOURCE_REQUIRED/);
});
test('G16 authority not active or ticket not ready fails',async()=>{
 process.env.OZZYL_G16_RUNTIME_ENABLED='true';
 await rejectCode(run({mode:'SHADOW'}),/ACTIVE_REQUIRED/);
 await rejectCode(run({ticketStatus:'OPEN'}),/TICKET_NOT_READY/);
});
test('tracked menu, serial, stale transaction, wrong actor and source cannot pass',async()=>{
 process.env.OZZYL_G16_RUNTIME_ENABLED='true';
 await rejectCode(run({postedLines:[{...row(line1,menu1),track_stock:true},row(line2,menu2)]}),/MENU_INVOICE_DRIFT/);
 await rejectCode(run({postedLines:[{...row(line1,menu1),serial_profile:true},row(line2,menu2)]}),/MENU_INVOICE_DRIFT/);
 await rejectCode(run({postedLines:[{...row(line1,menu1),line_xid:'40'},row(line2,menu2)]}),/MENU_INVOICE_DRIFT/);
 await rejectCode(run({postedLines:[{...row(line1,menu1),cashier_user_id:'other'},row(line2,menu2)]}),/MENU_INVOICE_DRIFT/);
 await rejectCode(run({postedLines:[{...row(line1,menu1),issue_branch_id:'other'},row(line2,menu2)]}),/MENU_INVOICE_DRIFT/);
 await rejectCode(run({postedLines:[{...row(line1,menu1),product_id:menu2},row(line2,menu2)]}),/MENU_INVOICE_DRIFT/);
});
test('pre-existing Menu Stock movement or missing invoice line fails',async()=>{
 process.env.OZZYL_G16_RUNTIME_ENABLED='true';
 await rejectCode(run({stockMovementCount:'1'}),/DOUBLE_DEDUCTION_DENIED/);
 await rejectCode(run({postedLines:[row(line1,menu1)]}),/INVOICE_SCOPE_INVALID/);
});
