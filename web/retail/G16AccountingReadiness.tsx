import React from 'react';
import {assessAccountingReadiness,type AccountingReadinessInput} from '../../shared/accounting-readiness.js';
import './g16-accounting-readiness.css';

/** Reuses G16 Finance's single owner-scoped server snapshot. No requests/writes. */
export function G16AccountingReadiness({report}:{report:AccountingReadinessInput}){
  const state=assessAccountingReadiness(report);
  const items=[
    {label:'বিল/আদায়/রিফান্ডের মূল event',
      value:state.eventSources==='RECORDED_SOURCE_AVAILABLE'?
        'বিদ্যমান হিসাবের source পাওয়া গেছে':'Source অসম্পূর্ণ — পূর্ণ হিসাব অজানা'},
    {label:'Net Revenue, COGS, Expense ও Recorded Result',
      value:state.operatingSources==='RECORDED_OPERATING_EVIDENCE_AVAILABLE'?
        'রেকর্ডভিত্তিক হিসাব পাওয়া গেছে — audited profit নয়':
        'এক বা একাধিক প্রমাণ অজানা'},
    {label:'ঐতিহাসিক বকেয়া ও cutoff',
      value:state.historicalReceivables==='KNOWN_AT_SNAPSHOT'?
        state.openingClosingCutoff==='FULL_DAYS'?
          'রেকর্ডেড cutoff অনুযায়ী বকেয়া জানা':
          'বর্তমান snapshot পর্যন্ত জানা — পুরো দিনশেষের হিসাব নয়':
        'সম্পূর্ণ historical due অজানা'},
    {label:'Bank / bKash / Nagad settlement',
      value:'Provider দ্বারা যাচাইকৃত নয়'},
    {label:'Chart of Accounts ও opening balance',
      value:'Owner Chart setup উপলব্ধ; opening balances ও posting mapping বাস্তবায়িত নয়'},
    {label:'Balanced, immutable journal posting',
      value:'এখনো বাস্তবায়িত নয়'},
    {label:'Trial Balance, Period Close, Balance Sheet',
      value:'এখনো বাস্তবায়িত নয়'}
  ];
  return <section className="g16-accounting-readiness" aria-label="General Ledger source readiness">
    <div className="g16-accounting-intro">
      <div><h3>General Ledger — Source Readiness</h3>
        <p>বর্তমান G16-এর shop-level মূল রেকর্ড থেকে প্রস্তুতির তথ্য। এটি কোনো স্বতন্ত্র হিসাবের খাতা, Trial Balance বা Financial Statement নয়।</p>
      </div>
      <strong>GL চালু নয়</strong>
    </div>
    <p>পরিসর: {state.from||'অবৈধ'} থেকে {state.to||'অবৈধ'} · Shop-level · Asia/Dhaka</p>
    <div className="g16-accounting-table-wrap">
      <table aria-label="General Ledger source readiness checks">
        <thead><tr><th scope="col">যাচাই</th><th scope="col">বর্তমান অবস্থা</th></tr></thead>
        <tbody>{items.map(item=><tr key={item.label}>
          <th scope="row">{item.label}</th><td>{item.value}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p role="status">Journal Posting: OFF · Trial Balance: অনুপলব্ধ · Audited Profit: অনুপলব্ধ। এখানে কোনো নতুন লেনদেন বা balance তৈরি হয় না।</p>
    <details>
      <summary>কেন পূর্ণ General Ledger প্রস্তুত নয় — যাচাইযোগ্য blocker</summary>
      <ul>{state.blockerCodes.map(code=><li key={code}><code>{code}</code></li>)}</ul>
      {state.sourceOperatingBlockers.length>0&&<>
        <p>মূল Recorded Operating Result-এর অতিরিক্ত সমস্যা:</p>
        <ul>{state.sourceOperatingBlockers.map(code=><li key={code}><code>{code}</code></li>)}</ul>
      </>}
    </details>
  </section>;
}
