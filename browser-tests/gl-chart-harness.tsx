import React from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {GLChartAccounts} from '../web/retail/GLChartAccounts.js';
let root:Root|null=null;
export function mountChart(shopId:string){
  const node=document.getElementById('qa-root');
  if(!node)throw Error('QA_ROOT_MISSING');
  if(!root)root=createRoot(node);
  root.render(<GLChartAccounts key={shopId} shopId={shopId}/>);
}
