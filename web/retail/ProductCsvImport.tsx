import {useRef,useState} from 'react';
import {exampleCsv,previewCsv,type CsvPreview,type ImportCategory,type ImportItem} from './catalog-import-csv.js';
import './catalog-import.css';
import {formatStockQuantity,UNIT_LABEL} from '../../shared/quantity-units.js';

type PendingImport={key:string;body:{items:ImportItem[]}};
export function ProductCsvImport({shopId,categories,onImported}:{
  shopId:string;categories:ImportCategory[];onImported:()=>void|Promise<void>
}){
  const [preview,setPreview]=useState<CsvPreview|null>(null);
  const [fileName,setFileName]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [pendingRetry,setPendingRetry]=useState(false);
  const current=useRef<PendingImport|null>(null),running=useRef(false);

  function downloadTemplate(){
    const blob=new Blob(['\uFEFF'+exampleCsv()],{type:'text/csv;charset=utf-8'});
    const href=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=href;link.download='ozzyl-product-import-template.csv';link.click();
    URL.revokeObjectURL(href);
  }
  async function selectFile(file:File|undefined){
    if(!file)return;
    if(current.current){setError('আগের আমদানির ফল নিশ্চিত হয়নি; একই অনুরোধ আবার চেষ্টা করুন।');return;}
    setPreview(null);setNotice('');setError('');setFileName(file.name);
    if(file.size>180_000){setError('CSV ফাইল সর্বোচ্চ ১৮০ KB হতে পারে');return;}
    try{
      const result=previewCsv(await file.text(),categories);
      setPreview(result);
      if(result.errors.length)setError('CSV-এর ভুলগুলো ঠিক করে আবার ফাইল নির্বাচন করুন।');
    }catch(e){setError((e as Error).message);}
  }
  async function submitImport(){
    if(running.current)return;
    let request=current.current;
    if(!request){
      if(!preview||preview.errors.length||!preview.items.length)return;
      request={key:crypto.randomUUID(),body:{items:preview.items}};
      current.current=request;
    }
    running.current=true;setBusy(true);setError('');setNotice('');
    try{
      const result=await fetch('/api/shops/'+shopId+'/products/import',{
        method:'POST',credentials:'same-origin',headers:{
          'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':request.key
        },body:JSON.stringify(request.body)
      });
      const data=await result.json().catch(()=>({message:'সার্ভার থেকে সম্পূর্ণ উত্তর আসেনি'}));
      if(!result.ok){
        if(result.status>=400&&result.status<500&&result.status!==408&&result.status!==429){
          // Deterministic validation/authorization conflict; this request did not commit.
          current.current=null;setPendingRetry(false);
        }else setPendingRetry(true);
        throw Error(data.message||'CSV আমদানি করা যায়নি');
      }
      current.current=null;setPendingRetry(false);setPreview(null);setFileName('');
      setNotice((data.replayed?'আগের সফল আমদানি নিশ্চিত হয়েছে: ':'পণ্য আমদানি সফল: ')+data.importedCount+'টি পণ্য। নতুন barcode স্বয়ংক্রিয়ভাবে তৈরি হয়েছে।');
      try{await onImported();}
      catch{setError('পণ্য সেভ হয়েছে, কিন্তু তালিকা রিফ্রেশ হয়নি। পণ্য তালিকা আবার খুলুন।');}
    }catch(e){
      setError((e as Error).message+(current.current?' — নতুন ফাইল না দিয়ে একই অনুরোধ রিট্রাই করুন।':''));
      if(current.current)setPendingRetry(true);
    }finally{running.current=false;setBusy(false);}
  }
  return <section className="catalog-csv-import" aria-label="CSV দিয়ে পণ্য আমদানি">
    <div className="catalog-csv-header">
      <div><h3>CSV দিয়ে একসঙ্গে পণ্য যোগ করুন</h3><p>মালিকের জন্য। আগে প্রিভিউ দেখুন, তারপর সব পণ্য একসঙ্গে সেভ হবে।</p></div>
      <button type="button" className="secondary" onClick={downloadTemplate}>নমুনা CSV নিন</button>
    </div>
    <p className="catalog-csv-help">ফর্ম্যাট: name, sku, unit_price, track_stock, initial_stock, cost_price, category, unit_code (ঐচ্ছিক: PCS/KG/G/L/ML/M/CM)। initial_stock ও ক্রয়/বিক্রয়মূল্য নির্বাচিত ইউনিট অনুযায়ী; পুরোনো CSV-তে ডিফল্ট PCS। সর্বোচ্চ ২৫০টি পণ্য। ক্যাটাগরি আগে তৈরি করা থাকতে হবে। Barcode স্বয়ংক্রিয়ভাবে তৈরি হবে।</p>
    <label className="catalog-csv-file">CSV ফাইল নির্বাচন করুন
      <input type="file" accept=".csv,text/csv" disabled={busy||pendingRetry} onChange={e=>{void selectFile(e.currentTarget.files?.[0]);e.currentTarget.value='';}}/>
    </label>
    {fileName&&<small>নির্বাচিত ফাইল: {fileName}</small>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {notice&&<p className="alert success" role="status">{notice}</p>}
    {preview&&<div className="catalog-csv-preview">
      <h4>প্রিভিউ: {preview.rowCount} সারি · {preview.items.length} বৈধ</h4>
      {preview.errors.length>0&&<ul className="catalog-csv-errors">{preview.errors.slice(0,25).map((e,i)=><li key={i}>{e}</li>)}
        {preview.errors.length>25&&<li>আরও {preview.errors.length-25}টি ত্রুটি রয়েছে।</li>}</ul>}
      {!preview.errors.length&&<div className="catalog-csv-scroll"><table><thead><tr><th>পণ্য</th><th>SKU</th><th>বিক্রয় মূল্য / ইউনিট</th><th>স্টক</th></tr></thead>
        <tbody>{preview.items.slice(0,20).map((item,i)=><tr key={i}><td>{item.name}</td><td>{item.sku||'—'}</td><td>৳{(item.unitPriceMinor/100).toFixed(2)} / {UNIT_LABEL[item.unitCode??'PCS']}</td>
          <td>{item.trackStock?formatStockQuantity(item.initialStockPieces,item.unitCode??'PCS'):'বন্ধ'}</td></tr>)}</tbody></table></div>}
      {preview.items.length>20&&<small>প্রথম ২০টি দেখানো হয়েছে। সেভ হলে মোট {preview.items.length}টি আমদানি হবে।</small>}
    </div>}
    {(preview?.items.length&&!preview.errors.length||pendingRetry)&&<button type="button" className="primary" disabled={busy}
      onClick={()=>{void submitImport();}}>{busy?'আমদানি চলছে…':pendingRetry?'আগের অনুরোধ আবার চেষ্টা করুন':'আমদানি নিশ্চিত করুন ('+preview!.items.length+')'}</button>}
    <small>আমদানি চলার সময় পেজ রিফ্রেশ করবেন না। অনিশ্চিত অবস্থায় একই অনুরোধের পুনরায় চেষ্টা নিরাপদ। আগে থাকা পণ্য বা SKU নিজে থেকে পরিবর্তন করা হবে না।</small>
  </section>;
}
