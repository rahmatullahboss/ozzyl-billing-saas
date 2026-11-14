import React,{useEffect,useRef,useState} from 'react';
import {quantityToBaseUnits,UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';
import {defaultLabelOptions,printJobHtml,labelFit,type LabelKind,type LabelProduct} from '../../src/labels.js';
import {validateSmartScanDefinition,type SmartScanKind} from '../../shared/smart-pack-contract.js';
import type {ShopProduct} from '../StoreTools.js';
import './smart-pack.css';

type Group={id:string;code:string;kind:SmartScanKind;label:string;active:boolean;createdAt?:string;productCount?:number};
type DraftItem={id:string;productId:string;quantity:string};
const fresh=():DraftItem=>({id:crypto.randomUUID(),productId:'',quantity:'1'});
const labelSizes=['38x38','40x40','50x50','60x40'] as const;
type LabelSize=typeof labelSizes[number];
const labelPreferenceKey=(shopId:string)=>'ozzyl-smart-pack-print:'+shopId;
function localRequest<T>(shopId:string,path:string,method='GET',payload?:unknown,key?:string):Promise<T>{
  return fetch('/api/shops/'+shopId+path,{method,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
  },...(payload===undefined?{}:{body:JSON.stringify(payload)})}).then(async response=>{
    const data=await response.json().catch(()=>({message:'Server response পাওয়া যায়নি'}));
    if(!response.ok)throw Error(data.message??'Smart Pack request ব্যর্থ');
    return data as T;
  });
}
export default function SmartPackManager({shopId,onClose}:{
  shopId:string;onClose:()=>void
}){
  const [kind,setKind]=useState<SmartScanKind>('SINGLE_PACK');
  const [label,setLabel]=useState('');
  const [draft,setDraft]=useState<DraftItem[]>([fresh()]);
  const [search,setSearch]=useState('');
  const [catalog,setCatalog]=useState<ShopProduct[]>([]);
  const [groups,setGroups]=useState<Group[]>([]);
  const [printSize,setPrintSize]=useState<LabelSize>('38x38');
  const [printKind,setPrintKind]=useState<LabelKind>('QR');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const pending=useRef<{serialized:string;key:string}|null>(null);
  const disableKeys=useRef<Record<string,string>>({});
  useEffect(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(labelPreferenceKey(shopId))??'{}') as {size?:string;kind?:string};
      setPrintSize(labelSizes.find(size=>size===saved.size)??'38x38');
      setPrintKind(saved.kind==='CODE128'?'CODE128':'QR');
    }catch{setPrintSize('38x38');setPrintKind('QR');}
  },[shopId]);
  function choosePrintProfile(size:LabelSize,kind:LabelKind){
    setPrintSize(size);setPrintKind(kind);
    try{localStorage.setItem(labelPreferenceKey(shopId),JSON.stringify({size,kind}));}catch{ /* Private-mode storage unavailable: keep in-memory choice. */ }
  }
  useEffect(()=>{let cancelled=false;
    setCatalog([]);setGroups([]);setSearch('');setDraft([fresh()]);
    pending.current=null;disableKeys.current={};
    void Promise.all([
      localRequest<{products:ShopProduct[]}>(shopId,'/products?limit=100&status=active'),
      localRequest<{groups:Group[]}>(shopId,'/scan-groups')
    ]).then(([p,g])=>{if(!cancelled){setCatalog(p.products);setGroups(g.groups);}})
      .catch(e=>{if(!cancelled)setError((e as Error).message);});
    return ()=>{cancelled=true;};
  },[shopId]);
  async function findProducts(){
    try{
      const p=await localRequest<{products:ShopProduct[]}>(shopId,'/products?limit=100&status=active&search='+encodeURIComponent(search));
      setCatalog(previous=>[...new Map([...previous,...p.products].map(x=>[x.id,x])).values()]);
    }catch(e){setError((e as Error).message);}
  }
  function update(id:string,field:keyof Omit<DraftItem,'id'>,value:string){
    setDraft(lines=>lines.map(line=>line.id===id?{...line,[field]:value}:line));
    setError('');
  }
  function changeKind(value:SmartScanKind){
    setKind(value);setDraft(value==='MIXED_BOX'?[fresh(),fresh()]:[fresh()]);
    pending.current=null;setError('');
  }
  async function create(event:React.FormEvent){
    event.preventDefault();
    if(busy)return;
    try{
      const values=draft.map(line=>{
        const product=catalog.find(x=>x.id===line.productId);
        if(!product)throw Error('পণ্য নির্বাচন করুন');
        return {productId:product.id,
          suggestedBaseUnits:String(quantityToBaseUnits(line.quantity,product.unitCode??'PCS'))};
      });
      const payload=validateSmartScanDefinition({kind,label,items:values});
      const serialized=JSON.stringify(payload);
      if(pending.current?.serialized!==serialized)pending.current={serialized,key:crypto.randomUUID()};
      setBusy(true);setError('');setNotice('');
      const saved=await localRequest<{group:Group}>(shopId,'/scan-groups','POST',payload,pending.current.key);
      pending.current=null;setGroups(old=>[saved.group,...old.filter(x=>x.id!==saved.group.id)]);
      setNotice('Smart Pack কোড তৈরি হয়েছে: '+saved.group.code);
      setLabel('');setDraft(kind==='MIXED_BOX'?[fresh(),fresh()]:[fresh()]);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function disable(group:Group){
    if(busy||!window.confirm(group.label+' কোডটি বন্ধ করবেন?'))return;
    disableKeys.current[group.id]??=crypto.randomUUID();
    setBusy(true);setError('');
    try{
      await localRequest(shopId,'/scan-groups/'+group.id+'/disable','POST',{},disableKeys.current[group.id]);
      delete disableKeys.current[group.id];
      setGroups(old=>old.map(x=>x.id===group.id?{...x,active:false}:x));
      setNotice('কোড নিষ্ক্রিয় করা হয়েছে। পুরোনো বিক্রির তথ্য অপরিবর্তিত।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  function print(group:Group){
    // The same established label encoder/quiet-zone pipeline, not a new QR implementation.
    const labelProduct:LabelProduct={id:group.id,name:group.label,sku:'',unitPriceMinor:0,
      barcodeCode:group.code,trackStock:false,stockOnHand:0};
    const [widthMm,heightMm]=printSize.split('x').map(Number);
    const options={...defaultLabelOptions,kind:printKind,widthMm,heightMm,
      showTitle:true,showPrice:false,showSku:false};
    try{
      const fit=labelFit(labelProduct,options);
      if(!fit.fits)throw Error(fit.reason);
      const html=printJobHtml([{product:labelProduct,copies:1}],options);
      const popup=window.open('','_blank');
      if(!popup)throw Error('Print popup ব্লক হয়েছে; Browser print অনুমতি দিন');
      popup.opener=null;
      popup.document.write(html);popup.document.close();popup.focus();popup.print();
    }catch(e){setError((e as Error).message);}
  }
  return <div className="smart-pack-backdrop" role="dialog" aria-modal="true" aria-labelledby="smart-pack-manager-title">
    <section className="smart-pack-panel smart-pack-manager">
      <header className="smart-pack-head"><div><small>Catalog / Smart Pack</small><h2 id="smart-pack-manager-title">বক্স ও শেলফ QR</h2></div>
        <button type="button" className="secondary" onClick={onClose}>বন্ধ করুন</button></header>
      <p className="smart-pack-note">প্রতিটি ছোট পণ্যে স্টিকার লাগাতে হবে না। কোড স্ক্যান করে পণ্য/পরিমাণ বেছে বিক্রি করুন।</p>
      {error&&<p className="smart-pack-error" role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      <form onSubmit={e=>void create(e)} className="smart-pack-form">
        <label>কোডের ধরন<select value={kind} onChange={e=>changeKind(e.target.value as SmartScanKind)}>
          <option value="SINGLE_PACK">এক পণ্য — বক্স / প্যাক</option>
          <option value="MIXED_BOX">বিভিন্ন পণ্য — মিক্সড বক্স</option>
          <option value="SHELF_BIN">শেলফ / ড্রয়ার / বিন</option>
        </select></label>
        <label>বক্স/শেলফের নাম<input value={label} required minLength={2} maxLength={100}
          onChange={e=>setLabel(e.target.value)} placeholder="বাচ্চাদের মোজা — ১২ পিস বক্স"/></label>
        <div className="smart-pack-search"><input aria-label="ক্যাটালগের পণ্য খুঁজুন" placeholder="SKU বা পণ্যের নাম খুঁজুন"
          value={search} onChange={e=>setSearch(e.target.value)}/>
          <button type="button" className="secondary" onClick={()=>void findProducts()}>খুঁজুন</button></div>
        {draft.map((line,index)=>{
          const product=catalog.find(x=>x.id===line.productId);
          const unit:UnitCode=product?.unitCode??'PCS';
          return <div className="smart-pack-edit-row" key={line.id}>
            <label>পণ্য {index+1}<select value={line.productId} required onChange={e=>update(line.id,'productId',e.target.value)}>
              <option value="">পণ্য নির্বাচন</option>
              {catalog.filter(x=>x.active).map(x=><option value={x.id} key={x.id}>{x.name} ({x.sku||x.barcodeCode})</option>)}
            </select></label>
            <label>স্ক্যানের পরে সাজেস্টেড পরিমাণ ({UNIT_LABEL[unit]})
              <input required inputMode="decimal" value={line.quantity} onChange={e=>update(line.id,'quantity',e.target.value)}/>
            </label>
            {kind!=='SINGLE_PACK'&&<button className="secondary" type="button" disabled={draft.length<=(kind==='MIXED_BOX'?2:1)}
              onClick={()=>setDraft(x=>x.filter(y=>y.id!==line.id))}>বাদ দিন</button>}
          </div>;
        })}
        {kind!=='SINGLE_PACK'&&<button type="button" className="secondary" disabled={draft.length>=50}
          onClick={()=>setDraft(lines=>[...lines,fresh()])}>আরও পণ্য যোগ</button>}
        <button type="submit" className="primary" disabled={busy}>{busy?'সেভ হচ্ছে…':'Smart QR তৈরি'}</button>
      </form>
      <h3>সংরক্ষিত QR কোড</h3>
      <div className="smart-pack-print-settings">
        <label>লেবেল আকার<select aria-label="Smart Pack লেবেল আকার" value={printSize} onChange={e=>choosePrintProfile(e.target.value as LabelSize,printKind)}>
          <option value="38x38">৩৮ × ৩৮ মিমি</option>
          <option value="40x40">৪০ × ৪০ মিমি</option>
          <option value="50x50">৫০ × ৫০ মিমি</option>
          <option value="60x40">৬০ × ৪০ মিমি</option>
        </select></label>
        <label>কোড<select aria-label="Smart Pack কোডের ধরন" value={printKind} onChange={e=>choosePrintProfile(printSize,e.target.value as LabelKind)}>
          <option value="QR">QR</option><option value="CODE128">Code 128</option>
        </select></label>
      </div>
      <p className="smart-pack-note">স্ক্যানযোগ্য ডট ও সাদা মার্জিন অক্ষত থাকবে। কোনো আকারে কোড ফিট না হলে প্রিন্ট বন্ধ থাকবে।</p>
      <div className="smart-pack-groups">{groups.map(group=><div key={group.id} className="smart-pack-group-row">
        <div><strong>{group.label}</strong><small>{group.code} · {group.productCount??'—'} পণ্য · {group.active?'সক্রিয়':'বন্ধ'}</small></div>
        <div className="smart-pack-actions"><button type="button" className="secondary" onClick={()=>print(group)}>QR প্রিন্ট</button>
          {group.active&&<button type="button" className="secondary" disabled={busy} onClick={()=>void disable(group)}>বন্ধ</button>}</div>
      </div>)}
      {!groups.length&&<p className="smart-pack-note">এখনও কোনো Smart Pack তৈরি হয়নি।</p>}</div>
    </section>
  </div>;
}
