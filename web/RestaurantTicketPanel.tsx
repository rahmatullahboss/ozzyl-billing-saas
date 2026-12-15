import React,{useCallback,useEffect,useRef,useState} from 'react';
import type {KitchenDispatch} from './kitchen-kot-canvas.js';
import {KitchenKotPrinter} from './KitchenKotPrinter.js';
import {RestaurantPreparedControls} from './RestaurantPreparedControls.js';
import {RestaurantRefundReadinessPanel} from './RestaurantRefundReadinessPanel.js';
import {baseUnitsToQuantity,UNIT_LABEL,type UnitCode} from '../shared/quantity-units.js';
import './restaurant-owner-settings.css';
import './restaurant-operations.css';

type Summary={kitchenAvailable?:boolean;recipeAvailable?:boolean;ticketsByStatus:{status:string;count:number}[];openTicketsByTable:{tableId:string;tableName:string;openTickets:number}[]};
type Ticket={id:string;ticketNo:number;status:string;tableId:string;version:number;note:string|null};
type TicketItem={id:string;productId?:string|null;nameSnapshot:string;qty:number;note:string|null;status:string};
type MenuProduct={id:string;name:string;unitPriceMinor:number;recipeMapped:boolean};
type MenuCatalog={menuProducts:MenuProduct[];hasMore:boolean};
type TicketDetails={ticket:Ticket&{tableName:string;floorName:string};items:TicketItem[]};
type Table={id:string;name:string;floorId:string;active:boolean};
type Floor={id:string;name:string;active:boolean};
export type RestaurantBillHandoff={kind:string;postingAllowed:boolean;linkAvailable?:boolean;kitchenAvailable?:boolean;canonicalCheckout:string;ticket:{id:string;ticketNo:number;status:string;version:number;tableName:string;floorName:string};cartLines:{productId:string|null;description:string;quantity:string;qty:number;note:string|null}[]};
type IngredientLocation={id:string;name:string;code:string;branchId:string};
type ReadinessRow={
 productId:string;name:string;unitCode:UnitCode;requiredBaseUnits:string;
 locationAvailableBaseUnits:string;locationSufficient:boolean;
 globalConservationVerified:boolean;valuationSourceVerified:boolean;
 projectedWacCostMinor:string|null;reasons:string[];
};
type LocationReadiness={
 ticketId:string;kotIngredientEvidenceSha256:string;recipeComplete:boolean;
 location:{id:string;name:string;code:string;saleable:boolean}|null;
 g16Mode:string;g16RuntimeEnabled:boolean;ingredients:ReadinessRow[];
 missingItems:Array<{ticketItemId:string;menuName:string;reason:string}>;
 blockers:string[];canPost:false;verifiedStockPosted:false;verifiedCogsPosted:false;
 costIsProjectionOnly:true;stockIsSnapshotOnly:true;locationReservationMade:false;
};
type Kot={kind:string;postingAllowed:boolean;ticket:{id:string;ticketNo:number;status:string;note:string|null;openedAt:string};table:{id:string;name:string;floorName:string};items:{id:string;name:string;qty:number;note:string|null;status:string}[]};
async function api<T>(url:string,init:RequestInit={}):Promise<T>{
 const r=await fetch(url,{...init,cache:'no-store',credentials:'same-origin',redirect:'error',
  headers:{Accept:'application/json','x-ozzyl-client':'1',...init.headers}});
 const body:unknown=await r.json().catch(()=>null);
 if(!r.ok)throw Error('RESTAURANT_HTTP_'+r.status);
 if(body===null)throw Error('RESTAURANT_RESPONSE_EMPTY');
 return body as T;
}
const json=(body:unknown):RequestInit=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const steps:{from:string;to:string;bn:string}[]=[
 {from:'OPEN',to:'SENT_TO_KITCHEN',bn:'রান্নাঘরের জন্য প্রস্তুত করুন (dispatch নয়)'},
 {from:'SENT_TO_KITCHEN',to:'READY',bn:'খাবার প্রস্তুত'},
 {from:'READY',to:'SERVED',bn:'খাবার পরিবেশন হয়েছে'},
 {from:'SERVED',to:'BILL_REQUESTED',bn:'বিলের অনুরোধ'}
];
export function RestaurantTicketPanel({shopId,owner=false,onPrepareBill}:{shopId:string;owner?:boolean;onPrepareBill?:(draft:RestaurantBillHandoff)=>void}){
 const base='/api/shops/'+encodeURIComponent(shopId)+'/restaurant';
 const [summary,setSummary]=useState<Summary|null>(null),[tickets,setTickets]=useState<Ticket[]>([]);
 const [floors,setFloors]=useState<Floor[]>([]),[tables,setTables]=useState<Table[]>([]);
 const [selected,setSelected]=useState(''),[tableId,setTableId]=useState('');
 const [itemName,setItemName]=useState(''),[itemQty,setItemQty]=useState('1');
 const [customItem,setCustomItem]=useState(false),[selectedMenuId,setSelectedMenuId]=useState('');
 const [menuSearch,setMenuSearch]=useState(''),[menuProducts,setMenuProducts]=useState<MenuProduct[]>([]);
 const [menuMore,setMenuMore]=useState(false),[menuReady,setMenuReady]=useState(false);
 const [menuBusy,setMenuBusy]=useState(false),[menuError,setMenuError]=useState('');
 const [details,setDetails]=useState<TicketDetails|null>(null),[handoff,setHandoff]=useState<RestaurantBillHandoff|null>(null),[kot,setKot]=useState<Kot|null>(null);
 const [msg,setMsg]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [kitchenQueue,setKitchenQueue]=useState<KitchenDispatch[]>([]),[kitchenPreview,setKitchenPreview]=useState<KitchenDispatch|null>(null);
 const [ingredientPreview,setIngredientPreview]=useState<{ticketId:string;missingMenuRecipes:string[];ingredients:Array<{productId:string;name:string;unitCode:UnitCode;requiredBaseUnits:string;availableBaseUnits:string;sufficient:boolean}>;advisoryOnly:boolean;stockPostingEnabled:boolean}|null>(null);
 const [costLocations,setCostLocations]=useState<IngredientLocation[]>([]);
 const [costLocationId,setCostLocationId]=useState('');
 const [costReadiness,setCostReadiness]=useState<LocationReadiness|null>(null);
 const [costVisible,setCostVisible]=useState(false);
 const pendingKitchen=useRef<{id:string;version:number;requestKey:string}|null>(null);
 const loadMenu=useCallback(async(term:string,signal?:AbortSignal)=>{
  const found=await api<MenuCatalog>(base+'/menu-catalog?limit=50&search='+encodeURIComponent(term.trim()),{signal});
  if(!Array.isArray(found.menuProducts)||typeof found.hasMore!=='boolean'||
     found.menuProducts.some(p=>typeof p.id!=='string'||typeof p.name!=='string'||
       typeof p.recipeMapped!=='boolean'||!Number.isSafeInteger(p.unitPriceMinor)||p.unitPriceMinor<1))
   throw Error('RESTAURANT_MENU_CATALOG_UNVERIFIED');
  if(signal?.aborted)return;
  setMenuProducts(found.menuProducts);setMenuMore(found.hasMore);setMenuReady(true);
  setSelectedMenuId(current=>found.menuProducts.some(x=>x.id===current)?current:'');
  setMenuError('');
 },[base]);
 useEffect(()=>{
  const controller=new AbortController();
  setMenuProducts([]);setSelectedMenuId('');setMenuReady(false);setMenuError('');
  void loadMenu('',controller.signal).catch(()=>{
   if(!controller.signal.aborted)setMenuError('Menu Catalog যাচাই হয়নি। আবার Search করুন।');
  });
  return()=>controller.abort();
 },[loadMenu]);
 const searchMenu=async()=>{
  if(menuBusy)return;
  setMenuBusy(true);setMenuError('');
  try{await loadMenu(menuSearch)}catch{setMenuError('Menu Catalog পাওয়া যায়নি। পুনরায় চেষ্টা করুন।')}
  finally{setMenuBusy(false)}
 };
 const load=useCallback(async(signal?:AbortSignal)=>{
  const [s,t,f]=await Promise.all([
   api<Summary>(base+'/summary',{signal}),
   api<{tickets:Ticket[]}>(base+'/tickets',{signal}),
   api<{floors:Floor[];tables:Table[]}>(base+'/floors',{signal})
  ]);
  if(signal?.aborted)return;
  if(!Array.isArray(t.tickets)||!Array.isArray(f.floors)||!Array.isArray(f.tables)||
   !Array.isArray(s.ticketsByStatus)||!Array.isArray(s.openTicketsByTable))throw Error('TICKET_INVALID_RESPONSE');
  if(s.kitchenAvailable){
    const queued=await api<{dispatches:KitchenDispatch[]}>(base+'/kitchen-queue',{signal});
    if(signal?.aborted)return;
    if(!Array.isArray(queued.dispatches))throw Error('INVALID_KITCHEN_QUEUE');
    setKitchenQueue(queued.dispatches);
   }else setKitchenQueue([]);
   setSummary(s);setTickets(t.tickets);
  const activeFloors=new Set(f.floors.filter(x=>x.active).map(x=>x.id));
  const available=f.tables.filter(x=>x.active&&activeFloors.has(x.floorId));
  setFloors(f.floors);setTables(available);
  setTableId(current=>available.some(x=>x.id===current)?current:available[0]?.id??'');
 },[base]);
 const openTicket=useCallback(async(id:string)=>{
  const [detail,h]=await Promise.all([
   api<TicketDetails>(base+'/tickets/'+encodeURIComponent(id)),
   api<RestaurantBillHandoff>(base+'/tickets/'+encodeURIComponent(id)+'/bill-handoff')
  ]);
  if(h.kind!=='RESTAURANT_BILL_HANDOFF_DRAFT'||h.postingAllowed!==false||!Array.isArray(h.cartLines)||
   detail.ticket.id!==id||h.ticket.id!==id||detail.ticket.version!==h.ticket.version)throw Error('UNSAFE_RESTAURANT_HANDOFF');
  setDetails(detail);setHandoff(h);setSelected(id);setKot(null);setIngredientPreview(null);
 },[base]);
 useEffect(()=>{
  const ctrl=new AbortController();setLoading(true);setTickets([]);setSelected('');setDetails(null);setKot(null);setKitchenPreview(null);setKitchenQueue([]);setIngredientPreview(null);setCostLocations([]);setCostLocationId('');setCostReadiness(null);setCostVisible(false);setHandoff(null);setErr('');setMsg('');
  void load(ctrl.signal).catch(()=>{if(!ctrl.signal.aborted)setErr('টিকিট/টেবিলের তথ্য লোড করা যায়নি।')})
   .finally(()=>{if(!ctrl.signal.aborted)setLoading(false)});
  return()=>ctrl.abort();
 },[load]);
 async function perform(run:()=>Promise<void>,message:string){
  if(busy)return;
  setBusy(true);setErr('');setMsg('');
  try{await run();setMsg(message)}
  catch{setErr('অপারেশন নিশ্চিত হয়নি। Refresh করে বর্তমান অবস্থা যাচাই করুন।')}
  finally{setBusy(false)}
 }
 const choose=async(id:string)=>perform(async()=>{setKitchenPreview(null);await openTicket(id)},'টিকিটের বিস্তারিত লোড হয়েছে।');
 const create=()=>perform(async()=>{
  if(!tables.some(x=>x.id===tableId))throw Error('INVALID_TABLE');
  const result=await api<Ticket>(base+'/tickets',json({tableId}));
  if(!result.id)throw Error('TICKET_CREATE_UNCONFIRMED');
  await load();await openTicket(result.id);
 },'নতুন Restaurant টিকিট তৈরি হয়েছে (কোনো বিল বা স্টক পোস্ট হয়নি)।');
 const selectedMenu=menuProducts.find(p=>p.id===selectedMenuId);
 const canAddItem=Boolean(selected)&&Number.isInteger(Number(itemQty))&&
  Number(itemQty)>=1&&Number(itemQty)<=100000&&
  (customItem?Boolean(itemName.trim()):
   Boolean(menuReady&&selectedMenu&&(!summary?.recipeAvailable||selectedMenu.recipeMapped)));
 const add=()=>perform(async()=>{
  const qty=Number(itemQty);
  if(!canAddItem)throw Error('RESTAURANT_MENU_PRODUCT_LINK_REQUIRED');
  const product=customItem?null:selectedMenu;
  const name=customItem?itemName.trim():product!.name;
  const payload={productId:product?.id??null,nameSnapshot:name,qty};
  const result=await api<{id:string;productId:string|null;nameSnapshot:string;qty:number}>(
   base+'/tickets/'+encodeURIComponent(selected)+'/items',json(payload));
  if(!result.id||result.productId!==(product?.id??null)||
     result.nameSnapshot!==name||result.qty!==qty)
   throw Error('RESTAURANT_MENU_LINK_RECEIPT_UNVERIFIED');
  setItemName('');setItemQty('1');setSelectedMenuId('');
  await openTicket(selected);await load();
 },'টিকিটে '+(customItem?'Custom item':'Catalog-linked Menu item')+
   ' যোগ হয়েছে; Bill, Payment ও Stock অপরিবর্তিত।');
 const next=steps.find(s=>s.from===details?.ticket.status);
 const advance=()=>perform(async()=>{
  if(!details||!next)throw Error('TICKET_NOT_READY');
  if(next.to==='SENT_TO_KITCHEN'&&summary?.kitchenAvailable){
    const id=details.ticket.id,version=details.ticket.version;
    const prior=pendingKitchen.current;
    const key=prior?.id===id&&prior.version===version?prior.requestKey:crypto.randomUUID();
    pendingKitchen.current={id,version,requestKey:key};
    const published=await api<KitchenDispatch>(base+'/tickets/'+encodeURIComponent(id)+'/kitchen-dispatch',
      json({expectedVersion:version,requestKey:key}));
    if(published.snapshot.kind!=='RESTAURANT_KOT_QUEUED'||published.ticketId!==id||
       published.ticketVersion!==version||published.snapshot.items.length===0)
      throw Error('INVALID_KITCHEN_PUBLISH_ACK');
    pendingKitchen.current=null;setKot(null);setKitchenPreview(published);setCostVisible(false);setCostReadiness(null);
   }else await api(base+'/tickets/'+encodeURIComponent(details.ticket.id)+'/status',json({status:next.to}));
  await load();await openTicket(details.ticket.id);
 },next?.to==='SENT_TO_KITCHEN'&&summary?.kitchenAvailable
    ?'Kitchen Queue-তে KOT সংরক্ষিত। প্রিন্টারের কাগজ যাচাই করুন; কোনো Bill/Stock পোস্ট হয়নি।'
    :'টিকিটের ধাপ পরিবর্তন হয়েছে (কোনো Bill/Stock পোস্ট হয়নি)।');
 const voidItem=(id:string)=>perform(async()=>{
  if(!selected)throw Error('TICKET_NOT_SELECTED');
  await api(base+'/tickets/'+encodeURIComponent(selected)+'/items/'+encodeURIComponent(id)+'/void',json({}));
  await openTicket(selected);await load();
 },'আইটেম বাতিল হয়েছে। বিল/স্টক অপরিবর্তিত।');
 const loadKot=()=>perform(async()=>{
  if(!selected)throw Error('NO_TICKET');
  const r=await api<Kot>(base+'/tickets/'+encodeURIComponent(selected)+'/kot');
  if(r.kind!=='RESTAURANT_KOT_DRAFT'||r.postingAllowed!==false)throw Error('UNSAFE_KOT');
  setKitchenPreview(null);setKot(r);
 },'KOT Preview লোড হয়েছে; রান্নাঘরে স্বয়ংক্রিয়ভাবে পাঠানো হয়নি।');
 const copy=()=>perform(async()=>{
  if(!handoff||handoff.postingAllowed)throw Error('INVALID_HANDOFF');
  await navigator.clipboard.writeText(JSON.stringify({ticket:handoff.ticket,cartLines:handoff.cartLines,postingAllowed:false},null,2));
 },'Draft handoff কপি হয়েছে। মূল্য নির্ধারণ ও বিক্রির জন্য Canonical Billing আলাদাভাবে ব্যবহার করুন।');
 const previewIngredients=()=>perform(async()=>{
   if(!selected)throw Error('TICKET_NOT_SELECTED');
   const quote=await api<NonNullable<typeof ingredientPreview>>(
     base+'/tickets/'+encodeURIComponent(selected)+'/ingredient-preview');
   if(!quote.advisoryOnly||quote.stockPostingEnabled!==false||quote.ticketId!==selected||
      !Array.isArray(quote.ingredients)||!Array.isArray(quote.missingMenuRecipes))
     throw Error('INVALID_INGREDIENT_PREVIEW');
   setIngredientPreview(quote);
  },'Ingredient Stock Preview দেখানো হয়েছে; কোনো Stock কমেনি।');
  function formatRecipeBase(value:string,unit:UnitCode):string{
   const n=Number(value);
   return Number.isSafeInteger(n)&&n>=0?baseUnitsToQuantity(n,unit)+' '+UNIT_LABEL[unit]:value+' (base)';
  }
  const openCostReadiness=()=>perform(async()=>{
   if(!owner||!kitchenPreview?.snapshot.ingredientEvidence)throw Error('KOT_RECIPE_NOT_AVAILABLE');
   const r=await api<{locations:IngredientLocation[]}>(
     base+'/ingredient-locations');
   if(!Array.isArray(r.locations))throw Error('INVALID_LOCATION_LIST');
   setCostLocations(r.locations);
   setCostLocationId(current=>r.locations.some(x=>x.id===current)?current:r.locations[0]?.id??'');
   setCostReadiness(null);
   setCostVisible(true);
  },'Location-wise ingredient readiness খুলেছে (কোনো Stock/COGS পরিবর্তন হয়নি)।');
  const reviewCostReadiness=()=>perform(async()=>{
   if(!owner||!kitchenPreview||!costLocationId)throw Error('INGREDIENT_SOURCE_REQUIRED');
   const result=await api<LocationReadiness>(base+'/tickets/'+encodeURIComponent(kitchenPreview.ticketId)
      +'/ingredient-readiness?sourceLocationId='+encodeURIComponent(costLocationId));
   if(result.ticketId!==kitchenPreview.ticketId||
      result.kotIngredientEvidenceSha256!==kitchenPreview.snapshot.ingredientEvidence?.sha256||
      result.canPost!==false||result.verifiedStockPosted!==false||result.verifiedCogsPosted!==false||
      !Array.isArray(result.ingredients)||!Array.isArray(result.blockers))
     throw Error('INVALID_COST_READINESS_PROOF');
   setCostReadiness(result);
  },'Source Location-এর ingredient ও cost readiness যাচাই হয়েছে; কোনো posting হয়নি।');
  const tableTitle=(id:string)=>{const t=tables.find(x=>x.id===id),f=floors.find(x=>x.id===t?.floorId);return t?(f?.name??'')+' · '+t.name:'অজানা টেবিল'};
 const ticketClosed=details&&(['BILLED','VOIDED','CANCELLED'].includes(details.ticket.status)||
    (summary?.kitchenAvailable&&details.ticket.status!=='OPEN'));
 return <section className="panel restaurant-tickets-panel" aria-label="Restaurant Tickets Read Model">
  <div className="account-settings-section-head"><div>
   <h2>Restaurant Tickets / KOT</h2>
   <p>টেবিল থেকে টিকিট ও রান্নাঘরের প্রিন্টযোগ্য খসড়া। <strong>এখানে বিল/পেমেন্ট/স্টক পোস্ট হয় না।</strong></p>
  </div><button type="button" className="btn-secondary" disabled={busy||loading} onClick={()=>void perform(load,'বর্তমান টিকিট ও টেবিল আপডেট হয়েছে।')}>Refresh</button></div>
  {loading&&<p role="status">টিকিট লোড হচ্ছে…</p>}
  {err&&<p role="alert" className="error-text">{err}</p>}
  {msg&&<p role="status">{msg}</p>}
  {summary&&<div className="restaurant-ticket-stats">
   {summary.ticketsByStatus.map(x=><span key={x.status}>{x.status}: <strong>{x.count}</strong></span>)}
   {!summary.ticketsByStatus.length&&<span>এখনো কোনো টিকিট নেই।</span>}
  </div>}
  <div className="restaurant-ticket-create">
   <label>টেবিল নির্বাচন<select value={tableId} onChange={e=>setTableId(e.target.value)}>
    <option value="">টেবিল নির্বাচন করুন</option>
    {tables.map(t=><option key={t.id} value={t.id}>{tableTitle(t.id)} ({summary?.openTicketsByTable.find(x=>x.tableId===t.id)?.openTickets??0} open)</option>)}
   </select></label>
   <button type="button" disabled={busy||!tableId} onClick={create}>নতুন টিকিট</button>
  </div>
  {!loading&&!tables.length&&<p role="status">সক্রিয় টেবিল নেই। মালিককে আগে ফ্লোর ও টেবিল তৈরি করতে হবে।</p>}
  <div className="restaurant-ticket-list" role="group" aria-label="Restaurant tickets">
   {tickets.map(t=><button key={t.id} type="button" disabled={busy} aria-pressed={selected===t.id}
    onClick={()=>void choose(t.id)}>#{t.ticketNo} · {tableTitle(t.tableId)} · {t.status}</button>)}
  </div>
  {details&&<div className="restaurant-ticket-detail">
   <h3>টিকিট #{details.ticket.ticketNo} · {details.ticket.tableName} · {details.ticket.status}</h3>
   <div className="restaurant-ticket-items">
    {details.items.map(item=><div key={item.id} className={item.status==='VOIDED'?'voided':''}>
     <span>{item.nameSnapshot} × {item.qty} <small>{item.note??''} · {item.status} · {item.productId?'Catalog-linked':'Custom/unlinked'}</small></span>
     {!ticketClosed&&item.status!=='VOIDED'&&<button type="button" className="btn-secondary" disabled={busy}
      onClick={()=>void voidItem(item.id)}>আইটেম বাদ দিন</button>}
    </div>)}
    {!details.items.length&&<p>আইটেম এখনো যোগ হয়নি।</p>}
   </div>
   {owner&&details.ticket.status==='BILLED'&&
    <RestaurantRefundReadinessPanel key={details.ticket.id}
     shopId={shopId} ticketId={details.ticket.id}/>}
   {!ticketClosed&&<div className="restaurant-ticket-create">
    <div role="group" aria-label="Catalog food menu">
     <label>মেনু খুঁজুন<input aria-label="মেনু খুঁজুন" maxLength={100}
      value={menuSearch} disabled={busy||menuBusy}
      onChange={e=>setMenuSearch(e.target.value)} placeholder="খাবার / SKU"/></label>
     <button type="button" className="btn-secondary" disabled={busy||menuBusy}
      onClick={()=>void searchMenu()}>Menu Search</button>
     {menuError&&<p role="alert">{menuError}</p>}
     {!menuReady&&!menuError&&<p role="status">Catalog Menu লোড হচ্ছে…</p>}
     {menuMore&&<p role="note">আরও Menu আছে; নাম দিয়ে Search করুন।</p>}
     <label>Catalog Menu Product
      <select aria-label="Catalog Menu Product" disabled={busy||customItem||!menuReady}
       value={selectedMenuId} onChange={e=>setSelectedMenuId(e.target.value)}>
       <option value="">মেনু নির্বাচন করুন</option>
       {menuProducts.map(p=><option key={p.id} value={p.id}
        disabled={summary?.recipeAvailable&&!p.recipeMapped}>
        {p.name} · ৳{(p.unitPriceMinor/100).toFixed(2)} {p.recipeMapped?'· Recipe linked':'· Recipe mapping নেই'}
       </option>)}
      </select>
     </label>
     {selectedMenu&&<p role="status">{selectedMenu.recipeMapped
      ?'Catalog ID এবং published Recipe যুক্ত থাকবে; KOT/Cost Source মূল Product অনুযায়ী যাচাই হবে।'
      :'এই Menu-র published Recipe নেই। আগে Recipe → Ingredient Mapping করুন।'}</p>}
     {!menuProducts.length&&menuReady&&<p role="status">
      এই অনুসন্ধানে Menu Product নেই। Catalog-এ non-stock-tracked খাবার তৈরি ও Recipe publish করুন।
     </p>}
     <label><input type="checkbox" aria-label="Custom unlinked item"
      checked={customItem} disabled={busy}
      onChange={e=>setCustomItem(e.target.checked)}/>
      Custom / unlinked item (ম্যানুয়াল মূল্য, Recipe ও Stock link নেই)
     </label>
     {customItem&&<p role="note">Custom item দিয়ে Prepared Ingredient Posting করা যাবে না; Recipe-linked Menu বেছে নিতে হবে।</p>}
    </div>
    {customItem&&<label>খাবারের নাম<input maxLength={160} value={itemName}
      onChange={e=>setItemName(e.target.value)} placeholder="Custom item name"/></label>}
    <label>পরিমাণ<input type="number" min={1} max={100000} value={itemQty}
     onChange={e=>setItemQty(e.target.value)}/></label>
    <button type="button" disabled={busy||!canAddItem} onClick={add}>আইটেম যোগ করুন</button>
   </div>}
   <div className="restaurant-ticket-actions">
    {next&&!['BILLED','CANCELLED'].includes(details.ticket.status)&&<button type="button" disabled={busy} onClick={advance}>
      {next.to==='SENT_TO_KITCHEN'&&summary?.kitchenAvailable?'রান্নাঘরের Queue-তে পাঠান':next.bn}</button>}
    {(!summary?.kitchenAvailable||details.ticket.status==='OPEN')&&<button type="button" className="btn-secondary" disabled={busy} onClick={()=>void loadKot()}>KOT Preview</button>}
    {summary?.recipeAvailable&&!['BILLED','VOIDED','CANCELLED'].includes(details.ticket.status)&&<button type="button" className="btn-secondary" disabled={busy} onClick={()=>void previewIngredients()}>Ingredient Stock Preview</button>}
     {handoff&&<button type="button" className="btn-secondary" disabled={busy} onClick={()=>void copy()}>Bill Draft কপি</button>}
    {handoff?.linkAvailable&&handoff.ticket.status==='BILL_REQUESTED'&&onPrepareBill&&
      <button type="button" disabled={busy||handoff.cartLines.length===0||handoff.cartLines.length>50}
       onClick={()=>onPrepareBill(handoff)}>Canonical Bill-এ পাঠান (মূল্য যাচাই)</button>}
   </div>
   {ingredientPreview&&<section className="restaurant-ingredient-preview" aria-label="Restaurant Ingredient Stock Preview">
     <h4>Ingredient Stock — সম্ভাব্য ব্যবহার</h4>
     <p>শুধু হিসাব। Location/Batch, Cooking Waste, Cost ও Actual Stock posting এখনো যাচাই হয়নি। কোনো stock কমানো হয়নি।</p>
     {ingredientPreview.missingMenuRecipes.length>0&&<p role="alert">Recipe নেই: {ingredientPreview.missingMenuRecipes.join(', ')}</p>}
     <table><thead><tr><th>উপকরণ</th><th>লাগবে</th><th>সম্ভাব্য Available</th><th>অবস্থা</th></tr></thead>
      <tbody>{ingredientPreview.ingredients.map(x=><tr key={x.productId}>
       <td>{x.name}</td><td>{formatRecipeBase(x.requiredBaseUnits,x.unitCode)}</td>
       <td>{formatRecipeBase(x.availableBaseUnits,x.unitCode)}</td>
       <td>{x.sufficient?'সম্ভাব্য পর্যাপ্ত':'ঘাটতি / অপরীক্ষিত'}</td>
      </tr>)}</tbody></table>
    </section>}
    {handoff&&<div className="restaurant-ticket-handoff">
    <strong>Bill Draft — {handoff.cartLines.length} লাইন</strong>
    <p>এটি শুধুই handoff। পণ্যের দাম, কর, স্টক ও গ্রাহকের তথ্য Canonical Billing-এ যাচাই না করে বিক্রি নয়।</p>
    <ul>{handoff.cartLines.map((x,i)=><li key={i}>{x.description} × {x.qty}{x.productId?' (Catalog ID linked)':' (Unlinked item)'}</li>)}</ul>
   </div>}
  </div>}
  {summary?.kitchenAvailable&&<section className="restaurant-kitchen-queue" aria-label="Restaurant Kitchen Queue">
    <h3>Kitchen Queue · {kitchenQueue.length}টি KOT</h3>
    <p>Queue record সংরক্ষিত হয়েছে; বাস্তব প্রিন্টার বা রান্নাঘরে কাগজ পৌঁছানোর স্বয়ংক্রিয় নিশ্চয়তা নয়।</p>
    <div className="restaurant-ticket-list">
     {kitchenQueue.map(k=><button type="button" key={k.id} disabled={busy}
       aria-pressed={kitchenPreview?.id===k.id} onClick={()=>{setKot(null);setKitchenPreview(k);setCostVisible(false);setCostReadiness(null)}}>
       KOT #{k.snapshot.ticket.no} · {k.snapshot.table.name} · {k.ticketStatus??'SENT'}
      </button>)}
    </div>
    {!kitchenQueue.length&&<p>এখনো কোনো Kitchen KOT Queue হয়নি।</p>}
   </section>}
   {kitchenPreview&&<section className="restaurant-kot-wrap" aria-label="Persisted kitchen order ticket">
    <div className="restaurant-ticket-actions">
     <button type="button" className="btn-secondary" disabled={busy} onClick={()=>window.print()}>
       Saved KOT প্রিন্ট / PDF
     </button>
     <span>SHA256: {kitchenPreview.snapshotSha256.slice(0,12)}…</span>
    </div>
    <article className="restaurant-kot-print" aria-label="Persisted kitchen KOT print">
     <h2>KITCHEN ORDER TICKET — QUEUED</h2>
     <p>Not a sale / print acknowledgment</p>
     <strong>KOT #{kitchenPreview.snapshot.ticket.no}</strong>
     <p>{kitchenPreview.snapshot.table.floor} / {kitchenPreview.snapshot.table.name}</p>
     <p>{new Date(kitchenPreview.queuedAt).toLocaleString('en-BD',{timeZone:'Asia/Dhaka'})}</p>
     {kitchenPreview.snapshot.ticket.note&&<p>Ticket note: {kitchenPreview.snapshot.ticket.note}</p>}
     <table><thead><tr><th>Item</th><th>Qty</th><th>Note</th></tr></thead><tbody>
      {kitchenPreview.snapshot.items.map(item=><tr key={item.id}>
       <td>{item.name}</td><td>{item.quantity}</td><td>{item.note??'—'}</td>
      </tr>)}
     </tbody></table>
     <p>Physical print must be checked. No payment/recipe stock posted.</p>
    </article>
    {kitchenPreview.snapshot.ingredientEvidence&&
     <section className="restaurant-kot-ingredient-evidence" aria-label="Saved KOT Ingredient Evidence">
      <h4>Kitchen Recipe Evidence · {kitchenPreview.snapshot.ingredientEvidence.plan.complete?'Recipe mapped':'অসম্পূর্ণ Recipe'}</h4>
      <p>Queue পাঠানোর সময়কার Recipe Version ও প্রয়োজনীয় ingredient সংরক্ষিত। এটি Stock Deduction, Cost Posting বা প্রকৃত রান্নার প্রমাণ নয়।</p>
      <p>Evidence: {kitchenPreview.snapshot.ingredientEvidence.sha256.slice(0,16)}…</p>
      {kitchenPreview.snapshot.ingredientEvidence.plan.recipes.map(r=><p key={r.ticketItemId}>
       {r.menuName} × {r.portions} — Recipe v{r.recipeVersion}
      </p>)}
      {kitchenPreview.snapshot.ingredientEvidence.plan.missingItems.length>0&&<div role="alert">
       Recipe নেই/অপরীক্ষিত: {kitchenPreview.snapshot.ingredientEvidence.plan.missingItems
         .map(x=>x.menuName+' ('+x.reason+')').join(', ')}
      </div>}
      <table><thead><tr><th>Ingredient</th><th>অনুমিত চাহিদা</th></tr></thead>
       <tbody>{kitchenPreview.snapshot.ingredientEvidence.plan.ingredientTotals.map(x=><tr key={x.productId}>
        <td>{x.ingredientName}</td>
        <td>{formatRecipeBase(x.requiredBaseUnits,x.unitCode)}</td>
       </tr>)}</tbody></table>
      <p>Stock/COGS: Not posted · Location: Not verified</p>
     </section>}
    {owner&&kitchenPreview.snapshot.ingredientEvidence&&
      <section className="restaurant-readiness" aria-label="Ingredient Location and Cost Readiness">
       <h4>Location / Cost Readiness — Owner</h4>
       <p>Saved KOT থেকে দোকানের কোন Location-এ উপকরণ ও খরচের উৎস যাচাইযোগ্য তা দেখা যাবে। এটি বিক্রি, reservation বা cost posting নয়।</p>
       <div className="restaurant-ticket-actions">
        <button type="button" className="btn-secondary" disabled={busy} onClick={()=>void openCostReadiness()}>
         Source Location দেখুন
        </button>
       </div>
       {costVisible&&<>
        <label>Stock Source Location
         <select aria-label="Ingredient source location" value={costLocationId} disabled={busy}
           onChange={e=>{setCostLocationId(e.target.value);setCostReadiness(null)}}>
          <option value="">Location নির্বাচন করুন</option>
          {costLocations.map(x=><option key={x.id} value={x.id}>{x.name} · {x.code}</option>)}
         </select>
        </label>
        {!costLocations.length&&<p role="status">কোনো সক্রিয় G16 SALEABLE Location নেই।</p>}
        <button type="button" disabled={busy||!costLocationId} onClick={()=>void reviewCostReadiness()}>
         Source & Cost Preview
        </button>
       </>}
       {costReadiness&&<div className="restaurant-readiness-results" role="region" aria-label="Ingredient Cost Readiness Result">
        <strong>Posting: BLOCKED · Preview only</strong>
        <p>Location: {costReadiness.location?.name??'Unknown'} · G16: {costReadiness.g16Mode}</p>
        <p>Blockers: {costReadiness.blockers.join(', ')}</p>
        <table><thead><tr><th>Ingredient</th><th>Needed</th><th>Available here</th><th>Cost projection</th><th>Evidence</th></tr></thead>
         <tbody>{costReadiness.ingredients.map(x=><tr key={x.productId}>
          <td>{x.name}</td><td>{formatRecipeBase(x.requiredBaseUnits,x.unitCode)}</td>
          <td>{formatRecipeBase(x.locationAvailableBaseUnits,x.unitCode)}</td>
          <td>{x.projectedWacCostMinor===null?'Unverified':x.projectedWacCostMinor+' minor units (estimate)'}</td>
          <td>{x.reasons.length?x.reasons.join(', '):'No stock/cost discrepancy found'}</td>
         </tr>)}</tbody>
        </table>
        <p>এই হিসাব read-only snapshot; Stock/COGS/GL posting হলে Owner-এর আলাদা authorization ও original source যাচাই করতে হবে।</p>
       </div>}
       {costVisible&&Boolean(costLocationId)&&
        <RestaurantPreparedControls key={kitchenPreview.id+'-'+costLocationId}
         shopId={shopId} dispatch={kitchenPreview} sourceLocationId={costLocationId}
         onUpdated={()=>{setMsg('Prepared Stock / Food Waste receipt সংরক্ষিত। তালিকা Refresh হচ্ছে।');
           setKitchenPreview(null);setCostReadiness(null);setCostVisible(false);
           void load().catch(()=>setErr('বর্তমান Ticket পুনরায় লোড করুন।'))}}/>}
      </section>}
     <KitchenKotPrinter key={kitchenPreview.id} dispatch={kitchenPreview}/>
   </section>}
   {kot&&<div className="restaurant-kot-wrap">
   <button type="button" className="btn-secondary" disabled={busy} onClick={()=>window.print()}>KOT খসড়া প্রিন্ট</button>
   <article className="restaurant-kot-print" aria-label="Restaurant KOT print preview">
    <h2>KITCHEN ORDER TICKET — DRAFT</h2>
    <p>Not a sale or authorized kitchen dispatch</p>
    <strong>Ticket #{kot.ticket.ticketNo}</strong>
    <p>{kot.table.floorName} / {kot.table.name}</p>
    <p>{new Date(kot.ticket.openedAt).toLocaleString('en-BD')}</p>
    <table><thead><tr><th>Item</th><th>Qty</th><th>Note</th></tr></thead><tbody>
     {kot.items.filter(x=>x.status!=='VOIDED').map(x=><tr key={x.id}><td>{x.name}</td><td>{x.qty}</td><td>{x.note??'—'}</td></tr>)}
    </tbody></table>
    <p>Kitchen dispatch / Payment / Stock: NOT POSTED</p>
   </article>
  </div>}
 </section>;
}
