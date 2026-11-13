import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Search,ShoppingBag,ShoppingCart,Minus,Plus,ArrowRight,ArrowLeft,Truck,ShieldCheck,Package,CheckCircle2,X,Store,MapPin,Phone,Loader2} from 'lucide-react';
import './storefront-public.css';

type Product={
  id:string;name:string;sku:string;unitPriceMinor:number;availablePieces:number|null;
  categoryName:string|null;categoryId:string|null;imageUrl:string|null
};
type Shop={id:string;slug:string;name:string;phone:string;tagline:string;logoDataUrl:string|null};
type Page={shop:Shop;products:Product[];hasMore:boolean;page:number};
type CartItem={product:Product;quantity:number};
type Customer={name:string;phone:string;address:string;note:string};
const amount=(minor:number)=>'৳'+new Intl.NumberFormat('bn-BD',{maximumFractionDigits:2,minimumFractionDigits:2}).format(minor/100);
const errorText=async(res:Response)=>{const data=await res.json().catch(()=>null);return data?.message||'সার্ভারে অনুরোধটি সম্পন্ন হয়নি';};
const slugFromPath=()=>{
  const m=/^\/store\/([a-z0-9][a-z0-9-]{0,62})\/?$/.exec(window.location.pathname);
  return m?.[1]||null;
};
const safeQuantity=(product:Product,current:number)=>Math.min(25,product.availablePieces===null?25:Math.max(0,product.availablePieces),current);
const iconFor=(name:string)=>name.toLocaleLowerCase().includes('phone')?'📱':name.toLowerCase().includes('shoe')?'👟':'🛍️';

export function PublicStorefront(){
  const slug=slugFromPath();
  const [catalog,setCatalog]=useState<Page|null>(null);
  const [items,setItems]=useState<Record<string,CartItem>>({});
  const [search,setSearch]=useState('');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const [category,setCategory]=useState('all');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [cartOpen,setCartOpen]=useState(false);
  const [checkoutOpen,setCheckoutOpen]=useState(false);
  const [customer,setCustomer]=useState<Customer>({name:'',phone:'',address:'',note:''});
  const [submitting,setSubmitting]=useState(false);
  const [reference,setReference]=useState<string|null>(null);
  const pending=useRef<{key:string;payload:string}|null>(null);
  useEffect(()=>{
    if(!slug){setError('দোকানের লিংক সঠিক নয়');setLoading(false);return;}
    const controller=new AbortController();
    setLoading(true);setError('');
    fetch('/api/storefront/'+encodeURIComponent(slug)+'?page='+page+'&search='+encodeURIComponent(query),
      {signal:controller.signal,headers:{accept:'application/json'}})
      .then(async response=>{
        if(!response.ok)throw new Error(await errorText(response));
        return response.json() as Promise<Page>;
      }).then(data=>{setCatalog(data);setLoading(false);})
      .catch(err=>{if(!controller.signal.aborted){setError(err.message);setLoading(false);}});
    return()=>controller.abort();
  },[slug,page,query]);
  const products=catalog?.products??[];
  const categories=useMemo(()=>Array.from(new Set(products.map(p=>p.categoryName).filter((x):x is string=>Boolean(x)))).sort(),[products]);
  const shown=category==='all'?products:products.filter(p=>p.categoryName===category);
  const basket=Object.values(items).filter(i=>i.quantity>0);
  const count=basket.reduce((n,i)=>n+i.quantity,0);
  const total=basket.reduce((sum,i)=>sum+BigInt(i.product.unitPriceMinor)*BigInt(i.quantity),0n);
  const cartTotal=total<=BigInt(Number.MAX_SAFE_INTEGER)?amount(Number(total)):'—';
  function changeQty(product:Product,quantity:number){
    setItems(current=>{
      const next={...current};
      const safe=safeQuantity(product,Math.max(0,quantity));
      if(safe===0)delete next[product.id];
      else next[product.id]={product,quantity:safe};
      return next;
    });
    setReference(null);
    pending.current=null;
  }
  function add(product:Product){
    const current=items[product.id]?.quantity??0;
    changeQty(product,current+1);
  }
  async function submit(event:React.FormEvent){
    event.preventDefault();
    if(!slug||submitting||basket.length===0)return;
    const payload=JSON.stringify({
      customer:{name:customer.name.trim(),phone:customer.phone.trim(),address:customer.address.trim()||null},
      items:basket.map(i=>({productId:i.product.id,quantity:i.quantity})),note:customer.note.trim()||null
    });
    // Keep the SAME key and body after uncertain network outcomes; never
    // silently generate a second order request on retry.
    if(pending.current&&pending.current.payload!==payload){
      setError('অর্ডারের তথ্য বদলেছে। আগের অনুরোধ নিশ্চিত করে আবার চেষ্টা করুন।');
      return;
    }
    if(!pending.current)pending.current={key:crypto.randomUUID(),payload};
    setSubmitting(true);setError('');
    try{
      const response=await fetch('/api/storefront/'+encodeURIComponent(slug)+'/orders',{
        method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json','x-ozzyl-client':'1',
          'idempotency-key':pending.current.key},
        body:pending.current.payload
      });
      if(!response.ok)throw new Error(await errorText(response));
      const result=await response.json() as {reference:string;status:string};
      setReference(result.reference);
      setItems({});setCheckoutOpen(false);setCartOpen(false);
      pending.current=null;
      window.scrollTo({top:0,behavior:'smooth'});
    }catch(err){setError((err as Error).message);}
    finally{setSubmitting(false);}
  }
  function beginCheckout(){setCartOpen(false);setCheckoutOpen(true);setError('');}
  function performSearch(e:React.FormEvent){e.preventDefault();setQuery(search.trim());setCategory('all');setPage(1);}
  return <div className="oz-store">
    <div className="oz-store-topbar"><span><ShieldCheck size={14}/> নিরাপদ অনলাইন অর্ডার</span><span><Truck size={14}/> Cash on Delivery</span></div>
    <header className="oz-store-head">
      <div className="oz-store-head-inner">
        <a className="oz-store-brand" href={slug?'/store/'+slug:'#'} aria-label="দোকানের হোম">
          <span className="oz-store-brandmark">{catalog?.shop.logoDataUrl?<img src={catalog.shop.logoDataUrl} alt=""/>:<Store size={24}/>}</span>
          <span><strong>{catalog?.shop.name||'Online Store'}</strong><small>Powered by Ozzyl Billing</small></span>
        </a>
        <form className="oz-store-search" onSubmit={performSearch} role="search">
          <Search size={19}/><input aria-label="পণ্য খুঁজুন" placeholder="কোন পণ্য খুঁজছেন?" value={search} onChange={e=>setSearch(e.target.value)}/>
          <button type="submit">খুঁজুন</button>
        </form>
        <button type="button" className="oz-store-cart-launch" onClick={()=>setCartOpen(true)} aria-label={'কার্টে '+count+'টি পণ্য'}>
          <ShoppingBag size={22}/><span>কার্ট</span>{count>0&&<b>{count}</b>}
        </button>
      </div>
    </header>
    <nav className="oz-store-nav">
      <div className="oz-store-width"><a href="#products">সব পণ্য</a><a href="#categories">ক্যাটাগরি</a><a href="#store-info">যোগাযোগ</a><span>সহজে অর্ডার করুন, দোকানদার নিশ্চিত করবেন</span></div>
    </nav>
    <main>
      {reference&&<div className="oz-store-success oz-store-width" role="status">
        <CheckCircle2 size={26}/><div><strong>আপনার অর্ডার অনুরোধ গ্রহণ করা হয়েছে</strong><p>রেফারেন্স: {reference}। দোকানদার যাচাই করার পরে অর্ডার নিশ্চিত করবেন। এখনো টাকা নেওয়া বা পণ্য রিজার্ভ করা হয়নি।</p></div>
        <button type="button" onClick={()=>setReference(null)} aria-label="বন্ধ করুন"><X size={18}/></button>
      </div>}
      <section className="oz-store-hero oz-store-width">
        <div className="oz-store-hero-copy">
          <span className="oz-store-overline">আপনার পরিচিত দোকান, এখন অনলাইনেও</span>
          <h1>{catalog?.shop.name||'আপনার পছন্দের সবকিছু'} <em>এক জায়গায়।</em></h1>
          <p>{catalog?.shop.tagline||'দোকানের আসল প্রোডাক্ট, একই দাম ও স্টক তথ্য। মোবাইল থেকেই সহজে অর্ডার করুন।'}</p>
          <a href="#products" className="oz-store-hero-cta">পণ্য দেখুন <ArrowRight size={18}/></a>
        </div>
        <div className="oz-store-hero-art" aria-hidden="true"><div className="oz-store-hero-disc"><ShoppingBag size={74} strokeWidth={1.3}/></div><span>Shop local</span></div>
      </section>
      <div className="oz-store-width oz-store-discovery">
        <aside className="oz-store-sidebar" id="categories"><h3>ক্যাটাগরি</h3>
          <button type="button" className={category==='all'?'is-selected':''} onClick={()=>setCategory('all')}>সব পণ্য <ArrowRight size={15}/></button>
          {categories.map(c=><button type="button" key={c} className={category===c?'is-selected':''} onClick={()=>setCategory(c)}>{c}<ArrowRight size={15}/></button>)}
          <div className="oz-store-aside-help"><Truck size={22}/><strong>Delivery</strong><span>অর্ডার নিশ্চিত হওয়ার পর দোকানদার ডেলিভারির ব্যবস্থা করবেন।</span></div>
        </aside>
        <section className="oz-store-products" id="products">
          <div className="oz-store-section-title"><div><span className="oz-store-eyebrow">আমাদের কালেকশন</span><h2>পছন্দের পণ্য বেছে নিন</h2></div><span>{shown.length}টি পণ্য দেখানো হচ্ছে</span></div>
          {error&&!checkoutOpen&&<div role="alert" className="oz-store-error">{error}</div>}
          {loading?<div className="oz-store-grid">{Array.from({length:8},(_,i)=><div className="oz-store-skeleton" key={i}/>)}</div>:
          shown.length===0?<div className="oz-store-empty"><Package size={42}/><h3>এখন কোনো পণ্য পাওয়া যায়নি</h3><p>অন্য নাম দিয়ে খুঁজুন বা সব ক্যাটাগরি দেখুন।</p></div>:
          <div className="oz-store-grid">{shown.map(product=>{
            const quantity=items[product.id]?.quantity??0;
            const out=product.availablePieces!==null&&product.availablePieces<=0;
            return <article className="oz-store-product" key={product.id}>
              <div className="oz-store-picture">{product.imageUrl?<img loading="lazy" decoding="async" src={product.imageUrl} alt={product.name}/>:<span>{iconFor(product.name)}</span>}
                {out&&<span className="oz-store-out">স্টক শেষ</span>}</div>
              <div className="oz-store-product-info">
                <small>{product.categoryName||'পণ্য'}</small>
                <h3 title={product.name}>{product.name}</h3>
                <div className="oz-store-price">{amount(product.unitPriceMinor)}</div>
                {product.availablePieces!==null&&product.availablePieces>0&&product.availablePieces<5&&<span className="oz-store-low">মাত্র {product.availablePieces}টি বাকি</span>}
                {quantity===0?<button className="oz-store-add" type="button" disabled={out} onClick={()=>add(product)}><Plus size={17}/>{out?'পাওয়া যাচ্ছে না':'কার্টে যোগ করুন'}</button>:
                <div className="oz-store-qty">
                  <button type="button" onClick={()=>changeQty(product,quantity-1)} aria-label="কমাও"><Minus size={17}/></button>
                  <span>{quantity}</span>
                  <button type="button" onClick={()=>changeQty(product,quantity+1)} disabled={quantity>=25||(product.availablePieces!==null&&quantity>=product.availablePieces)} aria-label="বাড়াও"><Plus size={17}/></button>
                </div>}
              </div>
            </article>;
          })}</div>}
          {!loading&&<div className="oz-store-pagination">
            <button type="button" disabled={page===1} onClick={()=>{setPage(p=>p-1);setCategory('all');}}><ArrowLeft size={16}/> আগের পৃষ্ঠা</button>
            <span>পৃষ্ঠা {page}</span>
            <button type="button" disabled={!catalog?.hasMore} onClick={()=>{setPage(p=>p+1);setCategory('all');}}>পরের পৃষ্ঠা <ArrowRight size={16}/></button>
          </div>}
        </section>
      </div>
      <section className="oz-store-footer" id="store-info"><div className="oz-store-width">
        <strong>{catalog?.shop.name||'অনলাইন দোকান'}</strong>
        <span>Ozzyl Billing দিয়ে পরিচালিত অনলাইন স্টোর</span>
        {catalog?.shop.phone&&<a href={'tel:'+catalog.shop.phone}><Phone size={15}/>{catalog.shop.phone}</a>}
        <p>এই ওয়েবসাইটে অর্ডার দিলে প্রথমে একটি অনুরোধ তৈরি হয়। দোকান নিশ্চিত করার আগে পেমেন্ট বা স্টক সংরক্ষিত হয় না।</p>
      </div></section>
    </main>
    {count>0&&!cartOpen&&!checkoutOpen&&<div className="oz-store-sticky"><button type="button" onClick={()=>setCartOpen(true)}><ShoppingCart size={20}/> {count}টি পণ্য · {cartTotal}<span>কার্ট দেখুন <ArrowRight size={15}/></span></button></div>}
    {cartOpen&&<div className="oz-store-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setCartOpen(false);}}>
      <section className="oz-store-drawer" role="dialog" aria-modal="true" aria-label="শপিং কার্ট">
        <header><div><small>আপনার অর্ডার</small><h2>শপিং কার্ট ({count})</h2></div><button type="button" aria-label="বন্ধ করুন" onClick={()=>setCartOpen(false)}><X size={22}/></button></header>
        <div className="oz-store-basket">
          {basket.length===0?<div className="oz-store-empty"><ShoppingBag size={40}/><p>কার্ট খালি আছে</p></div>:basket.map(({product,quantity})=>
            <div className="oz-store-basket-row" key={product.id}>
              <div className="oz-store-basket-img">{product.imageUrl?<img src={product.imageUrl} alt=""/>:<ShoppingBag size={22}/>}</div>
              <div><strong>{product.name}</strong><small>{amount(product.unitPriceMinor)}</small><div className="oz-store-qty">
                <button type="button" onClick={()=>changeQty(product,quantity-1)} aria-label="কমাও"><Minus size={15}/></button><span>{quantity}</span>
                <button type="button" onClick={()=>changeQty(product,quantity+1)} disabled={quantity>=25||(product.availablePieces!==null&&quantity>=product.availablePieces)} aria-label="বাড়াও"><Plus size={15}/></button>
              </div></div>
            </div>)}
        </div>
        <footer><div><span>সর্বমোট (ডেলিভারি চার্জ ছাড়া)</span><strong>{cartTotal}</strong></div>
          <button type="button" className="oz-store-primary" disabled={!count} onClick={beginCheckout}>অর্ডার অনুরোধ করুন <ArrowRight size={18}/></button>
          <p>দোকান নিশ্চিত করার আগে পেমেন্ট বা স্টক রিজার্ভ হয় না।</p>
        </footer>
      </section>
    </div>}
    {checkoutOpen&&<div className="oz-store-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!submitting)setCheckoutOpen(false);}}>
      <section className="oz-store-checkout" role="dialog" aria-modal="true" aria-label="অর্ডার তথ্য">
        <header><div><small>Cash on Delivery</small><h2>অর্ডার তথ্য দিন</h2></div><button type="button" onClick={()=>setCheckoutOpen(false)} disabled={submitting} aria-label="বন্ধ করুন"><X size={22}/></button></header>
        <form onSubmit={submit}>
          <label>আপনার নাম<input required autoComplete="name" maxLength={120} value={customer.name} onChange={e=>setCustomer(c=>({...c,name:e.target.value}))} placeholder="সম্পূর্ণ নাম"/></label>
          <label>মোবাইল নম্বর<input required autoComplete="tel" type="tel" value={customer.phone} onChange={e=>setCustomer(c=>({...c,phone:e.target.value}))} placeholder="01XXXXXXXXX"/></label>
          <label><MapPin size={16}/> ডেলিভারির ঠিকানা<textarea required rows={2} maxLength={260} value={customer.address} onChange={e=>setCustomer(c=>({...c,address:e.target.value}))} placeholder="বাড়ি, সড়ক, এলাকা, জেলা"/></label>
          <label>নোট (ঐচ্ছিক)<textarea rows={2} maxLength={500} value={customer.note} onChange={e=>setCustomer(c=>({...c,note:e.target.value}))}/></label>
          <div className="oz-store-order-total"><span>{count}টি পণ্য</span><strong>{cartTotal}</strong></div>
          {error&&<p className="oz-store-error" role="alert">{error}</p>}
          <button disabled={submitting||!count} className="oz-store-primary" type="submit">{submitting?<Loader2 className="oz-store-spin" size={19}/>:<ShoppingBag size={19}/>} {submitting?'পাঠানো হচ্ছে':'অর্ডার রিকোয়েস্ট পাঠান'}</button>
          <p className="oz-store-checkout-note">এটি এখনই নিশ্চিত বিক্রি নয়। দোকানদার পণ্য যাচাই ও গ্রহণ করলে অর্ডার নিশ্চিত হবে। কোনো অনলাইন পেমেন্ট নেওয়া হচ্ছে না।</p>
        </form>
      </section>
    </div>}
  </div>;
}
