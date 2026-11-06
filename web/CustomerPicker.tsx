import React,{useEffect,useState} from 'react';
import {Check,Search,UserRound} from 'lucide-react';
import {findCustomers,fromCustomer,type Customer,type CustomerDraft} from './customer-api.js';
import './customer-management.css';

export function CustomerPicker({shopId,value,onChange,disabled}:{shopId:string;value:CustomerDraft;
  onChange:(draft:CustomerDraft)=>void;disabled?:boolean}){
  const [matches,setMatches]=useState<Customer[]>([]);
  const [activeOption,setActiveOption]=useState(0);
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
    setActiveOption(0);onChange({...value,id:undefined,[field]:text});
  }
  function choose(c:Customer){onChange(fromCustomer(c));setMatches([]);setActiveOption(0);}
  function handleSuggestionsKey(e:React.KeyboardEvent<HTMLInputElement>){
    if(disabled||!matches.length)return;
    if(e.key==='ArrowDown'){e.preventDefault();setActiveOption(i=>(i+1)%matches.length);}
    else if(e.key==='ArrowUp'){e.preventDefault();setActiveOption(i=>(i+matches.length-1)%matches.length);}
    else if(e.key==='Enter'){e.preventDefault();choose(matches[Math.min(activeOption,matches.length-1)]);}
    else if(e.key==='Escape'){setMatches([]);}
  }
  const phoneMatchKey=(phone:string)=>{const digits=phone.replace(/\D/g,'');return digits.startsWith('8801')?'0'+digits.slice(3):digits;};
  const existingPhone=matches.find(c=>phoneMatchKey(c.phone)===phoneMatchKey(value.phone)&&value.phone.trim().length>0);
  return <section className="customer-picker" aria-label="বিলের গ্রাহক">
    <div className="customer-picker-heading"><UserRound size={17}/><strong>গ্রাহকের তথ্য</strong><small>নাম ও নম্বর আবশ্যক</small></div>
    <div className="customer-picker-fields">
      <label>মোবাইল নম্বর <b>*</b><input aria-label="গ্রাহকের মোবাইল নম্বর" required inputMode="tel" autoComplete="tel"
        maxLength={22} placeholder="01XXXXXXXXX" disabled={disabled} value={value.phone}
        onChange={e=>change('phone',e.target.value)} onKeyDown={handleSuggestionsKey}
        role="combobox" aria-autocomplete="list" aria-describedby="customer-lookup-hint"
        aria-controls="customer-lookup-list" aria-expanded={matches.length>0}
        aria-activedescendant={matches.length>0?'customer-option-'+matches[Math.min(activeOption,matches.length-1)].id:undefined}/></label>
      <label>গ্রাহকের নাম <b>*</b><input aria-label="গ্রাহকের নাম" required maxLength={120} autoComplete="name"
        placeholder="নাম লিখুন" disabled={disabled} value={value.name} onChange={e=>change('name',e.target.value)}
        onKeyDown={handleSuggestionsKey}/></label>
    </div>
    {matches.length>0&&!disabled&&<div id="customer-lookup-list" className="customer-picker-suggestions" role="listbox" aria-label="আগের গ্রাহক">
      {matches.map((c,i)=><button type="button" id={'customer-option-'+c.id} key={c.id} role="option" aria-selected={i===activeOption}
        className={i===activeOption?'active':''} onMouseEnter={()=>setActiveOption(i)} onClick={()=>choose(c)}>
        <Search size={14}/><span><strong>{c.name}</strong><small>{c.phone}{c.address?' · '+c.address:''}</small></span>
      </button>)}
    </div>}
    {existingPhone&&!value.id&&<p className="customer-existing-warning" role="status">
      এই নম্বরের গ্রাহক আগেই আছেন: <strong>{existingPhone.name}</strong>। তালিকা থেকে নির্বাচন করুন; শুধু নতুন নাম লিখলে পুরোনো পরিচয় বদলাবে না।
    </p>}
    {value.id?<p className="customer-match"><Check size={14}/> আগে থেকে সেভ করা গ্রাহক নির্বাচিত</p>:
      <p id="customer-lookup-hint" className="customer-hint">{loading?'গ্রাহক খোঁজা হচ্ছে…':'আগের গ্রাহক হলে ↑ ↓ ও Enter ব্যবহার করে নির্বাচন করুন; নতুন হলে বিলে সেভ হবে।'}</p>}
    <details className="customer-address-details" open={!!value.address}>
      <summary>ঠিকানা (ঐচ্ছিক)</summary>
      <input aria-label="গ্রাহকের ঠিকানা" maxLength={260} disabled={disabled} value={value.address}
        placeholder="এলাকা, রোড, বাড়ি" onChange={e=>change('address',e.target.value)}/>
    </details>
  </section>;
}
