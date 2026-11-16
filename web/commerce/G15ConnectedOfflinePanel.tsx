import React,{useEffect,useMemo,useState} from 'react';
import {z} from 'zod';
import {G15LocalRepository,parseG15Products,type G15Catalog,type G15Identity,type G15Line} from './g15-offline-store.js';
import {G15DraftSyncCoordinator} from './g15-draft-sync.js';
import {createHeldCartClient} from './durable-held-cart-client.js';
import {G15OfflineDraftPanel} from './G15OfflineDraftPanel.js';

/**
 * G15 shared React/Capacitor adapter to the existing POS cashier page.
 * Caller MUST mount behind VITE_OZZYL_G15_OFFLINE_ENABLED (default OFF).
 * Never stores credentials, customer details, chosen prices, financial intents,
 * payments, or any posted sale on the device. No automatic sync.
 */
type UnitCode='PCS'|'KG'|'G'|'L'|'ML'|'M'|'CM';
type Product={id:string;name:string;active:boolean;unitPriceMinor:number;
  trackStock:boolean;unitCode?:UnitCode;stockOnHand:number;reservedPieces?:number};
type Row={id:string;description:string;productId?:string;quantity:string;
  sellingUnitId?:string;sellingUnitRevision?:number};
export type G15ConnectedProps={
  identity:G15Identity;
  role:'OWNER'|'CASHIER';
  rows:Row[];
  products:Product[];
  blocked:boolean;
};
const id=z.string().uuid();
const scopedProducts=z.strictObject({
  products:z.array(z.unknown()).max(50),
  postingAllowed:z.literal(false),requiresFreshCheckoutQuote:z.literal(true)
});
const sessionSchema=z.object({
  user:z.object({id}),
  shops:z.array(z.object({
    id,role:z.enum(['OWNER','CASHIER']),
    activeUntil:z.string(),subscriptionMode:z.enum(['FIXED','ONGOING']),
    subscriptionDisabledAt:z.string().nullable()
  }))
});
async function json(path:string):Promise<unknown>{
  const response=await fetch('/api'+path,{
    method:'GET',credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'}
  });
  if(!response.ok)throw Error('G15_AUTHENTICATED_API_UNAVAILABLE');
  return response.json() as Promise<unknown>;
}
export function G15ConnectedOfflinePanel({identity,role,rows,products,blocked}:G15ConnectedProps){
  // React key at the caller is scoped to actor/shop/role, so no earlier actor's
  // memory, reviews or async callbacks may carry over to the next identity.
  const [repository]=useState(()=>new G15LocalRepository());
  const [catalog,setCatalog]=useState<G15Catalog|null>(null);
  const [catalogStale,setCatalogStale]=useState(true);
  const [online,setOnline]=useState(()=>typeof navigator!=='undefined'&&navigator.onLine);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [refreshRevision,setRefreshRevision]=useState(0);
  const coordinator=useMemo(()=>{
    const instance=new G15DraftSyncCoordinator(repository,createHeldCartClient(),{
      currentIdentity:async()=>{
        const session=sessionSchema.parse(await json('/me'));
        const member=session.shops.find(s=>s.id===identity.shopId);
        if(session.user.id!==identity.actorId||member?.role!==role)
          throw Error('G15_SESSION_CHANGED_OR_ROLE_REVOKED');
        const active=!member.subscriptionDisabledAt&&
          (member.subscriptionMode==='ONGOING'||new Date(member.activeUntil).getTime()>Date.now());
        return {...identity,authorized:active};
      },
      loadProducts:async(shopId,productIds)=>{
        if(shopId!==identity.shopId||productIds.length===0||productIds.length>50||
           productIds.some(x=>!id.safeParse(x).success))
          throw Error('G15_INVALID_PRODUCT_SCOPE');
        const raw=scopedProducts.parse(await json('/shops/'+encodeURIComponent(shopId)+
          '/held-carts/reconnect-products?ids='+productIds.map(encodeURIComponent).join(',')));
        const parsed=parseG15Products(raw.products.map(rawProduct=>{
          const p=z.object({
            shopId:id,id,name:z.string(),active:z.boolean(),
            unitCode:z.enum(['PCS','KG','G','L','ML','M','CM']),
            unitPriceMinor:z.number(),trackStock:z.boolean(),
            availableBaseUnits:z.number()
          }).parse(rawProduct);
          return p;
        }));
        if(parsed.some(p=>p.shopId!==identity.shopId))
          throw Error('G15_CROSS_SHOP_PRODUCTS');
        return parsed;
      }
    });
    instance.bind(identity);
    return instance;
  },[identity.shopId,identity.actorId,role,repository]);
  useEffect(()=>{
    const change=()=>setOnline(navigator.onLine);
    window.addEventListener('online',change);
    window.addEventListener('offline',change);
    return()=>{window.removeEventListener('online',change);
      window.removeEventListener('offline',change);coordinator.bind(null);};
  },[coordinator]);
  useEffect(()=>{
    let live=true;
    const read=async()=>{
      try{
        const snapshot=await repository.catalog(identity);
        if(live){setCatalog(snapshot.catalog);setCatalogStale(snapshot.stale);}
      }catch{if(live){setCatalog(null);setCatalogStale(true);}}
    };
    void read();
    return()=>{live=false;};
  },[repository,identity.shopId,identity.actorId]);
  useEffect(()=>{
    if(!online||!products.length)return;
    let active=true;
    const cache=async()=>{
      // Only already authorized in-memory shop data, never customer PII.
      const snapshot=products.slice(0,200).map(p=>({
        shopId:identity.shopId,id:p.id,name:p.name,active:p.active,
        unitCode:p.unitCode??'PCS',unitPriceMinor:p.unitPriceMinor,
        trackStock:p.trackStock,availableBaseUnits:
          p.stockOnHand-(p.reservedPieces??0)
      }));
      try{
        await repository.cacheCatalog(identity,snapshot);
        if(active){const read=await repository.catalog(identity);
          if(active){setCatalog(read.catalog);setCatalogStale(read.stale);}}
      }catch{/* Private storage can fail: do not claim successful persistence. */}
    };
    void cache();
    return()=>{active=false;};
  },[repository,identity.shopId,identity.actorId,online,products]);
  async function saveOffline(){
    if(busy||blocked)return;
    setMessage('');setBusy(true);
    try{
      const chosen=rows.filter(r=>r.productId||r.description.trim());
      if(!chosen.length||!chosen.every(row=>row.productId))
        throw Error('G15_ALL_ROWS_REQUIRE_CATALOG_PRODUCT');
      const list:G15Line[]=chosen.map(item=>{
        const product=products.find(p=>p.id===item.productId)||
          catalog?.products.find(p=>p.id===item.productId);
        if(!product)throw Error('G15_PRODUCT_UNIT_NOT_CACHED');
        return {rowId:id.parse(item.id),productId:id.parse(item.productId),
          quantity:item.quantity,unitCode:product.unitCode??'PCS',
          ...(item.sellingUnitId?{
            sellingUnitId:id.parse(item.sellingUnitId),
            sellingUnitRevision:item.sellingUnitRevision
          }:{})};
      });
      const saved=await coordinator.createOffline(list);
      setRefreshRevision(current=>current+1);
      setMessage('Local cart saved: '+saved.operationId+
        ' — no invoice, payment, reservation or stock movement.');
    }catch(error){
      setMessage('Offline draft not saved: '+(error as Error).message);
    }finally{setBusy(false);}
  }
  return <section data-g15-enabled="explicit-opt-in" aria-label="Safe offline draft">
    <div className="g15-offline-actions">
      <button type="button" disabled={busy||blocked} onClick={()=>void saveOffline()}>
        {busy?'Saving…':'Save item-only offline draft (no sale)'}
      </button>
      <p>Only product IDs, quantities and selected unit references are stored locally.
        Customer, discounts, prices and payments must be re-entered and verified online.</p>
      {message&&<p role="status">{message}</p>}
    </div>
    <G15OfflineDraftPanel coordinator={coordinator} refreshRevision={refreshRevision} identity={identity}
      catalog={catalog} catalogStale={catalogStale} online={online} language="bn"/>
  </section>;
}
