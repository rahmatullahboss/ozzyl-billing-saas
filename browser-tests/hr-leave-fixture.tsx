import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {HrLeavePanel} from '../web/HrLeavePanel.js';
function Fixture(){
 const [shop,setShop]=useState('shop-a');
 return <main><button onClick={()=>setShop(s=>s==='shop-a'?'shop-b':'shop-a')}>QA switch shop</button><HrLeavePanel shopId={shop}/></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
