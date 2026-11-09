import React,{useEffect,useRef,useState} from 'react';
import {Plus,RefreshCw,PackageCheck,Truck,Save,CheckCircle2,XCircle} from 'lucide-react';
import {formatBDT,takaToMinor} from '../../src/money.js';
import {convertPurchasePack} from '../../shared/purchase-pack-conversion.js';
import {UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';
import './supplier-purchases.css';

type Supplier={id:string;name:string;phone:string|null;contact:string|null;address:string|null;active:boolean};
type Product={id:string;name:string;sku:string;trackStock:boolean;active:boolean;unitCode?:UnitCode};
type PurchaseLine={productId:string;packageLabel:string;packQuantity:string;contentQuantity:string;unitCostText:string};
type PurchaseDraft={supplierId:string;reference:string|null;note:string|null;
  lines:Array<Omit<PurchaseLine,'unitCostText'>&{unitCostMinor:number}>};
type Order={
  id:string;supplierId:string;supplierName:string;status:'DRAFT'|'ORDERED'|'PART_RECEIVED'|'RECEIVED'|'CANCELLED';
  reference:string|null;totalMinor:string;createdAt:string
};
type OrderDetails=Order&{note:string|null;lines:Array<{
  lineNo:number;productName:string;saleUnitCode:UnitCode;packageLabel:string;packQuantity:string;
  baseUnitsPerPack:string;orderedBaseUnits:string;lineTotalMinor:string
}>};
const emptyLine=():PurchaseLine=>({productId:'',packageLabel:'কার্টন',packQuantity:'1',
  contentQuantity:'12',unitCostText:''});
async function request<T>(path:string,method='GET',payload?:unknown,key?:string):Promise<T>{
  const result=await fetch('/api'+path,{method,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
  },...(payload===undefined?{}:{body:JSON.stringify(payload)})});
  const data=await result.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!result.ok)throw Object.assign(new Error(data.message||'অনুরোধ সম্পন্ন হয়নি'),{status:result.status});
  return data as T;
}
function amount(value:string){
  const n=Number(value);
  return Number.isSafeInteger(n)?formatBDT(n):'পরিমাণ বেশি';
}
function PurchaseLineEditor({line,update,remove,products}:{line:PurchaseLine;update:(l:PurchaseLine)=>void;
  remove:()=>void;products:Product[]}){
  const product=products.find(p=>p.id===line.productId);
  let preview='';
  try{
    if(product){
      const r=convertPurchasePack({unitCode:product.unitCode??'PCS',
        contentQuantity:line.contentQuantity,packQuantity:line.packQuantity});
      preview=r.receivedSaleUnitQuantity+' '+UNIT_LABEL[product.unitCode??'PCS'];
    }
  }catch{preview='পরিমাণ যাচাই করুন';}
  return <div className="purchase-line">
    <label>স্টক-ট্র্যাককৃত পণ্য
      <select aria-label="ক্রয়ের পণ্য" required value={line.productId} onChange={e=>update({...line,productId:e.target.value})}>
        <option value="">পণ্য নির্বাচন</option>
        {products.filter(p=>p.active&&p.trackStock).map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku||'SKU নেই'} · {UNIT_LABEL[p.unitCode??'PCS']}</option>)}
      </select>
    </label>
    <label>প্যাকেটের নাম<input aria-label="প্যাকেটের নাম" required maxLength={80}
      value={line.packageLabel} onChange={e=>update({...line,packageLabel:e.target.value})}/></label>
    <label>প্যাকেট/কার্টন সংখ্যা<input aria-label="প্যাকেট সংখ্যা" type="number" min=".001" step=".001" required
      value={line.packQuantity} onChange={e=>update({...line,packQuantity:e.target.value})}/></label>
    <label>প্রতি প্যাকেটে বিক্রয়-একক ({UNIT_LABEL[product?.unitCode??'PCS']})
      <input aria-label="প্যাকেটের ভেতর পরিমাণ" type="number" min=".001" step=".001" required
        value={line.contentQuantity} onChange={e=>update({...line,contentQuantity:e.target.value})}/>
    </label>
    <label>প্রতি প্যাকেট ক্রয়মূল্য (৳)<input aria-label="প্রতি প্যাকেট ক্রয়মূল্য" type="number" min="0" step=".01" required
      inputMode="decimal" value={line.unitCostText} onChange={e=>update({...line,unitCostText:e.target.value})}/></label>
    <div className="purchase-line-bottom"><small>{preview?'ক্রয়ের মোট পরিমাণ: '+preview:'পণ্য নির্বাচন করুন'}</small>
      <button type="button" className="secondary" onClick={remove}>লাইন বাদ</button></div>
  </div>;
}
export default function SupplierPurchases({shopId,active}:{shopId:string;active:boolean}){
  const base='/shops/'+shopId;
  const [tab,setTab]=useState<'suppliers'|'purchases'>('purchases');
  const [suppliers,setSuppliers]=useState<Supplier[]>([]),[orders,setOrders]=useState<Order[]>([]);
  const [products,setProducts]=useState<Product[]>([]);
  const [supplierName,setSupplierName]=useState(''),[supplierPhone,setSupplierPhone]=useState('');
  const [search,setSearch]=useState('');
  const [supplierId,setSupplierId]=useState(''),[reference,setReference]=useState('');
  const [lines,setLines]=useState<PurchaseLine[]>([emptyLine()]);
  const [details,setDetails]=useState<OrderDetails|null>(null);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const retry=useRef<{key:string;body:PurchaseDraft}|null>(null);
  async function reload(){
    setLoading(true);
    try{
      const [s,p]=await Promise.all([
        request<{suppliers:Supplier[]}>(base+'/suppliers?includeInactive=true'),
        request<{orders:Order[]}>(base+'/purchases?limit=100')
      ]);
      setSuppliers(s.suppliers);setOrders(p.orders);
      setSupplierId(current=>current||s.suppliers.find(x=>x.active)?.id||'');
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{setSuppliers([]);setOrders([]);setDetails(null);void reload();},[shopId]);
  useEffect(()=>{
    let cancelled=false;
    const timer=setTimeout(()=>{
      void request<{products:Product[]}>(base+'/products?status=active&limit=100&search='+encodeURIComponent(search))
        .then(r=>{if(!cancelled)setProducts(r.products.filter(x=>x.active&&x.trackStock));})
        .catch(e=>{if(!cancelled)setError((e as Error).message);});
    },search?250:0);
    return()=>{cancelled=true;clearTimeout(timer);};
  },[shopId,search]);
  async function run(action:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{await action();}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const editingLocked=busy||!active||retry.current!==null;
  async function saveSupplier(event:React.FormEvent){
    event.preventDefault();
    await run(async()=>{
      await request(base+'/suppliers','POST',{name:supplierName.trim(),phone:supplierPhone.trim()||null,contact:null,address:null});
      setSupplierName('');setSupplierPhone('');setNotice('Supplier সংরক্ষিত হয়েছে।');
      await reload();
    });
  }
  async function changeSupplier(s:Supplier){
    await run(async()=>{
      await request(base+'/suppliers/'+s.id,'PATCH',{active:!s.active});
      await reload();setNotice('Supplier অবস্থা বদলেছে।');
    });
  }
  async function makeDraft(event:React.FormEvent){
    event.preventDefault();
    await run(async()=>{
      let pending=retry.current;
      if(!pending){
        if(!supplierId)throw Error('Supplier নির্বাচন করুন');
        if(lines.some(l=>!l.productId))throw Error('সব লাইনে পণ্য নির্বাচন করুন');
        pending={key:crypto.randomUUID(),body:{supplierId,reference:reference.trim()||null,note:null,
          lines:lines.map(({unitCostText,...x})=>({...x,unitCostMinor:takaToMinor(unitCostText)}))}};
        retry.current=pending;
      }
      try{
        const result=await request<{orderId:string;status:string}>(base+'/purchases','POST',pending.body,pending.key);
        retry.current=null;setReference('');setLines([emptyLine()]);setDetails(null);
        setNotice('ক্রয়ের ড্রাফট সেভ হয়েছে। স্টক বা Supplier Payable এখনো বাড়েনি।');
        await reload();
        await openOrder(result.orderId);
      }catch(e){
        const status=(e as {status?:number}).status;
        if(status&&status>=400&&status<500&&status!==408&&status!==429)retry.current=null;
        throw e;
      }
    });
  }
  async function openOrder(id:string){
    const result=await request<{order:OrderDetails}>(base+'/purchases/'+id);
    setDetails(result.order);
  }
  async function stateChange(id:string,action:'confirm'|'cancel'){
    await run(async()=>{
      await request(base+'/purchases/'+id+'/'+action,'POST',{});
      await reload();await openOrder(id);
      setNotice(action==='confirm'?'Purchase Order নিশ্চিত হয়েছে। এটি এখনো মাল গ্রহণ বা স্টক বৃদ্ধি নয়।':'Purchase Draft বাতিল হয়েছে।');
    });
  }
  return <section className="supplier-purchases">
    <div className="heading">
      <div><div className="eyebrow">PROCUREMENT · OWNER ONLY</div><h1>Supplier ও Purchase</h1>
        <p>সরবরাহকারী ও ক্রয় ড্রাফট। মাল গ্রহণ, স্টক বৃদ্ধি ও Supplier Payable এখনো চালু নয়।</p></div>
      <button type="button" className="secondary" disabled={loading||busy} onClick={()=>void reload()}><RefreshCw size={16}/>রিফ্রেশ</button>
    </div>
    <nav className="purchase-tabs" aria-label="Supplier ও Purchase ট্যাব">
      <button type="button" aria-current={tab==='purchases'?'page':undefined} onClick={()=>setTab('purchases')}><PackageCheck size={18}/>ক্রয়ের ড্রাফট</button>
      <button type="button" aria-current={tab==='suppliers'?'page':undefined} onClick={()=>setTab('suppliers')}><Truck size={18}/>Supplier</button>
    </nav>
    {!active&&<p role="alert" className="alert error">সাবস্ক্রিপশন নিষ্ক্রিয়। বর্তমানে শুধু পূর্বের তথ্য দেখা যাবে।</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success"><CheckCircle2 size={16}/>{notice}</p>}
    {tab==='suppliers'&&<div className="purchase-columns">
      <form className="panel purchase-form" onSubmit={e=>void saveSupplier(e)}>
        <h2>নতুন Supplier</h2>
        <label>নাম<input aria-label="Supplier নাম" required minLength={2} maxLength={160}
          value={supplierName} onChange={e=>setSupplierName(e.target.value)}/></label>
        <label>মোবাইল / ফোন (ঐচ্ছিক)<input aria-label="Supplier ফোন" type="tel" maxLength={45}
          value={supplierPhone} onChange={e=>setSupplierPhone(e.target.value)}/></label>
        <button className="primary" disabled={busy||!active}><Save size={16}/>Supplier সেভ করুন</button>
      </form>
      <div className="panel purchase-list"><h2>Supplier তালিকা ({suppliers.length})</h2>
        {suppliers.map(s=><div className="purchase-record" key={s.id}>
          <div><strong>{s.name}</strong><small>{s.phone||'ফোন নেই'} · {s.active?'সক্রিয়':'নিষ্ক্রিয়'}</small></div>
          <button type="button" className="secondary" disabled={busy||!active}
            onClick={()=>void changeSupplier(s)}>{s.active?'নিষ্ক্রিয় করুন':'সক্রিয় করুন'}</button>
        </div>)}
        {!suppliers.length&&<p>Supplier নেই। প্রথম Supplier তৈরি করুন।</p>}
      </div>
    </div>}
    {tab==='purchases'&&<div className="purchase-columns">
      <form className="panel purchase-form" onSubmit={e=>void makeDraft(e)}>
        <h2>Purchase Draft তৈরি</h2>
        <p className="purchase-hint">শুধু ড্রাফট: এখন টাকা/স্টক পরিবর্তিত হবে না। মাল গ্রহণের ফিচার পরের ধাপে।</p>
        <label>Supplier নির্বাচন
          <select aria-label="Purchase Supplier" required value={supplierId} disabled={editingLocked}
            onChange={e=>setSupplierId(e.target.value)}>
            <option value="">Supplier নির্বাচন করুন</option>
            {suppliers.filter(s=>s.active).map(s=><option value={s.id} key={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>ক্রয় রেফারেন্স (ঐচ্ছিক)<input aria-label="Purchase Reference" maxLength={80} value={reference}
          disabled={editingLocked} onChange={e=>setReference(e.target.value)}/></label>
        <label>পণ্য খুঁজুন<input aria-label="Purchase Product Search" maxLength={100}
          value={search} onChange={e=>setSearch(e.target.value)} placeholder="নাম বা SKU দিয়ে খুঁজুন"/></label>
        {lines.map((line,i)=><PurchaseLineEditor key={i} line={line} products={products}
          update={next=>setLines(prev=>prev.map((x,j)=>j===i?next:x))}
          remove={()=>setLines(prev=>prev.filter((_,j)=>j!==i))}/>)}
        <div className="purchase-form-actions">
          <button type="button" className="secondary" disabled={editingLocked||lines.length>=50}
            onClick={()=>setLines(prev=>[...prev,emptyLine()])}><Plus size={16}/>আরও পণ্য</button>
          <button className="primary" disabled={busy||!active||lines.length===0}>
            <Save size={16}/>{retry.current?'একই অনুরোধ আবার চেষ্টা করুন':'Purchase Draft সেভ করুন'}</button>
        </div>
      </form>
      <div className="panel purchase-list">
        <h2>Purchase Orders ({orders.length})</h2>
        {orders.map(order=><button className="purchase-record purchase-record-button" type="button" key={order.id}
          onClick={()=>void run(async()=>openOrder(order.id))}>
          <span><strong>{order.supplierName}</strong><small>{order.reference||'রেফারেন্স নেই'} · {order.status}</small></span>
          <span>{amount(order.totalMinor)}</span>
        </button>)}
        {!orders.length&&<p>এখনো কোনো Purchase Draft নেই।</p>}
        {details&&<div className="purchase-details">
          <h3>{details.supplierName} — {details.status}</h3>
          <p>মোট ক্রয়মূল্য: <strong>{amount(details.totalMinor)}</strong></p>
          {details.lines.map(line=><p key={line.lineNo}>{line.lineNo}. {line.productName}: {line.packQuantity} × {line.packageLabel} ({line.orderedBaseUnits} মূল ইউনিট) — {amount(line.lineTotalMinor)}</p>)}
          {details.status==='DRAFT'&&<div className="purchase-form-actions">
            <button type="button" className="primary" disabled={busy||!active}
              onClick={()=>void stateChange(details.id,'confirm')}><CheckCircle2 size={16}/>অর্ডার নিশ্চিত করুন</button>
            <button type="button" className="secondary" disabled={busy||!active}
              onClick={()=>void stateChange(details.id,'cancel')}><XCircle size={16}/>ড্রাফট বাতিল</button>
          </div>}
          {details.status==='ORDERED'&&<p className="purchase-hint">অর্ডার নিশ্চিত। মাল গ্রহণ ও Payable এখনো যুক্ত করা হয়নি; স্টক নিজে থেকে বাড়বে না।</p>}
        </div>}
      </div>
    </div>}
  </section>;
}
