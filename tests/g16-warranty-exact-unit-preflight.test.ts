import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../src/auth.js';
import {readG16WarrantyReplacementPreflightTx} from '../src/commerce/exchange-g16-warranty-preflight.js';

const previousRuntime=process.env.OZZYL_G16_RUNTIME_ENABLED;
const previousSerial=process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED;
process.env.OZZYL_G16_RUNTIME_ENABLED='true';
process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
after(()=>{
  if(previousRuntime===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
  else process.env.OZZYL_G16_RUNTIME_ENABLED=previousRuntime;
  if(previousSerial===undefined)delete process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED;
  else process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED=previousSerial;
});

const shop='11111111-1111-4111-8111-111111111111';
const branch='22222222-2222-4222-8222-222222222222';
const location='33333333-3333-4333-8333-333333333333';
const claim='44444444-4444-4444-8444-444444444444';
const actor={shopId:shop,id:'55555555-5555-4555-8555-555555555555',role:'OWNER'} as ShopActor;
const intent={claimId:claim,replacementSerialNumber:'NEW-EXACT',sourceLocationId:location,
  coveragePolicy:'NEW_SALE_TERMS' as const};

function fixture(options:{originalBranch?:string;claimRows?:number;replacementRows?:number;
  emiSchemaReady?:boolean;emiPlans?:number}={}){
  const statements:string[]=[];
  const query=async(sql:string,params:unknown[] = [])=>{
    statements.push(sql);
    // A read-only preflight may take authoritative actor and branch locks but
    // must never issue invoice/stock/refund/claim writes.
    assert.ok(!['INSERT','UPDATE','DELETE','TRUNCATE','ALTER','DROP'].some(op=>sql.trimStart().toUpperCase().startsWith(op+' ')));
    let rows:Record<string,unknown>[];
    if(sql.includes('FROM g16_shop_authority'))rows=[{mode:'ACTIVE'}];
    else if(sql.includes('g16_assert_actor'))rows=[{g16_assert_actor:true}];
    else if(sql.includes('FROM inventory_locations'))rows=[{branch_id:branch}];
    else if(sql.includes('g16_lock_active_branch'))rows=[{g16_lock_active_branch:true}];
    else if(sql.includes('FROM warranty_claims c')){
      // The SQL must distinguish two serial units sold on one invoice line:
      // a prior return of unit B is not a return of the still-delivered unit A.
      assert.ok(sql.includes('NOT EXISTS(SELECT 1 FROM electronics_serial_events e'));
      assert.ok(sql.includes("e.event_type='RETURNED'"));
      assert.ok(!sql.includes('NOT EXISTS(SELECT 1 FROM invoice_order_partial_return_lines r'));
      assert.ok(sql.includes('other.serial_unit_id=u.id AND other.id<>c.id'));
      rows=options.claimRows===0?[]:[{
        claim_id:claim,serial_unit_id:'66666666-6666-4666-8666-666666666666',
        serial_number:'OLD-EXACT',invoice_id:'77777777-7777-4777-8777-777777777777',
        invoice_line_id:'88888888-8888-4888-8888-888888888888',
        product_id:'99999999-9999-4999-8999-999999999999',
        warranty_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        issue_branch_id:options.originalBranch??branch,status:'REPLACEMENT_APPROVED'
      }];
    }else if(sql.includes('FROM electronics_serial_units u')){
      rows=options.replacementRows===0?[]:[{
        id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        serial_number:'NEW-EXACT',product_id:'99999999-9999-4999-8999-999999999999'
      }];
    }else if(sql.includes("to_regclass('public.showroom_emi_plans')")){
      rows=[{ready:options.emiSchemaReady!==false}];
    }else if(sql.includes('FROM showroom_emi_plans')&&sql.includes('invoice_id=$2')){
      assert.deepEqual(params,[shop,'77777777-7777-4777-8777-777777777777']);
      rows=Array.from({length:options.emiPlans??0},(_,i)=>({
        id:i===0?'dddddddd-dddd-4ddd-8ddd-dddddddddddd':'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
      }));
    }else if(sql.includes('FROM showroom_emi_plans')&&sql.includes('id=$2')){
      rows=[{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        invoice_id:'77777777-7777-4777-8777-777777777777',current_revision:1,status:'ACTIVE',
        original_total_minor:'1000',original_paid_minor:'200',original_principal_minor:'800',
        original_frequency:'MONTHLY',original_first_due_on:'2026-11-20',original_installment_count:2}];
    }else if(sql.includes('FROM invoices i WHERE i.shop_id=$1 AND i.id=$2')){
      rows=[{id:'77777777-7777-4777-8777-777777777777',total_minor:'1000',
        paid_minor:'200',payment_sum:'200',legacy_credit:'0',partial_credit:'0',refund_sum:'0',
        status:'POSTED',tracked_order:true,delivery_stage:'FULFILLED'}];
    }else if(sql.includes('FROM showroom_emi_revisions')){
      rows=[{frequency:'MONTHLY',first_due_on:'2026-11-20',installment_count:2,
        principal_minor:'800',paid_baseline_minor:'200'}];
    }else if(sql.includes('FROM showroom_emi_installments')){
      rows=[{installment_no:1,due_on:'2026-11-20',due_minor:'400'},
        {installment_no:2,due_on:'2026-12-20',due_minor:'400'}];
    }else throw Error('Unexpected preflight query: '+sql.slice(0,120));
    return {rows,rowCount:rows.length};
  };
  return {tx:{query} as unknown as PoolClient,statements};
}

test('ACTIVE exact-unit preflight tolerates unrelated returned serial without posting',async()=>{
  const {tx,statements}=fixture();
  const result=await readG16WarrantyReplacementPreflightTx(tx,actor,'session-hash-1234567890',intent);
  assert.equal(result.eligible,true);
  assert.equal(result.postingAllowed,false);
  assert.equal(result.advisoryOnly,true);
  assert.equal(result.originalSerialNumber,'OLD-EXACT');
  assert.equal(result.replacementSerialNumber,'NEW-EXACT');
  assert.equal(statements.filter(s=>s.includes('FROM warranty_claims c')).length,1);
});

test('wrong original branch and unavailable replacement remain denied',async()=>{
  await assert.rejects(
    readG16WarrantyReplacementPreflightTx(fixture({originalBranch:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}).tx,
      actor,'session-hash-1234567890',intent),
    (e:unknown)=>(e as {code?:string}).code==='G16_WARRANTY_REPLACEMENT_ORIGINAL_BRANCH_REQUIRED'
  );
  await assert.rejects(
    readG16WarrantyReplacementPreflightTx(fixture({replacementRows:0}).tx,actor,
      'session-hash-1234567890',intent),
    (e:unknown)=>(e as {code?:string}).code==='G16_WARRANTY_REPLACEMENT_SERIAL_UNAVAILABLE'
  );
});

test('missing approved exact serial claim remains denied',async()=>{
  await assert.rejects(
    readG16WarrantyReplacementPreflightTx(fixture({claimRows:0}).tx,actor,
      'session-hash-1234567890',intent),
    (e:unknown)=>(e as {code?:string}).code==='G16_WARRANTY_APPROVED_ORIGINAL_REQUIRED'
  );
});

test('ACTIVE original EMI is disclosed from canonical evidence, never transferred as exchange credit',async()=>{
  const {tx,statements}=fixture({emiPlans:1});
  const preview=await readG16WarrantyReplacementPreflightTx(tx,actor,'session-hash-1234567890',intent);
  assert.deepEqual(preview.originalEmi,{
    schemaReady:true,activePlanId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    effectiveStatus:'ACTIVE',remainingDueMinor:'800',ownerReconciliationRequired:true
  });
  assert.equal(preview.postingAllowed,false);
  assert.equal(statements.filter(s=>s.includes('FROM showroom_emi_revisions')).length,1);
});

test('missing original EMI schema is explicit uncertainty, not a false no-debt claim',async()=>{
  const preview=await readG16WarrantyReplacementPreflightTx(
    fixture({emiSchemaReady:false}).tx,actor,'session-hash-1234567890',intent);
  assert.deepEqual(preview.originalEmi,{schemaReady:false,activePlanId:null,
    effectiveStatus:null,remainingDueMinor:null,ownerReconciliationRequired:true});
  assert.equal(preview.postingAllowed,false);
});

test('more than one ACTIVE original EMI plan fails closed before a replacement preview',async()=>{
  await assert.rejects(()=>readG16WarrantyReplacementPreflightTx(
    fixture({emiPlans:2}).tx,actor,'session-hash-1234567890',intent),
    (e:unknown)=>(e as {code?:string}).code==='G16_WARRANTY_EMI_MULTIPLE_ACTIVE_PLANS');
});

test('replacement serial always uses the canonical physical serial validator',async()=>{
  await assert.rejects(()=>readG16WarrantyReplacementPreflightTx(
    fixture().tx,actor,'session-hash-1234567890',
    {...intent,replacementSerialNumber:'NEW-EXACT'+String.fromCharCode(0)}),
    (e:unknown)=>(e as {name?:string}).name==='ZodError');
});
