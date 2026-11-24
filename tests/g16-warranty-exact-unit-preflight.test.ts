import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../src/auth.js';
import {readG16WarrantyReplacementPreflightTx,
 lockG16WarrantyExchangeEvidenceTx,
 lockG16WarrantyProtectedSourcesTx} from '../src/commerce/exchange-g16-warranty-preflight.js';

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
const lockedIntent={...intent,expectedOriginalEmiRevision:null};

function fixture(options:{originalBranch?:string;claimRows?:number;replacementRows?:number;
  emiSchemaReady?:boolean;emiPlans?:number;paidSumMismatch?:boolean;replacementInactive?:boolean;
  originalSellingFactor?:string|null;originalSellingUnitId?:string|null;
  originalUnitCode?:string;originalSellingQuantity?:string|null;
  originalBaseStockUnits?:string|null;
  returnLineCreditMismatch?:boolean;returnRefundMismatch?:boolean;
  returnUnpairedRefund?:boolean;fakePrincipal?:boolean;missingAuthorityEpoch?:boolean;
  missingInvoiceAnchor?:boolean;claimMovedInvoice?:boolean;
  lockedCatalogUnavailable?:boolean;allocationSchemaMissing?:boolean;
  invalidOriginalPayment?:boolean;invalidRefundSource?:boolean;
  unallocatedPreviousRefund?:boolean;crossInvoiceAllocation?:boolean;
  overspentOriginalPayment?:boolean}={}){
  const statements:string[]=[];
  const query=async(sql:string,params:unknown[] = [])=>{
    statements.push(sql);
    // A read-only preflight may take authoritative actor and branch locks but
    // must never issue invoice/stock/refund/claim writes.
    assert.ok(!['INSERT','UPDATE','DELETE','TRUNCATE','ALTER','DROP'].some(op=>sql.trimStart().toUpperCase().startsWith(op+' ')));
    let rows:Record<string,unknown>[];
    if(sql.includes("session_user='ozzyl_app'"))rows=[{allowed:!options.fakePrincipal}];
    else if(sql.includes('epoch::text AS epoch FROM g16_shop_authority'))
      rows=options.missingAuthorityEpoch?[]:[{epoch:'1'}];
    else if(sql.includes('FROM g16_shop_authority'))rows=[{mode:'ACTIVE'}];
    else if(sql.includes('SELECT l.invoice_id FROM warranty_claims c'))
      rows=[{invoice_id:'77777777-7777-4777-8777-777777777777'}];
    else if(sql.includes('FROM invoices WHERE shop_id=$1 AND id=$2')
       &&sql.includes('FOR UPDATE'))
      rows=options.missingInvoiceAnchor?[]:[{id:'77777777-7777-4777-8777-777777777777'}];
    else if(sql.includes('SELECT id FROM catalog_products')&&sql.includes('FOR UPDATE'))
      rows=options.lockedCatalogUnavailable?[]:[{id:params[1]}];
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
        serial_number:'OLD-EXACT',invoice_id:options.claimMovedInvoice?
          'ffffffff-ffff-4fff-8fff-ffffffffffff':
          '77777777-7777-4777-8777-777777777777',
        invoice_line_id:'88888888-8888-4888-8888-888888888888',
        product_id:'99999999-9999-4999-8999-999999999999',
        warranty_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        issue_branch_id:options.originalBranch??branch,status:'REPLACEMENT_APPROVED',
         original_source_location_id:location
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
    }else if(sql.includes('SELECT id,total_minor::text,paid_minor::text,discount_minor::text,status,tracked_order')){
      rows=[{id:'77777777-7777-4777-8777-777777777777',total_minor:'1000',
        paid_minor:'200',discount_minor:'0',status:'POSTED',tracked_order:true}];
    }else if(sql.includes('SELECT id,quantity::text,delivered_quantity::text,total_minor::text')){
      rows=[{id:'88888888-8888-4888-8888-888888888888',quantity:'1.000',
        delivered_quantity:'1.000',total_minor:'1000',
        unit_code:options.originalUnitCode??'PCS',
        selling_unit_id:options.originalSellingUnitId??null,
        selling_factor:options.originalSellingFactor??null,
        selling_quantity:options.originalSellingQuantity??null,
        base_stock_units:options.originalBaseStockUnits??null}];
    }else if(sql.includes('AS previous_credit')&&sql.includes('AS returned_qty')){
      rows=[{previous_credit:'0',previous_refund:'0',
        all_return_line_credit:options.returnLineCreditMismatch?'1':'0',
        source_refund_sum:options.returnRefundMismatch?'1':'0',
        unpaired_refunds:options.returnUnpairedRefund??false,
        paid_sum:options.paidSumMismatch?'201':'200',
        returned_qty:'0.000',returned_line_credit:'0',old_full:false}];
    }else if(sql.includes("to_regprocedure(")&&sql.includes('g16_warranty_exchange_lock_sources')){
      rows=[{ready:false}];
    }else if(sql.includes("to_regclass('public.g16_refund_payment_allocations')")){
      rows=[{ready:!options.allocationSchemaMissing}];
    }else if(sql.includes('AS invalid_source')&&sql.includes('AS foreign_allocation')){
      rows=[{invalid_source:options.invalidOriginalPayment??false,
        invalid_refund:options.invalidRefundSource??false,
        unallocated_refund:options.unallocatedPreviousRefund??false,
        foreign_allocation:options.crossInvoiceAllocation??false,
        exhausted_payment:options.overspentOriginalPayment??false}];
    }else if(sql.includes('SELECT unit_price_minor::text,active,track_stock,unit_code')){
      rows=[{unit_price_minor:'1000',active:options.replacementInactive!==true,track_stock:true,unit_code:'PCS'}];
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
  assert.equal(result.originalReturnLocationId,location);
  assert.equal(result.replacementSaleableLocationId,location);
  assert.deepEqual({credit:result.financialPosition.returnedCreditMinor,
    backing:result.financialPosition.refundablePaidBackingMinor,
    release:result.financialPosition.originalDueReleasedMinor,
    remaining:result.financialPosition.originalRemainingDueAfterMinor,
    newDue:result.financialPosition.newCollectionOrAgreementMinor,
    postingAllowed:result.financialPosition.postingAllowed},{
    credit:'1000',backing:'200',release:'800',remaining:'0',newDue:'800',postingAllowed:false});
  assert.equal(statements.filter(s=>s.includes('FROM warranty_claims c')).length,1);
});

test('composer locks original invoice, approved claim, old/new serial and catalog; original location writer remains required',async()=>{
  const {tx,statements}=fixture();
  const result=await lockG16WarrantyExchangeEvidenceTx(
    tx,actor,'session-hash-1234567890',lockedIntent);
  assert.equal(result.originalIdentityRowsLocked,true);
  assert.equal(result.protectedLocationWriterStillRequired,true);
  assert.equal(result.observedAuthorityEpoch,'1');
  assert.equal(result.postingAllowed,false);
  assert.equal(result.originalInvoiceId,'77777777-7777-4777-8777-777777777777');
  assert.equal(statements.filter(s=>s.includes('FOR UPDATE OF c,u')).length,1);
  assert.equal(statements.filter(s=>s.includes('FOR UPDATE OF u')).length,1);
  assert.equal(statements.filter(s=>s.includes('FROM catalog_products')&&s.includes('FOR UPDATE')).length,1);
  const anchor=statements.findIndex(s=>s.includes("AND tracked_order FOR UPDATE"));
  const catalog=statements.findIndex(s=>s.includes('FROM catalog_products')&&s.includes('FOR UPDATE'));
  const old=statements.findIndex(s=>s.includes('FOR UPDATE OF c,u'));
  const next=statements.findIndex(s=>s.includes('FOR UPDATE OF u'));
  // Never acquire serial locks before catalog: original G16 stock writer
  // owns exactly that invoice -> catalog -> serial ordering.
  assert.ok(anchor>=0&&catalog>anchor&&old>catalog&&next>old);
  assert.ok(statements.some(s=>s.includes("session_user='ozzyl_app'")));
  // A separate public GET must never invoke the posting lock mode.
  const preview=fixture();
  await readG16WarrantyReplacementPreflightTx(
    preview.tx,actor,'session-hash-1234567890',intent);
  assert.equal(preview.statements.some(s=>s.includes('FOR UPDATE')),false);
  assert.equal(preview.statements.some(s=>s.includes("session_user='ozzyl_app'")),false);
});

test('physical stock source locks fail closed if the original Agent 1/A00 SQL capability is unadmitted',async()=>{
  const f=fixture();
  const proof=await lockG16WarrantyExchangeEvidenceTx(
    f.tx,actor,'session-hash-1234567890',lockedIntent);
  await assert.rejects(lockG16WarrantyProtectedSourcesTx(
    f.tx,actor,'session-hash-1234567890',proof),
   (e:any)=>e.code==='G16_WARRANTY_PROTECTED_SOURCE_SQL_NOT_ADMITTED');
  assert.equal(f.statements.some(s=>s.includes('SELECT public.g16_warranty_exchange_lock_sources(')),false);
  assert.equal(f.statements.some(s=>/^\s*(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i.test(s)),false);
});

test('owner composer locks original signed active EMI plan; public preview never takes EMI row lock',async()=>{
  const locked=fixture({emiPlans:1});
  const result=await lockG16WarrantyExchangeEvidenceTx(
    locked.tx,actor,'session-hash-1234567890',
    {...intent,expectedOriginalEmiRevision:1});
  assert.equal(result.originalEmi.activePlanId,'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  assert.equal(result.originalEmi.remainingDueMinor,'800');
  assert.equal(result.originalEmi.currentRevision,1);
  assert.equal(result.originalEmi.principalMinor,'800');
  assert.equal(result.originalEmi.paidBaselineMinor,'200');
  assert.deepEqual(result.originalEmi.signedTerms,{
    frequency:'MONTHLY',firstDueOn:'2026-11-20',installmentCount:2
  });
  const emiLocked=locked.statements.find(s=>s.includes('FROM showroom_emi_plans')
    &&s.includes('invoice_id=$2'));
  assert.ok(emiLocked?.includes('FOR UPDATE'));
  const anchor=locked.statements.findIndex(s=>s.includes('AND tracked_order FOR UPDATE'));
  const emiLock=locked.statements.findIndex(s=>s.includes('FROM showroom_emi_plans')
    &&s.includes('invoice_id=$2'));
  assert.ok(emiLock>anchor);
  assert.equal(result.postingAllowed,false);
  const preview=fixture({emiPlans:1});
  await readG16WarrantyReplacementPreflightTx(
    preview.tx,actor,'session-hash-1234567890',intent);
  assert.equal(preview.statements.some(s=>s.includes('FROM showroom_emi_plans')
    &&s.includes('FOR UPDATE')),false);
});

test('internal warranty composer rejects missing, stale or inconsistent signed EMI revision',async()=>{
  for(const x of [
    {options:{emiPlans:1},input:intent,code:'G16_WARRANTY_EXPECTED_EMI_REVISION_REQUIRED'},
    {options:{emiPlans:1},input:{...intent,expectedOriginalEmiRevision:null},
      code:'G16_WARRANTY_EMI_REVISION_STALE'},
    {options:{emiPlans:1},input:{...intent,expectedOriginalEmiRevision:2},
      code:'G16_WARRANTY_EMI_REVISION_STALE'},
    {options:{},input:{...intent,expectedOriginalEmiRevision:1},
      code:'G16_WARRANTY_EMI_REVISION_STALE'},
    {options:{emiSchemaReady:false},input:lockedIntent,
      code:'G16_WARRANTY_EMI_SCHEMA_UNAVAILABLE'}
  ]){
    const f=fixture(x.options);
    await assert.rejects(()=>lockG16WarrantyExchangeEvidenceTx(
      f.tx,actor,'session-hash-1234567890',x.input),
    (e:any)=>e.code===x.code,x.code);
    assert.equal(f.statements.some(s=>/^\s*(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i.test(s)),false);
  }
});

test('posting locks reject wrong DB principal, changed authority, invoice, claim or catalog before any writer',async()=>{
  const cases=[
    [{fakePrincipal:true},'G16_WARRANTY_ORIGINAL_APP_PRINCIPAL_REQUIRED'],
    [{missingAuthorityEpoch:true},'G16_WARRANTY_AUTHORITY_EPOCH_CHANGED'],
    [{missingInvoiceAnchor:true},'G16_WARRANTY_ORIGINAL_INVOICE_CHANGED'],
    [{claimMovedInvoice:true},'G16_WARRANTY_ORIGINAL_INVOICE_CHANGED'],
    [{lockedCatalogUnavailable:true},'G16_WARRANTY_PRODUCT_CHANGED']
  ] as const;
  for(const [options,expected] of cases){
    const f=fixture(options);
    await assert.rejects(()=>lockG16WarrantyExchangeEvidenceTx(
      f.tx,actor,'session-hash-1234567890',lockedIntent),
    (e:any)=>e.code===expected,JSON.stringify(options));
    assert.ok(f.statements.every(s=>!/^\s*(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i.test(s)));
  }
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
    effectiveStatus:'ACTIVE',remainingDueMinor:'800',currentRevision:1,
    signedTerms:{frequency:'MONTHLY',firstDueOn:'2026-11-20',installmentCount:2},
    principalMinor:'800',paidBaselineMinor:'200',ownerReconciliationRequired:true
  });
  assert.equal(preview.postingAllowed,false);
  assert.equal(statements.filter(s=>s.includes('FROM showroom_emi_revisions')).length,1);
});

test('missing original EMI schema is explicit uncertainty, not a false no-debt claim',async()=>{
  const preview=await readG16WarrantyReplacementPreflightTx(
    fixture({emiSchemaReady:false}).tx,actor,'session-hash-1234567890',intent);
  assert.deepEqual(preview.originalEmi,{schemaReady:false,activePlanId:null,
    effectiveStatus:null,remainingDueMinor:null,currentRevision:null,
    signedTerms:null,principalMinor:null,paidBaselineMinor:null,
    ownerReconciliationRequired:true});
  assert.equal(preview.postingAllowed,false);
});

test('more than one ACTIVE original EMI plan fails closed before a replacement preview',async()=>{
  await assert.rejects(()=>readG16WarrantyReplacementPreflightTx(
    fixture({emiPlans:2}).tx,actor,'session-hash-1234567890',intent),
    (e:unknown)=>(e as {code?:string}).code==='G16_WARRANTY_EMI_MULTIPLE_ACTIVE_PLANS');
});

test('inconsistent original payment and unavailable replacement catalog cannot be quoted as ACTIVE warranty',async()=>{
  await assert.rejects(()=>readG16WarrantyReplacementPreflightTx(
    fixture({paidSumMismatch:true}).tx,actor,'session-hash-1234567890',intent),
    (e:any)=>e.code==='G16_EXCHANGE_FINANCE_PREVIOUS_LEDGER_INVALID');
  await assert.rejects(()=>readG16WarrantyReplacementPreflightTx(
    fixture({replacementInactive:true}).tx,actor,'session-hash-1234567890',intent),
    (e:any)=>e.code==='G16_EXCHANGE_FINANCE_REPLACEMENT_INVALID');
});

test('historical refund and return-line drift blocks ACTIVE warranty financial pricing',async()=>{
  for(const options of [
    {returnLineCreditMismatch:true},
    {returnRefundMismatch:true},
    {returnUnpairedRefund:true}
  ]){
    await assert.rejects(()=>readG16WarrantyReplacementPreflightTx(
      fixture(options).tx,actor,'session-hash-1234567890',intent),
    (e:any)=>e.code==='G16_EXCHANGE_FINANCE_PREVIOUS_LEDGER_INVALID',
    JSON.stringify(options));
  }
});
test('ACTIVE warranty financial quote refuses unproven original payment and refund allocation sources',async()=>{
  const cases=[
    [{allocationSchemaMissing:true},'G16_EXCHANGE_FINANCE_PAYMENT_ALLOCATION_SCHEMA_REQUIRED'],
    [{invalidOriginalPayment:true},'G16_EXCHANGE_FINANCE_ORIGINAL_PAYMENT_SOURCE_UNSAFE'],
    [{invalidRefundSource:true},'G16_EXCHANGE_FINANCE_ORIGINAL_PAYMENT_SOURCE_UNSAFE'],
    [{unallocatedPreviousRefund:true},'G16_EXCHANGE_FINANCE_ORIGINAL_PAYMENT_SOURCE_UNSAFE'],
    [{crossInvoiceAllocation:true},'G16_EXCHANGE_FINANCE_ORIGINAL_PAYMENT_SOURCE_UNSAFE'],
    [{overspentOriginalPayment:true},'G16_EXCHANGE_FINANCE_ORIGINAL_PAYMENT_SOURCE_UNSAFE']
  ] as const;
  for(const [options,code] of cases){
    const f=fixture(options);
    await assert.rejects(readG16WarrantyReplacementPreflightTx(
      f.tx,actor,'session-hash-1234567890',intent),
    (e:any)=>e.code===code,JSON.stringify(options));
    assert.equal(f.statements.some(s=>/^\s*(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i.test(s)),false);
  }
  const valid=fixture();
  const preview=await readG16WarrantyReplacementPreflightTx(
    valid.tx,actor,'session-hash-1234567890',intent);
  assert.equal(preview.financialPosition.refundablePaidBackingMinor,'200');
  assert.equal(preview.postingAllowed,false);
  assert.ok(valid.statements.some(s=>s.includes('FROM g16_refund_payment_allocations')
    &&s.includes('g16_correction_source_payment_id')));
});

test('one returned serial cannot be priced as an original BOX/CARTON or corrupt selling-unit snapshot',async()=>{
  const sellingUnit='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const rejected=[
    {originalSellingUnitId:sellingUnit,originalSellingFactor:'2',
      originalSellingQuantity:'1.000',originalBaseStockUnits:'2'},
    {originalSellingUnitId:sellingUnit,originalSellingFactor:'12',
      originalSellingQuantity:'1.000',originalBaseStockUnits:'12'},
    {originalUnitCode:'KG'},
    {originalSellingUnitId:sellingUnit,originalSellingFactor:null,
      originalSellingQuantity:'1.000',originalBaseStockUnits:'1'},
    {originalSellingUnitId:sellingUnit,originalSellingFactor:'1',
      originalSellingQuantity:'2.000',originalBaseStockUnits:'1'},
    {originalSellingUnitId:sellingUnit,originalSellingFactor:'1',
      originalSellingQuantity:'1.000',originalBaseStockUnits:'2'},
    {originalSellingFactor:'2'}
  ];
  for(const options of rejected)await assert.rejects(
    readG16WarrantyReplacementPreflightTx(fixture(options).tx,actor,
      'session-hash-1234567890',intent),
    (e:any)=>e.code==='G16_EXCHANGE_FINANCE_EXACT_SERIAL_UNIT_REQUIRED',
    JSON.stringify(options));
  const piece=await readG16WarrantyReplacementPreflightTx(fixture({
    originalSellingUnitId:sellingUnit,originalSellingFactor:'1',
    originalSellingQuantity:'1.000',originalBaseStockUnits:'1'
  }).tx,actor,'session-hash-1234567890',intent);
  assert.equal(piece.financialPosition.returnedCreditMinor,'1000');
  assert.equal(piece.postingAllowed,false);
});

test('replacement serial always uses the canonical physical serial validator',async()=>{
  await assert.rejects(()=>readG16WarrantyReplacementPreflightTx(
    fixture().tx,actor,'session-hash-1234567890',
    {...intent,replacementSerialNumber:'NEW-EXACT'+String.fromCharCode(0)}),
    (e:unknown)=>(e as {name?:string}).name==='ZodError');
});
