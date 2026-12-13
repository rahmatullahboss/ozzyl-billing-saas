import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {HrRosterPanel} from '../web/HrRosterPanel.js';
function Fixture(){const [shop,setShop]=useState('shop-a');return <main><button onClick={()=>setShop(s=>s==='shop-a'?'shop-b':'shop-a')}>QA switch shop</button><HrRosterPanel shopId={shop}/></main>;}
createRoot(document.getElementById('root')!).render(<Fixture/>);
