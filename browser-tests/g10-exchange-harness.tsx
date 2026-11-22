import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {G10ExchangeWorkspace} from '../web/commerce/G10ExchangeWorkspace.js';
import type {G10ServerQuote} from '../web/commerce/g10-exchange-client.js';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p=new URLSearchParams(window.location.search);
const role=p.get('cashier')==='1'?'CASHIER' as const:'OWNER' as const;
const enabled=p.get('enabled')==='1';
function Page(){
  const [handoff,setHandoff]=useState(false);
  const [currentRole,setCurrentRole]=useState(role);
  return <div style={{maxWidth:620,margin:'auto',padding:12,fontFamily:'sans-serif'}}>
    <button type="button" onClick={()=>setCurrentRole('CASHIER')}>QA revoke owner</button>
    <G10ExchangeWorkspace shopId={id(1)} actorUserId={id(p.get('otheruser')==='1'?9:8)} role={currentRole} enabled={enabled}
      originalInvoices={[{id:id(2),label:'QA Original invoice',lines:[{
        id:id(3),label:'QA original piece',returnedBeforeMinor:'0'}]}]}
      replacementProducts={[{id:id(4),label:'QA replacement box',
        units:[{id:id(10),label:'Box of 12',code:'BOX'},
          {id:id(11),label:'Carton of 120',code:'CARTON'},
          {id:id(12),label:'Pack of 6',code:'PACK'}]}]}
      quoteOnServer={async (draft,cursor)=>{
        if(p.get('slowQuote')==='1')
          await new Promise(resolve=>setTimeout(resolve,450));
        const cheaper=p.get('downgrade')==='1';
        const packMode=p.get('pack')==='1';
        const pack=(ids:string[]|undefined,after?:string)=>({required:true,eligibleCount:3,requestedCount:1,selectionVerified:ids?.length===1,selected:(ids??[]).filter(Boolean).map(physicalId=>({physicalId,kind:'BOX' as const,factor:2})),page:{options:(after?[id(22)]:[id(20),id(21)]).map(physicalId=>({physicalId,kind:'BOX' as const,factor:2})),nextAfterId:after?null:id(21)}});
        return {
          verified:true,originalInvoiceId:draft.originalInvoiceId,
          originalInvoiceLineId:draft.originalInvoiceLineId,
          replacementProductId:draft.replacementProductId,
          replacementSellingUnitId:draft.replacementSellingUnitId??null,
          reason:draft.replacementSellingUnitId?'G10_MUS_OR_SPLIT_WRITER_A00_PENDING':undefined,
          returnedQuantity:draft.returnedQuantity,
          replacementQuantity:draft.replacementQuantity,
          expectedReturnCreditBeforeMinor:'0',expectedReplacementUnitPriceMinor:cheaper?4000:6000,
          returnedCreditMinor:'5000',replacementTotalMinor:cheaper?'4000':'6000',
          additionalCollectionMinor:cheaper?'0':'1000',
          manualRefundDueMinor:cheaper?'1000':'0',
          ...(packMode?{packQuote:{original:pack(draft.originalPhysicalPackIds,cursor?.originalPackAfterId),replacement:pack(draft.replacementPhysicalPackIds,cursor?.replacementPackAfterId),selectionVerified:draft.originalPhysicalPackIds?.length===1&&draft.replacementPhysicalPackIds?.length===1,advisoryOnly:true as const}}:{}),
          downgradeRefundWriterCertified:false,postingAllowed:!packMode&&!Boolean(draft.replacementSellingUnitId)
        } satisfies G10ServerQuote;
      }}
      onCashierHandoff={()=>setHandoff(true)}/>
    <output data-testid="cashier-handoff">{handoff?'PREPARED':'NONE'}</output>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Page/>);
