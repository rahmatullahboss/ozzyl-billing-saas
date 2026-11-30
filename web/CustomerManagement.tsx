import React,{useEffect,useState} from 'react';
import {CheckCircle2,Plus,Search,UserRound} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import {createCustomer,editCustomer,emptyCustomer,findCustomers,fromCustomer,loadCustomer,validCustomer,
  type Customer,type CustomerDetail,type CustomerDraft} from './customer-api.js';
import './customer-management.css';
import {CustomerIntelligencePanel} from './CustomerIntelligencePanel.js';
import {useLanguage} from './i18n.js';
import {DocumentScanAssist} from './DocumentScanAssist.js';
import {MarketingConsentPanel} from './MarketingConsentPanel.js';
import {marketingConsentTransport} from './MarketingConsentApi.js';
import {G11CustomerCampaignSection} from './G11CustomerCampaignSection.js';
import {G11CouponManager} from './G11CouponManager.js';
import {G11LoyaltyPanel,G11LoyaltyPricingManager} from './G11LoyaltyPanel.js';

export function CustomerManagement({shopId,owner,onStartBill,onOpenEmi}:{shopId:string;owner:boolean;
   onStartBill?:(customer:Customer)=>void;onOpenEmi?:(invoiceId:string)=>void}){
  const {t,language,number}=useLanguage();
  const [q,setQ]=useState('');
  const [page,setPage]=useState(1);
  const [list,setList]=useState<Customer[]>([]);
  const [total,setTotal]=useState(0);
  const [draft,setDraft]=useState<CustomerDraft>(emptyCustomer);
  const [editing,setEditing]=useState<string|null>(null);
  const [detail,setDetail]=useState<CustomerDetail|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let active=true;
    void findCustomers(shopId,q,page).then(r=>{if(active){setList(r.customers);setTotal(r.total);}})
      .catch(e=>{if(active)setError((e as Error).message);});
    return ()=>{active=false;};
  },[shopId,q,page,revision]);
  async function openDetail(id:string){
    if(!owner)return;
    setError('');
    try{setDetail(await loadCustomer(shopId,id));}
    catch(e){setError((e as Error).message);}
  }
  async function save(e:React.FormEvent){
    e.preventDefault();if(busy)return;
    if(!validCustomer(draft)){setError(t('customers.validError'));return;}
    setBusy(true);setError('');setNotice('');
    try{
      if(editing){
        await editCustomer(shopId,editing,{name:draft.name,phone:draft.phone,address:draft.address||null});
        setNotice(t('customers.updateSuccess'));
        if(detail?.customer.id===editing)await openDetail(editing);
      }else{
        await createCustomer(shopId,{name:draft.name,phone:draft.phone,address:draft.address});
        setNotice(t('customers.saveSuccess'));
      }
      setDraft(emptyCustomer());setEditing(null);setRevision(x=>x+1);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function restore(customer:Customer){
    if(!owner)return;
    try{await editCustomer(shopId,customer.id,{active:true});setRevision(x=>x+1);setDetail(null);setNotice(t('customers.restored'));}
    catch(e){setError((e as Error).message);}
  }
  async function archive(customer:Customer){
    if(!owner||!window.confirm(customer.name+t('customers.confirmArchive')))return;
    try{await editCustomer(shopId,customer.id,{active:false});setRevision(x=>x+1);setDetail(null);setNotice(t('customers.archived'));}
    catch(e){setError((e as Error).message);}
  }
  return <section className="customer-management">
    <div className="heading"><div><div className="eyebrow">{language==='bn'?'গ্রাহক':'CUSTOMERS'}</div><h1>{t('customers.title')}</h1>
      <p>{t('customers.description')}</p></div></div>
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success"><CheckCircle2 size={15}/>{notice}</p>}
    <div className="customer-module-layout">
      <div className="panel customer-list-panel">
        <label className="customer-search"><Search size={17}/><input placeholder={t('customers.searchPlaceholder')}
          aria-label={t('customers.search')} value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/></label>
        <small>{t('customers.total')} {number(total)} {t('customers.people')}</small>
        <div className="customer-directory-list">
          {list.map(c=><div className="customer-directory-row" key={c.id}>
            <div className="customer-avatar"><UserRound size={17}/></div>
            <button type="button" className="customer-row-info" disabled={!owner} onClick={()=>void openDetail(c.id)}>
              <strong>{c.name} {!c.active&&<small>({t('customers.inactive')})</small>}</strong>
              <small>{c.phone}{c.address?' · '+c.address:''}</small></button>
            {owner&&<button type="button" className="secondary customer-edit" onClick={()=>{
              setEditing(c.id);setDraft(fromCustomer(c));}}>{t('common.edit')}</button>}
          </div>)}
          {!list.length&&<div className="nothing">{t('customers.none')}</div>}
        </div>
        <div className="customer-pagination">
          <button className="secondary" type="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>{t('common.previous')}</button>
          <span>{t('customers.page')} {number(page)}</span>
          <button className="secondary" type="button" disabled={page*25>=total} onClick={()=>setPage(p=>p+1)}>{t('common.next')}</button>
        </div>
      </div>
      <div className="customer-side">
        <form className="panel customer-editor" onSubmit={save}>
          <DocumentScanAssist shopId={shopId} disabled={busy}
            fields={[
              {key:'customerName',label:'গ্রাহকের নাম'},
              {key:'phone',label:'ফোন নম্বর'},
              {key:'address',label:'ঠিকানা'}
            ]}
            onApply={found=>setDraft(current=>({
              ...current,
              ...(found.customerName?{name:found.customerName}:{}),
              ...(found.phone?{phone:found.phone}:{}),
              ...(found.address?{address:found.address}:{})
            }))}/>

          <h2><Plus size={18}/>{t(editing?'customers.edit':'customers.new')}</h2>
          <label>{t('common.name')} *<input required value={draft.name} maxLength={120} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
          <label>{t('common.phone')} *<input required type="tel" inputMode="tel" value={draft.phone} maxLength={22}
            placeholder="01XXXXXXXXX" onChange={e=>setDraft({...draft,phone:e.target.value})}/></label>
          <label>{t('common.addressOptional')}<textarea rows={2} maxLength={260} value={draft.address}
            onChange={e=>setDraft({...draft,address:e.target.value})}/></label>
          <div className="customer-form-buttons"><button className="primary" disabled={busy}>{t(busy?'customers.saving':'common.save')}</button>
            {editing&&<button className="secondary" type="button" onClick={()=>{setEditing(null);setDraft(emptyCustomer());}}>{t('common.cancel')}</button>}</div>
        </form>
        {owner&&detail&&<div className="panel customer-statement">
          <div className="customer-detail-title"><h2>{detail.customer.name}</h2>
            <button type="button" className="secondary" onClick={()=>setDetail(null)}>{t('common.close')}</button></div>
          <p>{detail.customer.phone}{detail.customer.address?' · '+detail.customer.address:''}</p>
          <p className="customer-last-order">{t('customers.lastPurchase')}: {detail.invoices.length?new Date(Math.max(...detail.invoices.map(i=>new Date(i.issuedAt).getTime()))).toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'}):t('customers.noInvoice')}</p>
          <div className="customer-summary">
            <span>{t('customers.gross')}<strong>{formatBDT(detail.summary.grossIssuedMinor)}</strong></span>
            <span>{t('customers.sales')}<strong>{formatBDT(detail.summary.adjustedActiveSalesMinor)}</strong></span>
            <span>{t('customers.collections')}<strong>{formatBDT(detail.summary.collectedEventMinor)}</strong></span>
            <span>{t('customers.refunds')}<strong>{formatBDT(detail.summary.refundedRecordedMinor)}</strong></span>
            <span>{t('customers.due')}<strong>{formatBDT(detail.summary.dueMinor)}</strong></span>
            <span>{t('customers.adjustments')}<strong>{formatBDT(detail.summary.creditAdjustmentMinor)}</strong></span>
          </div>
          <small>{t('customers.netFlow')}: {formatBDT(detail.summary.recordedNetFlowMinor)}। {t('customers.unsettledNote')}</small>
          <h3>{t('customers.invoiceHistory')} ({number(detail.summary.invoiceCount)})</h3>
          {detail.invoices.map(i=><div key={i.id} className="customer-history-row">
            <span>#{i.number} <small>{new Date(i.issuedAt).toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</small>{i.trackedOrder&&<small> · {t('customers.memo')}</small>}</span>
            <span>{formatBDT(i.totalMinor)}
              <small>{i.status==='VOIDED'?t('customers.voided'):
                i.status==='REFUNDED'?t('customers.refunded'):t('customers.duePrefix')+' '+formatBDT(i.dueMinor)}</small>
              {i.refundedMinor>0&&<small>{t('customers.refundRecord')} {formatBDT(i.refundedMinor)}</small>}
              {i.creditAdjustedMinor>0&&<small>{t('customers.creditAdjusted')} {formatBDT(i.creditAdjustedMinor)}</small>}
              {owner&&onOpenEmi&&i.trackedOrder&&i.status==='POSTED'&&i.dueMinor>0&&
                <button type="button" className="secondary" onClick={()=>onOpenEmi(i.id)}>
                  {language==='bn'?'কিস্তি / বকেয়া আদায়':'Installments / collect due'}
                </button>}
            </span>
          </div>)}
          {!detail.invoices.length&&<p>{t('customers.noLinked')}</p>}
          <h3>{t('customers.eventHistory')}</h3>
          {(detail.events??[]).map(e=><div key={e.kind+e.id} className="customer-history-row">
            <span><b>#{e.invoiceNumber}</b><small>{e.day} · {t(e.kind==='COLLECTION'?'customers.collectionEvent':e.kind==='REFUND_RECORDED'?'customers.refundEvent':'customers.nonCashEvent')}</small></span>
            <span>{formatBDT(e.amountMinor)}<small>{e.method??(e.nonCash?t('customers.nonCashSettlement'):'—')}{e.recordedOnly?' · '+t('customers.notBankRefund'):''}</small>{e.reason&&<small title={e.reason}>{e.reason}</small>}</span>
          </div>)}
          {!(detail.events??[]).length&&<p>{t('customers.noEvents')}</p>}
          {detail.eventsTruncated&&<small>{t('customers.latestEvents')}</small>}
          {detail.invoices.length===detail.historyLimit&&<small>{t('customers.latestBills')}</small>}
          <G11LoyaltyPanel key={shopId+'-loyalty-'+detail.customer.id}
            shopId={shopId} customerId={detail.customer.id} owner={owner}/>
          <MarketingConsentPanel key={shopId+'-'+detail.customer.id} shopId={shopId}
            customerId={detail.customer.id} owner={owner} transport={marketingConsentTransport}/>
          {detail.customer.active&&onStartBill&&<button className="primary customer-start-bill" type="button" onClick={()=>onStartBill(detail.customer)}>{t('customers.startBill')}</button>}
          {detail.customer.active?<button className="secondary customer-archive" type="button"
            onClick={()=>void archive(detail.customer)}>{t('customers.archive')}</button>:
            <button className="secondary customer-archive" type="button"
              onClick={()=>void restore(detail.customer)}>{t('customers.restore')}</button>}
        </div>}
      </div>
    </div>
    {owner&&<CustomerIntelligencePanel shopId={shopId} owner={owner} revision={revision}/>}
    {owner&&<G11CustomerCampaignSection key={shopId+'-g11'} shopId={shopId} owner={owner}/>}
    {owner&&<G11CouponManager key={shopId+'-coupons'} shopId={shopId} owner={owner}/>}
    {owner&&<G11LoyaltyPricingManager key={shopId+'-loyalty-price'} shopId={shopId} owner={owner}/>}
  </section>;
}
