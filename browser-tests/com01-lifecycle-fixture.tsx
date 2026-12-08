import React from'react';import{createRoot}from'react-dom/client';
import{LanguageProvider}from'../web/i18n.js';
import{SubscriptionLifecycleCard}from'../web/SubscriptionLifecycleCard.js';
createRoot(document.getElementById('root')!).render(<LanguageProvider>
 <main className="account-settings-page"><SubscriptionLifecycleCard shopId="44444444-4444-4444-8444-444444444444"/></main>
</LanguageProvider>);