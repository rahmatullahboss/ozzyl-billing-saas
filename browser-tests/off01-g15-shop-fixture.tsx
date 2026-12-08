import React from'react';import{createRoot}from'react-dom/client';
import{LanguageProvider}from'../web/i18n.js';
import{G15OfflineOwnerSettings}from'../web/G15OfflineOwnerSettings.js';
import{G15ConnectedOfflineGate}from'../web/commerce/G15ConnectedOfflineGate.js';
const id='44444444-4444-4444-8444-444444444444';
createRoot(document.getElementById('root')!).render(<LanguageProvider><main>
 {new URLSearchParams(location.search).has('gate')?
  <G15ConnectedOfflineGate identity={{shopId:id,actorId:'11111111-1111-4111-8111-111111111111'}}
   role="OWNER" rows={[]} products={[]} blocked={false}/>:
  <G15OfflineOwnerSettings shopId={id}/>}
 </main></LanguageProvider>);