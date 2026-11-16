import React from 'react';
import {createRoot} from 'react-dom/client';
import {LanguageProvider} from '../web/i18n.js';
import {ShowroomEmiDashboard} from '../web/ShowroomEmiDashboard.js';
const shop='00000000-0000-4000-8000-000000000001';
const search=new URLSearchParams(window.location.search);
createRoot(document.getElementById('root')!).render(
  <LanguageProvider><ShowroomEmiDashboard
    shopId={shop} shopName="QA Electronics" owner={search.get('role')!=='cashier'}
    active={true} focusInvoiceId={search.get('focus')}/>
  </LanguageProvider>);
