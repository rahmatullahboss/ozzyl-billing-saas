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

function fixture(options:{originalBranch?:string;claimRows?:number;replacementRows?:number}={}){
  const statements:string[]=[];
  const query=async(sql:string)=>{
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
