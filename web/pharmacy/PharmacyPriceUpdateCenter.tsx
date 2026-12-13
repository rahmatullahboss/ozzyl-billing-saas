import React,{useEffect,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
import type {MedicinePricePreview} from '../../src/pharmacy/price-refresh-preview.mjs';
import './price-update-center.css';
type Preview=MedicinePricePreview&{input_sha256:string};
type RequestBody={csv:string;publicationId:string;inputSha:string;previewSha:string;evidenceReference:string;expected:{source:string;source_key:string;previous_mrp_minor:string|null}[]};
type Publication={id:string;evidence_reference:string;changed_count:number;proposed_count:number;recorded_at:string};
type Revision={reference_id:string;brand_name:string;strength:string;pack_size:string|null;previous_mrp_minor:string|null;new_mrp_minor:string};
type History<T>={items:T[];total:number;offset:number;limit:number};
const base='/api/platform/medicine-prices';
const money=(v:string|null)=>v===null?'—':'৳'+(BigInt(v)/100n).toString()+'.'+(BigInt(v)%100n).toString().padStart(2,'0');
async function api(path:string,body?:unknown){
 const response=await fetch(base+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
  headers:{'x-ozzyl-client':'1',Accept:'application/json',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const value=await response.json().catch(()=>null);
 if(!response.ok)throw Object.assign(Error(value?.message??'Request failed'),{status:response.status});
 return value;
}
const template='source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor\r\n';
export function PharmacyPriceUpdateCenter(){
 const {language}=useLanguage(),bn=language==='bn';
 const l=(b:string,e:string)=>bn?b:e;
 const [csv,setCsv]=useState(''),[fileName,setFileName]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [evidence,setEvidence]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState<RequestBody|null>(null);
 const [history,setHistory]=useState<History<Publication>|null>(null),[detail,setDetail]=useState<History<Revision>|null>(null);
 const [selected,setSelected]=useState<Publication|null>(null),[page,setPage]=useState(0),[allRows,setAllRows]=useState(false);
 const alive=useRef(true),lock=useRef(false),fileEpoch=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 async function work(fn:()=>Promise<void>){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{await fn();}catch(e){if(alive.current)setError((e as Error).message||l('অনুরোধ সফল হয়নি।','Request failed.'));}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 function reset(){setPreview(null);setConfirm(false);setPage(0);setAllRows(false);setNotice('');setError('');}
 async function choose(file:File|null){
  const epoch=++fileEpoch.current;reset();setCsv('');setFileName('');setEvidence('');
  if(!file)return;
  if(file.size>1_000_000||!file.name.toLowerCase().endsWith('.csv')){setError(l('সর্বোচ্চ ১ MB UTF-8 CSV দিন।','Choose a UTF-8 CSV up to 1 MB.'));return;}
  try{const value=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   if(alive.current&&epoch===fileEpoch.current){setCsv(value);setFileName(file.name);}
  }catch{if(alive.current&&epoch===fileEpoch.current)setError(l('UTF-8 CSV পড়া যায়নি।','Invalid UTF-8 CSV.'));}
 }
 function downloadTemplate(){
  const url=URL.createObjectURL(new Blob(['\uFEFF'+template],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='medicine-price-template.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function loadHistory(offset=0){
  const result=await api('/history?offset='+offset+'&limit=20') as History<Publication>;
  if(alive.current){setHistory(result);setDetail(null);setSelected(null);}
 }
 async function viewDetail(pub:Publication,offset=0){
  const result=await api('/history?publicationId='+encodeURIComponent(pub.id)+'&offset='+offset+'&limit=50') as History<Revision>;
  if(alive.current){setSelected(pub);setDetail(result);}
 }
 async function send(body:RequestBody){
  setPending(body);
  await work(async()=>{
   try{
    const result=await api('/publish',body);
    if(result?.publicationId!==body.publicationId||!Number.isInteger(result?.changedCount)||result.changedCount<1||result.referenceOnly!==true)throw Error(l('প্রকাশের ফল যাচাই করা যায়নি। একই অনুরোধ Retry করুন।','Receipt could not be verified. Retry the same request.'));
    if(!alive.current)return;
    setPending(null);reset();setCsv('');setFileName('');setEvidence('');
    setNotice(l('প্রকাশ সফল: ','Published: ')+result.changedCount+l('টি মূল্যের পরিবর্তন।',' price changes.'));
    try{await loadHistory();}catch{if(alive.current)setError(l('প্রকাশ সফল, কিন্তু ইতিহাস লোড হয়নি।','Published, but history could not be loaded.'));}
   }catch(e){
    if(alive.current&&[403,409,422].includes((e as {status?:number}).status??0)){
     setPending(null);reset();
    }
    throw e;
   }
  });
 }
 const rows=(preview?.results??[]).filter(r=>allRows||r.status!=='UNCHANGED');
 const count=preview?.counts;
 const pageSize=25;
 const canPublish=!!preview?.publishable&&evidence.trim().length>=8&&confirm&&!busy&&!pending;
 return <section className="panel pharmacy-price-center" aria-label={l('ওষুধের মূল্য আপডেট','Medicine price update')}>
  <h1>{l('ওষুধের মূল্য আপডেট','Medicine Price Update Center')}</h1>
  <p>{l('অনুমোদিত কোম্পানি বা HMS মূল্যতালিকা যাচাই করে প্রকাশ করুন। এটি রেফারেন্স MRP; দোকানের বিক্রয়মূল্য, ব্যাচ, স্টক ও হিসাব পরিবর্তন করে না।','Review authorized manufacturer or HMS price lists. Reference MRP only; shop prices, batch prices, inventory and accounting are unchanged.')}</p>
  <div className="price-center-actions"><button className="secondary" type="button" onClick={downloadTemplate}>{l('CSV টেমপ্লেট','CSV template')}</button>
  <button className="secondary" type="button" disabled={busy||!!pending} onClick={()=>void work(()=>loadHistory())}>{l('পরিবর্তনের ইতিহাস','Price history')}</button></div>
  <fieldset disabled={busy||!!pending}>
   <label>{l('মূল্যতালিকা (UTF-8 CSV, সর্বোচ্চ ১ MB / ৫,০০০ রেকর্ড)','Price list (UTF-8 CSV, max 1 MB / 5,000 records)')}
    <input type="file" accept=".csv,text/csv" onChange={e=>{const f=e.target.files?.[0]??null;e.target.value='';void choose(f);}}/></label>
   <small>{l('MRP পয়সায় লিখুন (৳১২ = 1200)। পরিচয় ও প্যাক সাইজ হুবহু মিলতে হবে। বড় তালিকা ভাগ করুন।','Enter MRP in poisha (৳12 = 1200). Identity and pack must match exactly. Split larger lists.')}</small>
   {fileName&&<p>{fileName}</p>}
   <button className="primary" type="button" disabled={!csv} onClick={()=>void work(async()=>{reset();const p=await api('/preview',{csv}) as Preview;if(alive.current)setPreview(p);})}>{l('মূল্য যাচাই করুন','Preview changes')}</button>
  </fieldset>
  {error&&<p role="alert" className="alert error">{error}</p>}
  {notice&&<p role="status" className="platform-success">{notice}</p>}
  {preview&&count&&<div>
   <div className="price-center-summary">
    {[[l('মূল্য পরিবর্তন','Changed'),count.PRICE_CHANGED],[l('নতুন মূল্য','New price'),count.NEW_REFERENCE_PRICE],[l('একই মূল্য','Unchanged'),count.UNCHANGED],[l('পরিচয় অমিল','Identity mismatch'),count.IDENTITY_CHANGED],[l('পাওয়া যায়নি','Unknown'),count.UNKNOWN_REFERENCE]].map(([name,n])=><div key={name}><strong>{n}</strong><small>{name}</small></div>)}
   </div>
   {!preview.publishable&&<p role="status">{l('প্রকাশ করা যাবে না। অমিল সংশোধন করুন অথবা পরিবর্তনযুক্ত তালিকা দিন।','Publication blocked. Correct mismatches or provide a list containing changes.')}</p>}
   <label className="price-center-check"><input type="checkbox" checked={allRows} onChange={e=>{setAllRows(e.target.checked);setPage(0);}}/>{l('অপরিবর্তিত মূল্যও দেখান','Show unchanged prices')}</label>
   <div className="price-center-scroll"><table><thead><tr><th>{l('ওষুধ / প্যাক','Medicine / pack')}</th><th>{l('পুরোনো','Old')}</th><th>{l('নতুন','New')}</th><th>{l('অবস্থা','Status')}</th></tr></thead><tbody>
    {rows.slice(page*pageSize,(page+1)*pageSize).map(r=><tr key={r.source+':'+r.source_key}><td><strong>{r.identity.brand_name} {r.identity.strength}</strong><small>{r.identity.manufacturer} · {r.identity.pack_size??'—'} · {r.source}</small></td><td>{money(r.previous_mrp_minor)}</td><td>{money(r.proposed_mrp_minor)}</td><td>{r.status}</td></tr>)}
   </tbody></table></div>
   <div className="price-center-actions"><button className="secondary" disabled={page===0} onClick={()=>setPage(p=>p-1)}>{l('আগের','Previous')}</button><span>{rows.length?Math.min(page*pageSize+1,rows.length):0}–{Math.min((page+1)*pageSize,rows.length)} / {rows.length}</span><button className="secondary" disabled={(page+1)*pageSize>=rows.length} onClick={()=>setPage(p=>p+1)}>{l('পরের','Next')}</button></div>
   <fieldset disabled={busy||!!pending||!preview.publishable}>
    <label>{l('অনুমোদিত উৎসের রেফারেন্স','Authorized source evidence')}<input maxLength={240} value={evidence} onChange={e=>{setEvidence(e.target.value);setConfirm(false);}} placeholder={l('কোম্পানি মূল্যতালিকা / তারিখ / রেফারেন্স','Company list / date / reference')}/></label>
    <label className="price-center-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>{l('উৎস ব্যবহারের অনুমতি এবং নতুন মূল্য যাচাই করেছি।','I verified the new prices and have permission to use this source.')}</label>
    <button className="primary" type="button" disabled={!canPublish} onClick={()=>{if(preview&&canPublish)void send({csv,publicationId:crypto.randomUUID(),inputSha:preview.input_sha256,previewSha:preview.preview_digest,evidenceReference:evidence.trim(),expected:preview.results.map(r=>({source:r.source,source_key:r.source_key,previous_mrp_minor:r.previous_mrp_minor}))});}}>{l('অনুমোদন ও প্রকাশ','Approve and publish')}</button>
   </fieldset>
  </div>}
  {pending&&<button type="button" className="secondary" disabled={busy} onClick={()=>void send(pending)}>{l('একই অনুরোধ আবার চেষ্টা','Retry same request')}</button>}
  {busy&&<p role="status">{l('যাচাই চলছে…','Processing…')}</p>}
  {history&&<section><h2>{l('মূল্য পরিবর্তনের ইতিহাস','Publication history')}</h2>
   {history.items.length===0&&<p>{l('কোনো মূল্য পরিবর্তন প্রকাশ হয়নি।','No price publications.')}</p>}
   <div className="price-center-scroll"><table><thead><tr><th>{l('তারিখ','Date')}</th><th>{l('উৎস','Evidence')}</th><th>{l('পরিবর্তন','Changed')}</th><th>{l('বিস্তারিত','Details')}</th></tr></thead><tbody>
    {history.items.map(p=><tr key={p.id}><td>{new Date(p.recorded_at).toLocaleString(bn?'bn-BD':'en-GB',{timeZone:'Asia/Dhaka'})}</td><td>{p.evidence_reference}</td><td>{p.changed_count}/{p.proposed_count}</td><td><button className="secondary" disabled={busy} onClick={()=>void work(()=>viewDetail(p))}>{l('দেখুন','View')}</button></td></tr>)}
   </tbody></table></div>
   <div className="price-center-actions"><button className="secondary" disabled={busy||history.offset===0} onClick={()=>void work(()=>loadHistory(Math.max(0,history.offset-history.limit)))}>{l('আগের','Previous')}</button><button className="secondary" disabled={busy||history.offset+history.limit>=history.total} onClick={()=>void work(()=>loadHistory(history.offset+history.limit))}>{l('পরের','Next')}</button></div>
   {selected&&detail&&<div><h3>{selected.evidence_reference}</h3><div className="price-center-scroll"><table><thead><tr><th>{l('ওষুধ','Medicine')}</th><th>{l('পুরোনো','Old')}</th><th>{l('নতুন','New')}</th></tr></thead><tbody>{detail.items.map(r=><tr key={r.reference_id}><td>{r.brand_name} {r.strength} · {r.pack_size??'—'}</td><td>{money(r.previous_mrp_minor)}</td><td>{money(r.new_mrp_minor)}</td></tr>)}</tbody></table></div>
   <div className="price-center-actions"><button className="secondary" disabled={busy||detail.offset===0} onClick={()=>void work(()=>viewDetail(selected,Math.max(0,detail.offset-detail.limit)))}>{l('আগের','Previous')}</button><button className="secondary" disabled={busy||detail.offset+detail.limit>=detail.total} onClick={()=>void work(()=>viewDetail(selected,detail.offset+detail.limit))}>{l('পরের','Next')}</button></div></div>}
  </section>}
 </section>;
}
