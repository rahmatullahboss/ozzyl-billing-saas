import React,{useEffect,useRef,useState} from 'react';
import {takaToMinor} from '../../src/money.js';
import {formatStockQuantity,type UnitCode} from '../../shared/quantity-units.js';
import {useLanguage} from '../i18n.js';

type Variant={productId:string;parentId:string;name:string;sku:string;
  size:string|null;color:string|null;barcodeCode:string;unitCode:UnitCode;
  unitPriceMinor:number;active:boolean;trackStock:boolean;
  stockBaseUnits:string;reservedBaseUnits:string};
type Group={id:string;name:string;unitCode:UnitCode;categoryId:string|null;variants:Variant[];nextCursor:string|null};
type Pending={path:string;body:unknown;key:string};
async function api<T>(shop:string,method:'GET'|'POST',path:string,body?:unknown,key?:string){
  const response=await fetch('/api/shops/'+shop+'/variant-groups'+path,{
    method,credentials:'same-origin',headers:{'content-type':'application/json',
      'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({message:'Unexpected server response'}));
  if(!response.ok)throw Object.assign(new Error(data.message||data.code||'Variant operation failed'),
    {status:response.status});
  return data as T;
}
const texts={
  bn:{
    title:'Size / Color Product Variants',close:'বন্ধ',note:'একই পণ্যের প্রতিটি size ও color আলাদা SKU, Barcode এবং Stock পাবে। Parent group নিজে বিক্রয়যোগ্য নয়।',
    groupHeading:'পণ্যের গ্রুপ তৈরি করুন',groupName:'গ্রুপের নাম',unit:'বিক্রয়ের ইউনিট',groupCreate:'গ্রুপ তৈরি করুন',
    variantHeading:'নতুন Variant যোগ করুন',group:'Parent Group',size:'সাইজ',color:'রঙ',sku:'স্বতন্ত্র SKU',
    price:'বিক্রয়মূল্য (৳)',cost:'ক্রয়মূল্য (৳, ঐচ্ছিক)',initial:'প্রাথমিক স্টক',
    add:'Variant সেভ করুন',empty:'প্রথমে একটি Parent Group তৈরি করুন।',
    list:'Existing Variants',stock:'স্টক',barcode:'Barcode',reserved:'রিজার্ভ',
    successGroup:'Parent Group তৈরি হয়েছে।',successVariant:'Variant তৈরি হয়েছে; এখন সাধারণ POS Billing, barcode ও stock-এ ব্যবহার করা যাবে।',
    saving:'সেভ হচ্ছে…',loading:'লোড হচ্ছে…',groupOption:'একটি গ্রুপ বেছে নিন',sizeHelp:'সাইজ বা রঙের অন্তত একটি দিতে হবে।',moreGroups:'আরও গ্রুপ দেখুন',moreVariants:'আরও Variant দেখুন'
  },
  en:{
    title:'Size / Color Product Variants',close:'Close',note:'Every size/color is its own sellable product with a distinct SKU, barcode and stock. The parent group is not sellable.',
    groupHeading:'Create a product group',groupName:'Group name',unit:'Sales unit',groupCreate:'Create group',
    variantHeading:'Add a variant',group:'Parent group',size:'Size',color:'Color',sku:'Unique SKU',
    price:'Selling price (BDT)',cost:'Purchase price (BDT, optional)',initial:'Opening stock',
    add:'Save variant',empty:'Create a parent group first.',
    list:'Existing variants',stock:'Stock',barcode:'Barcode',reserved:'Reserved',
    successGroup:'Product group created.',successVariant:'Variant created; you can now use it in regular POS billing, scanning, and inventory.',
    saving:'Saving…',loading:'Loading…',groupOption:'Choose a group',sizeHelp:'Enter at least a size or a color.',moreGroups:'Load more groups',moreVariants:'Load more variants'
  }
} as const;
export function ProductVariantManager({shopId,onClose,onSaved}:{
  shopId:string;onClose:()=>void;onSaved:()=>void;
}){
  const {language}=useLanguage(),t=texts[language];
  const [groups,setGroups]=useState<Group[]>([]);
  const [nextCursor,setNextCursor]=useState<string|null>(null);
  const [selected,setSelected]=useState('');
  const [newGroup,setNewGroup]=useState(''),[unit,setUnit]=useState<UnitCode>('PCS');
  const [size,setSize]=useState(''),[color,setColor]=useState(''),[sku,setSku]=useState('');
  const [price,setPrice]=useState(''),[cost,setCost]=useState(''),[stock,setStock]=useState('0');
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const retry=useRef<Pending|null>(null);
  const selectedGroup=groups.find(group=>group.id===selected);
  async function reload(focus?:string){
    setLoading(true);
    try{
      const response=await api<{groups:Group[];nextCursor:string|null}>(shopId,'GET','');
      const items=[...response.groups];
      if(focus&&!items.some(g=>g.id===focus)){
        const single=await api<{group:Group}>(shopId,'GET','/'+focus);
        items.push(single.group);
      }
      setGroups(items);setNextCursor(response.nextCursor);
      setSelected(old=>focus??(items.some(group=>group.id===old)?old:(items[0]?.id??'')));
    }catch(e){setError((e as Error).message);}finally{setLoading(false);}
  }
  async function moreGroups(){
    if(!nextCursor||loading||busy)return;
    setLoading(true);setError('');
    try{
      const result=await api<{groups:Group[];nextCursor:string|null}>(shopId,
        'GET','?cursor='+encodeURIComponent(nextCursor));
      setGroups(previous=>{
        const known=new Set(previous.map(g=>g.id));
        return [...previous,...result.groups.filter(g=>!known.has(g.id))];
      });
      setNextCursor(result.nextCursor);
    }catch(e){setError((e as Error).message);}finally{setLoading(false);}
  }
  async function moreVariants(parentId:string,pageCursor:string){
    if(loading||busy)return;
    setLoading(true);setError('');
    try{
      const result=await api<{variants:Variant[];nextCursor:string|null}>(shopId,
        'GET','/'+parentId+'/variants?cursor='+encodeURIComponent(pageCursor));
      setGroups(previous=>previous.map(group=>{
        if(group.id!==parentId)return group;
        const seen=new Set(group.variants.map(v=>v.productId));
        return {...group,variants:[...group.variants,
          ...result.variants.filter(v=>!seen.has(v.productId))],
          nextCursor:result.nextCursor};
      }));
    }catch(e){setError((e as Error).message);}finally{setLoading(false);}
  }
  useEffect(()=>{void reload();},[shopId]);
  async function submit(path:string,body:unknown,onSuccess:(result:any)=>Promise<void>|void){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    let p=retry.current;
    if(!p||p.path!==path||JSON.stringify(p.body)!==JSON.stringify(body))
      p=retry.current={path,body,key:crypto.randomUUID()};
    try{
      const result=await api<any>(shopId,'POST',path,body,p.key);
      retry.current=null;
      await onSuccess(result);
    }catch(e){
      if(Number((e as {status?:number}).status)>0&&Number((e as {status?:number}).status)<500){
        retry.current=null;
        await reload();
      }
      setError((e as Error).message);
    }finally{setBusy(false);}
  }
  function createGroup(event:React.FormEvent){
    event.preventDefault();
    void submit('',{name:newGroup.trim(),unitCode:unit,categoryId:null},async result=>{
      setNewGroup('');setNotice(t.successGroup);await reload(result.parentId);onSaved();
    });
  }
  function createVariant(event:React.FormEvent){
    event.preventDefault();
    if(!selectedGroup)return;
    let unitPriceMinor:number,costPriceMinor:number|null;
    try{
      unitPriceMinor=takaToMinor(price.trim());
      costPriceMinor=cost.trim()?takaToMinor(cost.trim()):null;
    }catch(e){setError((e as Error).message);return;}
    if(!size.trim()&&!color.trim()){setError(t.sizeHelp);return;}
    const body={size:size.trim()||null,color:color.trim()||null,sku:sku.trim(),
      unitPriceMinor,costPriceMinor,initialStockQuantity:stock.trim(),active:true};
    void submit('/'+selected+'/variants',body,async()=>{
      setSize('');setColor('');setSku('');setPrice('');setCost('');setStock('0');
      setNotice(t.successVariant);await reload(selected);onSaved();
    });
  }
  return <div className="stock-modal-backdrop" role="dialog" aria-modal="true" aria-label="Product Variants">
    <div className="stock-modal" style={{maxWidth:700,maxHeight:'92vh',overflowY:'auto',width:'min(95vw,700px)'}}>
      <div className="stock-modal-head"><h2>{t.title}</h2>
        <button type="button" className="secondary" disabled={busy} onClick={onClose}>{t.close}</button></div>
      <p className="tool-muted">{t.note}</p>
      {error&&<p className="alert error" role="alert">{error}</p>}
      {notice&&<p className="alert success" role="status">{notice}</p>}
      {loading&&<p role="status">{t.loading}</p>}
      <form className="tool-fields" onSubmit={createGroup}>
        <h3>{t.groupHeading}</h3>
        <label>{t.groupName}<input required maxLength={120} value={newGroup}
          aria-label={t.groupName} onChange={event=>setNewGroup(event.target.value)}/></label>
        <label>{t.unit}<select value={unit} aria-label={t.unit}
          onChange={event=>setUnit(event.target.value as UnitCode)}>
          {(['PCS','KG','G','L','ML','M','CM'] as UnitCode[]).map(x=><option key={x} value={x}>{x}</option>)}
        </select></label>
        <button type="submit" className="secondary" disabled={busy}>{busy?t.saving:t.groupCreate}</button>
      </form>
      <hr/>
      <form className="tool-fields" onSubmit={createVariant}>
        <h3>{t.variantHeading}</h3>
        {!groups.length&&!loading&&<p>{t.empty}</p>}
        <label>{t.group}<select value={selected} aria-label={t.group} disabled={busy||!groups.length}
          onChange={event=>setSelected(event.target.value)}>
          {!groups.length&&<option value="">{t.groupOption}</option>}
          {groups.map(g=><option key={g.id} value={g.id}>{g.name} ({g.unitCode})</option>)}
        </select></label>
        {nextCursor&&<button type="button" className="secondary" disabled={busy||loading} onClick={()=>void moreGroups()}>{t.moreGroups}</button>}
        <label>{t.size}<input maxLength={60} value={size} aria-label={t.size}
          onChange={event=>setSize(event.target.value)}/></label>
        <label>{t.color}<input maxLength={60} value={color} aria-label={t.color}
          onChange={event=>setColor(event.target.value)}/></label>
        <label>{t.sku}<input maxLength={48} required value={sku} aria-label={t.sku}
          onChange={event=>setSku(event.target.value)}/></label>
        <label>{t.price}<input required inputMode="decimal" value={price} aria-label={t.price}
          onChange={event=>setPrice(event.target.value)} placeholder="0.00"/></label>
        <label>{t.cost}<input inputMode="decimal" value={cost} aria-label={t.cost}
          onChange={event=>setCost(event.target.value)} placeholder="0.00"/></label>
        <label>{t.initial} ({selectedGroup?.unitCode||unit})
          <input type="number" required min="0" step={selectedGroup?.unitCode==='PCS'?'1':'0.001'}
            max="1000000" value={stock} aria-label={t.initial}
            onChange={event=>setStock(event.target.value)}/></label>
        <button type="submit" className="primary" disabled={busy||!selectedGroup}>
          {busy?t.saving:t.add}</button>
      </form>
      <hr/>
      <h3>{t.list}</h3>
      {selectedGroup?.variants.map(v=><article className="panel" key={v.productId}
        style={{padding:12,marginBottom:10}}>
        <strong>{v.name}</strong><p>{t.sku}: {v.sku}</p>
        <p>{t.barcode}: <code>{v.barcodeCode}</code></p>
        <p>{t.stock}: {formatStockQuantity(Number(v.stockBaseUnits),v.unitCode)}
          {' · '}{formatStockQuantity(Number(v.reservedBaseUnits),v.unitCode)} {t.reserved}</p>
      </article>)}
      {selectedGroup?.nextCursor&&<button type="button" className="secondary" disabled={busy||loading} onClick={()=>void moreVariants(selectedGroup.id,selectedGroup.nextCursor!)}>{t.moreVariants}</button>}
      {selectedGroup&&!selectedGroup.variants.length&&<p className="tool-muted">{t.empty}</p>}
    </div>
  </div>;
}
