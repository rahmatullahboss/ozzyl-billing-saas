import React,{useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import './configured-commission-settings.css';
import {dealerAdminRequest,loadDealerPage,type DealerSummary} from './dealer-admin-api.js';
import {minorToTaka,takaToMinor} from './dealer-contract-draft.js';
import {configuredCommissionRules,configuredCommissionPublishInput,configuredCommissionPreviewInput,type ConfiguredCommissionPublishInput} from '../../src/dealer/configured-commission-schema.js';

type Rule=ConfiguredCommissionPublishInput['rules'][number];
const snapshot=z.strictObject({version:z.number().int().positive(),effectiveFromMs:z.number().int().nonnegative(),rules:configuredCommissionRules});
const boundary={collectionVerified:z.literal(false),earningPosted:z.literal(false),payoutAuthorized:z.literal(false)};
const settingsSchema=z.strictObject({active:snapshot.nullable(),head:snapshot.nullable(),...boundary});
const previewBoundary=z.object({...boundary,status:z.enum(['UNCONFIGURED','DISABLED','PREVIEW']),commissionMinor:z.string().regex(/^(0|[1-9]\d{0,14})$/).optional()}).refine(v=>v.status==='PREVIEW'?v.commissionMinor!==undefined:v.commissionMinor===undefined);
const publishResponse=z.strictObject({version:z.number().int().positive(),effectiveFromMs:z.number().int().nonnegative(),...boundary});
type Settings=z.infer<typeof settingsSchema>;
type Draft={policyId:string;partnerId:string;planId:string;groupId:string;event:string;mode:Rule['terms']['mode'];rate:string;fixed:string;rounding:Rule['rounding']};
const blank=():Draft=>({policyId:crypto.randomUUID(),partnerId:'',planId:'',groupId:'',event:'',mode:'PERCENT',rate:'',fixed:'',rounding:'HALF_UP'});
function draft(r:Rule):Draft{return {policyId:r.policyId,partnerId:r.partnerId??'',planId:r.planId??'',groupId:r.groupId??'',event:r.event??'',mode:r.terms.mode,rate:'rateBps' in r.terms?minorToTaka(String(r.terms.rateBps)):'',fixed:'fixedMinor' in r.terms?minorToTaka(r.terms.fixedMinor):'',rounding:r.rounding};}
function rule(d:Draft){
 const rate=takaToMinor(d.rate),fixed=takaToMinor(d.fixed);
 return {policyId:d.policyId,...(d.partnerId?{partnerId:d.partnerId}:{}),...(d.planId?{planId:d.planId}:{}),...(d.groupId?{groupId:d.groupId}:{}),...(d.event?{event:d.event}:{}),
  terms:d.mode==='DISABLED'?{mode:d.mode}:d.mode==='PERCENT'?{mode:d.mode,rateBps:rate===null?null:Number(rate)}:d.mode==='FIXED'?{mode:d.mode,fixedMinor:fixed}:{mode:d.mode,rateBps:rate===null?null:Number(rate),fixedMinor:fixed},rounding:d.rounding};
}
const localTime=(ms:number)=>{const t=new Date(ms);return new Date(ms-t.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const displayTime=(ms:number)=>new Date(ms).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka'});

export function ConfiguredCommissionSettingsPanel({enabled,sessionScope}:{enabled:boolean;sessionScope:string}){
 const [settings,setSettings]=useState<Settings|null>(null),[drafts,setDrafts]=useState<Draft[]>([]);
 const [dealers,setDealers]=useState<DealerSummary[]>([]),[cursor,setCursor]=useState<string|null>(null);
 const [effective,setEffective]=useState(''),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const [testPartner,setTestPartner]=useState(''),[testPlan,setTestPlan]=useState(''),[testGroup,setTestGroup]=useState(''),[testEvent,setTestEvent]=useState<'FIRST'|'RENEWAL'>('FIRST'),[testBase,setTestBase]=useState(''),[testTime,setTestTime]=useState(''),[testResult,setTestResult]=useState('');
 const [pending,setPending]=useState<ConfiguredCommissionPublishInput|null>(null);
 const live=useRef(false),run=useRef(0),lock=useRef(false);
 useEffect(()=>{live.current=enabled;return()=>{live.current=false;run.current++;lock.current=false;};},[enabled,sessionScope]);
 useEffect(()=>{setSettings(null);setDrafts([]);setDealers([]);setCursor(null);setPending(null);setBusy(false);setReason('');setError('');setSuccess('');setTestPartner('');setTestPlan('');setTestGroup('');setTestEvent('FIRST');setTestBase('');setTestTime('');setTestResult('');},[enabled,sessionScope]);
 const editable=enabled&&settings!==null&&!busy&&!pending;
 const patch=(i:number,p:Partial<Draft>)=>setDrafts(rows=>rows.map((r,index)=>index===i?{...r,...p}:r));
 function start(){if(!live.current||lock.current)return null;lock.current=true;setBusy(true);setError('');setSuccess('');return ++run.current;}
 const current=(n:number)=>live.current&&run.current===n;
 function finish(n:number){if(current(n)){lock.current=false;setBusy(false);}}
 function accept(data:Settings){
  setSettings(data);setDrafts((data.head?.rules??[]).map(draft));setReason('');
  setEffective(localTime(Math.max(Date.now()+300000,(data.head?.effectiveFromMs??0)+60000)));setTestTime(localTime(Math.max(Date.now(),(data.head?.effectiveFromMs??0)+60000)));setTestResult('');
 }
 async function load(){
  if(pending)return;const n=start();if(n===null)return;
  try{
   const [data,page]=await Promise.all([dealerAdminRequest('/dealer-commission-settings'),loadDealerPage('ALL',undefined,50)]);
   if(current(n)){accept(settingsSchema.parse(data));setDealers(page.dealers);setCursor(page.nextCursor);}
  }catch{if(current(n)){setSettings(null);setDrafts([]);setError('কমিশন সেটিংস এখনো চালু নেই অথবা অনুমতি পাওয়া যায়নি।');}}
  finally{finish(n);}
 }
 async function more(){
  if(!cursor||!editable)return;const n=start();if(n===null)return;
  try{const page=await loadDealerPage('ALL',cursor,50);if(current(n)){setDealers(old=>[...old,...page.dealers.filter(d=>!old.some(x=>x.id===d.id))]);setCursor(page.nextCursor);}}
  catch{if(current(n))setError('ডিলার তালিকা লোড করা যায়নি।');}finally{finish(n);}
 }
 async function send(body:ConfiguredCommissionPublishInput){
  const n=start();if(n===null)return;setPending(body);
  try{
   const data=publishResponse.parse(await dealerAdminRequest('/dealer-commission-settings',{method:'POST',body:JSON.stringify(body)}));
   if(data.version!==body.expectedVersion+1||data.effectiveFromMs!==body.effectiveFromMs)throw Error('Invalid publication readback');
   if(current(n)){setPending(null);setSettings(null);setDrafts([]);setReason('');setSuccess('নীতিমালা Version '+data.version+' প্রকাশিত। পুনরায় লোড করে যাচাই করুন।');}
  }catch{if(current(n))setError('প্রকাশ নিশ্চিত হয়নি। একই অনুরোধ পুনরায় পাঠান অথবা নতুন করে Settings লোড করে প্রকাশিত Version যাচাই করুন।');}
  finally{finish(n);}
 }
 async function preview(e:React.FormEvent){
  e.preventDefault();if(!editable)return;
  const input=configuredCommissionPreviewInput.safeParse({partnerId:testPartner,planId:testPlan,groupIds:testGroup?[testGroup]:[],event:testEvent,settledAtMs:new Date(testTime).getTime(),eligibleMinor:takaToMinor(testBase)});
  if(!input.success){setError('Preview-এর Dealer, Plan, সময় ও পরিমাণ সঠিকভাবে দিন।');return;}
  const n=start();if(n===null)return;setTestResult('');
  try{
   const result=previewBoundary.parse(await dealerAdminRequest('/dealer-commission-settings/preview',{method:'POST',body:JSON.stringify(input.data)}));
   if(current(n))setTestResult(result.status==='PREVIEW'?'প্রস্তাবিত কমিশন: ৳'+minorToTaka(result.commissionMinor!):result.status==='DISABLED'?'কমিশন বন্ধ':'কোনো কার্যকর নীতি নেই');
  }catch{if(current(n))setError('Preview পাওয়া যায়নি। নীতি ও পরিমাণ যাচাই করুন।');}finally{finish(n);}
 }
 function publish(e:React.FormEvent){
  e.preventDefault();if(!editable||!settings)return;
  const parsed=configuredCommissionPublishInput.safeParse({expectedVersion:settings.head?.version??0,effectiveFromMs:new Date(effective).getTime(),requestKey:crypto.randomUUID().replaceAll('-',''),reason,rules:drafts.map(rule)});
  if(!parsed.success){setError('হার ০–১০০%, নির্দিষ্ট পরিমাণ, scope, তারিখ ও কারণ যাচাই করুন।');return;}
  if(parsed.data.effectiveFromMs<=Date.now()){setError('ভবিষ্যতের কার্যকর তারিখ দিন।');return;}
  void send(parsed.data);
 }
 return <section className="od-private od-manual-evidence od-commission-settings" aria-label="Commission settings">
  <h4>কমিশন সেটিংস / Commission settings</h4>
  <p>Global ও Dealer-specific নিয়মের Version প্রকাশ করুন। এটি শুধুমাত্র নীতিমালা; পুরোনো signed চুক্তি, অর্জিত কমিশন বা পে-আউট পরিবর্তন করে না।</p>
  {!enabled&&<p role="status">বর্তমানে সেটিংস উপলব্ধ নয়।</p>}
  {error&&<p role="alert" className="od-error">{error}</p>}
  {success&&<p role="status" className="od-success">{success}</p>}
  <button type="button" className="od-secondary" disabled={!enabled||busy||!!pending} onClick={()=>void load()}>Settings লোড করুন</button>
  {enabled&&pending&&<div role="status"><button type="button" disabled={!enabled||busy} onClick={()=>void send(pending)}>একই অনুরোধ পুনরায় পাঠান</button>
    <button type="button" disabled={busy} onClick={()=>{setPending(null);setSettings(null);setDrafts([]);setError('নতুন পরিবর্তনের আগে Settings পুনরায় লোড করুন।');}}>Readback-এর জন্য রিসেট</button></div>}
  {enabled&&settings&&<form onSubmit={publish}>
   <p>সক্রিয় Version: {settings.active?.version??'নির্ধারিত নয়'} · সর্বশেষ Version: {settings.head?.version??'নির্ধারিত নয়'}</p>
   {settings.head&&<p>সর্বশেষ কার্যকর সময় (ঢাকা): {displayTime(settings.head.effectiveFromMs)}</p>}
   <p>কোনো নিয়ম নেই মানে unconfigured; ০% এবং Disabled আলাদা। Plan/Group key এখন preview-only; প্রকৃত catalog সংযোগ বাকি।</p>
   <fieldset disabled={!editable}>
   {drafts.map((d,i)=><fieldset key={d.policyId} className="od-commission-rule">
    <legend>নীতি {i+1}</legend>
    <label>Dealer / Global<select value={d.partnerId} onChange={e=>patch(i,{partnerId:e.target.value,groupId:e.target.value?'':d.groupId})}>
     <option value="">Global / Plan / Group</option>
     {d.partnerId&&!dealers.some(x=>x.id===d.partnerId)&&<option value={d.partnerId}>{d.partnerId}</option>}
     {dealers.map(x=><option key={x.id} value={x.id}>{x.display_name} ({x.status})</option>)}
    </select></label>
    {cursor&&<button type="button" onClick={()=>void more()}>আরও Dealer</button>}
    <label>Plan key (ঐচ্ছিক)<input value={d.planId} maxLength={160} onChange={e=>patch(i,{planId:e.target.value})}/></label>
    {!d.partnerId&&<label>Group key (ঐচ্ছিক)<input value={d.groupId} maxLength={160} onChange={e=>patch(i,{groupId:e.target.value})}/></label>}
    <label>লেনদেন<select value={d.event} onChange={e=>patch(i,{event:e.target.value})}><option value="">সব</option><option value="FIRST">প্রথম সাবস্ক্রিপশন</option><option value="RENEWAL">নবায়ন</option></select></label>
    <label>কমিশনের ধরন<select value={d.mode} onChange={e=>patch(i,{mode:e.target.value as Draft['mode']})}><option value="PERCENT">Percentage</option><option value="FIXED">Fixed</option><option value="COMBINED">Percentage + Fixed</option><option value="DISABLED">Disabled</option></select></label>
    {(d.mode==='PERCENT'||d.mode==='COMBINED')&&<label>হার (%)<input type="number" min="0" max="100" step=".01" required value={d.rate} onChange={e=>patch(i,{rate:e.target.value})}/></label>}
    {(d.mode==='FIXED'||d.mode==='COMBINED')&&<label>নির্দিষ্ট টাকা (৳)<input type="number" min="0" step=".01" required value={d.fixed} onChange={e=>patch(i,{fixed:e.target.value})}/></label>}
    <label>Rounding<select value={d.rounding} onChange={e=>patch(i,{rounding:e.target.value as Draft['rounding']})}><option value="HALF_UP">Half-up</option><option value="FLOOR">Floor</option></select></label>
    <button type="button" onClick={()=>setDrafts(old=>old.filter((_,j)=>i!==j))}>নতুন Version থেকে নিয়ম বাদ দিন</button>
   </fieldset>)}
   <button type="button" disabled={drafts.length>=500} onClick={()=>setDrafts(old=>[...old,blank()])}>+ কমিশন নিয়ম</button>
   <label>কার্যকর সময় (ডিভাইসের স্থানীয় সময়)<input type="datetime-local" required value={effective} onChange={e=>setEffective(e.target.value)}/></label>
   <label>পরিবর্তনের কারণ<input required minLength={8} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <button type="submit" className="od-primary">নতুন Version প্রকাশ করুন</button>
   </fieldset>
  </form>}
  {enabled&&settings&&<form onSubmit={preview}>
   <h5>প্রকাশিত নীতিমালা যাচাই (শুধু নমুনা হিসাব)</h5>
   <fieldset disabled={!editable}>
    <label>Preview Dealer<select required value={testPartner} onChange={e=>setTestPartner(e.target.value)}><option value="">নির্বাচন করুন</option>{dealers.map(x=><option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>
    <label>Preview Plan key<input required value={testPlan} onChange={e=>setTestPlan(e.target.value)}/></label>
    <label>Preview Group key (ঐচ্ছিক)<input value={testGroup} onChange={e=>setTestGroup(e.target.value)}/></label>
    <label>Preview লেনদেন<select value={testEvent} onChange={e=>setTestEvent(e.target.value as 'FIRST'|'RENEWAL')}><option value="FIRST">প্রথম</option><option value="RENEWAL">নবায়ন</option></select></label>
    <label>Preview সময়<input type="datetime-local" required value={testTime} onChange={e=>setTestTime(e.target.value)}/></label>
    <label>যোগ্য পরিমাণ (৳)<input type="number" min="0" step=".01" required value={testBase} onChange={e=>setTestBase(e.target.value)}/></label>
    <button type="submit" className="od-secondary">কমিশন হিসাব দেখুন</button>
   </fieldset>
   {testResult&&<p role="status">{testResult} — এটি আয় বা পে-আউট নয়।</p>}
  </form>}
 </section>;
}
