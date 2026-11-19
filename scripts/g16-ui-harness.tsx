import React from 'react';
import {createRoot} from 'react-dom/client';
import {G16BranchWorkspace} from '../web/retail/G16BranchWorkspace.js';
const node=document.getElementById('root');
if(!node)throw Error('G16_QA_ROOT_NOT_FOUND');
const owner=new URLSearchParams(location.search).get('role')!=='cashier';
createRoot(node).render(<G16BranchWorkspace
  shopId="11111111-1111-4111-8111-111111111111" owner={owner}
  products={[{id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",name:"Test product"}]}
  staff={[{id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",display_name:"Test Cashier",
  role:"CASHIER",active:true}]}
/>);
