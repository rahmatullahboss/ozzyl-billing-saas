import React,{useEffect,useState,useCallback,useRef} from 'react';
import './g16-branch-workspace.css';
import {G16PcsQuarantine} from './G16PcsQuarantine.js';
import {G16StockReconciliation} from './G16StockReconciliation.js';
import {G16ProductAvailability} from './G16ProductAvailability.js';
import {G16SerialInspection} from './G16SerialInspection.js';
import {G16NonstockSerials} from './G16NonstockSerials.js';
import {G16NonstockPackOpen} from './G16NonstockPackOpen.js';
import {G16HistoricalSerialRelease} from './G16HistoricalSerialRelease.js';
import {G16SealedShortage} from './G16SealedShortage.js';
import {G16TransferSerialPicker} from './G16TransferSerialPicker.js';
import {G16AccountingReadiness} from './G16AccountingReadiness.js';
import {G16OpeningBalanceEvidence} from './G16OpeningBalanceEvidence.js';
import {GLChartAccounts} from './GLChartAccounts.js';
import {GLFiscalCalendarSettings} from './GLFiscalCalendarSettings.js';

type Branch={id:string;code:string;name:string;active:boolean;revision:string};
type Location={id:string;branchId:string|null;code:string;name:string;kind:'SALEABLE'|'WAREHOUSE'|'QUARANTINE';active:boolean;revision:string};
type TransferDestination=Pick<Location,'id'|'branchId'|'code'|'name'|'kind'>;
type Transfer={id:string;status:string;revision:string;sourceCode:string;destinationCode:string|null;originRecoveryOnly?:boolean;
  inTransitBase:string;requestedAt:string};
type Progress={requestedBase:number;approvedBase:number;dispatchedBase:number;
  acceptedBase:number;quarantinedBase:number;lostBase:number;returnedBase:number;returnReceivedBase?:number};
type SerialOption={id:string;serialNumber:string;packKind?:'BOX'|'CARTON';memberIds?:string[];quarantineAllowed?:boolean;lossAllowed?:boolean;shortageAllowed?:boolean;members?:{unitId:string;serialNumber:string}[]};
type BatchOption={id:string;batchNumber:string;expiresOn:string;pieces:string;recalled:boolean;canAccept:boolean};
type SerialLane='dispatch'|'accepted'|'quarantine'|'lost'|'returned'|'reverse';
type Line={id:string;productId:string;unitCode:string;progress:Progress;
  serialOptions?:{tracked:boolean;dispatch:SerialOption[];forward:SerialOption[];reverse:SerialOption[]};
  batchOptions?:{tracked:boolean;dispatch:BatchOption[];forward:BatchOption[];reverse:BatchOption[];quarantineReady?:boolean;lossReady?:boolean;truncated:boolean};
  inTransitBase:number;forwardInTransitBase?:number;returnInTransitBase?:number};
type TransferDetail={originRecoveryOnly?:boolean;canDispatch:boolean;canReceive:boolean;canRecoverOrigin:boolean;transfer:{id:string;status:string;revision:string;reason?:string;destination_location_id?:string};
  lines:Line[];events:{id:string;action:string;createdAt:string;detail:unknown}[]};
type Stock={productId:string;productName:string;physicalBase:string;reservedBase:string;availableBase:string};
type HistoricalDueBucket={knownDueMinor:string;knownInvoices:string;unknownInvoices:string;unknownOriginalMinor:string;exactDueMinor:string|null};
type HistoricalDueSnapshot={cutoffAt?:string;completeDay?:boolean;branch:HistoricalDueBucket;attributed:HistoricalDueBucket;unattributed:HistoricalDueBucket;shop:HistoricalDueBucket};
type MethodBucket={count:string;minor:string};
type PaymentMethodDetail={direction:'COLLECTION'|'REFUND';method:string;internal:boolean;branch:MethodBucket;unattributed:MethodBucket;shop:MethodBucket};
type DisposalBucket={total:string;known:string;unknown:string;verifiedWriteOffMinor:string;exactWriteOffMinor:string|null};
type SupplierReturnCostBucket={total:string;known:string;unknown:string;creditMinor:string;verifiedCreditMinor:string;verifiedCarryingCostMinor:string;exactCarryingCostMinor:string|null;verifiedVarianceMinor:string;exactVarianceMinor:string|null};
type OperatingResult={scope:'SHOP';coverage:'COMPLETE_RECORDED_SOURCES'|'INCOMPLETE_UNKNOWN';blockers:string[];netRevenueMinor:string|null;physicalCogsMinor:string|null;grossMarginMinor:string|null;expenseIncurredMinor:string;expensePaidMinor:string;disposalWriteOffMinor:string|null;transitWriteOffMinor:string|null;supplierReturnVarianceMinor:string|null;recordedOperatingResultMinor:string|null;auditedNetProfit:false};
type FinancePeriodReport={shopOperatingResult?:OperatingResult;transitLoss?:{branch:DisposalBucket;attributed:DisposalBucket;unattributed:DisposalBucket;shop:DisposalBucket;basis:string;cashPosted:false};supplierReturnCost?:{branch:SupplierReturnCostBucket;unattributed:SupplierReturnCostBucket;shop:SupplierReturnCostBucket;basis:string;cashIncluded:false};inventoryDisposal?:{branch:DisposalBucket;attributed:DisposalBucket;unattributed:DisposalBucket;shop:DisposalBucket;basis:string;cashPosted:false}|null;paymentMethods?:PaymentMethodDetail[];historicalDue?:{opening:HistoricalDueSnapshot;closing:HistoricalDueSnapshot};branchId:string;from:string;to:string;events:{kind:string;
  branch:{count:string;minor:string};shop:{count:string;minor:string};unattributed:{count:string;minor:string}}[]};
const financeEventLabels:Record<string,string>={
  INVOICE_ISSUED:'মূল বিল ইস্যু',INVOICE_VOIDED:'বিল বাতিল',RETURN_CREDIT:'রিটার্ন ক্রেডিট',
  CASH_COLLECTION_RECORDED:'নগদ আদায় রেকর্ড',MANUAL_NONCASH_COLLECTION_RECORDED:'ম্যানুয়াল ব্যাংক/মোবাইল আদায়',
  EXCHANGE_CREDIT_APPLIED:'এক্সচেঞ্জ ক্রেডিট প্রয়োগ',CASH_REFUND_RECORDED:'নগদ রিফান্ড রেকর্ড',
  MANUAL_NONCASH_REFUND_RECORDED:'ম্যানুয়াল ব্যাংক/মোবাইল রিফান্ড',EXCHANGE_CREDIT_RELEASED:'এক্সচেঞ্জ ক্রেডিট ফেরত',
  DRAWER_COLLECTION:'প্রকৃত ড্রয়ার আদায়',DRAWER_REFUND_DISBURSED:'প্রকৃত ড্রয়ার রিফান্ড',
  SUPPLIER_CASH_PAID:'সাপ্লায়ারকে প্রকৃত নগদ প্রদান',SUPPLIER_CASH_RECEIVED:'সাপ্লায়ারের প্রকৃত নগদ ফেরত',
  SUPPLIER_BANK_PAID_RECORDED:'সাপ্লায়ার ব্যাংক প্রদান (রেকর্ড)',SUPPLIER_MOBILE_PAID_RECORDED:'সাপ্লায়ার মোবাইল প্রদান (রেকর্ড)',
  SUPPLIER_BANK_REFUND_RECORDED:'সাপ্লায়ার ব্যাংক ফেরত (রেকর্ড)',SUPPLIER_MOBILE_REFUND_RECORDED:'সাপ্লায়ার মোবাইল ফেরত (রেকর্ড)'};
type BranchMarginTotals={state:'TOO_LARGE'|'COMPLETE_SCAN';totalInvoices:string;scanLimit:number;
  verifiedInvoices:number|null;unknownInvoices:number|null;verifiedOnlyTotals:BranchMargin['verifiedOnlyTotalsOnPage']|null;
  fullPeriodGrossMarginMinor:string|null;asOf:string};
type BranchMargin={totalInvoices:string;page:number;limit:number;verifiedInvoicesOnPage:number;unknownInvoicesOnPage:number;
  verifiedOnlyTotalsOnPage:{netRevenueMinor:string;netPhysicalCogsMinor:string;grossMarginMinor:string};
  fullPageGrossMarginMinor:string|null;
  invoices:{invoiceId:string;invoiceNumber:string;coverage:string;grossMarginMinor:string|null}[]};
type BranchReport={
  authority:{mode:string;certified:boolean};stockByKind:{
    kind:string;physicalBase:string;reservedBase:string;availableBase:string
  }[];transfers:{openCount:string;outboundInTransitBase:string;inboundInTransitBase:string};
  finance:{issuedMinor:string;collectedMinor:string;refundedMinor:string;cashDrawerCollectedMinor:string;
    dueMinor:string;cashRefundRecordedMinor:string;cashRefundPayableMinor:string;cashRefundDisbursedMinor:string;
    cashCollectionRecordedMinor:string;manualNoncashCollectionRecordedMinor:string;
    manualNoncashRefundRecordedMinor:string;bankSettlementVerified:false}|null;
  unapportionedHistory?:{historicInvoices:string;historicCollections:string;historicRefunds:string};
  financePeriod?:FinancePeriodReport;
};
type Cashier={id:string;display_name:string;role:string;active:boolean};
type Grant={userId:string;active:boolean;revision:string};
type Product={id:string;name:string};
const number=(value:string)=>Number(value)||0;
async function requestJson<T>(shopId:string,path:string,method='GET',body?:unknown):Promise<T>{
  const headers:Record<string,string>={'content-type':'application/json','x-ozzyl-client':'1'};
  if(method!=='GET')headers['idempotency-key']=crypto.randomUUID().replaceAll('-','');
  const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+path,{
    method,credentials:'same-origin',headers,
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error((data as {message?:string;code?:string}).code??'G16_NETWORK_ERROR');
  return data as T;
}
type HistoricalProductValuation={productId:string;productName:string;unitCode:string;through:string;cutoff:string;completeDay:boolean;
  scope:'SHOP_GLOBAL_PRODUCT';status:'KNOWN'|'UNKNOWN';reason:string|null;physicalBase:string|null;
  unknownBase:string|null;exactAssetMinor:string|null};
type HistoricalShopValuation={state:'COMPLETE_SCAN'|'TOO_LARGE';totalProducts:string;scanLimit:number;knownProducts:number|null;unknownProducts:number|null;verifiedOnlyAssetMinor:string|null;exactAssetMinor:string|null;products:HistoricalProductValuation[]};
const assetMoney=(minor:string)=>'৳'+(BigInt(minor)/100n).toString()+'.'+(BigInt(minor)%100n).toString().padStart(2,'0');
type HistoricalBranchValue={status:'UNKNOWN'|'WHOLE_POOL'|'SPLIT_POOL';reason:string|null;branchPhysicalBase:string|null;branchReservedBase:string|null;unlocatedPhysicalBase:string|null;exactAssetMinor:string|null;indicativeShare:{numeratorMinor:string;denominator:string}|null};
function HistoricalProductValuationPanel({shopId,products,through,branchId}:{shopId:string;products:readonly Product[];through:string;branchId:string}){
  const [productId,setProductId]=useState(''),[report,setReport]=useState<HistoricalProductValuation|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [branchValue,setBranchValue]=useState<HistoricalBranchValue|null>(null),[branchError,setBranchError]=useState('');
  const [cohort,setCohort]=useState<HistoricalShopValuation|null>(null),[cohortBusy,setCohortBusy]=useState(false),[cohortError,setCohortError]=useState('');
  async function loadCohort(){
    if(cohortBusy)return;setCohortBusy(true);setCohort(null);setCohortError('');
    try{setCohort(await requestJson<HistoricalShopValuation>(shopId,'/retail/cogs/historical-shop-valuation?'+new URLSearchParams({through})));}
    catch(e){setCohortError((e as Error).message);}
    finally{setCohortBusy(false);}
  }
  const pending=useRef(0);
  async function load(){
    if(!productId||busy)return;
    const revision=++pending.current;setBusy(true);setReport(null);setError('');setBranchValue(null);setBranchError('');
    try{
      const q=new URLSearchParams({productId,through});
      const r=await requestJson<HistoricalProductValuation>(shopId,'/retail/cogs/historical-valuation?'+q);
      if(revision===pending.current)setReport(r);
      try{
        const b=await requestJson<HistoricalBranchValue>(shopId,'/retail/cogs/historical-branch-valuation?'+new URLSearchParams({productId,through,branchId}));
        if(revision===pending.current)setBranchValue(b);
      }catch(e){if(revision===pending.current)setBranchError((e as Error).message);}
    }catch(e){if(revision===pending.current)setError((e as Error).message);}
    finally{if(revision===pending.current)setBusy(false);}
  }
  return <div className="g16-panel">
    <h3>ঐতিহাসিক মজুত মূল্য — দোকানের সম্পূর্ণ পণ্য, শাখা নয়</h3>
    <p>{through} পর্যন্ত মূল stock ও approved COGS evidence।</p>
    <button className="secondary" type="button" disabled={cohortBusy} onClick={()=>void loadCohort()}>{cohortBusy?'যাচাই হচ্ছে…':'দোকানের মজুত মূল্য একত্রে যাচাই করুন'}</button>
    {cohortError&&<p role="alert">{cohortError}</p>}
    {cohort?.state==='TOO_LARGE'&&<p role="status">{cohort.totalProducts} পণ্য — একবারে যাচাই সীমা {cohort.scanLimit}; অসম্পূর্ণ যোগফল দেখানো হয়নি।</p>}
    {cohort?.state==='COMPLETE_SCAN'&&<div role="status">
      <p>যাচাইকৃত {cohort.knownProducts}, অজানা {cohort.unknownProducts} / {cohort.totalProducts} পণ্য।</p>
      <p>যাচাইকৃত অংশ: {assetMoney(cohort.verifiedOnlyAssetMinor!)} · সম্পূর্ণ মূল্য: {cohort.exactAssetMinor===null?'অজানা':assetMoney(cohort.exactAssetMinor)}</p>
      {cohort.products.filter(p=>p.exactAssetMinor===null).map(p=><p key={p.productId}>{p.productName}: {p.reason}</p>)}
      <small>বর্তমান tracked বা ঐতিহাসিক stock evidence-যুক্ত পণ্যের হিসাব; branch allocation নয়।</small>
    </div>}
    <label>পণ্য<select aria-label="Historical valuation product" value={productId} onChange={e=>{pending.current++;setBusy(false);setReport(null);setError('');setBranchValue(null);setBranchError('');setProductId(e.target.value);}}>
      <option value="">পণ্য নির্বাচন করুন</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    <button className="secondary" type="button" disabled={!productId||busy} onClick={()=>void load()}>{busy?'যাচাই হচ্ছে…':'মজুত মূল্য যাচাই করুন'}</button>
    {error&&<p role="alert">{error}</p>}
    {report&&<div role="status">
      <p>{report.productName} · {report.completeDay?'দিনশেষ':'বর্তমান রেকর্ড পর্যন্ত'}</p>
      {report.physicalBase!==null&&<p>Global physical base: {report.physicalBase} ({report.unitCode})</p>}
      <p>{report.exactAssetMinor!==null?'যাচাইকৃত মজুত মূল্য ৳'+(BigInt(report.exactAssetMinor)/100n).toString()+'.'+(BigInt(report.exactAssetMinor)%100n).toString().padStart(2,'0'):'মজুত মূল্য অজানা: '+(report.reason??'UNKNOWN')}</p>
      <small>শাখাভিত্তিক asset allocation, বর্তমান বাজারদর বা audited net profit নয়।</small>
      {branchError&&<p role="alert">{branchError}</p>}
      {branchValue&&<div aria-label="Historical location valuation">
        <h4>রেকর্ডেড লোকেশন — নির্বাচিত শাখা</h4>
        {branchValue.branchPhysicalBase!==null&&<p>মজুত {branchValue.branchPhysicalBase} · Reserved {branchValue.branchReservedBase} · লোকেশন অমিল {branchValue.unlocatedPhysicalBase}</p>}
        <p>{branchValue.exactAssetMinor!==null?'সম্পূর্ণ cost pool-এর অংশ: '+assetMoney(branchValue.exactAssetMinor):'শাখার প্রকৃত cost pool অজানা: '+branchValue.reason}</p>
        {branchValue.indicativeShare&&<p>দোকানের WAC অনুযায়ী আনুপাতিক নির্দেশক (posted cost নয়): {branchValue.indicativeShare.numeratorMinor} / {branchValue.indicativeShare.denominator} minor units</p>}
        <small>বর্তমান নিবন্ধিত শাখা-লোকেশন mapping; ঐতিহাসিক শাখা পরিচয় বা আলাদা branch cost ledger প্রমাণিত নয়।</small>
      </div>}
    </div>}
  </div>;
}
export function G16BranchWorkspace({shopId,owner,products,staff}:{
  shopId:string;owner:boolean;products:readonly Product[];staff:readonly Cashier[]
}){
  const [branches,setBranches]=useState<Branch[]>([]);
  const [locations,setLocations]=useState<Location[]>([]);
  const [transferDestinations,setTransferDestinations]=useState<TransferDestination[]>([]);
  const [transfers,setTransfers]=useState<Transfer[]>([]);
  const [selectedBranch,setSelectedBranch]=useState('');
  const [selectedLocation,setSelectedLocation]=useState('');
  const [selectedTransfer,setSelectedTransfer]=useState('');
  const [detail,setDetail]=useState<TransferDetail|null>(null);
  const [stock,setStock]=useState<Stock[]>([]);
  const [report,setReport]=useState<BranchReport|null>(null);
  const [financeFrom,setFinanceFrom]=useState(''),[financeTo,setFinanceTo]=useState('');
  const [financeRange,setFinanceRange]=useState<{from:string;to:string}|null>(null);
  const [marginPage,setMarginPage]=useState(1);
  const [margin,setMargin]=useState<BranchMargin|null>(null);
  const [marginError,setMarginError]=useState('');
  const [marginTotals,setMarginTotals]=useState<BranchMarginTotals|null>(null);
  const [totalsBusy,setTotalsBusy]=useState(false),[totalsError,setTotalsError]=useState('');
  const totalsKey=useRef(0);
  useEffect(()=>{totalsKey.current++;setMarginTotals(null);setTotalsBusy(false);setTotalsError('');},[shopId,selectedBranch,financeRange,transfers]);
  async function loadTotals(){
    if(!financeRange||!selectedBranch||totalsBusy)return;
    const key=++totalsKey.current;setTotalsBusy(true);setTotalsError('');
    try{
      const q=new URLSearchParams({branchId:selectedBranch,...financeRange});
      const r=await requestJson<BranchMarginTotals>(shopId,'/reports/branch-margin-totals?'+q);
      if(key===totalsKey.current)setMarginTotals(r);
    }catch(e){if(key===totalsKey.current)setTotalsError((e as Error).message);}
    finally{if(key===totalsKey.current)setTotalsBusy(false);}
  }
  useEffect(()=>{setMarginPage(1);},[shopId,selectedBranch,financeRange]);
  useEffect(()=>{
    let live=true;setMargin(null);setMarginError('');
    if(owner&&selectedBranch&&financeRange){
      const query=new URLSearchParams({branchId:selectedBranch,...financeRange,page:String(marginPage)});
      void requestJson<BranchMargin>(shopId,'/reports/branch-margin?'+query)
        .then(x=>{if(live)setMargin(x);}).catch(e=>{if(live)setMarginError((e as Error).message);});
    }
    return()=>{live=false;};
  },[shopId,owner,selectedBranch,financeRange,marginPage,transfers]);

  const [newBranch,setNewBranch]=useState({code:'',name:''});
  const [branchName,setBranchName]=useState('');
  const [locationName,setLocationName]=useState('');
  const [locationStateReason,setLocationStateReason]=useState('');
  const selectedBranchRecord=branches.find(b=>b.id===selectedBranch);
  const selectedLocationRecord=locations.find(l=>l.id===selectedLocation);
  useEffect(()=>{setBranchName(selectedBranchRecord?.name??'');},[shopId,selectedBranch,selectedBranchRecord?.name,selectedBranchRecord?.revision]);
  useEffect(()=>{setLocationName(selectedLocationRecord?.name??'');setLocationStateReason('');},[shopId,selectedLocation,selectedLocationRecord?.name,selectedLocationRecord?.revision]);
  const [newLocation,setNewLocation]=useState({code:'',name:'',kind:'SALEABLE' as Location['kind'],branchId:''});
  const [grantUser,setGrantUser]=useState('');
  const [grants,setGrants]=useState<Grant[]>([]);
  const [grantsLoadedBranch,setGrantsLoadedBranch]=useState('');
  const [grantsEpoch,setGrantsEpoch]=useState(0);
  const [grantActive,setGrantActive]=useState(true);
  const [sourceLocation,setSourceLocation]=useState('');
  const [destinationLocation,setDestinationLocation]=useState('');
  // A transfer cannot target its own source. Keep a valid alternate
  // destination selected when source or authorized directory changes.
  useEffect(()=>{
    const valid=transferDestinations.filter(l=>l.id!==sourceLocation);
    if(!valid.some(l=>l.id===destinationLocation))
      setDestinationLocation(valid[0]?.id??'');
  },[sourceLocation,destinationLocation,transferDestinations]);
  const [quarantineLocation,setQuarantineLocation]=useState('');
  const [reason,setReason]=useState('');
  const [productId,setProductId]=useState('');
  const [requestedBase,setRequestedBase]=useState('1');
  const [dispatchAmount,setDispatchAmount]=useState<Record<string,string>>({});
  const [serialSelection,setSerialSelection]=useState<Record<string,string[]>>({});

  const [receiptAmount,setReceiptAmount]=useState<Record<string,{accepted:string;quarantine:string;lost:string;returned:string}>>({});
  const [inspection,setInspection]=useState('');
  const [originReturnAmounts,setOriginReturnAmounts]=useState<Record<string,string>>({});
  const [pending,setPending]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const refresh=useCallback(async()=>{
    const [b,l,t]=await Promise.all([
      requestJson<{branches:Branch[]}>(shopId,'/branches'),
      requestJson<{locations:Location[];transferDestinations?:TransferDestination[]}>(shopId,'/inventory-locations'),
      requestJson<{transfers:Transfer[];originRecoveries?:Transfer[]}>(shopId,'/inventory-transfers')
    ]);
    const visibleTransfers=[...t.transfers,...(t.originRecoveries??[])];
    const destinations=l.transferDestinations??l.locations.filter(x=>x.active&&x.kind!=='QUARANTINE');
    setBranches(b.branches);setLocations(l.locations);setTransferDestinations(destinations);setTransfers(visibleTransfers);
    setSelectedBranch(old=>b.branches.some(x=>x.id===old)?old:b.branches[0]?.id??'');
    setSelectedLocation(old=>l.locations.some(x=>x.id===old)?old:l.locations[0]?.id??'');
    setSourceLocation(old=>l.locations.some(x=>x.id===old&&x.active&&x.kind!=='QUARANTINE')?old:l.locations.find(x=>x.active&&x.kind!=='QUARANTINE')?.id??'');
    setDestinationLocation(old=>destinations.some(x=>x.id===old)?old:destinations[0]?.id??'');
    setSelectedTransfer(old=>visibleTransfers.some(x=>x.id===old)?old:visibleTransfers[0]?.id??'');
  },[shopId]);
  useEffect(()=>{let live=true;void refresh().catch(e=>{if(live)setError((e as Error).message);});
    return()=>{live=false;};},[refresh]);
  useEffect(()=>{let live=true;setDetail(null);setSerialSelection({});
    if(selectedTransfer)void requestJson<TransferDetail>(shopId,'/inventory-transfers/'+selectedTransfer+(transfers.find(t=>t.id===selectedTransfer)?.originRecoveryOnly?'?originRecovery=1':''))
      .then(x=>{if(live){setDetail(x);setDispatchAmount(Object.fromEntries(
        x.lines.map(l=>[l.id,String(l.batchOptions?.tracked?0:Math.max(0,l.progress.approvedBase-l.progress.dispatchedBase))])));
        setReceiptAmount(Object.fromEntries(x.lines.map(l=>[l.id,{
          accepted:String(l.batchOptions?.tracked?0:l.forwardInTransitBase??l.inTransitBase),quarantine:'0',lost:'0',returned:'0'
        }])));
        setOriginReturnAmounts(Object.fromEntries(x.lines.map(l=>[l.id,
          String(l.batchOptions?.tracked?0:l.returnInTransitBase??0)])));
      }}).catch(e=>{if(live)setError((e as Error).message);});
    return()=>{live=false;};},[shopId,selectedTransfer,transfers]);
  useEffect(()=>{let live=true;setStock([]);
    if(selectedLocation&&selectedLocationRecord?.active)void requestJson<{stock:Stock[]}>(shopId,
      '/inventory-locations/'+selectedLocation+'/stock')
      .then(x=>{if(live)setStock(x.stock);}).catch(e=>{if(live)setError((e as Error).message);});
    return()=>{live=false;};},[shopId,selectedLocation,selectedLocationRecord?.active,transfers]);
  useEffect(()=>{let live=true;setReport(null);
    if(selectedBranch)void requestJson<BranchReport>(shopId,
      '/reports/branch-summary?branchId='+selectedBranch+(owner&&financeRange?
        '&from='+encodeURIComponent(financeRange.from)+'&to='+encodeURIComponent(financeRange.to):''))
      .then(x=>{if(live)setReport(x);}).catch(e=>{if(live)setError((e as Error).message);});
    return()=>{live=false;};},[shopId,selectedBranch,transfers,owner,financeRange]);
  useEffect(()=>{
    let live=true;
    setGrants([]);setGrantsLoadedBranch('');
    if(owner&&selectedBranch)void requestJson<{grants:Grant[]}>(shopId,
      '/branches/'+selectedBranch+'/grants')
      .then(x=>{if(live){setGrants(x.grants);setGrantsLoadedBranch(selectedBranch);}})
      .catch(e=>{if(live)setError((e as Error).message);});
    return()=>{live=false;};
  },[shopId,owner,selectedBranch,grantsEpoch]);
  useEffect(()=>{
    setGrantActive(grants.find(g=>g.userId===grantUser)?.active??true);
  },[grants,grantUser]);
  async function action(fn:()=>Promise<unknown>){
    if(pending)return;
    setPending(true);setError('');setNotice('');
    try{await fn();setNotice('সার্ভারে লেনদেন নথিভুক্ত হয়েছে।');
      await refresh();}catch(e){setError((e as Error).message);
    }finally{setPending(false);}
  }
  const inputNumber=(raw:string)=>{
    if(!/^(?:0|[1-9][0-9]*)$/.test(raw)||Number(raw)>1000000000)
      throw Error('G16_INVALID_BASE_QUANTITY');
    return Number(raw);
  };


  const selectedIds=(line:Line,lane:SerialLane)=>serialSelection[line.id+':'+lane]??[];
  const serialPicker=(line:Line,lane:SerialLane,options:SerialOption[],expected:number)=>{
    if(!line.serialOptions?.tracked)return null;
    const selected=selectedIds(line,lane);
    if(!detail)return null;
    return <G16TransferSerialPicker key={shopId+':'+detail.transfer.id+':'+detail.transfer.revision+':'+line.id+':'+lane}
      shopId={shopId} transferId={detail.transfer.id} revision={detail.transfer.revision} lineId={line.id} lane={lane}
      options={options} selected={selected} expected={expected} disabled={pending} onChange={ids=>setSerialSelection(s=>({...s,[line.id+':'+lane]:ids}))}/>;
  };
  const batchSelected=(line:Line,lane:SerialLane)=>serialSelection['batch:'+line.id+':'+lane]??[];
  const batchPicker=(line:Line,lane:SerialLane)=>{
    const batch=line.batchOptions;if(!batch?.tracked)return null;
    if((lane==='lost'&&!batch.lossReady)||(lane==='quarantine'&&!batch.quarantineReady))return <small>Batch disposition pending</small>;
    const options=lane==='dispatch'?batch.dispatch:lane==='reverse'?batch.reverse:batch.forward;
    const otherLanes:SerialLane[]=['accepted','quarantine','lost','returned'];
    const choices=options.filter(x=>!otherLanes.includes(lane)||!otherLanes.some(other=>other!==lane&&batchSelected(line,other).includes(x.id)));
    return <div className="g16-serial-picker"><label>সম্পূর্ণ অবশিষ্ট ব্যাচ / Whole lot
      <select aria-label={'Batch '+lane+' '+line.id} multiple disabled={pending} value={batchSelected(line,lane)} onChange={e=>{
        const ids=Array.from(e.currentTarget.selectedOptions,x=>x.value);
        const total=choices.filter(x=>ids.includes(x.id)).reduce((sum,x)=>sum+Number(x.pieces),0);
        const limit=lane==='dispatch'?line.progress.approvedBase-line.progress.dispatchedBase:lane==='reverse'?line.returnInTransitBase??0:line.forwardInTransitBase??0;
        if(total>limit){setError('Selected whole-lot quantity exceeds original transfer balance');return;}
        setSerialSelection(old=>({...old,['batch:'+line.id+':'+lane]:ids}));
        if(lane==='dispatch')setDispatchAmount(old=>({...old,[line.id]:String(total)}));
        else if(lane==='reverse')setOriginReturnAmounts(old=>({...old,[line.id]:String(total)}));
        else setReceiptAmount(old=>({...old,[line.id]:{...(old[line.id]??{accepted:'0',quarantine:'0',lost:'0',returned:'0'}),[lane]:String(total)}}));
      }}>
      {choices.map(x=><option key={x.id} value={x.id} disabled={lane==='accepted'&&!x.canAccept}>{x.batchNumber} · {x.pieces} pcs · {x.expiresOn}{x.recalled?' · Recalled':''}</option>)}
      </select></label>{batch.truncated&&<small>Only first 500 eligible batches shown.</small>}</div>;
  };
  const name=(id:string)=>locations.find(l=>l.id===id)?.name??'Unknown';
  const transferStatus=detail?.transfer.status??'';
  const selectedGrant=grants.find(g=>g.userId===grantUser);
  const grantsReady=!!selectedBranch&&grantsLoadedBranch===selectedBranch;
  const reloading=()=>void action(async()=>{await refresh();});
  const money=(minor:string)=>{if(!/^\d+$/.test(minor))return '—';const amount=BigInt(minor);
    return '৳'+(amount/100n).toLocaleString('en-BD')+'.'+String(amount%100n).padStart(2,'0');};
  const signedMoney=(minor:string)=>minor.startsWith('-')&&/^[1-9]\d*$/.test(minor.slice(1))?'−'+money(minor.slice(1)):money(minor);
  return <section className="g16-workspace" aria-label="Multi-branch and warehouse management">
    <div className="g16-head">
      <div><h1>শাখা ও গুদাম ব্যবস্থাপনা</h1><p>Shop-level হিসাব অপরিবর্তিত রেখে শাখা, গুদাম, স্টক ও স্থানান্তর পর্যবেক্ষণ</p></div>
      <button className="secondary" type="button" onClick={reloading} disabled={pending}>রিফ্রেশ</button>
    </div>
    {error&&<p role="alert" className="g16-error">{error}</p>}
    {notice&&<p role="status" className="g16-notice">{notice}</p>}
    {report&&!report.authority.certified&&<p role="status" className="g16-warning">
      G16 location-ledger এখনো {report.authority.mode}। Physical count, A00 cutover ও সব writer certification ছাড়া transfer posting চালু নয়।
    </p>}
    <div className="g16-grid">
      <section className="g16-panel">
        <h2>শাখা</h2>
        <label>শাখা নির্বাচন<select value={selectedBranch} onChange={e=>setSelectedBranch(e.target.value)}>
          <option value="">শাখা নেই</option>{branches.map(b=><option key={b.id} value={b.id}>{b.name} · {b.active?'সক্রিয়':'বন্ধ'}</option>)}
        </select></label>
        {owner&&<form onSubmit={e=>{e.preventDefault();void action(()=>requestJson(
          shopId,'/branches','POST',newBranch));}}>
          <h3>নতুন শাখা</h3>
          <label>কোড<input value={newBranch.code} maxLength={24} onChange={e=>setNewBranch(s=>({...s,code:e.target.value.toUpperCase()}))} required/></label>
          <label>নাম<input value={newBranch.name} onChange={e=>setNewBranch(s=>({...s,name:e.target.value}))} required/></label>
          <button className="primary" disabled={pending}>শাখা তৈরি</button>
        </form>}
        {owner&&selectedBranchRecord&&<form onSubmit={e=>{e.preventDefault();void action(()=>requestJson(
          shopId,'/branches/'+selectedBranchRecord.id,'PATCH',{name:branchName.trim(),expectedRevision:Number(selectedBranchRecord.revision)}));}}>
          <h3>শাখার নাম সংশোধন</h3>
          <label>নাম<input required minLength={2} maxLength={120} value={branchName} onChange={e=>setBranchName(e.target.value)}/></label>
          <button className="secondary" disabled={pending||branchName.trim().length<2||branchName.trim()===selectedBranchRecord.name}>নাম সংরক্ষণ</button>
        </form>}
        {owner&&selectedBranch&&<form onSubmit={e=>{e.preventDefault();void action(async()=>{
          try{
            await requestJson(shopId,'/branches/'+selectedBranch+'/grants/'+grantUser,'PUT',{
              active:grantActive,expectedRevision:Number(selectedGrant?.revision??0)
            });
          }finally{setGrantsEpoch(epoch=>epoch+1);}
        });}}>
          <h3>ক্যাশিয়ার অ্যাক্সেস</h3>
          <label>ক্যাশিয়ার<select value={grantUser} onChange={e=>setGrantUser(e.target.value)} required>
            <option value="">নির্বাচন করুন</option>{staff.filter(s=>s.role==='CASHIER'&&s.active).map(s=>
              <option key={s.id} value={s.id}>{s.display_name}</option>)}
          </select></label>
          <p className="g16-muted" aria-live="polite">Grant revision: {grantsReady?(selectedGrant?.revision??'0'):'লোড হচ্ছে'} (স্বয়ংক্রিয়)</p>
          <label><input type="checkbox" checked={grantActive} onChange={e=>setGrantActive(e.target.checked)}/> অনুমতি সক্রিয়</label>
          <button className="secondary" disabled={pending||!grantsReady||!grantUser||
            selectedGrant?.active===grantActive||(!selectedGrant&&!grantActive)}>Grant / Revoke</button>
          <p className="g16-muted">Revision পরিবর্তিত হলে stale action বাতিল হবে। প্রতিটি grant/revoke audit হয়।</p>
        </form>}
      </section>
      <section className="g16-panel">
        <h2>স্টক লোকেশন</h2>
        <label>লোকেশন<select value={selectedLocation} onChange={e=>setSelectedLocation(e.target.value)}>
          <option value="">লোকেশন নেই</option>{locations.map(l=><option key={l.id} value={l.id}>
            {l.name} · {l.kind} · {l.active?'সক্রিয়':'বন্ধ'}</option>)}
        </select></label>
        <div className="g16-scroll"><table><thead><tr><th>পণ্য</th><th>মজুত</th><th>রিজার্ভ</th><th>বিক্রয়যোগ্য</th></tr></thead>
          <tbody>{stock.map(s=><tr key={s.productId}><td>{s.productName}</td>
            <td>{s.physicalBase}</td><td>{s.reservedBase}</td><td>{s.availableBase}</td></tr>)}
          {!stock.length&&<tr><td colSpan={4}>এই লোকেশনে যাচাইকৃত স্টক নেই</td></tr>}</tbody></table></div>
        {owner&&locations.find(l=>l.id===selectedLocation&&l.kind!=='QUARANTINE')&&<G16HistoricalSerialRelease key={shopId+':historical:'+selectedLocation} shopId={shopId} locationId={selectedLocation}/>}
        {owner&&locations.find(l=>l.id===selectedLocation&&l.active&&l.kind==='QUARANTINE')&&<React.Fragment key={shopId+':nonstock:'+selectedLocation}><G16NonstockSerials shopId={shopId} locationId={selectedLocation}/><G16NonstockPackOpen shopId={shopId} locationId={selectedLocation}/></React.Fragment>}
        {owner&&locations.find(l=>l.id===selectedLocation&&l.active&&l.kind==='QUARANTINE')&&<G16SerialInspection
          key={shopId+':'+selectedLocation} shopId={shopId} source={locations.find(l=>l.id===selectedLocation)!}
          locations={locations} onReleased={refresh}/>}
        {owner&&selectedLocationRecord&&<form onSubmit={e=>{e.preventDefault();void action(()=>requestJson(
          shopId,'/inventory-locations/'+selectedLocationRecord.id,'PATCH',
          {name:locationName.trim(),expectedRevision:Number(selectedLocationRecord.revision)}));}}>
          <h3>লোকেশনের নাম সংশোধন</h3>
          <label>নাম<input required minLength={2} maxLength={120} value={locationName} onChange={e=>setLocationName(e.target.value)}/></label>
          <button className="secondary" disabled={pending||locationName.trim().length<2||locationName.trim()===selectedLocationRecord.name}>নাম সংরক্ষণ</button>
          <p className="g16-muted">মূল লোকেশন, কোড, শাখা ও স্টক অপরিবর্তিত থাকবে।</p>
        </form>}
        {owner&&selectedLocationRecord&&<form onSubmit={e=>{e.preventDefault();void action(()=>requestJson(
          shopId,'/inventory-locations/'+selectedLocationRecord.id+'/state','PATCH',
          {active:!selectedLocationRecord.active,expectedRevision:Number(selectedLocationRecord.revision),reason:locationStateReason.trim()}));}}>
          <h3>লোকেশনের সক্রিয়তা</h3>
          <label>কারণ<input required minLength={12} maxLength={300} value={locationStateReason} onChange={e=>setLocationStateReason(e.target.value)}/></label>
          <button className="secondary" disabled={pending||locationStateReason.trim().length<12}>{selectedLocationRecord.active?'লোকেশন বন্ধ করুন':'পুনরায় সক্রিয় করুন'}</button>
          <p className="g16-muted">স্টক, স্থানান্তর বা পূর্বের custody evidence থাকলে বন্ধ করা যাবে না।</p>
        </form>}
        {owner&&<form onSubmit={e=>{e.preventDefault();void action(()=>requestJson(
          shopId,'/inventory-locations','POST',{
            ...newLocation,branchId:newLocation.branchId||null
          }));}}>
          <h3>নতুন লোকেশন</h3>
          <label>কোড<input value={newLocation.code} onChange={e=>setNewLocation(s=>({...s,code:e.target.value.toUpperCase()}))} required/></label>
          <label>নাম<input value={newLocation.name} onChange={e=>setNewLocation(s=>({...s,name:e.target.value}))} required/></label>
          <label>ধরন<select value={newLocation.kind} onChange={e=>setNewLocation(s=>({...s,kind:e.target.value as Location['kind']}))}>
            <option value="SALEABLE">বিক্রয়যোগ্য</option><option value="WAREHOUSE">গুদাম</option>
            <option value="QUARANTINE">কোয়ারেন্টাইন</option>
          </select></label>
          <label>শাখা<select value={newLocation.branchId} onChange={e=>setNewLocation(s=>({...s,branchId:e.target.value}))}>
            <option value="">Shop-wide warehouse</option>
            {branches.filter(b=>b.active).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
          <button className="primary" disabled={pending}>লোকেশন তৈরি</button>
        </form>}
      </section>
    </div>
    <section className="g16-panel">
      <h2>শাখা থেকে শাখায় স্টক স্থানান্তর</h2>
      <form className="g16-request-form" onSubmit={e=>{e.preventDefault();void action(()=>requestJson(
        shopId,'/inventory-transfers','POST',{
          sourceLocationId:sourceLocation,destinationLocationId:destinationLocation,
          reason,lines:[{productId,requestedBase:inputNumber(requestedBase)}]
        }));}}>
        <label>উৎস<select required value={sourceLocation} onChange={e=>setSourceLocation(e.target.value)}>
          <option value="">নির্বাচন করুন</option>{locations.filter(l=>l.active&&l.kind!=='QUARANTINE').map(l=>
            <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label>গন্তব্য<select required value={destinationLocation} onChange={e=>setDestinationLocation(e.target.value)}>
          <option value="">নির্বাচন করুন</option>{transferDestinations.filter(l=>l.id!==sourceLocation).map(l=>
            <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label>পণ্য<select required value={productId} onChange={e=>setProductId(e.target.value)}>
          <option value="">নির্বাচন করুন</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>Base quantity<input inputMode="numeric" required value={requestedBase}
          onChange={e=>setRequestedBase(e.target.value)}/></label>
        <label className="g16-wide">কারণ<input value={reason} required minLength={5}
          onChange={e=>setReason(e.target.value)}/></label>
        <button className="primary" disabled={pending||!sourceLocation||!destinationLocation||sourceLocation===destinationLocation}>
          Transfer request</button>
      </form>
      <div className="g16-scroll"><table><thead><tr><th>তারিখ</th><th>উৎস</th><th>গন্তব্য</th><th>অবস্থা</th><th>পথে</th><th>বিস্তারিত</th></tr></thead>
        <tbody>{transfers.map(tr=><tr key={tr.id}>
          <td>{new Date(tr.requestedAt).toLocaleDateString('bn-BD')}</td>
          <td>{tr.sourceCode}</td><td>{tr.originRecoveryOnly?'—':tr.destinationCode}</td><td>{tr.originRecoveryOnly?'উৎসে ফেরত গ্রহণ / Origin recovery':tr.status}</td>
          <td>{tr.inTransitBase}</td><td><button type="button" className="secondary" onClick={()=>setSelectedTransfer(tr.id)}>খুলুন</button></td>
        </tr>)}</tbody></table></div>
      {detail&&<div className="g16-transfer-detail">
        <h3>{detail.originRecoveryOnly?'উৎসে ফেরত গ্রহণ / Origin return recovery':'Transfer · '+detail.transfer.status}</h3>
        <p>Revision {detail.transfer.revision} · {detail.transfer.reason}</p>
        {detail.originRecoveryOnly?<p className="g16-muted">শুধু আপনার উৎস লোকেশনে ফেরত আসা মাল গ্রহণ করা যাবে। Only pending original return custody is visible.</p>:<div className="g16-scroll"><table><thead><tr><th>SKU</th><th>অনুরোধ</th><th>অনুমোদিত</th><th>পাঠানো</th><th>গ্রহণ</th><th>ফেরত পথে</th><th>পথে</th></tr></thead>
          <tbody>{detail.lines.map(l=><tr key={l.id}><td>{products.find(p=>p.id===l.productId)?.name??l.productId}</td>
            <td>{l.progress.requestedBase}</td><td>{l.progress.approvedBase}</td>
            <td>{l.progress.dispatchedBase}</td>
            <td>{l.progress.acceptedBase} + Q {l.progress.quarantinedBase}</td>
            <td>{l.returnInTransitBase??0}</td><td>{l.inTransitBase}</td></tr>)}</tbody></table></div>}
        {owner&&transferStatus==='REQUESTED'&&<button className="primary" disabled={pending} onClick={()=>
          void action(()=>requestJson(shopId,'/inventory-transfers/'+selectedTransfer+'/approve','POST',{
            expectedRevision:number(detail.transfer.revision),
            lines:detail.lines.map(l=>({lineId:l.id,approvedBase:l.progress.requestedBase}))
          }))}>অনুমোদন দিন</button>}
        {!detail.originRecoveryOnly&&detail.canDispatch&&['APPROVED','DISPATCHED','PARTIALLY_RECEIVED'].includes(transferStatus)&&<form onSubmit={e=>{e.preventDefault();
          const lines=detail.lines.filter(l=>number(dispatchAmount[l.id]??'')>0).map(l=>({
            lineId:l.id,dispatchBase:inputNumber(dispatchAmount[l.id]),
            ...(l.serialOptions?.tracked?{dispatchSerialIds:selectedIds(l,'dispatch')}:{}) ,
            ...(l.batchOptions?.tracked?{dispatchBatchIds:batchSelected(l,'dispatch')}:{})
          }));
          void action(()=>requestJson(shopId,'/inventory-transfers/'+selectedTransfer+'/dispatch','POST',{
            expectedRevision:number(detail.transfer.revision),lines
          }));}}>
          <h3>Dispatch — রিজার্ভ স্টক পাঠানো যাবে না</h3>
          {detail.lines.map(l=><div key={l.id}><label>{products.find(p=>p.id===l.productId)?.name??l.productId}
            <input inputMode="numeric" readOnly={!!l.batchOptions?.tracked} value={dispatchAmount[l.id]??'0'}
              onChange={e=>setDispatchAmount(s=>({...s,[l.id]:e.target.value}))}/></label>
            {serialPicker(l,'dispatch',l.serialOptions?.dispatch??[],number(dispatchAmount[l.id]??'0'))}{batchPicker(l,'dispatch')}</div>)}
          <button className="secondary" disabled={pending||!detail.lines.some(l=>
            number(dispatchAmount[l.id]??'')>0)}>Dispatch</button>
        </form>}
        {!detail.originRecoveryOnly&&detail.canReceive&&['DISPATCHED','PARTIALLY_RECEIVED'].includes(transferStatus)&&<form onSubmit={e=>{e.preventDefault();
          const lines=detail.lines.map(l=>{
            const amount=receiptAmount[l.id]??{accepted:'0',quarantine:'0',lost:'0',returned:'0'};
            return {lineId:l.id,acceptedBase:inputNumber(amount.accepted),
              quarantinedBase:inputNumber(amount.quarantine),
              lostBase:inputNumber(amount.lost),returnedBase:inputNumber(amount.returned),
              ...(l.serialOptions?.tracked?{acceptedSerialIds:selectedIds(l,'accepted'),quarantinedSerialIds:selectedIds(l,'quarantine'),lostSerialIds:selectedIds(l,'lost'),returnedSerialIds:selectedIds(l,'returned')}:{}) ,
              ...(l.batchOptions?.tracked?{acceptedBatchIds:batchSelected(l,'accepted'),returnedBatchIds:batchSelected(l,'returned'),...(l.batchOptions.quarantineReady?{quarantinedBatchIds:batchSelected(l,'quarantine')}:{ }),...(l.batchOptions.lossReady?{lostBatchIds:batchSelected(l,'lost')}:{})}:{})};
          }).filter(l=>l.acceptedBase+l.quarantinedBase+l.lostBase+l.returnedBase>0);
          void action(()=>requestJson(shopId,'/inventory-transfers/'+selectedTransfer+'/receipts','POST',{
            expectedRevision:number(detail.transfer.revision),lines,
            ...(quarantineLocation?{quarantineLocationId:quarantineLocation}:{}),
            inspectionEvidence:inspection.trim()||'Physical receipt inspected'
          }));}}>
          <h3>Receive — partial, damaged ও return-to-origin</h3>
          <div className="g16-scroll"><table><thead><tr><th>SKU</th><th>গ্রহণ</th><th>Quarantine</th><th>Loss</th><th>উৎসে ফেরত</th></tr></thead><tbody>
            {detail.lines.map(l=><tr key={l.id}><td>{products.find(p=>p.id===l.productId)?.name??l.productId}</td>
              {(['accepted','quarantine','lost','returned'] as const).map(field=><td key={field}>
                <input aria-label={field+' '+l.id} inputMode="numeric" value={receiptAmount[l.id]?.[field]??'0'}
                  readOnly={!!l.batchOptions?.tracked} disabled={(field==='lost'&&!owner)||!!l.batchOptions?.tracked&&((field==='lost'&&!l.batchOptions.lossReady)||(field==='quarantine'&&!l.batchOptions.quarantineReady))}
                  onChange={e=>setReceiptAmount(s=>({...s,[l.id]:{
                    ...(s[l.id]??{accepted:'0',quarantine:'0',lost:'0',returned:'0'}),
                    [field]:e.target.value
                  }}))}/>{serialPicker(l,field,l.serialOptions?.forward??[],number(receiptAmount[l.id]?.[field]??'0'))}{batchPicker(l,field)}</td>)}</tr>)}
          </tbody></table></div>
          <label>কোয়ারেন্টাইন লোকেশন<select value={quarantineLocation}
            onChange={e=>setQuarantineLocation(e.target.value)}>
            <option value="">প্রযোজ্য নয়</option>{locations.filter(l=>l.active&&l.kind==='QUARANTINE'&&l.branchId===locations.find(d=>d.id===detail.transfer.destination_location_id)?.branchId).map(l=>
              <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label>পরিদর্শন / ক্ষতি প্রমাণ<input value={inspection} onChange={e=>setInspection(e.target.value)}
            placeholder="অনুমোদিত physical inspection evidence"/></label>

          <button className="primary" disabled={pending||detail.lines.some(l=>l.batchOptions?.tracked&&((number(receiptAmount[l.id]?.quarantine??'0')>0&&(!l.batchOptions.quarantineReady||!quarantineLocation||inspection.trim().length<12))||(number(receiptAmount[l.id]?.lost??'0')>0&&(!l.batchOptions.lossReady||inspection.trim().length<12))))}>Receive / Reconcile</button>
        </form>}
        {owner&&detail.canReceive&&['DISPATCHED','PARTIALLY_RECEIVED'].includes(transferStatus)&&<G16SealedShortage key={shopId+':'+detail.transfer.id+':'+detail.transfer.revision} shopId={shopId} transferId={detail.transfer.id} revision={detail.transfer.revision} disabled={pending}
          roots={detail.lines.flatMap(l=>(l.serialOptions?.forward??[]).flatMap(p=>p.shortageAllowed&&p.packKind&&p.members&&p.members.length>1&&p.members.length===p.memberIds?.length?[{id:p.id,lineId:l.id,packKind:p.packKind,members:p.members}]:[]))}
          locations={locations.filter(l=>l.active&&l.kind==='QUARANTINE'&&l.branchId===locations.find(d=>d.id===detail.transfer.destination_location_id)?.branchId)} onRecorded={refresh}/>}
        {detail.canRecoverOrigin&&['DISPATCHED','PARTIALLY_RECEIVED'].includes(transferStatus)&&
          detail.lines.some(l=>(l.returnInTransitBase??0)>0)&&<form onSubmit={e=>{e.preventDefault();
            const lines=detail.lines.filter(l=>number(originReturnAmounts[l.id]??'0')>0).map(l=>({
              lineId:l.id,receivedBackBase:inputNumber(originReturnAmounts[l.id]??'0'),
              ...(l.serialOptions?.tracked?{receivedBackSerialIds:selectedIds(l,'reverse')}:{}) ,
              ...(l.batchOptions?.tracked?{receivedBackBatchIds:batchSelected(l,'reverse')}:{})
            }));
            void action(()=>requestJson(shopId,
              '/inventory-transfers/'+selectedTransfer+'/return-receipts','POST',{
                expectedRevision:number(detail.transfer.revision),lines,
                inspectionEvidence:inspection.trim()
              }));}}>
            <h3>উৎস শাখায় ফেরত মাল গ্রহণ — আলাদা নিশ্চিতকরণ</h3>
            <p className="g16-muted">Destination-এর return ঘোষণা স্টক বাড়ায় না।
              উৎস শাখায় পণ্য সরাসরি যাচাই করে তবেই নিচে গ্রহণ করুন।</p>
            {detail.lines.filter(l=>(l.returnInTransitBase??0)>0).map(l=>
              <div key={l.id}><label>ফেরত পথে {products.find(p=>p.id===l.productId)?.name??l.productId}:
                {l.returnInTransitBase}
                <input aria-label={'Origin receive '+l.id} inputMode="numeric" readOnly={!!l.batchOptions?.tracked}
                  value={originReturnAmounts[l.id]??'0'}
                  onChange={e=>setOriginReturnAmounts(s=>({...s,[l.id]:e.target.value}))}/>
              </label>{serialPicker(l,'reverse',l.serialOptions?.reverse??[],number(originReturnAmounts[l.id]??'0'))}{batchPicker(l,'reverse')}</div>)}
            <label>উৎসের প্রমাণ<input value={inspection} onChange={e=>setInspection(e.target.value)}
              minLength={12} placeholder="Origin receiving physical count evidence" required/></label>
            <button className="primary" disabled={pending||inspection.trim().length<12}>
              Origin-confirmed return receipt</button>
          </form>}
        {owner&&['APPROVED','DISPATCHED','PARTIALLY_RECEIVED'].includes(transferStatus)&&
          detail.lines.every(l=>l.inTransitBase===0)&&
          detail.lines.some(l=>l.progress.approvedBase>l.progress.dispatchedBase)&&
          <button className="secondary" disabled={pending||inspection.trim().length<12}
            onClick={()=>void action(()=>requestJson(
              shopId,'/inventory-transfers/'+selectedTransfer+'/reconcile','POST',{
                expectedRevision:number(detail.transfer.revision),reason:inspection.trim()
              }))}>অপূরণীয় approved ঘাটতি নথিভুক্ত করুন (reconciliation required)</button>}
        {owner&&['REQUESTED','APPROVED'].includes(transferStatus)&&<button className="secondary"
          onClick={()=>void action(()=>requestJson(shopId,'/inventory-transfers/'+selectedTransfer+'/cancel','POST',{
            expectedRevision:number(detail.transfer.revision),reason:'Owner cancelled before dispatch'
          }))} disabled={pending}>অনুরোধ বাতিল</button>}
        {!detail.originRecoveryOnly&&<details><summary>অপরিবর্তনীয় event history</summary><ol>{detail.events.map(e=>
          <li key={e.id}>{e.action} · {new Date(e.createdAt).toLocaleString('bn-BD')}</li>)}</ol></details>}
      </div>}
    </section>
    {owner&&<G16PcsQuarantine key={'quarantine:'+shopId} shopId={shopId} products={products}
      locations={locations} active={report?.authority.mode==='ACTIVE'} onChanged={refresh}/>}
    <G16ProductAvailability key={shopId} shopId={shopId} products={products}/>
    {owner&&<G16StockReconciliation key={shopId} products={products}
      load={id=>requestJson(shopId,'/inventory-reconciliation/'+encodeURIComponent(id))}/>}
    {owner&&<GLChartAccounts key={shopId} shopId={shopId}/>}
    {owner&&<GLFiscalCalendarSettings key={'fiscal:'+shopId} shopId={shopId}/>}
    {owner&&selectedBranch&&<section className="g16-panel">
      <h2>Finance — তারিখভিত্তিক হিসাব</h2>
      <form className="g16-form" onSubmit={e=>{e.preventDefault();setError('');setFinanceRange({from:financeFrom,to:financeTo});}}>
        <label>শুরুর তারিখ<input aria-label="Finance period start" type="date" required value={financeFrom} onChange={e=>setFinanceFrom(e.target.value)}/></label>
        <label>শেষের তারিখ<input aria-label="Finance period end" type="date" required min={financeFrom||undefined} value={financeTo} onChange={e=>setFinanceTo(e.target.value)}/></label>
        <button type="submit" className="secondary">হিসাব দেখুন</button>
        <button type="button" className="secondary" onClick={()=>setFinanceRange(null)}>তারিখ ফিল্টার সরান</button>
      </form>
      {financeRange&&!report&&<p role="status">তারিখভিত্তিক হিসাব লোড হচ্ছে…</p>}
      {financeRange&&report&&!report.financePeriod&&<p role="status">Finance schema প্রস্তুত নয়; এই হিসাব এখন পাওয়া যাচ্ছে না।</p>}
      {report?.financePeriod&&<div style={{overflowX:'auto'}}>
        <p>{report.financePeriod.from} — {report.financePeriod.to} (Asia/Dhaka)</p>
        <G16AccountingReadiness report={report.financePeriod}/>
        <G16OpeningBalanceEvidence report={report.financePeriod}/>
        <table aria-label="Branch finance event reconciliation" style={{width:'100%',textAlign:'left'}}>
          <thead><tr><th>লেনদেন</th><th>এই শাখা</th><th>শাখা অজ্ঞাত (দোকান)</th><th>সম্পূর্ণ দোকান</th></tr></thead>
          <tbody>{report.financePeriod.events.map(event=><tr key={event.kind}>
            <th scope="row">{financeEventLabels[event.kind]??event.kind}</th>
            <td>{money(event.branch.minor)} ({event.branch.count})</td>
            <td>{money(event.unattributed.minor)} ({event.unattributed.count})</td>
            <td>{money(event.shop.minor)} ({event.shop.count})</td>
          </tr>)}</tbody>
        </table>
        {report.financePeriod.paymentMethods&&<section>
          <h3>পেমেন্ট পদ্ধতিভিত্তিক আদায় ও রিফান্ড</h3>
          <table aria-label="Branch payment method reconciliation" style={{width:'100%',textAlign:'left'}}>
            <thead><tr><th>লেনদেন</th><th>পদ্ধতি</th><th>এই শাখা</th><th>শাখা অজ্ঞাত</th><th>সম্পূর্ণ দোকান</th></tr></thead>
            <tbody>{report.financePeriod.paymentMethods.map(d=><tr key={d.direction+':'+d.method}>
              <th scope="row">{d.direction==='COLLECTION'?'আদায়':'রিফান্ড'}</th>
              <td>{{CASH:'নগদ',MANUAL_BANK:'ম্যানুয়াল ব্যাংক',MANUAL_MOBILE:'ম্যানুয়াল মোবাইল',EXCHANGE_CREDIT:'অভ্যন্তরীণ এক্সচেঞ্জ ক্রেডিট'}[d.method]??d.method}</td>
              <td>{money(d.branch.minor)} ({d.branch.count})</td><td>{money(d.unattributed.minor)} ({d.unattributed.count})</td><td>{money(d.shop.minor)} ({d.shop.count})</td>
            </tr>)}</tbody>
          </table>
          <p className="g16-muted">এক্সচেঞ্জ ক্রেডিট প্রকৃত টাকা আদায় বা ফেরত নয়। নগদ রিফান্ড রেকর্ড প্রকৃত ড্রয়ার পেআউট থেকে আলাদা। ব্যাংক ও মোবাইল রেকর্ড provider settlement যাচাই করে না।</p>
        </section>}
        {report.financePeriod.shopOperatingResult&&<section>
          <h3>সমগ্র দোকানের রেকর্ডভিত্তিক পরিচালন লাভ/ক্ষতি</h3>
          <table aria-label="Shop recorded operating result" style={{width:'100%',textAlign:'left'}}>
            <thead><tr><th>উপাদান</th><th>পরিমাণ</th></tr></thead>
            <tbody>{([
              ['নিট বিক্রয়',report.financePeriod.shopOperatingResult.netRevenueMinor],
              ['নিট পণ্যব্যয় (COGS)',report.financePeriod.shopOperatingResult.physicalCogsMinor],
              ['Gross margin',report.financePeriod.shopOperatingResult.grossMarginMinor],
              ['সংঘটিত পরিচালন ব্যয়',report.financePeriod.shopOperatingResult.expenseIncurredMinor],
              ['কোয়ারেন্টাইন নিষ্পত্তি',report.financePeriod.shopOperatingResult.disposalWriteOffMinor],
              ['স্থানান্তরে ক্ষতি',report.financePeriod.shopOperatingResult.transitWriteOffMinor],
              ['Supplier credit ও বহনমূল্যের পার্থক্য',report.financePeriod.shopOperatingResult.supplierReturnVarianceMinor],
              ['রেকর্ডভিত্তিক পরিচালন ফল',report.financePeriod.shopOperatingResult.recordedOperatingResultMinor]
            ] as [string,string|null][]).map(([label,value])=><tr key={label}><th>{label}</th><td>{value===null?'অজানা':signedMoney(value)}</td></tr>)}</tbody>
          </table>
          {report.financePeriod.shopOperatingResult.coverage==='INCOMPLETE_UNKNOWN'&&<p role="status">মূল হিসাবের প্রমাণ অসম্পূর্ণ; সম্পূর্ণ পরিচালন ফল দেখানো হচ্ছে না। ({report.financePeriod.shopOperatingResult.blockers.join(', ')})</p>}
          <p className="g16-muted">বিল ইস্যু, ক্রেডিট ও পণ্যের ব্যয় মূল ঘটনার তারিখে; পরিচালন ব্যয় বর্তমান রেকর্ডে সংঘটিত তারিখ অনুযায়ী। ব্যয়ের পরিশোধ আবার বাদ দেওয়া হয় না। এটি সম্পূর্ণ দোকানের হিসাব, কোনো শাখায় কৃত্রিম খরচ বণ্টন বা নিরীক্ষিত নিট লাভ নয়।</p>
        </section>}
        {report.financePeriod.inventoryDisposal&&<section>
          <h3>কোয়ারেন্টাইন পণ্য নিষ্পত্তির মূল্যহ্রাস (Inventory write-off)</h3>
          <table aria-label="Inventory disposal valuation" style={{width:'100%',textAlign:'left'}}>
            <thead><tr><th>হিসাব</th><th>নিষ্পত্তি</th><th>যাচাইকৃত খরচ</th><th>সম্পূর্ণ খরচ</th></tr></thead>
            <tbody>{(['branch','unattributed','shop'] as const).map(scope=>{const d=report.financePeriod!.inventoryDisposal![scope];return <tr key={scope}><th>{scope==='branch'?'এই শাখা':scope==='shop'?'সম্পূর্ণ দোকান':'শাখা অজ্ঞাত'}</th><td>{d.total} (অজানা {d.unknown})</td><td>{money(d.verifiedWriteOffMinor)}</td><td>{d.exactWriteOffMinor===null?'অজানা':money(d.exactWriteOffMinor)}</td></tr>;})}</tbody>
          </table>
          <p className="g16-muted">মূল PCS ও সমর্থিত Pharmacy quarantine disposal-এর দোকানভিত্তিক weighted-average cost; নগদ বা ব্যাংক প্রদান নয়, পৃথক শাখার ক্রয়মূল্যও নয়। অন্যান্য inventory loss এতে অন্তর্ভুক্ত নয়।</p>
        </section>}
        {report.financePeriod.transitLoss&&<section>
          <h3>স্থানান্তরের পথে হারানো পণ্যের মূল্যহ্রাস</h3>
          <table aria-label="Transit loss valuation" style={{width:'100%',textAlign:'left'}}>
            <thead><tr><th>হিসাব</th><th>ক্ষতির ঘটনা</th><th>যাচাইকৃত খরচ</th><th>সম্পূর্ণ খরচ</th></tr></thead>
            <tbody>{(['branch','unattributed','shop'] as const).map(scope=>{const d=report.financePeriod!.transitLoss![scope];return <tr key={scope}><th>{scope==='branch'?'এই গ্রহণকারী শাখা':scope==='shop'?'সম্পূর্ণ দোকান':'শাখা অজ্ঞাত'}</th><td>{d.total} (অজানা {d.unknown})</td><td>{money(d.verifiedWriteOffMinor)}</td><td>{d.exactWriteOffMinor===null?'অজানা':money(d.exactWriteOffMinor)}</td></tr>;})}</tbody>
          </table>
          <p className="g16-muted">প্রাপ্তি রেকর্ডের তারিখ ও গ্রহণকারী শাখা অনুযায়ী shop carrying cost। এটি নগদ প্রদান, পৃথক শাখার ক্রয়মূল্য বা চূড়ান্ত শাখাভিত্তিক লাভ নয়।</p>
        </section>}
        {report.financePeriod.supplierReturnCost&&<section>
          <h3>সাপ্লায়ার রিটার্ন — ক্রেডিট ও মজুতের বহনমূল্য</h3>
          <table aria-label="Supplier return carrying cost and credit" style={{width:'100%',textAlign:'left'}}>
            <thead><tr><th>হিসাব</th><th>রিটার্ন</th><th>সাপ্লায়ার ক্রেডিট</th><th>যাচাইকৃত বহনমূল্য</th><th>সম্পূর্ণ ক্রেডিট-মূল্য পার্থক্য</th></tr></thead>
            <tbody>{(['branch','unattributed','shop'] as const).map(scope=>{const d=report.financePeriod!.supplierReturnCost![scope];return <tr key={scope}><th>{scope==='branch'?'এই শাখা':scope==='shop'?'সম্পূর্ণ দোকান':'শাখা অজ্ঞাত'}</th><td>{d.total} (অজানা {d.unknown})</td><td>{money(d.creditMinor)}</td><td>{money(d.verifiedCarryingCostMinor)}{d.exactCarryingCostMinor===null&&' (আংশিক)'}</td><td>{d.exactVarianceMinor===null?'অজানা':signedMoney(d.exactVarianceMinor)}</td></tr>;})}</tbody>
          </table>
          <p className="g16-muted">মূল supplier return credit থেকে যাচাইকৃত shop carrying cost বাদ দেওয়ার পার্থক্য। এটি টাকা গ্রহণ, ব্যাংক settlement বা সম্পূর্ণ নিট লাভ নয়; অজানা cost থাকলে পূর্ণ পার্থক্য দেখানো হয় না।</p>
        </section>}
        {report.financePeriod.historicalDue&&<section>
          <h3>ঐতিহাসিক বকেয়া — রেকর্ডের সময় অনুযায়ী</h3>
          <table aria-label="Historical recorded receivables" style={{width:'100%',textAlign:'left'}}>
            <thead><tr><th>সময়</th><th>এই শাখা</th><th>শাখা অজ্ঞাত</th><th>সম্পূর্ণ দোকান</th></tr></thead>
            <tbody>{(['opening','closing'] as const).map(k=><tr key={k}><th>{report.financePeriod!.historicalDue![k].completeDay===false?'বর্তমান রেকর্ড পর্যন্ত':k==='opening'?'শুরুর দিনের আগে':'শেষ দিনের শেষে'}</th>
              {(['branch','unattributed','shop'] as const).map(scope=>{const d=report.financePeriod!.historicalDue![k][scope];return <td key={scope}>{d.exactDueMinor===null?<><span>যাচাইকৃত অংশ {money(d.knownDueMinor)}</span><small> · অজানা {d.unknownInvoices} বিল (সম্পূর্ণ বকেয়া অজানা)</small></>:money(d.exactDueMinor)}</td>;})}
            </tr>)}</tbody>
          </table>
          <p className="g16-muted">রেকর্ডেড সময় অনুযায়ী দিনশেষ অথবা বর্তমান snapshot পর্যন্ত হিসাব; backdated collection-এর ব্যবসায়িক তারিখ নয়। ভবিষ্যতের লেনদেনের পূর্বাভাস নয়। সময় অজ্ঞাত বা অসঙ্গত বিলের সম্পূর্ণ বকেয়া দেখানো হয় না।</p>
        </section>}
        <p className="g16-muted">বিলের ইস্যু, বাতিল, রিটার্ন, আদায় ও প্রকৃত ড্রয়ার লেনদেন আলাদা তারিখের ঘটনা। এগুলো যোগ করে লাভ বা নগদ ব্যালেন্স গণনা করবেন না। ম্যানুয়াল ব্যাংক রেকর্ড যাচাইকৃত settlement নয়।</p>
      </div>}
    </section>}
    {owner&&selectedBranch&&financeRange&&<section className="g16-panel">
      <h2>COGS ও Gross Margin — মূল ইস্যু শাখা</h2>
      {marginError?<p role="alert">{marginError}</p>:!margin?<p role="status">মূল cost evidence যাচাই হচ্ছে…</p>:<>
        <p>ইনভয়েস {margin.totalInvoices} · এই পৃষ্ঠায় যাচাইকৃত {margin.verifiedInvoicesOnPage} · অজানা {margin.unknownInvoicesOnPage}</p>
        <div className="g16-summary">
          <div><strong>যাচাইকৃত বিক্রয় (এই পৃষ্ঠা)</strong><span>{money(margin.verifiedOnlyTotalsOnPage.netRevenueMinor)}</span></div>
          <div><strong>যাচাইকৃত COGS (এই পৃষ্ঠা)</strong><span>{money(margin.verifiedOnlyTotalsOnPage.netPhysicalCogsMinor)}</span></div>
          <div><strong>যাচাইকৃত Gross Margin (এই পৃষ্ঠা)</strong><span>{margin.verifiedOnlyTotalsOnPage.grossMarginMinor.startsWith('-')?'-'+money(margin.verifiedOnlyTotalsOnPage.grossMarginMinor.slice(1)):money(margin.verifiedOnlyTotalsOnPage.grossMarginMinor)}</span></div>
        </div>
        {margin.fullPageGrossMarginMinor===null&&<p role="status">অসম্পূর্ণ evidence: পুরো পৃষ্ঠার লাভ অজানা।</p>}
        <div style={{overflowX:'auto'}}><table aria-label="Verified branch invoice margin"><thead><tr><th>বিল</th><th>Coverage</th><th>Gross margin</th></tr></thead><tbody>
          {margin.invoices.map(i=><tr key={i.invoiceId}><td>{i.invoiceNumber}</td><td>{i.coverage}</td><td>{i.grossMarginMinor===null?'অজানা':i.grossMarginMinor.startsWith('-')?'-'+money(i.grossMarginMinor.slice(1)):money(i.grossMarginMinor)}</td></tr>)}
        </tbody></table></div>
        <button type="button" className="secondary" disabled={marginPage===1} onClick={()=>setMarginPage(p=>p-1)}>আগের পৃষ্ঠা</button>
        <button type="button" className="secondary" disabled={BigInt(marginPage*margin.limit)>=BigInt(margin.totalInvoices)} onClick={()=>setMarginPage(p=>p+1)}>পরের পৃষ্ঠা</button>
        <p className="g16-muted">ইস্যু তারিখ অনুযায়ী বিল বাছাই; রিটার্ন বর্তমান snapshot পর্যন্ত। শুধু যাচাইকৃত পৃষ্ঠার subtotal, পূর্ণ সময়ের লাভ বা net profit নয়।</p>
      </>}
    </section>}
    {owner&&selectedBranch&&financeRange&&<HistoricalProductValuationPanel key={shopId+':'+selectedBranch+':'+financeRange.to} shopId={shopId} products={products} through={financeRange.to} branchId={selectedBranch}/>}
    {report&&<section className="g16-panel">
      <h2>শাখাভিত্তিক সারাংশ (বর্তমান অবস্থা / সব সময়)</h2>
      <div className="g16-summary">{report.stockByKind.map(s=><div key={s.kind}><strong>{s.kind}</strong>
        <span>মজুত {s.physicalBase} · Reserved {s.reservedBase} · বিক্রয়যোগ্য {s.availableBase}</span>
      </div>)}
      <div><strong>Transfer</strong><span>Open {report.transfers.openCount} · পথে outgoing {report.transfers.outboundInTransitBase} · incoming {report.transfers.inboundInTransitBase}</span></div></div>
      {owner&&report.finance&&<div className="g16-summary">
        <div><strong>বিল ইস্যু</strong><span>{money(report.finance.issuedMinor)}</span></div>
        <div><strong>আদায় রেকর্ড / Recorded</strong><span>{money(report.finance.collectedMinor)}</span></div>
        <div><strong>নগদ আদায় রেকর্ড</strong><span>{money(report.finance.cashCollectionRecordedMinor)}</span></div>
        <div><strong>ম্যানুয়াল ব্যাংক/মোবাইল আদায় (যাচাই হয়নি)</strong><span>{money(report.finance.manualNoncashCollectionRecordedMinor)}</span></div>
        <div><strong>ম্যানুয়াল ব্যাংক/মোবাইল রিফান্ড (যাচাই হয়নি)</strong><span>{money(report.finance.manualNoncashRefundRecordedMinor)}</span></div>
        <div><strong>রিফান্ড রেকর্ড</strong><span>{money(report.finance.refundedMinor)}</span></div>
        <div><strong>ফিজিক্যাল নগদ ড্রয়ার / Cash collected</strong><span>{money(report.finance.cashDrawerCollectedMinor)}</span></div>
        <div><strong>বকেয়া / Due</strong><span>{money(report.finance.dueMinor)}</span></div>
        <div><strong>নগদ রিফান্ড রেকর্ড / Recorded</strong><span>{money(report.finance.cashRefundRecordedMinor)}</span></div>
        <div><strong>রিফান্ড পরিশোধ বাকি / Payable</strong><span>{money(report.finance.cashRefundPayableMinor)}</span></div>
        <div><strong>নগদ রিফান্ড প্রদান / Disbursed</strong><span>{money(report.finance.cashRefundDisbursedMinor)}</span></div>
      </div>}
      {owner&&report.unapportionedHistory&&<p className="g16-muted">
        পূর্ববর্তী শাখা-অজ্ঞাত রেকর্ড: বিল {report.unapportionedHistory.historicInvoices},
        আদায় {report.unapportionedHistory.historicCollections}, রিফান্ড {report.unapportionedHistory.historicRefunds}।
        কোনো পুরোনো শাখা অনুমান করে বসানো হয়নি।
      </p>}
    </section>}
  </section>;
}
