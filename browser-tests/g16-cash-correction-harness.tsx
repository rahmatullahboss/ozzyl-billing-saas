import React from 'react';import {createRoot} from 'react-dom/client';
import {PaymentCorrectionReview} from '../web/retail/PaymentCorrectionReview.js';
import '../web/style.css';import '../web/brand-tokens.css';
createRoot(document.getElementById('root')!).render(<PaymentCorrectionReview
 shopId="qa-shop" invoiceId="qa-invoice" language="bn"
 evidence={{available:true,historyComplete:true,unallocatedRefundMinor:'0',history:[],
  sources:[{paymentId:'qa-cash-payment',method:'CASH',collectedBranchId:'qa-branch',
   receivedAt:'2026-11-23T01:00:00Z',remainingMinor:'10000'}]}}/>);
