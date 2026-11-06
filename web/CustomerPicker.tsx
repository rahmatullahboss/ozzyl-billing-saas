import React,{useEffect,useState} from 'react';
import {Check,Search,UserRound} from 'lucide-react';
import {findCustomers,fromCustomer,type Customer,type CustomerDraft} from './customer-api.js';
import './customer-management.css';

export function CustomerPicker({shopId,value,onChange,disabled}:{shopId:string;value:CustomerDraft;
  onChange:(draft:CustomerDraft)=>void;disabled?:boolean}){
  const [matches,setMatches]=useState<Customer[]>([]);
  const [loading,setLoading]=useState(false);
  const term=value.phone.trim().length>=3?value.phone.trim():value.name.trim().length>=2?value.name.trim():'';
  useEffect(()=>{
    if(!term||value.id){setMatches([]);return;}
    let live=true;
    const timer=window.setTimeout(()=>{
      setLoading(true);
      void findCustomers(shopId,term).then(result=>{if(live)setMatches(result.customers.filter(c=>c.active).slice(0,5));})
        .catch(()=>{if(live)setMatches([]);}).finally(()=>{if(live)setLoading(false);});
    },180);
    return ()=>{live=false;window.clearTimeout(timer);};
  },[shopId,term,value.id]);
  function change(field:'name'|'phone'|'address',text:string){
    onChange({...value,id:undefined,[field]:text});
  }
  return <section className="customer-picker" aria-label="বিলের গ্রাহক">
    <div className="customer-picker-heading"><UserRound size={17}/><strong>গ্রাহকের তথ্য</strong><small>নাম ও নম্বর আবশ্যক</small></div>
    <div className="customer-picker-fields">
      <label>মোবাইল নম্বর <b>*</b><input aria-label="গ্রাহকের মোবাইল নম্বর" required inputMode="tel" autoComplete="tel"
        maxLength={22} placeholder="01XXXXXXXXX" disabled={disabled} value={value.phone}
        onChange={e=>change('phone',e.target.value)}/></label>
      <label>গ্রাহকের নাম <b>*</b><input aria-label="গ্রাহকের নাম" required maxLength={120} autoComplete="name"
        placeholder="নাম লিখুন" disabled={disabled} value={value.name} onChange={e=>change('name',e.target.value)}/></label>
    </div>
    {matches.length>0&&!disabled&&<div className="customer-picker-suggestions" role="listbox" aria-label="আগের গ্রাহক">
      {matches.map(c=><button type="button" key={c.id} role="option" aria-selected="false"
        onClick={()=>{onChange(fromCustomer(c));setMatches([]);}}>
        <Search size={14}/><span><strong>{c.name}</strong><small>{c.phone}{c.address?' · '+c.address:''}</small></span>
      </button>)}
    </div>}
    {value.id?<p className="customer-match"><Check size={14}/> আগে থেকে সেভ করা গ্রাহক নির্বাচিত</p>:
      <p className="customer-hint">{loading?'গ্রাহক খোঁজা হচ্ছে…':'আগের গ্রাহক হলে তালিকা থেকে নির্বাচন করুন; নতুন হলে বিলে সেভ হবে।'}</p>}
    <details className="customer-address-details" open={!!value.address}>
      <summary>ঠিকানা (ঐচ্ছিক)</summary>
      <input aria-label="গ্রাহকের ঠিকানা" maxLength={260} disabled={disabled} value={value.address}
        placeholder="এলাকা, রোড, বাড়ি" onChange={e=>change('address',e.target.value)}/>
    </details>
  </section>;
}
