import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {assertRestaurantRecipeSaleSafeTx} from '../src/restaurant-recipe-sale-guard.js';

const shop='00000000-0000-4000-8000-000000000001',
 menu='00000000-0000-4000-8000-000000000002',
 retail='00000000-0000-4000-8000-000000000003';
const formerRecipeFlag=process.env.OZZYL_RESTAURANT_RECIPE_ENABLED,
 formerRestaurantFlag=process.env.OZZYL_RESTAURANT_ENABLED;
after(()=>{
 if(formerRecipeFlag===undefined)delete process.env.OZZYL_RESTAURANT_RECIPE_ENABLED;
 else process.env.OZZYL_RESTAURANT_RECIPE_ENABLED=formerRecipeFlag;
 if(formerRestaurantFlag===undefined)delete process.env.OZZYL_RESTAURANT_ENABLED;
 else process.env.OZZYL_RESTAURANT_ENABLED=formerRestaurantFlag;
});
function txFor(mapped:string[],failRead=false){
 const calls:string[]=[];
 const tx={query:async(sql:string,values?:unknown[])=>{
  calls.push(sql);
  if(sql.includes('pg_advisory_xact_lock_shared'))return {rows:[{locked:true}],rowCount:1};
  if(sql.includes('restaurant_recipe_current')){
   if(failRead)throw new Error('RECIPE_SCHEMA_UNAVAILABLE');
   const ids=values?.[1] as string[];
   const rows=mapped.filter(id=>ids.includes(id)).map(id=>({menu_product_id:id}));
   return {rows,rowCount:rows.length};
  }
  throw Error('Unexpected query: '+sql);
 }};
 return {tx,calls};
}
const rejectsCode=(promise:Promise<unknown>,code:string)=>
 assert.rejects(promise,(error:unknown)=>Boolean(error&&typeof error==='object'
  &&'code'in error&&(error as {code:string}).code===code));
test('disabling Recipe/Restaurant editing must not bypass existing Recipe checkout protection',async()=>{
 process.env.OZZYL_RESTAURANT_RECIPE_ENABLED='false';
 process.env.OZZYL_RESTAURANT_ENABLED='false';
 const {tx,calls}=txFor([menu]);
 await rejectsCode(assertRestaurantRecipeSaleSafeTx(tx as any,shop,[menu],null),
   'RESTAURANT_INGREDIENT_POSTING_NOT_READY');
 assert.ok(calls.some(c=>c.includes('restaurant_recipe_current')));
 assert.ok(calls.some(c=>c.includes('pg_advisory_xact_lock_shared')));
});
test('unlinked restaurant recipe cannot bypass guard through ordinary mixed POS lines',async()=>{
 const {tx}=txFor([menu]);
 await rejectsCode(assertRestaurantRecipeSaleSafeTx(tx as any,shop,[retail,menu,retail],undefined),
   'RESTAURANT_INGREDIENT_POSTING_NOT_READY');
});
test('ordinary non-recipe products keep existing Retail billing path',async()=>{
 const {tx}=txFor([]);
 assert.equal(await assertRestaurantRecipeSaleSafeTx(tx as any,shop,[retail],undefined),false);
});
test('missing Recipe mapping table cannot silently permit a stock-unsafe sale',async()=>{
 const {tx}=txFor([],true);
 await assert.rejects(assertRestaurantRecipeSaleSafeTx(tx as any,shop,[menu],null),
   /RECIPE_SCHEMA_UNAVAILABLE/);
});
