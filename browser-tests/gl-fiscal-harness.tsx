import React from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {GLFiscalCalendarSettings} from '../web/retail/GLFiscalCalendarSettings.js';
let root:Root|null=null;
export function mountFiscal(shopId:string){
  const node=document.getElementById('qa-root');
  if(!node)throw Error('QA_ROOT_MISSING');
  if(!root)root=createRoot(node);
  root.render(<GLFiscalCalendarSettings key={shopId} shopId={shopId}/>);
}
