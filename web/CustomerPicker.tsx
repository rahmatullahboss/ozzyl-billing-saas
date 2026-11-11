import React,{useEffect,useState} from 'react';
import {Check,Search,UserRound} from 'lucide-react';
import {findCustomers,fromCustomer,type Customer,type CustomerDraft} from './customer-api.js';
import './customer-management.css';
import {useLanguage} from './i18n.js';

export function CustomerPicker({shopId,value,onChange,disabled}:{shopId:string;value:CustomerDraft;
  onChange:(draft:CustomerDraft)=>void;disabled?:boolean}){
  const {t}=useLanguage();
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
  return <section className="customer-picker" aria-label={t('picker.section')}>
    <div className="customer-picker-heading"><UserRound size={17}/><strong>{t('picker.title')}</strong><small>{t('picker.required')}</small></div>
    <div className="customer-picker-fields">
      <label>{t('common.phone')} <b>*</b><input aria-label={t('picker.phone')} required inputMode="tel" autoComplete="tel"
        maxLength={22} placeholder="01XXXXXXXXX" disabled={disabled} value={value.phone}
        onChange={e=>change('phone',e.target.value)} onKeyDown={handleSuggestionsKey}
        role="combobox" aria-autocomplete="list" aria-describedby="customer-lookup-hint"
        aria-controls="customer-lookup-list" aria-expanded={matches.length>0}
        aria-activedescendant={matches.length>0?'customer-option-'+matches[Math.min(activeOption,matches.length-1)].id:undefined}/></label>
      <label>{t('picker.name')} <b>*</b><input aria-label={t('picker.name')} required maxLength={120} autoComplete="name"
        placeholder={t('picker.namePlaceholder')} disabled={disabled} value={value.name} onChange={e=>change('name',e.target.value)}
        onKeyDown={handleSuggestionsKey}/></label>
    </div>
    {matches.length>0&&!disabled&&<div id="customer-lookup-list" className="customer-picker-suggestions" role="listbox" aria-label={t('picker.existing')}>
      {matches.map((c,i)=><button type="button" id={'customer-option-'+c.id} key={c.id} role="option" aria-selected={i===activeOption}
        className={i===activeOption?'active':''} onMouseEnter={()=>setActiveOption(i)} onClick={()=>choose(c)}>
        <Search size={14}/><span><strong>{c.name}</strong><small>{c.phone}{c.address?' · '+c.address:''}</small></span>
      </button>)}
    </div>}
    {existingPhone&&!value.id&&<p className="customer-existing-warning" role="status">
      {t('picker.duplicate')} <strong>{existingPhone.name}</strong>। {t('picker.duplicateHelp')}
    </p>}
    {value.id?<p className="customer-match"><Check size={14}/> {t('picker.selected')}</p>:
      <p id="customer-lookup-hint" className="customer-hint">{t(loading?'picker.searching':'picker.hint')}</p>}
    <details className="customer-address-details" open={!!value.address}>
      <summary>{t('common.addressOptional')}</summary>
      <input aria-label={t('picker.address')} maxLength={260} disabled={disabled} value={value.address}
        placeholder={t('picker.addressPlaceholder')} onChange={e=>change('address',e.target.value)}/>
    </details>
  </section>;
}
