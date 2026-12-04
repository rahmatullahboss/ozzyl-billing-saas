import React,{useEffect,useState} from 'react';
import {UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';
import {planReorderPurchaseHandoff,type ReorderPurchasePrefill} from '../../shared/reorder-purchase-handoff.js';
import {baseToSaleQuantity,reorderForScenario,REORDER_ASSUMPTIONS,
  type ProductIntelligenceResponse,type MovementFilter,type ProductVelocityRow,
  type VelocityWindow,type ReorderScenario
} from '../../shared/product-intelligence-contract.js';
import './ProductIntelligencePanel.css';
import {useLanguage,getStoredLanguage,translate} from '../i18n.js';

const labelKeys:Record<MovementFilter, 'pi.all'|'pi.fast'|'pi.slow'|'pi.normal'|'pi.new'|'pi.unsold'|'pi.zero'|'pi.unknown'>={
  ALL:'pi.all',FAST:'pi.fast',SLOW:'pi.slow',NORMAL:'pi.normal',NEW:'pi.new',UNSOLD:'pi.unsold',DEAD_STOCK:'pi.unsold',ZERO_SALES:'pi.zero',UNKNOWN:'pi.unknown'
};
const baseLabel=(unit:UnitCode)=>translate(unit==='PCS'?'pi.pieces':unit==='KG'||unit==='G'?'pi.grams':unit==='L'||unit==='ML'?'pi.ml':'pi.mm',getStoredLanguage());
function BaseQuantity({value,unit}:{value:string;unit:UnitCode}){
  const {t}=useLanguage();
  if(!/^(0|[1-9]\d*)$/.test(value))return <span>{t('pi.check')}</span>;
  return <span>{baseToSaleQuantity(BigInt(value),unit)} {UNIT_LABEL[unit]}
    {unit!=='PCS'&&<small className="pi-base">({value} {baseLabel(unit)})</small>}
  </span>;
}
function ProductCard({item,scenario,shopId,onPlanPurchase}:{
  item:ProductVelocityRow;scenario:ReorderScenario;shopId:string;
  onPlanPurchase?:(selection:ReorderPurchasePrefill)=>void
}){
  const {t,number,language}=useLanguage();
  const reorder=reorderForScenario(item,scenario);
  const selection=onPlanPurchase?planReorderPurchaseHandoff(shopId,item,scenario):null;
  return <article className="pi-product">
    <header>
      <div><strong>{item.name}</strong><small>{item.sku||t('pi.skuNone')} · {UNIT_LABEL[item.unitCode]} · {t('pi.catalogDays')} {number(item.ageDays)} {t('pi.days')}</small></div>
      <span className={'pi-status pi-status-'+item.classification}>{item.classification==='DEAD_STOCK'?(language==='bn'?'ডেড স্টক (৯০ দিন)':'Dead stock (90 days)'):t(labelKeys[item.classification])}</span>
    </header>
    <dl className="pi-data">
      <div><dt>{t('pi.onHand')}</dt><dd><BaseQuantity value={item.onHandBase} unit={item.unitCode}/></dd></div>
      <div><dt>{t('pi.reserved')}</dt><dd><BaseQuantity value={item.reservedBase} unit={item.unitCode}/></dd></div>
      <div><dt>{t('pi.available')}</dt><dd><BaseQuantity value={item.availableBase} unit={item.unitCode}/></dd></div>
      <div><dt>{t('pi.netSales')}</dt><dd>{item.netSoldQuantity===null?t('pi.check'):item.netSoldQuantity+' '+UNIT_LABEL[item.unitCode]}</dd></div>
      <div><dt>{t('pi.daily')}</dt><dd>{item.avgDailyDemand===null?'N/A':item.avgDailyDemand+' '+UNIT_LABEL[item.unitCode]}</dd></div>
      <div><dt>{t('pi.cover')}</dt><dd>{item.daysOfCover===null?'N/A':item.daysOfCover+' '+t('pi.days')}</dd></div>
    </dl>
    <details><summary>{t('pi.details')}</summary>
      <p>{t('pi.gross')}: {item.grossDemandQuantity??'N/A'} · {t('pi.returns')}: {item.returnedQuantity??'N/A'} · {t('pi.net')}: {item.netSoldQuantity??'N/A'} {UNIT_LABEL[item.unitCode]}</p>
      <p>{number(item.observedDays)} {t('pi.observed')}</p>
    </details>
    <div className="pi-reorder">
      <strong>{t('pi.reorder')}</strong>
      {reorder?<>
        <p>{t('pi.suggested')}: <b>{reorder.suggestedQuantity} {UNIT_LABEL[item.unitCode]}</b>
          <small> ({reorder.suggestedBase} {baseLabel(item.unitCode)})</small></p>
        <small>{t('pi.target')} {reorder.targetQuantity} {UNIT_LABEL[item.unitCode]} · {t('pi.assumption')} ({scenario.coverageDays}/{scenario.leadTimeDays}/{scenario.safetyDays})</small>
        {selection&&<button type="button" onClick={()=>onPlanPurchase?.(selection)}>{t('pi.openPurchasePlan')}</button>}
      </>:<p className="pi-muted">{t('pi.noSuggested')}</p>}
    </div>
  </article>;
}
export function ProductIntelligencePanel({shopId,onPlanPurchase}:{
  shopId:string;onPlanPurchase?:(selection:ReorderPurchasePrefill)=>void
}){
  const {t,language,number}=useLanguage();
  const [windowDays,setWindowDays]=useState<VelocityWindow>(30);
  const [view,setView]=useState<MovementFilter>('ALL');
  const [page,setPage]=useState(1);
  const [searchText,setSearchText]=useState('');
  const [search,setSearch]=useState('');
  const [revision,setRevision]=useState(0);
  const [leadDays,setLeadDays]=useState(REORDER_ASSUMPTIONS.leadTimeDays as number);
  const [safetyDays,setSafetyDays]=useState(REORDER_ASSUMPTIONS.safetyDays as number);
  const [report,setReport]=useState<ProductIntelligenceResponse|null>(null);
  const scenario:ReorderScenario={coverageDays:REORDER_ASSUMPTIONS.coverageDays,
    leadTimeDays:leadDays,safetyDays};
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    const qs=new URLSearchParams({windowDays:String(windowDays),view,page:String(page),
      pageSize:'20',search});
    setLoading(true);setError('');
    fetch('/api/shops/'+encodeURIComponent(shopId)+'/retail/product-intelligence?'+qs,{
      credentials:'same-origin',signal:abort.signal
    }).then(async response=>{
      if(!response.ok)throw new Error(response.status===401?t('pi.login'):
        response.status===403?t('pi.forbidden'):t('pi.fetchError'));
      return response.json() as Promise<ProductIntelligenceResponse>;
    }).then(value=>{if(!abort.signal.aborted){setReport(value);setLoading(false);}})
      .catch(err=>{if(!abort.signal.aborted){setError(String(err.message));setReport(null);setLoading(false);}});
    return ()=>abort.abort();
  },[shopId,windowDays,view,page,search,revision]);
  return <section className="pi-panel" aria-labelledby="pi-heading">
    <div className="pi-heading">
      <div><h2 id="pi-heading">{t('pi.title')}</h2>
        <p>{t('pi.owner')}</p></div>
      <button type="button" onClick={()=>setRevision(v=>v+1)}>{t('common.refresh')}</button>
    </div>
    <div className="pi-controls">
      <label>{t('pi.period')}
        <select value={windowDays} onChange={e=>{setWindowDays(Number(e.target.value) as VelocityWindow);setPage(1);}}>
          <option value={30}>{number(30)} {t('pi.days')}</option><option value={60}>{number(60)} {t('pi.days')}</option><option value={90}>{number(90)} {t('pi.days')}</option>
        </select>
      </label>
      <label>{t('pi.kind')}
        <select value={view} onChange={e=>{setView(e.target.value as MovementFilter);setPage(1);}}>
          {Object.entries(labelKeys).map(([key,label])=><option value={key} key={key}>{key==='DEAD_STOCK'?(language==='bn'?'ডেড স্টক (৯০ দিন)':'Dead stock (90 days)'):t(label)}</option>)}
        </select>
      </label>
      <form onSubmit={e=>{e.preventDefault();setPage(1);setSearch(searchText.trim());}}>
        <label>{t('pi.nameSku')}<input value={searchText} onChange={e=>setSearchText(e.target.value)}
          maxLength={80} placeholder={t('pi.searchHint')}/></label>
        <button type="submit">{t('pi.search')}</button>
      </form>
    </div>
    <fieldset className="pi-plan-controls">
      <legend>{t('pi.scenarioTitle')}</legend>
      <p>{t('pi.scenarioHelp')}</p>
      <div className="pi-plan-inputs">
        <label>{t('pi.leadDays')} <input type="number" min={0} max={90} step={1}
          value={leadDays} onChange={e=>setLeadDays(Number(e.target.value))}/></label>
        <label>{t('pi.safetyDays')} <input type="number" min={0} max={30} step={1}
          value={safetyDays} onChange={e=>setSafetyDays(Number(e.target.value))}/></label>
        <button type="button" onClick={()=>{setLeadDays(REORDER_ASSUMPTIONS.leadTimeDays);
          setSafetyDays(REORDER_ASSUMPTIONS.safetyDays);}}>{t('pi.resetScenario')}</button>
      </div>
      {(!Number.isInteger(leadDays)||leadDays<0||leadDays>90||
        !Number.isInteger(safetyDays)||safetyDays<0||safetyDays>30)&&
        <p role="alert">{t('pi.invalidScenario')}</p>}
    </fieldset>
    <div role="status" aria-live="polite">{loading?t('pi.loading'):error}</div>
    {!loading&&!error&&report&&<>
      <p className="pi-caption">{report.from} – {report.to}, {t('pi.dhaka')} · {t('pi.serverTime')} {new Date(report.asOf).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p>
      <p className="pi-muted">{t('pi.explainer')} {language==='bn'?'চাহিদা ও পুনরায় অর্ডার করার পরামর্শ প্রকৃত SALE/RETURN/REFUND/VOID স্টক মুভমেন্টের তারিখ অনুযায়ী; পুরোনো মুভমেন্ট প্রমাণ না থাকলে পরামর্শ বন্ধ।':'Demand and reorder suggestions use dated physical stock movements; missing historical movement evidence disables suggestions.'}</p>
      {report.products.length===0?<div className="pi-empty">{t('pi.empty')}</div>:
        <div className="pi-grid">{report.products.map(item=>
          <ProductCard key={item.productId} item={item} scenario={scenario}
            shopId={shopId} onPlanPurchase={onPlanPurchase}/>)}</div>}
      <nav aria-label={t('pi.page')} className="pi-pages">
        <span>{t('pi.total')} {number(report.total)} · {t('pi.page')} {number(report.page)}/{number(Math.max(report.pages,1))}</span>
        <button type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>{t('pi.prev')}</button>
        <button type="button" disabled={page>=report.pages} onClick={()=>setPage(p=>p+1)}>{t('pi.next')}</button>
      </nav>
      <p className="pi-disclaimer">{t('pi.disclaimer')}</p>
    </>}
  </section>;
}
