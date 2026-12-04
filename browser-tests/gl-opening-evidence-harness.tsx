import React from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {G16OpeningBalanceEvidence} from '../web/retail/G16OpeningBalanceEvidence.js';
import type {OpeningEvidenceInput} from '../shared/gl-opening-evidence.js';
let root:Root|null=null;
export function mountOpeningEvidence(incomplete=false){
  const report:OpeningEvidenceInput={
    from:'2026-12-01',to:'2026-12-04',timeZone:'Asia/Dhaka',
    includesHistoricalDue:true,
    historicalDue:{
      basis:'RECORDED_TIME_BEFORE_LOCAL_MIDNIGHT_OR_CURRENT_SNAPSHOT',
      opening:{cutoff:'OPENING',cutoffAt:'2026-11-30T18:00:00.000Z',
        completeDay:true,shop:{
          exactDueMinor:incomplete?null:'1234567',
          knownDueMinor:'1234567',knownInvoices:'4',
          unknownInvoices:incomplete?'1':'0',
          unknownOriginalMinor:incomplete?'90000':'0'
        }}
    }
  };
  const node=document.getElementById('qa-root');
  if(!node)throw Error('QA_ROOT_MISSING');
  if(!root)root=createRoot(node);
  root.render(<G16OpeningBalanceEvidence report={report}/>);
}
