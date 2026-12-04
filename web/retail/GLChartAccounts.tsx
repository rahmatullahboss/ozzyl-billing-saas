import React,{useEffect,useState} from 'react';
import './gl-chart-accounts.css';
import {GLOpeningDraft} from './GLOpeningDraft.js';
import {GLPaymentMapping} from './GLPaymentMapping.js';

/** G17 Owner-only chart configuration; never a financial ledger. */
type Kind='ASSET'|'LIABILITY'|'EQUITY'|'REVENUE'|'EXPENSE';
type Account={id:string;code:string;name:string;kind:Kind;active:boolean;revision:string};
type ChartReply={mode:'CHART_CONFIG_ONLY';noBalance:true;noJournalPosting:true;accounts:Account[]};
const kinds:{value:Kind;label:string}[]=[
  {value:'ASSET',label:'সম্পদ (Asset)'},
  {value:'LIABILITY',label:'দায় (Liability)'},
  {value:'EQUITY',label:'মূলধন (Equity)'},
  {value:'REVENUE',label:'আয় (Revenue)'},
  {value:'EXPENSE',label:'ব্যয় (Expense)'}
];
type Draft={id:string;code:string;name:string;kind:Kind;active:boolean};
const blank=():Draft=>({id:crypto.randomUUID(),code:'',name:'',kind:'ASSET',active:true});
async function request<T>(shopId:string,method:'GET'|'POST',body?:unknown):Promise<T>{
  const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/accounting/chart',{
    method,credentials:'same-origin',headers:{
      'content-type':'application/json','x-ozzyl-client':'1'
    },body:body===undefined?undefined:JSON.stringify(body)
  });
  if(!response.ok){
    const status=response.status;
    if(status===409)throw Error('একই account code অথবা পুরোনো revision। তালিকা refresh করে পুনরায় দেখুন।');
    if(status===403)throw Error('Owner অনুমতি বা subscription পরিবর্তিত হয়েছে।');
    if(status===422)throw Error('Account code, name ও category যাচাই করুন।');
    throw Error('Chart of Accounts লোড বা সেভ করা যাচ্ছে না (HTTP '+status+')');
  }
  return response.json() as Promise<T>;
}
export function GLChartAccounts({shopId}:{shopId:string}){
  return <GLChartAccountsForShop key={shopId} shopId={shopId}/>;
}
function GLChartAccountsForShop({shopId}:{shopId:string}){
  const [accounts,setAccounts]=useState<Account[]>([]);
  const [revision,setRevision]=useState(0);
  const [loaded,setLoaded]=useState(false);
  const [chartValid,setChartValid]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [draft,setDraft]=useState(blank);
  const [editing,setEditing]=useState<Account|null>(null);
  useEffect(()=>{
    let active=true;
    setLoaded(false);setChartValid(false);setAccounts([]);setError('');
    void request<ChartReply>(shopId,'GET').then(result=>{
      if(!active)return;
      if(result.mode!=='CHART_CONFIG_ONLY'||result.noBalance!==true||
        result.noJournalPosting!==true)throw Error('G17_UNSAFE_CHART_RESPONSE');
      setAccounts(result.accounts);
      setChartValid(true);setLoaded(true);
    }).catch(()=>{
      if(active){setError('Chart configuration লোড হয়নি; অনুমতি ও database schema যাচাই করুন।');setLoaded(true);}
    });
    return()=>{active=false;};
  },[shopId,revision]);
  const codeValid=/^[A-Z][A-Z0-9.-]{1,23}$/.test(draft.code);
  const valid=codeValid&&draft.name.trim().length>=2&&draft.name.trim().length<=120;
  function startEdit(account:Account){
    setEditing(account);setDraft({
      id:account.id,code:account.code,name:account.name,kind:account.kind,active:account.active
    });setMessage('');setError('');
  }
  function resetDraft(){
    setEditing(null);setDraft(blank());setError('');setMessage('');
  }
  async function save(){
    if(busy||!valid)return;
    setBusy(true);setError('');setMessage('');
    try{
      const result=await request<{account:Account;noBalance:true;noJournalPosting:true}>(
        shopId,'POST',{...draft,name:draft.name.trim(),
          expectedRevision:editing?Number(editing.revision):0});
      if(result.noBalance!==true||result.noJournalPosting!==true)
        throw Error('G17_UNSAFE_CHART_RESPONSE');
      resetDraft();
      setMessage('Account configuration সেভ হয়েছে। কোনো opening balance বা journal তৈরি হয়নি।');
      setRevision(value=>value+1);
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="g17-chart-accounts" aria-label="Owner Chart of Accounts configuration">
    <details>
      <summary>Chart of Accounts — শুধু Account Setup (Owner)</summary>
      <p className="g17-note">প্রতি দোকানের হিসাবের Account Code ও শ্রেণিবিন্যাস নির্ধারণ করুন।
        এটি শুধু configuration; opening balance, invoice posting, journal, Trial Balance,
        tax ও Bank settlement এখানে তৈরি বা পরিবর্তন হয় না।</p>
      {error&&<p role="alert">{error}</p>}
      {message&&<p role="status">{message}</p>}
      {!loaded?<p role="status">Account তালিকা লোড হচ্ছে…</p>:<>
        <div className="g17-chart-table-wrap">
          <table aria-label="Owner chart account list">
            <thead><tr><th>Code</th><th>Account</th><th>Category</th><th>অবস্থা</th><th>পরিবর্তন</th></tr></thead>
            <tbody>{accounts.map(a=><tr key={a.id}>
              <td><code>{a.code}</code></td><td>{a.name}</td>
              <td>{kinds.find(k=>k.value===a.kind)?.label??a.kind}</td>
              <td>{a.active?'সক্রিয়':'নিষ্ক্রিয়'}</td>
              <td><button className="secondary" type="button" disabled={busy}
                onClick={()=>startEdit(a)}>Edit</button></td>
            </tr>)}</tbody>
          </table>
        </div>
        {accounts.length===0&&<p className="g17-note">এখনো কোনো Account নেই। নিচ থেকে প্রয়োজনীয় Account নিজে তৈরি করুন; কোনো preset balance বসানো হবে না।</p>}
        <div className="g17-form">
          <h3>{editing?'Account নাম বা অবস্থা সংশোধন':'নতুন Account তৈরি'}</h3>
          <label>Account Code
            <input value={draft.code} aria-label="GL account code" maxLength={24}
              disabled={busy||!!editing}
              onChange={e=>setDraft(d=>({...d,code:e.target.value.toUpperCase().replace(/\s+/g,'')}))}
              placeholder="CASH-001" autoComplete="off"/>
          </label>
          <label>Account Name
            <input value={draft.name} aria-label="GL account name" maxLength={120}
              disabled={busy}
              onChange={e=>setDraft(d=>({...d,name:e.target.value}))}
              placeholder="Cash on hand" autoComplete="off"/>
          </label>
          <label>Category
            <select aria-label="GL account category" value={draft.kind} disabled={busy||!!editing}
              onChange={e=>setDraft(d=>({...d,kind:e.target.value as Kind}))}>
              {kinds.map(kind=><option key={kind.value} value={kind.value}>{kind.label}</option>)}
            </select>
          </label>
          <label className="g17-activation">
            <input type="checkbox" checked={draft.active} disabled={busy}
              onChange={e=>setDraft(d=>({...d,active:e.target.checked}))}/>
            সক্রিয় Account
          </label>
          <div className="g17-actions">
            <button type="button" disabled={busy||!valid} onClick={()=>void save()}>
              {busy?'সেভ হচ্ছে…':'Account Save'}
            </button>
            {editing&&<button type="button" className="secondary" disabled={busy}
              onClick={resetDraft}>বাতিল</button>}
            <button type="button" className="secondary" disabled={busy}
              onClick={()=>setRevision(x=>x+1)}>Refresh</button>
          </div>
          {!codeValid&&draft.code.length>0&&<small role="alert">
            Code ইংরেজি বড় হাতের অক্ষর দিয়ে শুরু হবে; ২–২৪ অক্ষর, A–Z/0–9/ডট/হাইফেন।
          </small>}
          <p className="g17-note">একই Code পুনরায় ব্যবহার করা যাবে না। Code ও Category সেভের পর পরিবর্তন হয় না;
            পুরোনো edit থেকে নতুন revision হলে সেভ বন্ধ থাকবে।</p>
        </div>
        {chartValid&&<GLPaymentMapping key={'mapping-'+revision} accounts={accounts} shopId={shopId}/>}
        {chartValid&&<GLOpeningDraft key={revision} accounts={accounts} shopId={shopId}/>}
      </>}
    </details>
  </section>;
}
