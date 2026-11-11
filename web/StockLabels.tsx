import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Printer,X,Save,Settings2} from 'lucide-react';
import {
  LABEL_PRESETS,defaultLabelOptions,labelFit,printJobHtml,
  type LabelOptions,type LabelProduct,type LabelQueueItem
} from '../src/labels.js';
import './stock-labels.css';
import {formatStockQuantity} from '../shared/quantity-units.js';
import {createProductLabelsPdf} from '../src/label-pdf.js';
import {androidFileExportAvailable,shareAndroidLabelPdf} from './native-file-export.js';

type Item=LabelProduct&{active:boolean;unitCode?:string};
type Preferences=LabelOptions;
const request=async<T,>(shopId:string,method:string,path:string,body?:unknown):Promise<T>=>{
  const res=await fetch('/api/shops/'+shopId+path,{method,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await res.json().catch(()=>({message:'সার্ভার থেকে তথ্য আসেনি'}));
  if(!res.ok)throw Error(value.message||'অনুরোধ ব্যর্থ');
  return value;
};
export function StockLabels({shopId,products,onClose}:{shopId:string;products:Item[];onClose:()=>void}){
  const [opts,setOpts]=useState<LabelOptions>(defaultLabelOptions);
  const [savedOpts,setSavedOpts]=useState<LabelOptions>(defaultLabelOptions);
  const [queue,setQueue]=useState<LabelQueueItem[]>(products.map(product=>({
    product,copies:product.trackStock&&(!product.unitCode||product.unitCode==='PCS')?product.stockOnHand:1
  })));
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [showSettings,setShowSettings]=useState(false),[settingsLoaded,setSettingsLoaded]=useState(false);
  const jobSubmissionLock=useRef(false);
  // A changed print job is intentional, not a duplicate click on the preceding job.
  useEffect(()=>{jobSubmissionLock.current=false;},[opts,queue]);
  useEffect(()=>{
    setSettingsLoaded(false);
    void request<Preferences>(shopId,'GET','/label-settings').then(pref=>{
      setOpts({...defaultLabelOptions,...pref});setSavedOpts({...defaultLabelOptions,...pref});setSettingsLoaded(true);
    }).catch(e=>setError('প্রিন্ট সেটিংস লোড করা যায়নি: '+e.message));
  },[shopId]);
  const change=<K extends keyof LabelOptions>(key:K,value:LabelOptions[K])=>setOpts(p=>({...p,[key]:value}));
  const count=useMemo(()=>queue.reduce((n,x)=>n+(Number.isSafeInteger(x.copies)?x.copies:0),0),[queue]);
  const status=useMemo(()=>queue.map(item=>{
    try{return {name:item.product.name,fit:labelFit(item.product,opts)};}
    catch(e){return {name:item.product.name,error:(e as Error).message};}
  }),[queue,opts]);
  const invalid=status.filter(s=>s.error||('fit' in s&&s.fit&&!s.fit.fits));
  const countInvalid=queue.some(q=>!Number.isInteger(q.copies)||q.copies<0||q.copies>5000);
  const setCopies=(id:string,copies:number)=>setQueue(q=>q.map(x=>x.product.id===id?{...x,copies}:x));
  const generate=()=>{
    if(invalid.length||countInvalid||count<1||count>5000)throw Error('লেবেলের মাপ অথবা প্রিন্ট সংখ্যা ঠিক করুন');
    const over=queue.filter(q=>q.product.trackStock&&(!q.product.unitCode||q.product.unitCode==='PCS')&&q.copies>q.product.stockOnHand);
    if(over.length&&!window.confirm(over.map(q=>q.product.name+': স্টক '+q.product.stockOnHand+' পিস, প্রিন্ট '+q.copies+'টি').join('\n')+'\nস্টকের বেশি লেবেল প্রিন্ট করবেন? (স্টক কমবে না)'))
      return '';
    return printJobHtml(queue,opts);
  };
  function previewHtml(){
    if(jobSubmissionLock.current)return;
    jobSubmissionLock.current=true;
    setError('');setNotice('');
    try{
      const html=generate();if(!html)return;
      const target=window.open('','_blank');
      if(!target)throw Error('ব্রাউজারে পপআপ ব্লক আছে; পপআপ অনুমতি দিন');
      let printStarted=false;
      const printOnce=()=>{if(!printStarted&&!target.closed){printStarted=true;target.print();}};
      target.addEventListener('load',printOnce,{once:true});
      target.document.open();target.document.write(html);target.document.close();
      target.focus();
      setTimeout(printOnce,350);
      setNotice('HTML ফলোব্যাক প্রিন্ট: কাগজের মাপ মিলিয়ে Scale 100% রাখুন।');
    }catch(e){setError((e as Error).message);}
    finally{setTimeout(()=>{jobSubmissionLock.current=false;},1100);}
  }
  async function previewPdf(){
    if(jobSubmissionLock.current)return;
    jobSubmissionLock.current=true;
    setBusy(true);setError('');setNotice('');
    let target:Window|null=null;
    try{
      if(!generate())return;
      if(androidFileExportAvailable()){
        await shareAndroidLabelPdf(await createProductLabelsPdf(queue,opts),count);
        setNotice('Android PDF Share Menu খোলা হয়েছে। 38 mm কাগজের মাপ মিলিয়ে প্রিন্ট করুন।');
        return;
      }
      // Open synchronously on the click; otherwise browsers block a PDF tab
      // after the asynchronous Bangla text rasterization completes.
      target=window.open('','_blank');
      if(!target)throw Error('ব্রাউজারে পপআপ ব্লক আছে; PDF ডাউনলোড ব্যবহার করুন');
      const pdf=await createProductLabelsPdf(queue,opts);
      const url=URL.createObjectURL(new Blob([Uint8Array.from(pdf).buffer],{type:'application/pdf'}));
      target.location.href=url;
      target.focus();
      setTimeout(()=>URL.revokeObjectURL(url),120000);
      setNotice('Vector PDF খুলেছে। Print-এ Actual Size / 100%, সঠিক স্টিকার সাইজ নির্বাচন করুন।');
    }catch(e){
      if(target&&!target.closed)target.close();
      setError((e as Error).message);
    }finally{setBusy(false);setTimeout(()=>{jobSubmissionLock.current=false;},1100);}
  }
  async function download(){
    if(jobSubmissionLock.current)return;
    jobSubmissionLock.current=true;
    setBusy(true);setError('');
    try{
      if(!generate())return;
      const pdf=await createProductLabelsPdf(queue,opts);
      if(androidFileExportAvailable()){
        await shareAndroidLabelPdf(Uint8Array.from(pdf),count);
        setNotice('Android PDF Save/Share Menu খোলা হয়েছে।');
        return;
      }
      const url=URL.createObjectURL(new Blob([Uint8Array.from(pdf).buffer],{type:'application/pdf'}));
      const anchor=document.createElement('a');
      anchor.href=url;anchor.download='ozzyl-vector-labels-'+count+'.pdf';anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),120000);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);setTimeout(()=>{jobSubmissionLock.current=false;},1100);}
  }
  async function savePreference(){
    setError('');setNotice('');setBusy(true);
    try{
      // Invalid saved defaults should never repeatedly block quick printing.
      if(invalid.length)throw Error('সব পণ্যের জন্য প্রিন্টযোগ্য লেবেল সেটিংস দিন');
      await request(shopId,'PUT','/label-settings',opts);
      setSavedOpts({...opts});
      setNotice('এই দোকানের বারকোড ও লেবেল প্রিন্ট সেটিংস সেভ হয়েছে।');
      setShowSettings(false);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const first=queue[0];
  let previewSvg='';
  try{
    if(first){
      const fit=labelFit(first.product,opts);
      if(fit.fits){
        const html=printJobHtml([{product:first.product,copies:1}],{...opts,pageFormat:'ROLL',columns:1});
        const found=/<div class="label">([\s\S]*?)<\/div><\/body>/.exec(html);
        previewSvg=found?.[1]??'';
      }
    }
  }catch{/* Invalid sizes are already described in the warnings. */}
  // Build preview with the same renderer as print, but scoped to avoid receipt print CSS.
  return <div className="stock-modal-backdrop" role="dialog" aria-modal="true" aria-label="বারকোড ও লেবেল প্রিন্ট">
    <div className={showSettings?'stock-modal stock-modal-settings':'stock-modal stock-modal-quick'}>
      <header className="stock-modal-head"><h2>বারকোড / লেবেল প্রিন্ট</h2><button type="button" className="secondary" onClick={onClose}><X size={16}/> বন্ধ</button></header>
      {error&&<p className="alert error" role="alert">{error}</p>}
      {notice&&<p className="alert success">{notice}</p>}
      <div className="stock-label-profile">
        <div><strong>{settingsLoaded?`${opts.widthMm} × ${opts.heightMm} মিমি · ${opts.kind==='CODE128'?'Code 128':'QR'}`:'দোকানের সেটিংস লোড হচ্ছে...'}</strong>
          <small>{opts.pageFormat==='ROLL'?'থার্মাল রোল':opts.pageFormat+' শিট'} · {opts.dpi} DPI · প্রিন্টে স্টক কমবে না</small></div>
        <button type="button" className="secondary" aria-expanded={showSettings} disabled={busy} onClick={()=>{if(showSettings)setOpts(savedOpts);setShowSettings(value=>!value);}}>
          <Settings2 size={16}/>{showSettings?'সেটিংস বন্ধ':'সেটিংস পরিবর্তন'}
        </button>
      </div>
      {showSettings&&<>
      <p>দোকানের প্রিন্টার ও লেবেলের সেটিংস একবার সেভ করলেই পরের প্রিন্টে শুধু পণ্য, সংখ্যা এবং প্রিন্ট অপশন দেখা যাবে।</p>
      <div className="stock-form-grid">
        <label>কোডের ধরন<select aria-label="কোডের ধরন" value={opts.kind} onChange={e=>change('kind',e.target.value as LabelOptions['kind'])}>
          <option value="CODE128">Code 128 — বারকোড (ডিফল্ট)</option><option value="QR">QR কোড — মোবাইল</option>
        </select></label>
        <label>প্রিন্টার রেজল্যুশন<select aria-label="প্রিন্টার DPI" value={opts.dpi} onChange={e=>change('dpi',Number(e.target.value) as 203|300)}>
          <option value={203}>২০৩ DPI (সরু বার ২ ডট)</option><option value={300}>৩০০ DPI (সরু বার ৩ ডট)</option>
        </select></label>
        <label>লেবেলের মাপ<select aria-label="লেবেলের মাপ" value={LABEL_PRESETS.some(p=>p.widthMm===opts.widthMm&&p.heightMm===opts.heightMm)?opts.widthMm+'x'+opts.heightMm:'CUSTOM'} onChange={e=>{
          const [w,h]=e.target.value.split('x').map(Number);if(w&&h)setOpts(p=>({...p,widthMm:w,heightMm:h}));
        }}>{LABEL_PRESETS.map(p=><option key={p.widthMm+'x'+p.heightMm} value={p.widthMm+'x'+p.heightMm}>{p.widthMm} × {p.heightMm} মিমি</option>)}<option value="CUSTOM">নিজের মাপ (Custom)</option></select></label>
        <label>কাগজ / শিট<select aria-label="লেবেল কাগজ" value={opts.pageFormat} onChange={e=>setOpts(p=>({...p,pageFormat:e.target.value as LabelOptions['pageFormat'],columns:e.target.value==='ROLL'?1:p.columns}))}>
          <option value="ROLL">থার্মাল রোল — প্রতি পৃষ্ঠায় ১টি</option><option value="A4">A4 স্টিকার শিট</option><option value="A5">A5 স্টিকার শিট</option>
        </select></label>
        <label>প্রস্থ (মিমি)<input aria-label="লেবেল প্রস্থ" type="number" min={20} max={150} step=".5" value={opts.widthMm} onChange={e=>change('widthMm',Number(e.target.value))}/></label>
        <label>উচ্চতা (মিমি)<input aria-label="লেবেল উচ্চতা" type="number" min={15} max={150} step=".5" value={opts.heightMm} onChange={e=>change('heightMm',Number(e.target.value))}/></label>
        <label>লেবেল ফাঁক (মিমি)<input type="number" min={0} max={15} step=".5" value={opts.gapMm} onChange={e=>change('gapMm',Number(e.target.value))}/></label>
        <label>মার্জিন (মিমি)<input type="number" min={0} max={12} step=".5" value={opts.marginMm} onChange={e=>change('marginMm',Number(e.target.value))}/></label>
        {opts.pageFormat!=='ROLL'&&<label>কলাম<input type="number" min={1} max={8} step={1} value={opts.columns} onChange={e=>change('columns',Number(e.target.value))}/></label>}
      </div>
      <div className="stock-label-toggles">
        <label><input type="checkbox" checked={opts.showTitle} onChange={e=>change('showTitle',e.target.checked)}/> পণ্যের নাম</label>
        <label><input type="checkbox" checked={opts.showPrice} onChange={e=>change('showPrice',e.target.checked)}/> বিক্রয় মূল্য</label>
        <label><input type="checkbox" checked={opts.showSku} onChange={e=>change('showSku',e.target.checked)}/> SKU</label>
      </div>
      </>}
      <div className="stock-queue"><strong>লেবেল ব্যাচ</strong>
        {queue.map(q=><label key={q.product.id} className="stock-queue-line"><span>{q.product.name}<small>{q.product.barcodeCode} · {q.product.trackStock?'স্টক '+formatStockQuantity(q.product.stockOnHand,q.product.unitCode??'PCS'):'স্টক ট্র্যাক হয় না'}</small></span>
          <input aria-label={q.product.name+' লেবেল সংখ্যা'} type="number" min="0" max="5000" step="1" value={q.copies} onChange={e=>setCopies(q.product.id,Number(e.target.value))}/>
        </label>)}
      </div>
      {invalid.map((s,i)=><p className="alert error" key={i}>{s.name}: {s.error??('fit' in s?s.fit?.reason:'')}</p>)}
      <p><strong>মোট {count}টি লেবেল</strong> · আকার {opts.widthMm} × {opts.heightMm} মিমি। ব্রাউজারের Print/PDF এবং প্রিন্টার ড্রাইভারে একই মাপ বেছে নিন; Scale 100% রাখুন।</p>
      <details className="stock-print-guidance">
        <summary>বারকোড স্ক্যান না হলে প্রিন্ট পরীক্ষা</summary>
        <p>Print scale 100%, Fit-to-page বন্ধ, প্রিন্টার DPI ও স্টিকার মাপ একই রাখুন। থার্মাল darkness খুব বেশি বা কম নয়, print speed কমিয়ে পরীক্ষা করুন। বারকোডের দুই পাশে সাদা জায়গা রাখুন। ৩৮ মিমি ও ২০৩ DPI-তে Code 128-এর সরু বার ২ ডট; DPI বদলে ৩০০ লিখলেই ২০৩ DPI প্রিন্টার ভালো হবে না।</p>
        <p>{opts.kind==='QR'?'QR পড়তে 2D ইমেজ স্ক্যানার দরকার; সাধারণ 1D লেজার স্ক্যানারে Code 128 বেছে নিন।':'Code 128-এর জন্য USB HID scanner ও Enter suffix ব্যবহার করুন; সাধারণ 1D স্ক্যানার QR পড়তে পারে না।'}</p>
      </details>
      {showSettings&&first&&<div className="stock-preview-panel"><strong>প্রথম লেবেলের প্রকৃত মাপের প্রিভিউ</strong><div className="stock-true-size" style={{width:opts.widthMm+'mm',height:opts.heightMm+'mm',padding:opts.marginMm+'mm'}}>
        {previewSvg?<div className="stock-preview-content" dangerouslySetInnerHTML={{__html:previewSvg}}/>:<span>এই মাপে স্ক্যানযোগ্য কোড ফিট হচ্ছে না</span>}
      </div></div>}
      <div className="stock-modal-actions">
        {showSettings&&<button type="button" className="secondary" disabled={busy||!settingsLoaded} onClick={()=>void savePreference()}><Save size={16}/> দোকানের সেটিংস সেভ করুন</button>}
        <button type="button" className="secondary" disabled={!settingsLoaded||busy||count<1||count>5000||!!invalid.length||countInvalid} onClick={previewHtml}>HTML প্রিন্ট (ফলোব্যাক)</button>
        <button type="button" className="secondary" disabled={!settingsLoaded||busy||count<1||count>5000||!!invalid.length||countInvalid} onClick={()=>void download()}>PDF ডাউনলোড</button>
        <button type="button" className="primary" disabled={!settingsLoaded||busy||count<1||count>5000||!!invalid.length||countInvalid} onClick={()=>void previewPdf()}><Printer size={16}/> Vector PDF প্রিন্ট ({count})</button>
      </div>
    </div>
  </div>;
}

