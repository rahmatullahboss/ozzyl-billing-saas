import React from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {GLReturnCogsSourceReview} from '../web/retail/GLReturnCogsSourceReview.js';
let root:Root|null=null;
export function mountReturnCost(shopId:string){
 const node=document.getElementById('qa-root');if(!node)throw Error('QA_ROOT_MISSING');
 if(!root)root=createRoot(node);
 root.render(<GLReturnCogsSourceReview key={shopId} shopId={shopId}/>);
}
