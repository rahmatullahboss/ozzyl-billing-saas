import React from 'react';import {createRoot} from 'react-dom/client';import {LanguageProvider} from '../web/i18n.js';
import {GlobalPriceCenter} from '../web/retail/GlobalPriceCenter.js';
import '../web/platform.css';
createRoot(document.getElementById('root')!).render(<LanguageProvider><GlobalPriceCenter shopId="00000000-0000-4000-8000-000000000001"/></LanguageProvider>);