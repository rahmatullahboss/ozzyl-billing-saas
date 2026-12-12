import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {PharmacyBatchPricePreview} from '../web/PharmacyBatchPricePreview.js';
import {buildBatchPriceDraftSplit,type BatchSplitRow} from '../web/pharmacy-batch-draft-split.js';
function Fixture(){
 const [rows,setRows]=useState<BatchSplitRow[]>([{id:'qa-original',productId:'qa-product',description:'Synthetic Medicine',quantity:'6',price:'12.00'}]);
 const row=rows[0];return <main style={{maxWidth:600,padding:8}}>
  <label>Draft qty<input data-testid="draft-quantity" value={row.quantity} onChange={e=>setRows(old=>old.map((r,i)=>i===0?{...r,quantity:e.target.value}:r))}/></label>
  <PharmacyBatchPricePreview shopId="00000000-0000-4000-8000-000000000001" productId={row.productId!} locationId="qa-location"
    quantity={row.quantity} price={row.price} language="bn" onApply={quote=>setRows(old=>old.flatMap((current,index)=>index===0?
      buildBatchPriceDraftSplit({row:current,locationId:'qa-location',quote,cartLineCount:old.length,newId:()=>String(old.length+1)}):[current]))}/>
  <ul data-testid="draft-lines">{rows.map(row=><li key={row.id}>{row.quantity} · {row.price}</li>)}</ul>
 </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
