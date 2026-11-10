import {useRef,useState} from 'react';
import {exampleCsv,previewCsv,type CsvPreview,type ImportCategory,type ImportItem} from './catalog-import-csv.js';
import './catalog-import.css';
import {formatStockQuantity,UNIT_LABEL} from '../../shared/quantity-units.js';
import {useLanguage} from '../i18n.js';

type PendingImport={key:string;body:{items:ImportItem[]}};
export function ProductCsvImport({shopId,categories,onImported}:{
  shopId:string;categories:ImportCategory[];onImported:()=>void|Promise<void>
}){
  const {t,number}=useLanguage();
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
    if(current.current){setError(t('csv.uncertain'));return;}
    setPreview(null);setNotice('');setError('');setFileName(file.name);
    if(file.size>180_000){setError(t('csv.size'));return;}
    try{
      const result=previewCsv(await file.text(),categories);
      setPreview(result);
      if(result.errors.length)setError(t('csv.invalid'));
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
      setNotice(t(data.replayed?'csv.replayed':'csv.success')+' '+number(data.importedCount)+' '+t('csv.newBarcode'));
      try{await onImported();}
      catch{setError(t('csv.refreshFailed'));}
    }catch(e){
      setError((e as Error).message+(current.current?' — '+t('csv.retrySame'):''));
      if(current.current)setPendingRetry(true);
    }finally{running.current=false;setBusy(false);}
  }
  return <section className="catalog-csv-import" aria-label={t('catalog.importCsv')}>
    <div className="catalog-csv-header">
      <div><h3>{t('csv.title')}</h3><p>{t('csv.help')}</p></div>
      <button type="button" className="secondary" onClick={downloadTemplate}>{t('csv.template')}</button>
    </div>
    <p className="catalog-csv-help">{t('csv.format')}</p>
    <label className="catalog-csv-file">{t('csv.select')}
      <input type="file" accept=".csv,text/csv" disabled={busy||pendingRetry} onChange={e=>{void selectFile(e.currentTarget.files?.[0]);e.currentTarget.value='';}}/>
    </label>
    {fileName&&<small>{t('csv.selected')}: {fileName}</small>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {notice&&<p className="alert success" role="status">{notice}</p>}
    {preview&&<div className="catalog-csv-preview">
      <h4>{t('csv.preview')}: {number(preview.rowCount)} {t('csv.rows')} · {number(preview.items.length)} {t('csv.valid')}</h4>
      {preview.errors.length>0&&<ul className="catalog-csv-errors">{preview.errors.slice(0,25).map((e,i)=><li key={i}>{e}</li>)}
        {preview.errors.length>25&&<li>{number(preview.errors.length-25)} {t('csv.moreErrors')}</li>}</ul>}
      {!preview.errors.length&&<div className="catalog-csv-scroll"><table><thead><tr><th>{t('csv.product')}</th><th>SKU</th><th>{t('csv.pricePerUnit')}</th><th>{t('csv.stock')}</th></tr></thead>
        <tbody>{preview.items.slice(0,20).map((item,i)=><tr key={i}><td>{item.name}</td><td>{item.sku||'—'}</td><td>৳{(item.unitPriceMinor/100).toFixed(2)} / {UNIT_LABEL[item.unitCode??'PCS']}</td>
          <td>{item.trackStock?formatStockQuantity(item.initialStockPieces,item.unitCode??'PCS'):t('csv.disabled')}</td></tr>)}</tbody></table></div>}
      {preview.items.length>20&&<small>{t('csv.first20')} {number(preview.items.length)} {t('csv.willImport')}</small>}
    </div>}
    {(preview?.items.length&&!preview.errors.length||pendingRetry)&&<button type="button" className="primary" disabled={busy}
      onClick={()=>{void submitImport();}}>{busy?t('csv.busy'):pendingRetry?t('csv.retry'):t('csv.confirm')+' ('+number(preview!.items.length)+')'}</button>}
    <small>{t('csv.safety')}</small>
  </section>;
}
