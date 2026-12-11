import React,{useEffect,useMemo,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
import {takaToMinor} from '../../src/money.js';
import './global-price-center.css';
type Product={
 productId:string;name:string;sku:string|null;unitCode:string;currentPriceMinor:string;catalogCostMinor:string|null;
 latestGrnUnitCostMinor:string|null;previousGrnUnitCostMinor:string|null;costBasis:string;
 purchaseTrend:string;regulated:boolean;unitVersion:number;
 suggestedPriceMinor:string|null;grossMarginBps:number|null;belowTarget:boolean;costUnknown:boolean
};
type Change={productId:string;oldPriceMinor:string;expectedCostPriceMinor:string|null;expectedUnitVersion:number;newPriceMinor:string};
type Input={reason:string;rows:Change[]};
type Preview={previewDigest:string;reason:string;rows:{productId:string;name:string;unitCode:string;oldPriceMinor:string;newPriceMinor:string;oldCostMinor:string|null;unitVersion:number}[];changedCount:number;approvalRequired:true;applied:false};
type Audit={productId:string;productName:string;unitCode:string;oldPriceMinor:string|null;newPriceMinor:string;reason:string;actorUserId:string|null;recordedAt:string;version:number};
type Page<T>={items:T[];hasMore:boolean;nextOffset:number|null};
const money=(v:string|null)=>{
 if(v===null||!(/^(0|[1-9][0-9]{0,10})$/).test(v))return '—';
 const n=BigInt(v);return '৳'+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
};
function csvToRows(csv:string):Change[]{
 const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(lines[0]?.trim()!=='product_id,old_price_minor,old_cost_minor,unit_version,new_price_minor')throw Error('PRICE_CENTER_CSV_HEADER');
 if(lines.length<2||lines.length>101)throw Error('PRICE_CENTER_CSV_MAX_100_ROWS');
 const seen=new Set<string>();
 return lines.slice(1).map(line=>{
  const a=line.split(',');if(a.length!==5)throw Error('PRICE_CENTER_CSV_COLUMNS');
  const [productId,oldPriceMinor,cost,version,newPriceMinor]=a.map(x=>x.trim());
  if(!/^[0-9a-fA-F-]{36}$/.test(productId)||!(/^(0|[1-9][0-9]{0,10})$/).test(oldPriceMinor)||
   !(/^(0|[1-9][0-9]{0,10})$/).test(newPriceMinor)||!(cost===''||(/^(0|[1-9][0-9]{0,10})$/).test(cost))||
   !/^[1-9][0-9]{0,9}$/.test(version)||seen.has(productId.toLowerCase()))throw Error('PRICE_CENTER_CSV_VALUES');
  seen.add(productId.toLowerCase());
  if(BigInt(oldPriceMinor)>10000000000n||BigInt(newPriceMinor)>10000000000n||(cost!==''&&BigInt(cost)>10000000000n))
    throw Error('PRICE_CENTER_CSV_MONEY_RANGE');
  return {productId,oldPriceMinor,expectedCostPriceMinor:cost||null,expectedUnitVersion:Number(version),newPriceMinor};
 });
}
async function call<T>(shopId:string,path:string,body?:unknown,requestKey?:string,signal?:AbortSignal):Promise<T>{
 const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/retail/price-center'+path,{
  method:body===undefined?'GET':'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal,
  headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'}),...(requestKey?{'idempotency-key':requestKey}:{})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 });
 const data=await res.json().catch(()=>null);
 if(!res.ok)throw Object.assign(new Error(data?.message??data?.code??'PRICE_CENTER_REQUEST_FAILED'),{status:res.status});
 return data as T;
}
export function GlobalPriceCenter({shopId,onChanged}:{shopId:string;onChanged?:()=>void}){
 const {language}=useLanguage(),bn=language==='bn',l=(b:string,e:string)=>bn?b:e;
 const [search,setSearch]=useState(''),[margin,setMargin]=useState(20),[offset,setOffset]=useState(0);
 const [rows,setRows]=useState<Product[]>([]),[nextOffset,setNextOffset]=useState<number|null>(null);
 const [selection,setSelection]=useState<Record<string,boolean>>({}),[prices,setPrices]=useState<Record<string,string>>({});
 const [csvRows,setCsvRows]=useState<Change[]|null>(null);
 const [reason,setReason]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [approved,setApproved]=useState(false),[pending,setPending]=useState<{key:string;body:Input&{previewDigest:string;confirmed:true}}|null>(null);
 const [history,setHistory]=useState<Page<Audit>|null>(null),[historyOffset,setHistoryOffset]=useState(0);
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [revision,setRevision]=useState(0),flight=useRef(false);
 const chosen=useMemo(()=>rows.filter(r=>selection[r.productId]&&!r.regulated),[rows,selection]);
 useEffect(()=>{
  let live=true;const ctrl=new AbortController();setLoading(true);setError('');
  const q=new URLSearchParams({search,offset:String(offset),limit:'30',targetMarginBps:String(margin*100)});
  void call<Page<Product>>(shopId,'?'+q,undefined,undefined,ctrl.signal).then(data=>{
   if(live){setRows(data.items);setNextOffset(data.nextOffset);}
  }).catch(e=>{if(live)setError((e as Error).message);}).finally(()=>{if(live)setLoading(false);});
  return ()=>{live=false;ctrl.abort();};
 },[shopId,search,offset,margin,revision]);
 useEffect(()=>{setSelection({});setPrices({});setPreview(null);setPending(null);setCsvRows(null);setApproved(false);},[shopId,search,offset,margin]);
 function clearPreview(){setPreview(null);setApproved(false);setPending(null);setError('');setNotice('');}
 function select(item:Product,checked:boolean){setSelection(s=>({...s,[item.productId]:checked}));clearPreview();}
 function priceDraft(item:Product,value:string){setPrices(s=>({...s,[item.productId]:value}));clearPreview();}
 function useSuggested(item:Product){
  if(item.suggestedPriceMinor===null||item.regulated)return;
  priceDraft(item,money(item.suggestedPriceMinor).replace('৳',''));
  setSelection(s=>({...s,[item.productId]:true}));
 }
 function inputRows():Change[]{
  if(csvRows)return csvRows;
  if(chosen.length>100)throw Error('PRICE_CENTER_MAX_100_ROWS');
  return chosen.map(item=>{
   const raw=prices[item.productId]?.trim();
   if(!raw)throw Error(l('নির্বাচিত সব পণ্যের নতুন দাম লিখুন।','Enter a new price for every selected product.'));
   const minor=takaToMinor(raw);
   return {productId:item.productId,oldPriceMinor:item.currentPriceMinor,
    expectedCostPriceMinor:item.catalogCostMinor,expectedUnitVersion:item.unitVersion,newPriceMinor:String(minor)};
  });
 }
 async function run(fn:()=>Promise<void>){
  if(flight.current)return;
  flight.current=true;setBusy(true);setError('');setNotice('');
  try{await fn();}catch(e){setError((e as Error).message);}
  finally{flight.current=false;setBusy(false);}
 }
 async function doPreview(){
  await run(async()=>{
   if(reason.trim().length<8)throw Error(l('মূল্য পরিবর্তনের কারণ অন্তত ৮ অক্ষরে লিখুন।','Enter an approval reason (8+ characters).'));
   const body={reason:reason.trim(),rows:inputRows()};
   const data=await call<Preview>(shopId,'/preview',body);
   setPreview(data);setApproved(false);setPending(null);
  });
 }
 async function publish(p:{key:string;body:Input&{previewDigest:string;confirmed:true}}){
  await run(async()=>{
   try{
    const result=await call<{changedCount:number;replayed:boolean;previewDigest:string}>(shopId,'/publish',p.body,p.key);
    if(result.previewDigest!==p.body.previewDigest||result.changedCount!==p.body.rows.length)
     throw Error('PRICE_CENTER_RECEIPT_UNVERIFIED');
    setPending(null);setPreview(null);setCsvRows(null);setApproved(false);setSelection({});setPrices({});setReason('');
    setNotice(l('অনুমোদিত নতুন মূল্য সংরক্ষণ হয়েছে: ','Approved price updates: ')+result.changedCount);
    setRevision(n=>n+1);onChanged?.();
   }catch(e){
    const status=(e as {status?:number}).status??0;
    if([403,409,422].includes(status)){setPending(null);setPreview(null);setApproved(false);setRevision(n=>n+1);}
    throw e;
   }
  });
 }
 async function loadHistory(at=0){
  await run(async()=>{
   const data=await call<Page<Audit>>(shopId,'/history?limit=25&offset='+at);
   setHistory(data);setHistoryOffset(at);
  });
 }
 async function loadCsv(file:File|null){
  clearPreview();setCsvRows(null);
  if(!file)return;
  if(file.size>25000||!file.name.toLowerCase().endsWith('.csv')){setError('PRICE_CENTER_CSV_25KB_ONLY');return;}
  try{
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   const records=csvToRows(text);setCsvRows(records);setSelection({});
   setNotice(l('CSV-তে ','CSV prepared: ')+records.length+l('টি মূল্য পরিবর্তন। Preview করুন।',' price changes. Preview before approval.'));
  }catch(e){setError((e as Error).message);}
 }
 function downloadTemplate(){
  const sample='product_id,old_price_minor,old_cost_minor,unit_version,new_price_minor\r\n';
  const url=URL.createObjectURL(new Blob([sample],{type:'text/csv;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='global-price-update-template.csv';anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const trend=(x:string)=>({INCREASE:l('ক্রয়মূল্য বেড়েছে','Cost increased'),DECREASE:l('ক্রয়মূল্য কমেছে','Cost decreased'),
  SAME:l('অপরিবর্তিত','No change'),FIRST_RECEIPT:l('প্রথম ক্রয়','First receipt'),NO_RECEIPT:l('ক্রয় রসিদ নেই','No receipt')} as Record<string,string>)[x]??x;
 return <section className="panel global-price-center" aria-label={l('সকল পণ্যের মূল্য ব্যবস্থাপনা','Global Price Center')}>
  <h2>{l('Global Price Center — সব পণ্য','Global Price Center — All Products')}</h2>
  <p>{l('ক্রয় রসিদ ও বিদ্যমান ইউনিট হিস্ট্রি থেকে প্রস্তাব। শুধু Owner অনুমোদন করলে বর্তমান সাধারণ বিক্রয়মূল্য পরিবর্তন হবে; পুরোনো বিল বা ক্রয়মূল্য পরিবর্তিত হবে না।','Suggestions use original purchase receipts and existing unit history. Only explicit Owner approval changes ordinary default retail prices. Prior bills and costs are untouched.')}</p>
  <div className="gpc-controls">
   <label>{l('পণ্য খুঁজুন','Search products')}<input type="search" maxLength={80} value={search} onChange={e=>{setSearch(e.target.value);setOffset(0);}} placeholder={l('নাম বা SKU','Name or SKU')}/></label>
   <label>{l('লক্ষ্য Gross Margin (%)','Target gross margin (%)')}<input type="number" min={0} max={80} step={1} value={margin} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=0&&n<=80){setMargin(n);setOffset(0);}}}/></label>
  </div>
  <div className="gpc-actions">
   <button className="secondary" type="button" onClick={downloadTemplate}>{l('CSV টেমপ্লেট','CSV template')}</button>
   <label className="gpc-file">{l('CSV দিয়ে মূল্য পরিবর্তন','Load price CSV')}<input aria-label={l('CSV মূল্য তালিকা','Price CSV file')} type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{const f=e.target.files?.[0]??null;e.target.value='';void loadCsv(f);}}/></label>
   <button className="secondary" type="button" disabled={busy} onClick={()=>void loadHistory()}>{l('মূল্যের ইতিহাস','Price history')}</button>
  </div>
  {error&&<p className="alert error" role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {loading&&<p role="status">{l('পণ্য লোড হচ্ছে…','Loading prices…')}</p>}
  <div className="gpc-table"><table>
   <thead><tr><th>{l('নির্বাচন/পণ্য','Select / Product')}</th><th>{l('ক্রয়মূল্য','Purchase cost')}</th><th>{l('বিক্রয় মূল্য','Selling price')}</th><th>{l('প্রস্তাবিত মূল্য','Suggested')}</th><th>{l('নতুন মূল্য','New price')}</th></tr></thead>
   <tbody>{rows.map(item=><tr key={item.productId}>
    <td><label className="gpc-product">
     <input type="checkbox" aria-label={l('নির্বাচন করুন ','Select ')+item.name} disabled={item.regulated||busy||!!pending||!!csvRows} checked={!!selection[item.productId]} onChange={e=>select(item,e.target.checked)}/>
     <span><strong>{item.name}</strong><small>{item.sku??'—'} · {item.unitCode}</small><small>{item.regulated?l('Pharmacy MRP নিয়ম প্রযোজ্য','Pharmacy MRP policy'):trend(item.purchaseTrend)}</small></span>
    </label></td>
    <td><strong>{money(item.latestGrnUnitCostMinor??item.catalogCostMinor)}</strong>
     <small>{item.costBasis==='LATEST_RECEIPT'?l('সর্বশেষ GRN','Latest GRN'):item.costBasis==='MANUAL_CATALOG_COST'?l('Catalog Cost','Catalog cost'):l('অজানা','Unknown')}</small>
     {item.previousGrnUnitCostMinor!==null&&<small>{l('আগের GRN ','Previous GRN ')}{money(item.previousGrnUnitCostMinor)}</small>}
    </td>
    <td><strong>{money(item.currentPriceMinor)}</strong><small>{item.grossMarginBps===null?'Margin: —':'Margin: '+(item.grossMarginBps/100).toFixed(1)+'%'}</small></td>
    <td><strong>{money(item.suggestedPriceMinor)}</strong>
     {item.belowTarget&&<small>{l('লক্ষ্য মার্জিনের নিচে','Below margin target')}</small>}
     <button type="button" className="secondary" disabled={item.suggestedPriceMinor===null||item.regulated||busy||!!pending||!!csvRows} onClick={()=>useSuggested(item)}>{l('প্রস্তাব নিন','Use suggestion')}</button>
    </td>
    <td><input aria-label={l('নতুন মূল্য ','New price ')+item.name} inputMode="decimal" value={prices[item.productId]??''} disabled={item.regulated||busy||!!pending||!!csvRows} placeholder={l('৳ টাকা','BDT')} onChange={e=>priceDraft(item,e.target.value)}/></td>
   </tr>)}</tbody>
  </table></div>
  {rows.length===0&&!loading&&<p>{l('কোনো পণ্য পাওয়া যায়নি।','No products found.')}</p>}
  <div className="gpc-actions">
   <button className="secondary" type="button" disabled={busy||offset===0} onClick={()=>setOffset(Math.max(0,offset-30))}>{l('আগের','Previous')}</button>
   <span>{rows.length?offset+1:0}–{offset+rows.length}</span>
   <button className="secondary" type="button" disabled={busy||nextOffset===null} onClick={()=>setOffset(nextOffset!)}>{l('পরের','Next')}</button>
  </div>
  {csvRows&&<p>{l('CSV নির্বাচন: ','CSV selected: ')}{csvRows.length}{l('টি পণ্য। এটি পড়ার পরে Preview যাচাই বাধ্যতামূলক।',' products. Preview validation required before approval.')}</p>}
  <fieldset className="gpc-approval" disabled={busy}>
   <label>{l('মূল্য পরিবর্তনের কারণ','Reason for price change')}<input value={reason} maxLength={240} onChange={e=>{setReason(e.target.value);clearPreview();}} placeholder={l('যেমন: নতুন ক্রয়মূল্য ও অনুমোদিত মার্জিন','e.g. supplier increase and approved margin')}/></label>
   <button type="button" className="primary" disabled={reason.trim().length<8||(!csvRows&&!chosen.length)||!!pending} onClick={()=>void doPreview()}>{l('পরিবর্তন Preview করুন','Preview price changes')}</button>
  </fieldset>
  {preview&&<section className="gpc-preview">
   <h3>{l('অনুমোদনের আগে যাচাই','Review before approval')} · {preview.changedCount}</h3>
   <div className="gpc-table"><table><thead><tr><th>{l('পণ্য','Product')}</th><th>{l('আগের','Old')}</th><th>{l('নতুন','New')}</th></tr></thead>
    <tbody>{preview.rows.map(r=><tr key={r.productId}><td>{r.name} / {r.unitCode}</td><td>{money(r.oldPriceMinor)}</td><td>{money(r.newPriceMinor)}</td></tr>)}</tbody>
   </table></div>
   <p>{l('শুধু নতুন Catalog Price কার্যকর হবে; আগের Invoice, Purchase ও হিসাব অপরিবর্তিত থাকবে।','Only new catalog list prices will change. Prior invoice, purchases and accounting remain immutable.')}</p>
   <label className="gpc-confirm"><input type="checkbox" checked={approved} disabled={busy||!!pending} onChange={e=>setApproved(e.target.checked)}/>{l('সব মূল্য ও পরিবর্তনের কারণ যাচাই করে অনুমোদন দিচ্ছি।','I verified these prices and explicitly approve the change.')}</label>
   <button type="button" className="primary" disabled={!approved||busy||!!pending} onClick={()=>{
    const body={reason:reason.trim(),rows:inputRows(),previewDigest:preview.previewDigest,confirmed:true as const};
    const req={key:crypto.randomUUID(),body};setPending(req);void publish(req);
   }}>{l('Owner অনুমোদন ও প্রকাশ','Owner approve and publish')}</button>
  </section>}
  {pending&&<button className="secondary" type="button" disabled={busy} onClick={()=>void publish(pending)}>{l('একই অনুরোধ Retry করুন','Retry exact request')}</button>}
  {busy&&<p role="status">{l('যাচাই চলছে…','Processing…')}</p>}
  {history&&<section className="gpc-history">
   <h3>{l('বিক্রয়মূল্যের ইতিহাস','Retail price history')}</h3>
   <div className="gpc-table"><table><thead><tr><th>{l('পণ্য','Product')}</th><th>{l('আগের','Old')}</th><th>{l('নতুন','New')}</th><th>{l('তারিখ/কারণ','Date / Reason')}</th></tr></thead>
    <tbody>{history.items.map(h=><tr key={h.productId+':'+h.version}>
     <td>{h.productName} / {h.unitCode}</td><td>{money(h.oldPriceMinor)}</td><td>{money(h.newPriceMinor)}</td>
     <td>{new Date(h.recordedAt).toLocaleString(bn?'bn-BD':'en-GB',{timeZone:'Asia/Dhaka'})}<small>{h.reason}</small></td>
    </tr>)}</tbody>
   </table></div>
   <div className="gpc-actions">
    <button className="secondary" type="button" disabled={busy||historyOffset===0} onClick={()=>void loadHistory(Math.max(0,historyOffset-25))}>{l('আগের','Previous')}</button>
    <button className="secondary" type="button" disabled={busy||history.nextOffset===null} onClick={()=>void loadHistory(history.nextOffset!)}>{l('পরের','Next')}</button>
   </div>
  </section>}
 </section>;
}
