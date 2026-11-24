import React from 'react';import {createRoot} from 'react-dom/client';
import CashShifts from '../web/retail/CashShifts.js';
import {LanguageProvider} from '../web/i18n.js';
import '../web/style.css';import '../web/brand-tokens.css';
createRoot(document.getElementById('root')!).render(
 <LanguageProvider><CashShifts shopId="qa-shop" active owner={false}/></LanguageProvider>
);
