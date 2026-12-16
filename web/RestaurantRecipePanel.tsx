import React,{useCallback,useEffect,useState} from 'react';
import {baseUnitsToQuantity,type UnitCode} from '../shared/quantity-units.js';
import type {ShopProduct} from './StoreTools.js';

type RecipeSummary={menuProductId:string;menuName:string;version:number;revision:number;componentCount:number};
type RecipeDetail={menuProductId:string;menuName:string;version:number;revision:number;components:{
 ingredientProductId:string;ingredientName:string;unitCode:UnitCode;baseUnitsPerPortion:string}[]};
type Entry={ingredientProductId:string;quantity:string};
const headers={'content-type':'application/json','x-ozzyl-client':'1'};
async function recipeApi<T>(path:string,method='GET',body?:unknown):Promise<T>{
 const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',redirect:'error',
  headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const content=await r.json().catch(()=>null);
 if(!r.ok)throw Error(content?.message||'Recipe request failed ('+r.status+')');
 return content as T;
}
export function RestaurantRecipePanel({shopId,onPublished}:{shopId:string;onPublished?:()=>void}){
 const base='/api/shops/'+encodeURIComponent(shopId);
 const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false);
 const [products,setProducts]=useState<ShopProduct[]>([]),[recipes,setRecipes]=useState<RecipeSummary[]>([]);
 const [menu,setMenu]=useState(''),[expectedRevision,setExpectedRevision]=useState(0);
 const [components,setComponents]=useState<Entry[]>([{ingredientProductId:'',quantity:'1'}]);
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const load=useCallback(async()=>{
  const [list,catalog]=await Promise.all([
   recipeApi<{recipes:RecipeSummary[]}>(base+'/restaurant/recipes'),
   recipeApi<{products:ShopProduct[]}>(base+'/products')
  ]);
  if(!Array.isArray(list.recipes)||!Array.isArray(catalog.products))throw Error('Invalid Recipe/Catalog response');
  setAvailable(true);setRecipes(list.recipes);
  setProducts(catalog.products.filter(p=>p.active));
 },[base]);
 useEffect(()=>{let live=true;setAvailable(false);setProducts([]);setRecipes([]);
  void Promise.all([recipeApi<{recipes:RecipeSummary[]}>(base+'/restaurant/recipes'),
   recipeApi<{products:ShopProduct[]}>(base+'/products')])
   .then(([list,catalog])=>{if(!live)return;setAvailable(true);setRecipes(list.recipes);
     setProducts(catalog.products.filter(p=>p.active));})
   .catch(()=>{if(live)setAvailable(false)});
  return()=>{live=false};
 },[base]);
 async function choose(next:string){
  setMenu(next);setError('');setMessage('');setComponents([{ingredientProductId:'',quantity:'1'}]);setExpectedRevision(0);
  if(!next)return;
  try{
   const recipe=recipes.find(x=>x.menuProductId===next);
   if(!recipe)return;
   const detail=await recipeApi<RecipeDetail>(base+'/restaurant/recipes/'+encodeURIComponent(next));
   if(detail.menuProductId!==next)return;
   setExpectedRevision(detail.revision);
   setComponents(detail.components.map(c=>({ingredientProductId:c.ingredientProductId,
     quantity:baseUnitsToQuantity(Number(c.baseUnitsPerPortion),c.unitCode)})));
  }catch{setError('আগের Recipe পড়া যায়নি। Refresh করে চেষ্টা করুন।');}
 }
 async function publish(){
  if(busy||!menu||components.length<1||components.length>30||
     components.some(c=>!c.ingredientProductId||!c.quantity))return;
  const accepted=window.confirm('Menu recipe-এর নতুন immutable version প্রকাশ করবেন? Stock এই মুহূর্তে কমবে না।');
  if(!accepted)return;
  setBusy(true);setError('');setMessage('');
  try{
   const result=await recipeApi<{version:number;revision:number;components:unknown[]}>(
    base+'/restaurant/recipes','POST',{menuProductId:menu,expectedRevision,components});
   setExpectedRevision(result.revision);
   await load();
   onPublished?.();
   setMessage('Recipe Version '+result.version+' প্রকাশিত। Ingredient Stock এখনো শুধু Preview।');
  }catch(e){setError((e as Error).message||'Recipe প্রকাশ করা যায়নি।');}
  finally{setBusy(false);}
 }
 if(!available)return null;
 const menus=products.filter(p=>!p.trackStock);
 const ingredients=products.filter(p=>p.trackStock);
 const selectedProduct=products.find(p=>p.id===menu);
 return <section className="panel restaurant-recipe-panel" aria-label="Restaurant Recipe Mapping">
  <h2>Recipe → Ingredient Mapping</h2>
  <p>মালিক Menu Product বেছে প্রতি খাবারে কত ingredient লাগে সেট করুন। পুরোনো Recipe বদলাবে না; প্রতিবার নতুন version হবে। Stock কাটার পরিবর্তে এখন Preview পাওয়া যাবে।</p>
  <div className="restaurant-recipe-edit">
   <label>খাবার / Menu Product
    <select aria-label="Recipe menu product" value={menu} disabled={busy} onChange={e=>void choose(e.target.value)}>
     <option value="">খাবার নির্বাচন করুন</option>
     {menus.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
   </label>
   {selectedProduct&&<p role="status">Menu: {selectedProduct.name} · Current Recipe Revision: {expectedRevision}</p>}
   {components.map((entry,i)=><div className="restaurant-recipe-row" key={i}>
    <label>Ingredient
     <select aria-label={'Recipe ingredient '+(i+1)} value={entry.ingredientProductId} disabled={busy}
      onChange={e=>setComponents(prev=>prev.map((c,j)=>j===i?{...c,ingredientProductId:e.target.value}:c))}>
      <option value="">উপকরণ নির্বাচন করুন</option>
      {ingredients.map(p=><option key={p.id} value={p.id}>{p.name} ({p.unitCode??'PCS'})</option>)}
     </select>
    </label>
    <label>প্রতি খাবারে পরিমাণ
     <input aria-label={'Recipe amount '+(i+1)} inputMode="decimal" value={entry.quantity}
      disabled={busy} onChange={e=>setComponents(prev=>prev.map((c,j)=>j===i?{...c,quantity:e.target.value}:c))}/>
    </label>
    {components.length>1&&<button type="button" className="btn-secondary" disabled={busy}
     onClick={()=>setComponents(prev=>prev.filter((_,j)=>j!==i))}>সরান</button>}
   </div>)}
   <div className="restaurant-ticket-actions">
    <button type="button" className="btn-secondary" disabled={busy||components.length>=30}
     onClick={()=>setComponents(prev=>[...prev,{ingredientProductId:'',quantity:'1'}])}>উপকরণ যোগ করুন</button>
    <button type="button" disabled={busy||!menu||components.some(c=>!c.ingredientProductId||!c.quantity)}
     onClick={()=>void publish()}>{busy?'প্রকাশ হচ্ছে…':'Recipe Version প্রকাশ করুন'}</button>
   </div>
   {message&&<p role="status">{message}</p>}
   {error&&<p role="alert">{error}</p>}
  </div>
  <p>সক্রিয় Recipe: {recipes.length}টি। Stock Preview হিসাব মাত্র; Location/Batch/COGS পোস্টিং নয়।</p>
 </section>;
}
