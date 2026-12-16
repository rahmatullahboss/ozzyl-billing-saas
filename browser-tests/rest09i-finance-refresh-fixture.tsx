import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {RestaurantFinancialActivationSettings} from '../web/RestaurantFinancialActivationSettings.js';
function Fixture(){const [revision,setRevision]=useState(0),[saved,setSaved]=useState(0);
 return <main style={{maxWidth:900,margin:'auto',padding:12}}>
  <button onClick={()=>setRevision(n=>n+1)}>Verified Restaurant setting saved</button>
  <RestaurantFinancialActivationSettings
   shopId="00000000-0000-4000-8000-000000000001"
   refreshRevision={revision} onChanged={()=>setSaved(n=>n+1)}/>
  <output id="saved-count">{saved}</output>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);