import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {evidenceDigest,type KotIngredientEvidence} from '../src/restaurant-kot-ingredient-evidence.js';
import {planKotPreparedPortions} from '../src/restaurant-kot-consumption-plan.js';

function fixture(){
 const recipes:KotIngredientEvidence['recipes']=[
  {ticketItemId:'item-a',menuProductId:'menu-a',menuName:'A',portions:3,recipeVersion:1,recipeSha256:'',
   components:[{ingredientProductId:'rice',ingredientName:'Rice',unitCode:'KG',perPortionBaseUnits:'150',requiredBaseUnits:'450'}]},
  {ticketItemId:'item-b',menuProductId:'menu-b',menuName:'B',portions:2,recipeVersion:2,recipeSha256:'',
   components:[{ingredientProductId:'rice',ingredientName:'Rice',unitCode:'KG',perPortionBaseUnits:'100',requiredBaseUnits:'200'},
   {ingredientProductId:'oil',ingredientName:'Oil',unitCode:'L',perPortionBaseUnits:'25',requiredBaseUnits:'50'}]},
 ];
 for(const r of recipes)r.recipeSha256=createHash('sha256').update(JSON.stringify({menuProductId:r.menuProductId,
  version:r.recipeVersion,components:r.components.map(c=>({ingredientProductId:c.ingredientProductId,
   unitCode:c.unitCode,baseUnitsPerPortion:c.perPortionBaseUnits}))})).digest('hex');
 const plan:KotIngredientEvidence={kind:'RESTAURANT_KOT_INGREDIENT_PLAN',version:1,recipes,missingItems:[],
  ingredientTotals:[{productId:'rice',ingredientName:'Rice',unitCode:'KG',requiredBaseUnits:'650'},
   {productId:'oil',ingredientName:'Oil',unitCode:'L',requiredBaseUnits:'50'}],complete:true,
  stockPosted:false,cogsPosted:false,locationVerified:false};
 return plan;
}
const envelope=(plan=fixture())=>({plan,sha256:evidenceDigest(plan)});
const a=(portions:number)=>({ticketItemId:'item-a',portions});
const b=(portions:number)=>({ticketItemId:'item-b',portions});
test('partial preparation aggregates shared ingredients exactly in base units',()=>{
 const result=planKotPreparedPortions(envelope(),[a(1)],[b(1),a(2)]);
 assert.deepEqual(result.ingredients,[{productId:'oil',unitCode:'L',requiredBaseUnits:'25'},
  {productId:'rice',unitCode:'KG',requiredBaseUnits:'400'}]);
 assert.equal(result.portions[0].cumulativePreparedPortions,3);
 assert.equal(result.canPost,false);assert.equal(result.stockPosted,false);assert.equal(result.cogsPosted,false);
});
test('previously prepared quantity prevents over-consumption',()=>{
 assert.throws(()=>planKotPreparedPortions(envelope(),[a(2)],[a(2)]),/exceed/);
 assert.throws(()=>planKotPreparedPortions(envelope(),[b(3)],[a(1)]),/exceed/);
});
test('rejects duplicate and unknown item IDs in either input',()=>{
 assert.throws(()=>planKotPreparedPortions(envelope(),[],[a(1),a(1)]),/Duplicate/);
 assert.throws(()=>planKotPreparedPortions(envelope(),[b(1),b(1)],[a(1)]),/Duplicate/);
 assert.throws(()=>planKotPreparedPortions(envelope(),[],[{ticketItemId:'other',portions:1}]),/Unknown/);
 assert.throws(()=>planKotPreparedPortions(envelope(),[{ticketItemId:'other',portions:1}],[a(1)]),/Unknown/);
});
test('rejects fractional, zero and empty requests',()=>{
 for(const n of [0,-1,0.5,NaN,Infinity])assert.throws(()=>planKotPreparedPortions(envelope(),[],[a(n)]));
 assert.throws(()=>planKotPreparedPortions(envelope(),[],[]));
});
test('rejects incomplete or changed KOT evidence',()=>{
 const plan=fixture();plan.complete=false;
 assert.throws(()=>planKotPreparedPortions(envelope(plan),[],[a(1)]),/Complete/);
 const sealed=envelope();sealed.plan.recipes[0].portions=1;
 assert.throws(()=>planKotPreparedPortions(sealed,[],[a(1)]));
});
test('rejects internally inconsistent rehashed aggregate or component evidence',()=>{
 const plan=fixture();plan.ingredientTotals[0].requiredBaseUnits='649';
 assert.throws(()=>planKotPreparedPortions(envelope(plan),[],[a(1)]),/aggregate quantity mismatch/);
 const other=fixture();other.recipes[0].components[0].requiredBaseUnits='449';
 assert.throws(()=>planKotPreparedPortions(envelope(other),[],[a(1)]),/portion quantity mismatch/);
});
test('rejects changed original recipe digest even if envelope is recomputed',()=>{
 const plan=fixture();plan.recipes[0].recipeSha256='0'.repeat(64);
 assert.throws(()=>planKotPreparedPortions(envelope(plan),[],[a(1)]),/source digest mismatch/);
});
test('rejects duplicate component and aggregate identities',()=>{
 const plan=fixture();plan.recipes[0].components.push({...plan.recipes[0].components[0]});
 assert.throws(()=>planKotPreparedPortions(envelope(plan),[],[a(1)]),/Duplicate ingredient/);
 const other=fixture();other.ingredientTotals.push({...other.ingredientTotals[0]});
 assert.throws(()=>planKotPreparedPortions(envelope(other),[],[a(1)]),/aggregate ingredient identity/);
});
