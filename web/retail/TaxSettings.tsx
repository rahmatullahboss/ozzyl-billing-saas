import React,{useEffect,useState} from 'react';
import {formatBDT} from '../../src/money.js';
import './tax-settings.css';
import {useLanguage} from '../i18n.js';

type Policy={enabled:boolean;configuredEnabled:boolean;rateBps:number;policyVersion:string;activationAvailable:boolean;calculationMode:'EXCLUSIVE'};
type Quote={subtotalMinor:number;taxMinor:number;totalMinor:number;rateBps:number;requiresConfirmation:boolean};
const percent=(bps:number)=>`${Math.floor(bps/100)}.${String(bps%100).padStart(2,'0')}`;
function parsePercent(value:string):number|null{
  if(!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/.test(value))return null;
  const [whole,fract='']=value.split('.');
  const bps=Number(whole)*100+Number(fract.padEnd(2,'0')||'0');
  return bps<=10000?bps:null;
}
const headers={'content-type':'application/json','x-ozzyl-client':'1'};

export function TaxSettings({shopId}:{shopId:string}){
  const {t}=useLanguage();
  const [policy,setPolicy]=useState<Policy|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [rate,setRate]=useState('0.00');
  const [preview,setPreview]=useState<Quote|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  async function api(path:string,init?:RequestInit){
    let response:Response;
    try{
      response=await fetch('/api/shops/'+encodeURIComponent(shopId)+path,
        {credentials:'same-origin',headers,...init});
    }catch{throw new Error(t('tax.requestFailed'));}
    const data=await response.json().catch(()=>({}));
    if(!response.ok){
      // API-provided text may be English, Bengali or an internal diagnostic.
      // Present only approved localized labels, never arbitrary data.message.
      if(response.status===401||response.status===403)
        throw new Error(t('tax.permissionError'));
      if(response.status===409 && data?.code==='TAX_ACTIVATION_BLOCKED')
        throw new Error(t('tax.activation'));
      throw new Error(t('tax.requestFailed'));
    }
    return data;
  }
  useEffect(()=>{
    let disposed=false;
    setPolicy(null);setPreview(null);setError('');
    api('/tax-policy').then((p:Policy)=>{
      if(disposed)return;
      setPolicy(p);setEnabled(p.enabled);setRate(percent(p.rateBps));
    }).catch((e:Error)=>{if(!disposed)setError(e.message);});
    return ()=>{disposed=true;};
  },[shopId]);
  const rateBps=parsePercent(rate);
  const hasUnsavedChanges=!!policy&&(enabled!==policy.enabled||rateBps!==policy.rateBps);
  async function save(){
    if(rateBps===null){setError(t('tax.errorRate'));return;}
    setBusy(true);setError('');setMessage('');
    try{
      const p=await api('/tax-policy',{method:'PUT',body:JSON.stringify({enabled,rateBps})}) as Policy;
      setPolicy(p);setEnabled(p.enabled);setRate(percent(p.rateBps));setPreview(null);
      setMessage(t('tax.saved'));
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function showPreview(){
    setBusy(true);setError('');setMessage('');
    try{
      const q=await api('/tax/preview',{method:'POST',body:JSON.stringify({
        lines:[{description:t('tax.example'),quantity:'1',unitPriceMinor:10000}]
      })}) as Quote;
      setPreview(q);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="retail-tax-settings" aria-label={t('tax.title')}>
    <header><h2>{t('tax.title')}</h2><p>{t('tax.disclaimer')}</p></header>
    {!policy&&!error&&<p role="status">{t('tax.loading')}</p>}
    {policy&&<>
      {!policy.activationAvailable&&<p className="tax-notice" role="status">{t('tax.activation')}</p>}
      <label className="tax-switch"><input type="checkbox" checked={enabled} disabled={busy||!policy.activationAvailable} onChange={e=>{setEnabled(e.target.checked);setPreview(null);}}/> {t('tax.toggle')}</label>
      <label className="tax-rate">{t('tax.rate')}<input inputMode="decimal" type="text" value={rate} disabled={busy} onChange={e=>{setRate(e.target.value);setPreview(null);}} aria-describedby="tax-rate-help"/></label>
      <small id="tax-rate-help">{t('tax.rateHelp')}</small>
      <p>{t('tax.calc')}</p>
      <div className="tax-actions"><button type="button" onClick={save} disabled={busy||rateBps===null||(!policy.activationAvailable&&enabled)}>{t('tax.save')}</button>
        <button className="tax-secondary" type="button" onClick={showPreview} disabled={busy||hasUnsavedChanges}>{t('tax.preview')}</button></div>
      {hasUnsavedChanges&&<small>{t('tax.saveFirst')}</small>}
      {preview&&<dl className="tax-preview"><div><dt>{t('tax.subtotal')}</dt><dd>{formatBDT(preview.subtotalMinor)}</dd></div><div><dt>{t('tax.title')} ({percent(preview.rateBps)}%)</dt><dd>{formatBDT(preview.taxMinor)}</dd></div><div><dt>{t('tax.total')}</dt><dd>{formatBDT(preview.totalMinor)}</dd></div></dl>}
    </>}
    {message&&<p className="tax-success" role="status">{message}</p>}
    {error&&<p className="tax-error" role="alert">{error}</p>}
  </section>;
}
export default TaxSettings;
