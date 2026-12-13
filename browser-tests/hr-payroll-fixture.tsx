import React from 'react';
import {createRoot} from 'react-dom/client';
import {HrEmployeePanel} from '../web/HrEmployeePanel.js';
import {HrLeaveEntitlementPanel} from '../web/HrLeaveEntitlementPanel.js';
const employee={id:'emp-a',shopId:'shop-a',name:'Synthetic employee',joinDate:'2026-01-01',status:'active' as const};
createRoot(document.getElementById('root')!).render(<main><HrEmployeePanel shopId="shop-a"/><HrLeaveEntitlementPanel shopId="shop-a" employees={[employee]}/></main>);
