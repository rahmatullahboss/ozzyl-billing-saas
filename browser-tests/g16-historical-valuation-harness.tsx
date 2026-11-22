import React from 'react';
import {createRoot} from 'react-dom/client';
import {LanguageProvider} from '../web/i18n.js';
import {G16BranchWorkspace} from '../web/retail/G16BranchWorkspace.js';
import '../web/style.css';import '../web/brand-tokens.css';
createRoot(document.getElementById('root')!).render(<LanguageProvider><G16BranchWorkspace shopId="shop" owner={true} products={[{id:'product',name:'Synthetic PCS'}]} staff={[]}/></LanguageProvider>);
