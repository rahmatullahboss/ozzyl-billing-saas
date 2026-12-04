import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {storefrontAvailability,storefrontQuoteMinor,storefrontPublicationState} from '../shared/storefront-policy.js';

const product={active:true,published:true,unitCode:'PCS',trackStock:true,stockOnHand:20,reservedPieces:5};
test('storefront discloses only owner-published active PCS products',()=>{
  assert.equal(storefrontAvailability(product,3),null);
  assert.equal(storefrontAvailability({...product,published:false},3),'PRODUCT_UNAVAILABLE');
  assert.equal(storefrontAvailability({...product,active:false},3),'PRODUCT_UNAVAILABLE');
  assert.equal(storefrontAvailability({...product,unitCode:'KG'},3),'PRODUCT_UNAVAILABLE');
});
test('admin publication state separates configured publication, store status and eligibility',()=>{
  assert.deepEqual(storefrontPublicationState(product,true),{reason:'VISIBLE',canToggle:true});
  assert.deepEqual(storefrontPublicationState(product,false),{reason:'STORE_DISABLED',canToggle:true});
  assert.deepEqual(storefrontPublicationState({...product,published:false},true),{reason:'UNPUBLISHED',canToggle:true});
  assert.deepEqual(storefrontPublicationState({...product,active:false},true),{reason:'INACTIVE',canToggle:true});
  assert.deepEqual(storefrontPublicationState({...product,active:false,published:false},true),{reason:'INACTIVE',canToggle:false});
  assert.deepEqual(storefrontPublicationState({...product,unitCode:'KG',published:false},true),{reason:'UNSUPPORTED_UNIT',canToggle:false});
  assert.deepEqual(storefrontPublicationState({...product,unitCode:'KG'},true),{reason:'UNSUPPORTED_UNIT',canToggle:true});
});
test('online availability excludes already reserved stock and fails closed on inconsistent evidence',()=>{
  assert.equal(storefrontAvailability(product,15),null);
  assert.equal(storefrontAvailability(product,16),'INSUFFICIENT_STOCK');
  assert.equal(storefrontAvailability({...product,stockOnHand:4,reservedPieces:5},1),'INSUFFICIENT_STOCK');
  assert.equal(storefrontAvailability({...product,stockOnHand:NaN},1),'INSUFFICIENT_STOCK');
  assert.equal(storefrontAvailability({...product,trackStock:false,stockOnHand:0,reservedPieces:0},25),null);
  assert.equal(storefrontAvailability(product,26),'INVALID_QUANTITY');
});
test('server quote uses exact poisha arithmetic and enforces financial bounds',()=>{
  assert.equal(storefrontQuoteMinor([{unitPriceMinor:1099,quantity:3},{unitPriceMinor:199,quantity:2}]),3695);
  assert.equal(storefrontQuoteMinor([{unitPriceMinor:10000000000,quantity:25}]),250000000000);
  assert.throws(()=>storefrontQuoteMinor([{unitPriceMinor:10000000000,quantity:25},{unitPriceMinor:10000000000,quantity:25},{unitPriceMinor:10000000000,quantity:1}]),/INVALID_TOTAL|INVALID_CART/);
  assert.throws(()=>storefrontQuoteMinor([{unitPriceMinor:0,quantity:1}]),/INVALID_TOTAL/);
  assert.throws(()=>storefrontQuoteMinor([{unitPriceMinor:0.1,quantity:1}]),/INVALID_LINE/);
  assert.throws(()=>storefrontQuoteMinor([]),/INVALID_CART/);
});
test('forward-only migration defaults online commerce OFF and preserves RLS',()=>{
  const sql=readFileSync(new URL('../sql/066_storefront_requests.sql',import.meta.url),'utf8');
  assert.match(sql,/storefront_enabled BOOLEAN NOT NULL DEFAULT false/);
  assert.match(sql,/storefront_published BOOLEAN NOT NULL DEFAULT false/);
  assert.match(sql,/FORCE ROW LEVEL SECURITY/);
  assert.match(sql,/FOREIGN KEY \(shop_id,invoice_id\)/);
  assert.doesNotMatch(sql,/\bDROP TABLE\b|\bTRUNCATE\b/i);
});
