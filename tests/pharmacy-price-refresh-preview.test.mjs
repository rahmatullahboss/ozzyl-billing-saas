import test from 'node:test';
import assert from 'node:assert/strict';
import {previewMedicinePriceRefresh as preview} from '../src/pharmacy/price-refresh-preview.mjs';
const medicine=(overrides={})=>({source:'HMS',source_key:'101',brand_name:'Example',generic_name:'Generic',strength:'500 mg',dosage_form:'Tablet',manufacturer:'Company',pack_size:'10 tablets',mrp_minor:'1000',...overrides});
test('exact identity price change and immutable input',()=>{
 const old=Object.freeze(medicine()), next=Object.freeze(medicine({mrp_minor:'1200'}));
 const result=preview([old],[next]);
 assert.equal(result.counts.PRICE_CHANGED,1);assert.equal(result.publishable,true);
 assert.equal(result.results[0].previous_mrp_minor,'1000');
 assert.equal(result.results[0].proposed_mrp_minor,'1200');
 assert.equal(result.applied,false);assert.equal(old.mrp_minor,'1000');
});
test('unknown reference and pack drift prevent publication',()=>{
 const result=preview([medicine()],[medicine({pack_size:'20 tablets',mrp_minor:'1200'}),medicine({source_key:'102'})]);
 assert.equal(result.counts.IDENTITY_CHANGED,1);assert.equal(result.counts.UNKNOWN_REFERENCE,1);assert.equal(result.publishable,false);
});
test('source keys cannot collide across sources',()=>{
 const result=preview([medicine()],[medicine({source:'DGDA'})]);
 assert.equal(result.counts.UNKNOWN_REFERENCE,1);
});
test('duplicate rows fail closed',()=>{
 assert.throws(()=>preview([medicine(),medicine()],[medicine()]),/DUPLICATE_CURRENT_REFERENCE/);
 assert.throws(()=>preview([medicine()],[medicine(),medicine()]),/DUPLICATE_PROPOSED_REFERENCE/);
});
test('invalid amounts and unauthorized fields fail closed',()=>{
 for(const mrp_minor of ['-1','1.5','01','10000000001',1000,null])assert.throws(()=>preview([medicine()],[medicine({mrp_minor})]),/INVALID_MRP_MINOR/);
 assert.throws(()=>preview([medicine()],[medicine({mrp_minor:'0'})]),/ZERO_MRP/);
 assert.throws(()=>preview([medicine()],[medicine({source_verified:true})]),/UNEXPECTED_REFERENCE_FIELD/);
});
test('missing original MRP can be proposed but not applied',()=>{
 const result=preview([medicine({mrp_minor:null})],[medicine()]);
 assert.equal(result.counts.NEW_REFERENCE_PRICE,1);assert.equal(result.applied,false);
});
test('unchanged is not a publishable update',()=>{
 const result=preview([medicine()],[medicine()]);
 assert.equal(result.counts.UNCHANGED,1);assert.equal(result.publishable,false);
});
test('digest deterministic regardless of row order, detects stale reference',()=>{
 const a=medicine(),b=medicine({source_key:'102'}),next=medicine({mrp_minor:'1200'}),nextB=medicine({source_key:'102',mrp_minor:'1300'});
 assert.equal(preview([a,b],[next,nextB]).preview_digest,preview([b,a],[nextB,next]).preview_digest);
 assert.notEqual(preview([a],[next]).preview_digest,preview([medicine({mrp_minor:'1100'})],[next]).preview_digest);
});
