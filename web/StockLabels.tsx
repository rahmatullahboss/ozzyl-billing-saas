import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Printer,X,Save,Settings2} from 'lucide-react';
import {
  LABEL_PRESETS,defaultLabelOptions,labelFit,printJobHtml,
  type LabelOptions,type LabelProduct,type LabelQueueItem
} from '../src/labels.js';
import './stock-labels.css';
import {formatStockQuantity} from '../shared/quantity-units.js';
import {createProductLabelsPdf} from '../src/label-pdf.js';
import {useLanguage} from './i18n.js';
import {androidFileExportAvailable,shareAndroidLabelPdf} from './native-file-export.js';
import {readShopLabelProfiles,saveShopLabelProfiles,upsertLabelProfile,type NamedLabelProfile} from './retail/label-profiles.js';
import {activeSellingUnits,labelProductForSellingUnit,type SellingUnitView} from './commerce/selling-unit-presentation.js';

type Item=LabelProduct&{active:boolean;sellingUnits?:SellingUnitView[]};
type Preferences=LabelOptions;
const request=async<T,>(shopId:string,method:string,path:string,body?:unknown):Promise<T>=>{
  const res=await fetch('/api/shops/'+shopId+path,{method,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const value=await res.json().catch(()=>({message:'সার্ভার থেকে তথ্য আসেনি'}));
  if(!res.ok)throw Error(value.message||'অনুরোধ ব্যর্থ');
  return value;
};
export function StockLabels({shopId,products,onClose}:{shopId:string;products:Item[];onClose:()=>void}){
  const {t,number}=useLanguage();
  const [opts,setOpts]=useState<LabelOptions>(defaultLabelOptions);
  const [savedOpts,setSavedOpts]=useState<LabelOptions>(defaultLabelOptions);
  const [queue,setQueue]=useState<LabelQueueItem[]>(products.map(product=>({
    product,copies:product.trackStock&&(!product.unitCode||product.unitCode==='PCS')?product.stockOnHand:1
  })));
  const [unitByProduct,setUnitByProduct]=useState<Record<string,string>>({});
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [showSettings,setShowSettings]=useState(false),[settingsLoaded,setSettingsLoaded]=useState(false);
  const [profiles,setProfiles]=useState<NamedLabelProfile[]>([]);
  const [profileName,setProfileName]=useState(''),[chosenProfile,setChosenProfile]=useState('');
  useEffect(()=>{setProfiles(readShopLabelProfiles(shopId));setProfileName('');setChosenProfile('');},[shopId]);
  const jobSubmissionLock=useRef(false);
  // A changed print job is intentional, not a duplicate click on the preceding job.
  useEffect(()=>{jobSubmissionLock.current=false;},[opts,queue]);
  useEffect(()=>{
    setSettingsLoaded(false);
    void request<Preferences>(shopId,'GET','/label-settings').then(pref=>{
      setOpts({...defaultLabelOptions,...pref});setSavedOpts({...defaultLabelOptions,...pref});setSettingsLoaded(true);
    }).catch(e=>setError(t('labels.loadError')+': '+e.message));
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
  const setLabelUnit=(productId:string,unitId:string)=>{
    try{
      const original=products.find(p=>p.id===productId);
      if(!original)throw Error('Product is no longer available for label printing');
      const profile=activeSellingUnits(original).find(unit=>unit.id===unitId);
      if(unitId&&!profile)throw Error('Selected unit is unavailable');
      const printable=profile?labelProductForSellingUnit(original,profile):original;
      // One label per selected pack is the safe default. Printing never moves stock.
      setQueue(current=>current.map(item=>item.product.id===productId?
        {...item,product:printable,copies:unitId?1:item.copies}:item));
      setUnitByProduct(current=>({...current,[productId]:unitId}));
      setError('');
    }catch(e){setError((e as Error).message);}
  };
  const generate=()=>{
    if(invalid.length||countInvalid||count<1||count>5000)throw Error(t('labels.invalid'));
    const over=queue.filter(q=>q.product.trackStock&&(!q.product.unitCode||q.product.unitCode==='PCS')&&q.copies>q.product.stockOnHand);
    if(over.length&&!window.confirm(over.map(q=>q.product.name+': '+t('labels.stock')+' '+number(q.product.stockOnHand)+' '+t('pi.pieces')+', '+t('labels.total')+' '+number(q.copies)).join('\n')+'\n'+t('labels.overStock')))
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
      if(!target)throw Error(t('labels.popup'));
      let printStarted=false;
      const printOnce=()=>{if(!printStarted&&!target.closed){printStarted=true;target.print();}};
      target.addEventListener('load',printOnce,{once:true});
      target.document.open();target.document.write(html);target.document.close();
      target.focus();
      setTimeout(printOnce,350);
      setNotice(t('labels.htmlNotice'));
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
        setNotice('Android PDF Share Menu খোলা হয়েছে। '+opts.widthMm+' × '+opts.heightMm+' mm কাগজের মাপ মিলিয়ে প্রিন্ট করুন।');
        return;
      }
      // Open synchronously on the click; otherwise browsers block a PDF tab
      // after the asynchronous Bangla text rasterization completes.
      target=window.open('','_blank');
      if(!target)throw Error(t('labels.pdfPopup'));
      const pdf=await createProductLabelsPdf(queue,opts);
      const url=URL.createObjectURL(new Blob([Uint8Array.from(pdf).buffer],{type:'application/pdf'}));
      target.location.href=url;
      target.focus();
      setTimeout(()=>URL.revokeObjectURL(url),120000);
      setNotice(t('labels.pdfNotice'));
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
      if(invalid.length)throw Error(t('labels.saveInvalid'));
      await request(shopId,'PUT','/label-settings',opts);
      setSavedOpts({...opts});
      setNotice(t('labels.saved'));
      setShowSettings(false);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  function saveNamedProfile(){
    setError('');setNotice('');
    try{
      if(invalid.length)throw Error(t('labels.saveInvalid'));
      const next=upsertLabelProfile(profiles,profileName,opts);
      saveShopLabelProfiles(shopId,next);setProfiles(next);
      setChosenProfile(next[next.length-1].name);setProfileName('');
      setNotice('এই ডিভাইসে প্রিন্ট টেমপ্লেট সেভ হয়েছে। দোকানের ডিফল্ট সেটিংস বদলায়নি।');
    }catch(e){setError((e as Error).message);}
  }
  function loadNamedProfile(){
    const saved=profiles.find(p=>p.name===chosenProfile);
    if(!saved)return;
    setOpts({...saved.options});setError('');setNotice('টেমপ্লেট লোড হয়েছে। প্রিন্টের আগে প্রিভিউ যাচাই করুন।');
  }
  function deleteNamedProfile(){
    const next=profiles.filter(p=>p.name!==chosenProfile);
    try{saveShopLabelProfiles(shopId,next);setProfiles(next);setChosenProfile('');setNotice('এই ডিভাইস থেকে টেমপ্লেট মুছে গেছে।');}
    catch(e){setError((e as Error).message);}
  }
  async function calibrationPrint(){
    if(jobSubmissionLock.current||!first)return;
    const single=[{product:first.product,copies:1}];
    let target:Window|null=null;
    jobSubmissionLock.current=true;setBusy(true);setError('');setNotice('');
    try{
      if(!labelFit(first.product,opts).fits)throw Error('বারকোডটি কাগজে ফিট হচ্ছে না; আগে মাপ ঠিক করুন');
      if(!androidFileExportAvailable()){
        target=window.open('','_blank');if(!target)throw Error(t('labels.pdfPopup'));
      }
      const pdf=await createProductLabelsPdf(single,opts);
      if(androidFileExportAvailable())await shareAndroidLabelPdf(pdf,1);
      else{
        const url=URL.createObjectURL(new Blob([Uint8Array.from(pdf).buffer],{type:'application/pdf'}));
        target!.location.href=url;target!.focus();
        setTimeout(()=>URL.revokeObjectURL(url),120000);
      }
      setNotice('টেস্ট লেবেল: ১০০%/Actual Size-এ '+opts.widthMm+'×'+opts.heightMm+' mm প্রিন্ট করে বারকোড তিনবার স্ক্যান করুন। সঠিক পণ্য না এলে প্রিন্টার DPI, বারকোডের মাপ ও স্কেল যাচাই করুন।');
    }catch(e){if(target&&!target.closed)target.close();setError((e as Error).message);}
    finally{setBusy(false);setTimeout(()=>{jobSubmissionLock.current=false;},1100);}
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
  return <div className="stock-modal-backdrop" role="dialog" aria-modal="true" aria-label={t('labels.title')}>
    <div className={showSettings?'stock-modal stock-modal-settings':'stock-modal stock-modal-quick'}>
      <header className="stock-modal-head"><h2>{t('labels.title')}</h2><button type="button" className="secondary" onClick={onClose}><X size={16}/> {t('labels.close')}</button></header>
      {error&&<p className="alert error" role="alert">{error}</p>}
      {notice&&<p className="alert success">{notice}</p>}
      <div className="stock-label-profile">
        <div><strong>{settingsLoaded?`${opts.widthMm} × ${opts.heightMm} ${t('labels.mm')} · ${opts.kind==='CODE128'?'Code 128':opts.kind}`:t('labels.loading')}</strong>
          <small>{opts.pageFormat==='ROLL'?t('labels.roll'):opts.pageFormat+' '+t('labels.sheet')} · {opts.dpi} DPI · {t('labels.noStockDeduction')}</small></div>
        <button type="button" className="secondary" aria-expanded={showSettings} disabled={busy} onClick={()=>{if(showSettings)setOpts(savedOpts);setShowSettings(value=>!value);}}>
          <Settings2 size={16}/>{t(showSettings?'labels.settingsClose':'labels.settingsOpen')}
        </button>
      </div>
      {showSettings&&<>
      <p>{t('labels.settingsHelp')}</p>
      <div className="stock-named-profiles">
        <strong>সংরক্ষিত প্রিন্টার টেমপ্লেট (শুধু এই ডিভাইস)</strong>
        <div className="stock-named-profile-controls">
          <select aria-label="সেভ করা প্রিন্ট টেমপ্লেট" value={chosenProfile} onChange={e=>setChosenProfile(e.target.value)}>
            <option value="">টেমপ্লেট বেছে নিন</option>
            {profiles.map(profile=><option key={profile.name} value={profile.name}>{profile.name}</option>)}
          </select>
          <button type="button" className="secondary" disabled={!chosenProfile||busy} onClick={loadNamedProfile}>লোড</button>
          <button type="button" className="secondary" disabled={!chosenProfile||busy} onClick={deleteNamedProfile}>মুছুন</button>
        </div>
        <div className="stock-named-profile-controls">
          <input aria-label="নতুন প্রিন্ট টেমপ্লেটের নাম" maxLength={40} placeholder="যেমন: 38mm Printer" value={profileName} onChange={e=>setProfileName(e.target.value)}/>
          <button type="button" className="secondary" disabled={busy||!profileName.trim()} onClick={saveNamedProfile}>টেমপ্লেট সেভ</button>
        </div>
      </div>
      <div className="stock-form-grid">
        <label>{t('labels.kind')}<select aria-label={t('labels.kind')} value={opts.kind} onChange={e=>change('kind',e.target.value as LabelOptions['kind'])}>
          <option value="CODE128">{t('labels.code128')}</option><option value="QR">{t('labels.qr')}</option>
          <option value="EAN13">EAN-13 (প্যাকেট)</option><option value="EAN8">EAN-8 (প্যাকেট)</option><option value="UPCA">UPC-A (প্যাকেট)</option>
        </select></label>
        <label>{t('labels.resolution')}<select aria-label="প্রিন্টার DPI" value={opts.dpi} onChange={e=>change('dpi',Number(e.target.value) as 203|300)}>
          <option value={203}>{t('labels.dpi203')}</option><option value={300}>{t('labels.dpi300')}</option>
        </select></label>
        <label>{t('labels.size')}<select aria-label={t('labels.size')} value={LABEL_PRESETS.some(p=>p.widthMm===opts.widthMm&&p.heightMm===opts.heightMm)?opts.widthMm+'x'+opts.heightMm:'CUSTOM'} onChange={e=>{
          const [w,h]=e.target.value.split('x').map(Number);if(w&&h)setOpts(p=>({...p,widthMm:w,heightMm:h}));
        }}>{LABEL_PRESETS.map(p=><option key={p.widthMm+'x'+p.heightMm} value={p.widthMm+'x'+p.heightMm}>{p.widthMm} × {p.heightMm} {t('labels.mm')}</option>)}<option value="CUSTOM">{t('labels.custom')}</option></select></label>
        <label>{t('labels.paper')}<select aria-label={t('labels.paper')} value={opts.pageFormat} onChange={e=>setOpts(p=>({...p,pageFormat:e.target.value as LabelOptions['pageFormat'],columns:e.target.value==='ROLL'?1:p.columns}))}>
          <option value="ROLL">{t('labels.rollOne')}</option><option value="A4">{t('labels.a4')}</option><option value="A5">{t('labels.a5')}</option>
        </select></label>
        <label>{t('labels.width')}<input aria-label={t('labels.width')} type="number" min={20} max={150} step=".5" value={opts.widthMm} onChange={e=>change('widthMm',Number(e.target.value))}/></label>
        <label>{t('labels.height')}<input aria-label={t('labels.height')} type="number" min={15} max={150} step=".5" value={opts.heightMm} onChange={e=>change('heightMm',Number(e.target.value))}/></label>
        <label>{t('labels.gap')}<input type="number" min={0} max={15} step=".5" value={opts.gapMm} onChange={e=>change('gapMm',Number(e.target.value))}/></label>
        <label>{t('labels.margin')}<input type="number" min={0} max={12} step=".5" value={opts.marginMm} onChange={e=>change('marginMm',Number(e.target.value))}/></label>
        {opts.pageFormat!=='ROLL'&&<label>{t('labels.columns')}<input type="number" min={1} max={8} step={1} value={opts.columns} onChange={e=>change('columns',Number(e.target.value))}/></label>}
      </div>
      <div className="stock-label-toggles">
        <label><input type="checkbox" checked={opts.showTitle} onChange={e=>change('showTitle',e.target.checked)}/> {t('labels.name')}</label>
        <label><input type="checkbox" checked={opts.showPrice} onChange={e=>change('showPrice',e.target.checked)}/> {t('labels.price')}</label>
        <label><input type="checkbox" checked={opts.showSku} onChange={e=>change('showSku',e.target.checked)}/> SKU</label>
      </div>
      </>}
      <div className="stock-queue"><strong>{t('labels.batch')}</strong>
        {queue.map(q=>{
          const source=products.find(p=>p.id===q.product.id);
          const unitProfiles=source?activeSellingUnits(source):[];
          return <div key={q.product.id} className="stock-queue-line"><span>{q.product.name}<small>{q.product.barcodeCode} · {q.product.trackStock?t('labels.stock')+' '+formatStockQuantity(q.product.stockOnHand,q.product.unitCode??'PCS'):t('labels.untracked')}</small>
            {unitProfiles.length>1&&<select aria-label={q.product.name+' label selling unit'} value={unitByProduct[q.product.id]??''}
              onChange={e=>setLabelUnit(q.product.id,e.target.value)}>
              <option value="">Original product label</option>
              {unitProfiles.map(profile=><option key={profile.id} value={profile.id} disabled={!profile.barcodeCode}>
                {profile.label} · {profile.barcodeCode?'unit barcode':'barcode not configured'}
              </option>)}
            </select>}
          </span>
          <input aria-label={q.product.name+' '+t('labels.copies')} type="number" min="0" max="5000" step="1" value={q.copies} onChange={e=>setCopies(q.product.id,Number(e.target.value))}/>
          </div>;
        })}
      </div>
      {invalid.map((s,i)=><p className="alert error" key={i}>{s.name}: {s.error??('fit' in s?s.fit?.reason:'')}</p>)}
      <p><strong>{t('labels.total')} {number(count)} {t('labels.count')}</strong> · {t('labels.size')} {opts.widthMm} × {opts.heightMm} {t('labels.mm')}. {t('labels.printHelp')}</p>
      <details className="stock-print-guidance">
        <summary>{t('labels.scanningHelp')}</summary>
        <p>{t('labels.scanningRules')}</p>
        <p>{t(opts.kind==='QR'?'labels.qrRules':'labels.barRules')}</p>
      </details>
      {showSettings&&first&&<div className="stock-preview-panel"><strong>{t('labels.preview')}</strong>
        <p>প্রিন্টার ক্যালিব্রেশন: ড্রাইভারে একই মাপ নির্বাচন করুন, Scaling = 100% / Actual Size, কোনো Fit to Page নয়।</p>
        <button type="button" className="secondary" disabled={busy||!settingsLoaded||invalid.length>0} onClick={()=>void calibrationPrint()}>১টি টেস্ট লেবেল প্রিন্ট / স্ক্যান চেক</button>
        <div className="stock-true-size" style={{width:opts.widthMm+'mm',height:opts.heightMm+'mm',padding:opts.marginMm+'mm'}}>
        {previewSvg?<div className="stock-preview-content" dangerouslySetInnerHTML={{__html:previewSvg}}/>:<span>{t('labels.noFit')}</span>}
      </div></div>}
      <div className="stock-modal-actions">
        {showSettings&&<button type="button" className="secondary" disabled={busy||!settingsLoaded} onClick={()=>void savePreference()}><Save size={16}/> {t('labels.save')}</button>}
        <button type="button" className="secondary" disabled={!settingsLoaded||busy||count<1||count>5000||!!invalid.length||countInvalid} onClick={previewHtml}>{t('labels.html')}</button>
        <button type="button" className="secondary" disabled={!settingsLoaded||busy||count<1||count>5000||!!invalid.length||countInvalid} onClick={()=>void download()}>{t('labels.pdf')}</button>
        <button type="button" className="primary" disabled={!settingsLoaded||busy||count<1||count>5000||!!invalid.length||countInvalid} onClick={()=>void previewPdf()}><Printer size={16}/> {t('labels.printPdf')} ({number(count)})</button>
      </div>
    </div>
  </div>;
}

