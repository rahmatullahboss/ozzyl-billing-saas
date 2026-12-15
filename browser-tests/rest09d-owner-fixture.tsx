import React from 'react';import {createRoot} from 'react-dom/client';
import {RestaurantFinancialActivationSettings} from '../web/RestaurantFinancialActivationSettings.js';
createRoot(document.getElementById('root')!).render(
 <main style={{maxWidth:850,margin:'0 auto',padding:16}}>
 <RestaurantFinancialActivationSettings shopId="00000000-0000-4000-8000-000000000001"/>
 </main>);
