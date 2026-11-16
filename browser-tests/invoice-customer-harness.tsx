import React from 'react';
import {createRoot} from 'react-dom/client';
import {LanguageProvider} from '../web/i18n.js';
import {CustomerInvoiceLinkControls} from '../web/CustomerInvoiceLinkControls.js';
import {PublicCustomerInvoice} from '../web/PublicCustomerInvoice.js';
import '../web/customer-public-invoice.css';
const shop='00000000-0000-4000-8000-000000000001';
const invoice='00000000-0000-4000-8000-000000000011';
const mode=new URLSearchParams(window.location.search).get('mode');
if(mode!=='controls'){
 window.history.replaceState(null,'','/invoice/'+shop+'#'+'A'.repeat(43));
}
createRoot(document.getElementById('root')!).render(<LanguageProvider>
 {mode==='controls'?<div style={{maxWidth:800,margin:'auto',padding:8}}>
   <CustomerInvoiceLinkControls shopId={shop} invoiceId={invoice}
     invoiceStatus={new URLSearchParams(window.location.search).get('status')??'POSTED'}
     active={true}/>
 </div>:<PublicCustomerInvoice/>}
</LanguageProvider>);
