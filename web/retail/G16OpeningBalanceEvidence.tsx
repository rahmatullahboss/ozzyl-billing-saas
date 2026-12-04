import React from 'react';
import {
  assessOpeningBalanceEvidence,formatVerifiedMinorBangla,
  type OpeningEvidenceInput
} from '../../shared/gl-opening-evidence.js';
import './g16-opening-evidence.css';

/** Same authenticated G16 Finance period response; no fetch, DB or writes. */
export function G16OpeningBalanceEvidence({report}:{report:OpeningEvidenceInput}){
  const evidence=assessOpeningBalanceEvidence(report);
  const candidate=formatVerifiedMinorBangla(evidence.recordedSystemReceivablesMinor);
  const checks=[
    {
      title:'সফটওয়্যারে রেকর্ডেড গ্রাহক বকেয়া (A/R)',
      detail:candidate!==null?
        candidate+' · '+evidence.recordedInvoiceCount+' টি ইনভয়েস · বাছাই করা তারিখের শুরুর রেকর্ড। পুরোনো অফলাইন হিসাব অন্তর্ভুক্ত নয়।':
        'রেকর্ডেড সময়/ইনভয়েসের প্রমাণ অসম্পূর্ণ। সঠিক অঙ্ক অজানা — শূন্য ধরা হয়নি।'
    },
    {title:'সফটওয়্যারের বাইরে থাকা পুরোনো বকেয়া',
      detail:'আগের খাতা/ইনভয়েসের সঙ্গে মিলিয়ে দেখতে হবে; এই API-তে পাওয়া যায় না।'},
    {title:'নগদ অর্থ (Cash on hand)',
      detail:'শুরুর দিনের বাস্তব ক্যাশ গণনা ও drawer reconciliation প্রয়োজন। Collection flow-কে opening cash ধরা হয়নি।'},
    {title:'Bank / bKash / Nagad ব্যালেন্স',
      detail:'সংশ্লিষ্ট provider-এর opening statement ও reconciliation প্রয়োজন। Manual payment এটির প্রমাণ নয়।'},
    {title:'Inventory opening asset',
      detail:'শুরুর দিনের stock quantity, cost layers ও valuation reconciliation প্রয়োজন। Period COGS দিয়ে opening stock value নির্ধারণ নয়।'},
    {title:'Supplier payable (A/P)',
      detail:'Supplier invoice, receipt, credit note ও পূর্বের settlement মিলিয়ে বকেয়া নিশ্চিত করতে হবে।'},
    {title:'VAT/Tax ও অন্যান্য liabilities',
      detail:'শুরুর দিনের tax payable ও অন্যান্য দায়ের স্বতন্ত্র মূল রেকর্ড যাচাই প্রয়োজন।'},
    {title:'Owner capital / equity',
      detail:'আগের মূলধন, owner contributions ও verified balancing evidence দরকার। নিজে থেকে equity বসানো হবে না।'}
  ];
  return <section className="g17-opening-evidence" aria-label="Opening balance evidence readiness">
    <div className="g17-opening-head">
      <div>
        <h3>Opening Balance — Evidence Checklist</h3>
        <p>বিদ্যমান G16 Finance-এর একক shop-level snapshot থেকে তৈরি read-only যাচাই।</p>
      </div>
      <strong>Opening Balance প্রস্তুত নয়</strong>
    </div>
    <p>পর্যালোচিত cutoff: {evidence.asOfDhakaDay??'অবৈধ'} (Asia/Dhaka) ·
      বাছাই করা Finance report-এর শুরু। এটি স্বয়ংক্রিয়ভাবে Fiscal Year Opening নয়।</p>
    <div className="g17-opening-table-scroll">
      <table aria-label="Opening balance source evidence checks">
        <thead><tr><th scope="col">হিসাবের খাত</th><th scope="col">প্রমাণের অবস্থা</th></tr></thead>
        <tbody>{checks.map(check=><tr key={check.title}>
          <th scope="row">{check.title}</th><td>{check.detail}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p role="status">Opening Balance Import: OFF · Journal Posting: OFF ·
      Trial Balance: অনুপলব্ধ। কোনো financial ledger-এ এই অঙ্ক লেখা হয়নি।</p>
    <details>
      <summary>অসম্পূর্ণ প্রমাণের blocker codes</summary>
      <ul>{evidence.blockerCodes.map(code=><li key={code}><code>{code}</code></li>)}</ul>
    </details>
  </section>;
}
