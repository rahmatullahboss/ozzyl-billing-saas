/** G11 draft-only coupon targeting; reuses existing owner coupon manager. */
import React,{useEffect,useState} from 'react';
type Mode='ALL'|'PRODUCT'|'CATEGORY'|'PRODUCT_OR_CATEGORY';
type Scope={mode:Mode;productIds:string[];categoryIds:string[];
  seasonCode:string|null;seasonStartsAt:string|null;seasonEndsAt:string|null};
type Item={id:string;name:string;active?:boolean;archivedAt?:string|null};
const blank:Scope={mode:'ALL',productIds:[],categoryIds:[],seasonCode:null,
  seasonStartsAt:null,seasonEndsAt:null};
const toLocal=(v:string|null)=>{
  if(!v)return '';
  const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
};
const toISO=(v:string)=>v?new Date(v).toISOString():null;
async function api<T>(url:string,options:RequestInit={}):Promise<T>{
  const response=await fetch(url,{...options,credentials:'same-origin',cache:'no-store',
    headers:{'accept':'application/json','content-type':'application/json',
      'x-ozzyl-client':'1',...(options.headers??{})}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.message??data.code??'Coupon scope failed');
  return data as T;
}
export function G11CouponScopeEditor({shopId,offerId}:{
  shopId:string;offerId:string
}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[message,setMessage]=useState('');
  const [scope,setScope]=useState<Scope>(blank);
  const [products,setProducts]=useState<Item[]>([]),[categories,setCategories]=useState<Item[]>([]);
  const [seasonStart,setSeasonStart]=useState(''),[seasonEnd,setSeasonEnd]=useState('');
  const url='/api/shops/'+encodeURIComponent(shopId)+'/g11/coupons/'+encodeURIComponent(offerId)+'/scope';
  useEffect(()=>{
    if(!open)return;
    let active=true;
    void Promise.all([
      api<{scope:Scope}>(url),
      api<{products:Item[]}>('/api/shops/'+shopId+'/products?limit=100&offset=0'),
      api<{categories:Item[]}>('/api/shops/'+shopId+'/retail/categories')
    ]).then(([rule,p,c])=>{
      if(!active)return;
      setScope(rule.scope);setProducts(p.products.filter(x=>x.active!==false));
      setCategories(c.categories.filter(x=>!x.archivedAt));
      setSeasonStart(toLocal(rule.scope.seasonStartsAt));
      setSeasonEnd(toLocal(rule.scope.seasonEndsAt));
    }).catch(e=>{if(active)setError((e as Error).message);});
    return()=>{active=false;};
  },[open,shopId,offerId]);
  async function save(e:React.FormEvent){
    e.preventDefault();if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      const seasonal=Boolean(scope.seasonCode);
      if(seasonal&&(!seasonStart||!seasonEnd))throw Error('Select both season start and end');
      const body={...scope,
        productIds:scope.mode==='CATEGORY'||scope.mode==='ALL'?[]:scope.productIds,
        categoryIds:scope.mode==='PRODUCT'||scope.mode==='ALL'?[]:scope.categoryIds,
        seasonCode:scope.seasonCode||null,
        seasonStartsAt:seasonal?toISO(seasonStart):null,
        seasonEndsAt:seasonal?toISO(seasonEnd):null};
      const saved=await api<{scope:Scope}>(url,{method:'PUT',body:JSON.stringify(body)});
      setScope(saved.scope);setMessage('Targeting saved. Activate coupon separately.');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)}
    data-testid="g11-coupon-scope-editor">
    <summary>Product / category / season eligibility</summary>
    {open&&<form onSubmit={e=>void save(e)}>
      {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
      <label>Apply to <select value={scope.mode}
        onChange={e=>setScope(s=>({...s,mode:e.target.value as Mode}))}>
        <option value="ALL">All items</option><option value="PRODUCT">Selected products</option>
        <option value="CATEGORY">Selected categories</option>
        <option value="PRODUCT_OR_CATEGORY">Selected products or categories</option>
      </select></label>
      {(scope.mode==='PRODUCT'||scope.mode==='PRODUCT_OR_CATEGORY')&&
        <label>Products (multiple selection)
          <select multiple size={5} value={scope.productIds}
            onChange={e=>setScope(s=>({...s,productIds:
              Array.from(e.currentTarget.selectedOptions,x=>x.value)}))}>
            {products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>}
      {(scope.mode==='CATEGORY'||scope.mode==='PRODUCT_OR_CATEGORY')&&
        <label>Categories (multiple selection)
          <select multiple size={5} value={scope.categoryIds}
            onChange={e=>setScope(s=>({...s,categoryIds:
              Array.from(e.currentTarget.selectedOptions,x=>x.value)}))}>
            {categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>}
      <label>Optional season code <input value={scope.seasonCode??''}
        placeholder="EID_2026" maxLength={32}
        onChange={e=>setScope(s=>({...s,seasonCode:
          e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'')||null}))}/></label>
      {scope.seasonCode&&<>
        <label>Season from <input required type="datetime-local" value={seasonStart}
          onChange={e=>setSeasonStart(e.target.value)}/></label>
        <label>Season until <input required type="datetime-local" value={seasonEnd}
          onChange={e=>setSeasonEnd(e.target.value)}/></label>
      </>}
      <button type="submit" disabled={busy}>Save eligibility</button>
      <small>Only draft coupons can be changed. Invoice checkout validates actual eligible items.</small>
    </form>}
  </details>;
}
