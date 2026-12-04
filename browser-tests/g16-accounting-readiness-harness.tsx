import React from 'react';
import {createRoot} from 'react-dom/client';
import {G16AccountingReadiness} from '../web/retail/G16AccountingReadiness.js';
import {ACCOUNTING_MANDATORY_EVENTS,type AccountingReadinessInput}
  from '../shared/accounting-readiness.js';

export function mountG16AccountingQa(incomplete=false){
  const report:AccountingReadinessInput={
    branchId:'11111111-1111-4111-8111-111111111111',
    from:'2026-12-01',to:'2026-12-04',
    events:ACCOUNTING_MANDATORY_EVENTS.map(kind=>({
      kind,shop:{count:'0',minor:'0'}
    })),
    shopOperatingResult:{
      coverage:incomplete?'INCOMPLETE_UNKNOWN':'COMPLETE_RECORDED_SOURCES',
      blockers:incomplete?['PHYSICAL_COGS_UNKNOWN']:[],
      netRevenueMinor:'1000',physicalCogsMinor:incomplete?null:'250',
      grossMarginMinor:incomplete?null:'750',
      recordedOperatingResultMinor:incomplete?null:'600',
      auditedNetProfit:false
    },
    historicalDue:{
      opening:{shop:{exactDueMinor:'500',unknownInvoices:'0'},completeDay:true},
      closing:{shop:{exactDueMinor:incomplete?null:'200',
        unknownInvoices:incomplete?'1':'0'},completeDay:!incomplete}
    },
    bankSettlementVerified:false
  };
  const node=document.getElementById('qa-root');
  if(!node)throw Error('QA_ROOT_MISSING');
  createRoot(node).render(<G16AccountingReadiness report={report}/>);
}
