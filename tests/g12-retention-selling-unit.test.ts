import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {heldCartTtlHours,HeldCartError} from '../src/commerce/held-cart-repository.js';
import {parseHeldCartEditor,assessHeldCartRestore} from '../src/commerce/held-cart-contract.js';
import {createHeldCartClient,HeldCartClientError} from '../web/commerce/durable-held-cart-client.js';

const shopId=randomUUID(),productId=randomUUID(),unitId=randomUUID(),draftId=randomUUID(),userId=randomUUID();
const editor=()=>({
  rows:[{id:randomUUID(),description:'Carton',quantity:'2',price:'600.00',
    productId,sellingUnitId:unitId,sellingPriceMode:'RETAIL' as const}],
  customer:{name:'Customer',phone:'01700000000',address:''},
  discountMode:'PERCENT' as const,discountValue:'5',method:'MANUAL_BANK' as const
});

test('G12 retention server setting defaults seven days and accepts bounded 1-168 hours',()=>{
  assert.equal(heldCartTtlHours(undefined),168);
  assert.equal(heldCartTtlHours('1'),1);
  assert.equal(heldCartTtlHours('24'),24);
  assert.equal(heldCartTtlHours('168'),168);
  for(const value of ['0','169','1000','-1','2.5',' 2','2h','0007']){
    assert.throws(()=>heldCartTtlHours(value),(error:unknown)=>
      error instanceof HeldCartError&&error.code==='DRAFT_TTL_CONFIGURATION_INVALID');
  }
});

test('G12 selected unit and discount intent survive strict draft without posting stock or invoice',()=>{
  const parsed=parseHeldCartEditor(editor());
  assert.equal(parsed.rows[0].sellingUnitId,unitId);
  assert.equal(parsed.rows[0].sellingPriceMode,'RETAIL');
  assert.equal(parsed.discountMode,'PERCENT');
  assert.equal(parsed.customer.phone,'01700000000');
  const review=assessHeldCartRestore(parsed,shopId,[{
    shopId,id:productId,active:true,unitCode:'PCS',
    unitPriceMinor:10000,trackStock:true,availableBaseUnits:0
  }]);
  assert.equal(review.postingAllowed,false);
  assert.equal(review.requiresFreshCheckoutQuote,true);
  assert(review.issues.some(issue=>issue.code==='CHECKOUT_SERVER_QUOTE_REQUIRED'));
  assert(!review.issues.some(issue=>issue.code==='PRICE_CHANGED'));
  assert.throws(()=>parseHeldCartEditor({...editor(),rows:[{...editor().rows[0],shopId}]}));
  assert.throws(()=>parseHeldCartEditor({...editor(),invoiceId:randomUUID()}));
});

test('G12 client recognizes stale unit, bundle and expiry review, never claims checkout approval',async()=>{
  const data=editor();
  const draft={
    shopId,id:draftId,ownerUserId:userId,revision:2,editor:data,
    createdAt:'2026-11-15T10:00:00.000Z',
    updatedAt:'2026-11-15T10:00:00.000Z',
    expiresAt:'2026-11-16T10:00:00.000Z',
    financialState:'DRAFT_ONLY',postingAllowed:false
  };
  const client=createHeldCartClient((async()=>Response.json({
    draft,products:[{shopId,id:productId,name:'Carton',active:true,
      unitCode:'PCS',unitPriceMinor:10000,trackStock:true,
      stockOnHand:0,reservedPieces:0,availableBaseUnits:0}],
    review:{postingAllowed:false,requiresFreshCheckoutQuote:true,
      issues:[{code:'UNIT_UNAVAILABLE',rowId:data.rows[0].id,productId},
        {code:'CHECKOUT_SERVER_QUOTE_REQUIRED'}]}
  })) as typeof fetch);
  const restored=await client.restore(shopId,draftId);
  assert(restored.review.issues.some(issue=>issue.code==='UNIT_UNAVAILABLE'));
  assert.equal(restored.review.postingAllowed,false);
  const expired=createHeldCartClient((async()=>Response.json({code:'DRAFT_EXPIRED'},{status:410})) as typeof fetch);
  await assert.rejects(expired.get(shopId,draftId),(error:unknown)=>
    error instanceof HeldCartClientError&&error.kind==='EXPIRED');
});
