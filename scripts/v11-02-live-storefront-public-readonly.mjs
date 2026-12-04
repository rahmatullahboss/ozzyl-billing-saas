/**
 * Read-only Production storefront smoke.
 * No shop names, product identifiers, private contacts or credentials in output.
 * Compares public HTTP catalog to enabled-shop, active/published PCS source rows.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

function query(sql){
  const r=spawnSync('docker',['exec','ozzyl-billing-postgres-1','psql',
    '-X','-qAt','-F','\t','-U','ozzyl_owner','-d','ozzyl_billing','-c',sql],
    {encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
  if(r.status!==0||r.error)throw Error('Read-only SQL probe unavailable');
  return r.stdout.trim()?r.stdout.trim().split('\n').map(x=>x.split('\t')):[];
}
const enabled=query(`SELECT s.slug,COALESCE(string_agg(p.id::text,',' ORDER BY p.id),'')
  FROM shops s LEFT JOIN catalog_products p ON p.shop_id=s.id AND p.active
  AND p.storefront_published AND p.unit_code='PCS'
  WHERE s.storefront_enabled=true GROUP BY s.id,s.slug ORDER BY s.slug`);
assert.ok(enabled.length>0,'No enabled storefronts to test');
const base='http://127.0.0.1:18788';
const ready=await fetch(base+'/api/ready');
assert.equal(ready.status,200,'API readiness');
let expectedCount=0,visibleCount=0;
for(const [slug,rawIds] of enabled){
  const expected=new Set(rawIds?rawIds.split(','):[]);
  const observed=new Set();
  for(let page=1;page<=100;page++){
    const r=await fetch(base+'/api/storefront/'+encodeURIComponent(slug)+'?page='+page,
      {headers:{accept:'application/json'},redirect:'manual'});
    assert.equal(r.status,200,'Enabled storefront HTTP status');
    const body=await r.json();
    assert.ok(Array.isArray(body.products),'Expected product listing');
    for(const product of body.products){
      assert.ok(typeof product.id==='string'&&expected.has(product.id),
        'Public response includes an ineligible or foreign product');
      assert.ok(!observed.has(product.id),'Duplicate product across pages');
      observed.add(product.id);
    }
    if(!body.hasMore)break;
    if(page===100)throw Error('Unexpected excessive pagination');
  }
  assert.deepEqual([...observed].sort(),[...expected].sort(),'Public product parity mismatch');
  expectedCount+=expected.size;visibleCount+=observed.size;
}
const disabled=query('SELECT slug FROM shops WHERE storefront_enabled=false ORDER BY id LIMIT 1');
let disabledStatus=null;
if(disabled.length){
  const r=await fetch(base+'/api/storefront/'+encodeURIComponent(disabled[0][0]),{redirect:'manual'});
  disabledStatus=r.status;
  assert.equal(r.status,404,'Disabled shop must not disclose catalog');
}
console.log(JSON.stringify({status:'LIVE_STOREFRONT_PUBLIC_PARITY_PASS',
  enabledShopsTested:enabled.length,expectedPublishedProducts:expectedCount,
  visibleProducts:visibleCount,disabledShopStatus:disabledStatus,
  originReady:true,readOnly:true,changedProduction:false}));
