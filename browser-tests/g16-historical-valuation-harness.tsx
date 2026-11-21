import React from 'react';
import {createRoot} from 'react-dom/client';
import {G16BranchWorkspace} from '../web/retail/G16BranchWorkspace.js';
import '../web/style.css';import '../web/brand-tokens.css';
createRoot(document.getElementById('root')!).render(<G16BranchWorkspace shopId="shop" owner={true} products={[{id:'product',name:'Synthetic PCS'}]} staff={[]}/>);
