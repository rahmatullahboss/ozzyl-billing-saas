import React from'react';import{createRoot}from'react-dom/client';
import{LanguageProvider}from'../web/i18n.js';
import{PlatformRenewalEvidencePanel}from'../web/PlatformRenewalEvidencePanel.js';
createRoot(document.getElementById('root')!).render(<LanguageProvider>
 <main><PlatformRenewalEvidencePanel/></main>
</LanguageProvider>);