import React from 'react';
import {createRoot} from 'react-dom/client';
import {HardwareSelfTest} from '../retail/HardwareSelfTest.js';
import {LanguageProvider} from '../i18n.js';

/** Isolated browser QA, synthetic device sample; no shop/session/backend writes. */
export function mountHardwareSelfTestQa():void {
  const host=document.createElement('div');
  host.id='hw05-isolated-diagnostic';
  document.body.appendChild(host);
  createRoot(host).render(
    <LanguageProvider><HardwareSelfTest paper="POS58"/></LanguageProvider>
  );
}
