import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {RestaurantMerchantReadinessPanel} from '../web/RestaurantMerchantReadinessPanel.js';
function Fixture(){const [nav,setNav]=useState('none');return <main style={{maxWidth:900,margin:'auto',padding:12}}>
 <RestaurantMerchantReadinessPanel shopId="00000000-0000-4000-8000-000000000001"
  onOpenCatalog={()=>setNav('catalog')} onOpenG16={()=>setNav('branches')} g16UiAvailable/>
 <div id="nav-status" role="status">{nav}</div>
 </main>}
createRoot(document.getElementById('root')!).render(<Fixture/>);