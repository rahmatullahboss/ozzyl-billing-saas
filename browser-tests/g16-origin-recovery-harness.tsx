import React from 'react';
import {createRoot} from 'react-dom/client';
import {G16BranchWorkspace} from '../web/retail/G16BranchWorkspace.js';
import {LanguageProvider} from '../web/i18n.js';
createRoot(document.getElementById('root')!).render(<LanguageProvider><G16BranchWorkspace
 shopId="fixture-shop" owner={false} products={[{id:'clean-product',name:'Verified stocked item'}] as any} staff={[]}/></LanguageProvider>);
