import React,{useState} from 'react';
import {checkOpeningDraft,openingAccountCandidates,openingSourceKinds,openingSources,parseOpeningTaka,
  type OpeningAccount,type OpeningDraftLine,type OpeningSource} from '../../shared/gl-opening-draft.js';
import {formatVerifiedMinorBangla} from '../../shared/gl-opening-evidence.js';

const labels:Record<OpeningSource,string>={
  RECEIVABLE_POS:'POS গ্রাহক বকেয়া',RECEIVABLE_LEGACY:'পুরোনো গ্রাহক বকেয়া',CASH:'নগদ',
  BANK:'ব্যাংক',MOBILE:'মোবাইল ব্যাংকিং',INVENTORY:'স্টক মূল্য',SUPPLIER_PAYABLE:'সরবরাহকারীর বকেয়া',
  TAX_LIABILITY:'VAT/Tax দায়',OTHER_LIABILITY:'অন্যান্য দায়',EQUITY:'মূলধন'
};
type Row=OpeningDraftLine&{key:number;taka:string};
function blank(source:OpeningSource,key:number):Row{
  return {key,source,accountId:'',accountRevision:'',evidenceRef:'',amountMinor:'',
    taka:'',side:openingSourceKinds[source]==='ASSET'?'DEBIT':'CREDIT'};
}
export function GLOpeningDraft({accounts}:{accounts:OpeningAccount[]}){
  const [rows,setRows]=useState(()=>openingSources.map((source,i)=>blank(source,i)));
  const [nextKey,setNextKey]=useState(openingSources.length);
  function update(key:number,patch:Partial<Row>){
    setRows(old=>old.map(r=>r.key===key?{...r,...patch}:r));
  }
  const check=checkOpeningDraft(accounts,rows.map(r=>({...r,amountMinor:parseOpeningTaka(r.taka)??''})));
  function clear(){setRows(openingSources.map((s,i)=>blank(s,i)));setNextKey(openingSources.length);}
  return <section className="g17-opening-draft" aria-label="Opening Balance draft preview">
    <details>
      <summary>Opening Balance — Account Mapping ও খসড়া</summary>
      <p className="g17-note">সক্রিয় Account বেছে নিয়ে অঙ্ক ও প্রমাণের রেফারেন্স মিলিয়ে দেখুন।
        এটি শুধু এই পেজের অস্থায়ী খসড়া; কোনো তথ্য সেভ, আপলোড বা পোস্ট হয় না।
        Refresh বা দোকান পরিবর্তনে খসড়া মুছে যাবে। ব্যক্তিগত তথ্য নয়, শুধু প্রমাণের রেফারেন্স দিন।</p>
      {openingSources.map(source=><fieldset key={source}>
        <legend>{labels[source]}</legend>
        {rows.filter(row=>row.source===source).map(row=>{
          const candidates=openingAccountCandidates(accounts,source);
          return <div className="g17-opening-row" key={row.key}>
            <label>Account<select aria-label={source+' account '+row.key} value={row.accountId}
              onChange={e=>{const a=candidates.find(x=>x.id===e.target.value);update(row.key,{accountId:a?.id??'',accountRevision:a?.revision??''});}}>
              <option value="">Account নির্বাচন করুন</option>
              {candidates.map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select></label>
            <label>অঙ্ক (৳)<input aria-label={source+' amount '+row.key} inputMode="decimal" maxLength={20}
              placeholder="অজানা হলে খালি" value={row.taka} onChange={e=>update(row.key,{taka:e.target.value})}/></label>
            <label>প্রমাণের রেফারেন্স<input aria-label={source+' evidence '+row.key} maxLength={160}
              value={row.evidenceRef} onChange={e=>update(row.key,{evidenceRef:e.target.value})}/></label>
            {source==='EQUITY'&&<label>Debit / Credit<select value={row.side} onChange={e=>update(row.key,{side:e.target.value as Row['side']})}>
              <option value="CREDIT">Credit</option><option value="DEBIT">Debit</option>
            </select></label>}
            {rows.filter(r=>r.source===source).length>1&&<button type="button" className="secondary"
              onClick={()=>setRows(old=>old.filter(r=>r.key!==row.key))}>লাইন বাদ দিন</button>}
          </div>;
        })}
        <button className="secondary" type="button" disabled={rows.length>=1000} onClick={()=>{
          setRows(old=>[...old,blank(source,nextKey)]);setNextKey(k=>k+1);
        }}>আরেকটি লাইন</button>
      </fieldset>)}
      <div role="status" className="g17-note">
        <p>Debit: {formatVerifiedMinorBangla(check.debitMinor)??'অজানা'} · Credit: {formatVerifiedMinorBangla(check.creditMinor)??'অজানা'}</p>
        <p>{check.balanced?'অঙ্ক সমান':'অঙ্ক অসমান অথবা অসম্পূর্ণ'} · {check.complete?'খসড়ার গঠন সম্পূর্ণ; প্রমাণ যাচাই হয়নি':'খসড়া অসম্পূর্ণ'}</p>
        <p>Opening Balance Import: OFF · Journal Posting: OFF</p>
      </div>
      <button type="button" className="secondary" onClick={clear}>খসড়া পরিষ্কার করুন</button>
    </details>
  </section>;
}
