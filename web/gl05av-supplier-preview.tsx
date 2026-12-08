import React from 'react';
import {createRoot} from 'react-dom/client';
import {GLInventoryAssetParity} from './retail/GLInventoryAssetParity.js';
const root=document.getElementById('root');
if(!root)throw Error('GL05AV_FIXTURE_ROOT_MISSING');
createRoot(root).render(<GLInventoryAssetParity shopId="00000000-0000-4000-8000-000000000001"/>);
