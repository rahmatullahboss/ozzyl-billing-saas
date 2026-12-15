import test from 'node:test';
import assert from 'node:assert/strict';
import {createRestaurantMenuCatalogReader} from '../src/restaurant-menu-catalog.js';
import type {scopedTx} from '../src/db.js';

const shop='00000000-0000-4000-8000-000000000001';
const first={id:'00000000-0000-4000-8000-000000000006',name:'Cooked food',
 unit_price_minor:'500',recipe_mapped:true};
const second={id:'00000000-0000-4000-8000-000000000060',name:'Unmapped food',
 unit_price_minor:'300',recipe_mapped:false};

function mocked(rows:any[]){
 const seen:{shopId?:string;readonly?:boolean;sql?:string;params?:unknown[]}={};
 const runner=(async (shopId:string,callback:(tx:any)=>Promise<unknown>,options?:{readOnly?:boolean})=>{
  seen.shopId=shopId;seen.readonly=options?.readOnly;
  return callback({query:async (sql:string,params:unknown[])=>{
   seen.sql=sql;seen.params=params;return {rows};
  }});
 }) as typeof scopedTx;
 return {reader:createRestaurantMenuCatalogReader(runner),seen};
}

test('catalog menu is read-only and uses exact tenant + bounded parameters',async()=>{
 const {reader,seen}=mocked([first,second]);
 const result=await reader(shop,'cooked',1);
 assert.equal(seen.shopId,shop);assert.equal(seen.readonly,true);
 assert.deepEqual(seen.params,[shop,'cooked',2]);
 assert.match(seen.sql??'',/p\.shop_id=\$1/);
 assert.match(seen.sql??'',/p\.active=true AND p\.track_stock=false/);
 assert.match(seen.sql??'',/restaurant_recipe_current/);
 assert.deepEqual(result,{menuProducts:[{id:first.id,name:'Cooked food',unitPriceMinor:500,
  recipeMapped:true}],hasMore:true});
});

test('unmapped menu is explicitly marked, not interpreted as prepared',async()=>{
 const {reader}=mocked([second]);
 const response=await reader(shop,'',50);
 assert.deepEqual(response.menuProducts[0],{
  id:second.id,name:second.name,unitPriceMinor:300,recipeMapped:false});
 assert.equal(response.hasMore,false);
});

test('invalid search bounds and unsafe catalog values fail closed',async()=>{
 const {reader}=mocked([first]);
 await assert.rejects(reader(shop,'x'.repeat(101),50),/Menu অনুসন্ধান অবৈধ/);
 await assert.rejects(reader(shop,'',101),/Menu অনুসন্ধান অবৈধ/);
 await assert.rejects(reader(shop,'',0),/Menu অনুসন্ধান অবৈধ/);
 for(const row of [
  {...first,unit_price_minor:'nan'},
  {...first,unit_price_minor:'9007199254740992'},
  {...first,recipe_mapped:null},
  {...first,name:''}
 ]){
  const {reader:untrusted}=mocked([row]);
  await assert.rejects(untrusted(shop,'',10),/Source যাচাই হয়নি/);
 }
});
