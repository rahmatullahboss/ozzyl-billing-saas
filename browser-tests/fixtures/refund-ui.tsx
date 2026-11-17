import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RefundDialog} from '../../web/retail/RefundDialog.js';
import {TrackedOrders} from '../../web/TrackedOrders.js';
import {LanguageProvider} from '../../web/i18n.js';
import '../../web/brand-tokens.css';
import '../../web/style.css';
import '../../web/saas-refresh.css';
import '../../web/brand-theme.css';
import '../../web/mobile-experience.css';
import '../../web/tracked-orders.css';
import '../../web/retail-ux-polish.css';
function Fixture(){
  const [open,setOpen]=useState(false),[record,setRecord]=useState('');
  const query=new URLSearchParams(location.search);
  return <main style={{padding:8,minWidth:0}}>
    {query.has('ordinary')?<>
      <button onClick={()=>setOpen(true)}>পূর্ণ রিফান্ড খুলুন</button>
      <p role="status">{record}</p>
      <RefundDialog open={open} shopId="fixture-shop" invoiceId="ordinary-invoice" invoiceNumber="BILL-001"
        status="POSTED" totalMinor={10000} role={query.has('cashier')?'CASHIER':'OWNER'}
        onClose={()=>setOpen(false)} onRecorded={r=>{setRecord(r.id+' · '+r.recordedAt+(r.replayed?' · পুনরাবৃত্ত অনুরোধ':''));setOpen(false);}}/>
    </>:<TrackedOrders shopId="fixture-shop" shopName="Synthetic Return Shop" active={!query.has('expired')} role={query.has('cashier')?'CASHIER':'OWNER'}/>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<LanguageProvider><Fixture/></LanguageProvider>);
