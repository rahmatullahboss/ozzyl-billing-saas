/** Synthetic browser-only QA adapter. Never registered in the normal application. */
import React from 'react';
import {createRoot} from 'react-dom/client';
import PharmacyCustodyPanel from './retail/PharmacyCustodyPanel.js';
export function mountPharmacyRecallQA(shopId:string){
  const target=document.createElement('div');
  target.id='pharmacy-recall-test-root';
  document.body.appendChild(target);
  createRoot(target).render(React.createElement(PharmacyCustodyPanel,{shopId}));
}
