import React from 'react';
import {createRoot} from 'react-dom/client';
import {RetailPaymentCorrection} from '../web/retail/RetailPaymentCorrection.js';
import '../web/style.css';
createRoot(document.getElementById('root')!).render(
 <RetailPaymentCorrection shopId="qa-shop" invoiceId="qa-invoice" language="en"/>
);