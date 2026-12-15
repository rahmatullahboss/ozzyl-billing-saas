import React from 'react';import {createRoot} from 'react-dom/client';
import {RestaurantTicketPanel} from '../web/RestaurantTicketPanel.js';
createRoot(document.getElementById('root')!).render(<main style={{maxWidth:900,margin:'0 auto',padding:8}}>
 <RestaurantTicketPanel shopId="00000000-0000-4000-8000-000000000001" owner/>
</main>);