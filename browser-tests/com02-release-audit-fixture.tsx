import React from'react';import{createRoot}from'react-dom/client';import{LanguageProvider}from'../web/i18n.js';import{CommissionReleaseAuditPanel}from'../web/platform-dealers/CommissionReleaseAuditPanel.js';
createRoot(document.getElementById('root')!).render(<LanguageProvider><main>
 <CommissionReleaseAuditPanel enabled={true} sessionScope="qa-session-A-verified" />
 </main></LanguageProvider>);