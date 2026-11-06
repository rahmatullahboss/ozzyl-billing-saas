import React,{useState} from 'react';
import {createPortal} from 'react-dom';
import {Download,Printer,X} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import type {ExpenseDetailResponse,ExpensePaymentMethod} from '../shared/expense-contract.js';
import './expense-print.css';

const methodText:Record<ExpensePaymentMethod,string>={
  CASH:'নগদ',MANUAL_MOBILE:'মোবাইল ব্যাংকিং (ম্যানুয়াল)',MANUAL_BANK:'ব্যাংক (ম্যানুয়াল)'
};
const dateLabel=(value:string)=>value?new Date(value+'T00:00:00Z').toLocaleDateString('bn-BD',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}):'—';

function VoucherSheet({detail,shopName}:{detail:ExpenseDetailResponse;shopName:string}){
  const {expense,payments}=detail;
  return <div className="expense-voucher-sheet">
    <header className="expense-voucher-head">
      <div className="expense-voucher-mark">O</div>
      <div><div className="expense-voucher-shop">{shopName||'Ozzyl Billing'}</div><strong>খরচের ভাউচার</strong><small>EXPENSE VOUCHER · পেমেন্ট রেকর্ড</small></div>
      <span className="expense-voucher-status">{expense.status==='VOIDED'?'বাতিল':expense.paymentStatus==='PAID'?'পরিশোধিত':expense.paymentStatus==='PARTIAL'?'আংশিক পরিশোধিত':'অপরিশোধিত'}</span>
    </header>
    <div className="expense-voucher-meta">
      <div><small>রেফারেন্স</small><strong>#{expense.id.slice(0,8).toUpperCase()}</strong></div>
      <div><small>খরচের তারিখ</small><strong>{dateLabel(expense.spentOn)}</strong></div>
      <div><small>রেকর্ড করেছেন</small><strong>{expense.createdByName}</strong></div>
    </div>
    <section className="expense-voucher-section">
      <h3>খরচের বিবরণ</h3>
      <dl><div><dt>খরচ</dt><dd>{expense.title}</dd></div>
        <div><dt>ক্যাটাগরি</dt><dd>{expense.categoryName}</dd></div>
        <div><dt>প্রাপক</dt><dd>{expense.paidTo||'—'}</dd></div>
        <div><dt>নোট</dt><dd>{expense.note||'—'}</dd></div>
      </dl>
    </section>
    <section className="expense-voucher-section">
      <h3>পরিমাণের হিসাব</h3>
      <div className="expense-voucher-total"><span>মোট খরচ (Incurred)</span><strong>{formatBDT(expense.amountMinor)}</strong></div>
      <div className="expense-voucher-sum"><span>মোট পরিশোধ</span><strong>{formatBDT(expense.paidMinor)}</strong></div>
      <div className="expense-voucher-sum outstanding"><span>বকেয়া</span><strong>{formatBDT(expense.dueMinor)}</strong></div>
    </section>
    <section className="expense-voucher-section">
      <h3>পেমেন্টের ইতিহাস</h3>
      <table><thead><tr><th>তারিখ</th><th>পদ্ধতি</th><th>রেফারেন্স</th><th className="amount">পরিমাণ</th></tr></thead>
        <tbody>{payments.map(p=><tr key={p.id}><td>{dateLabel(p.paidOn)}</td><td>{methodText[p.method]}</td><td>{p.reference||'—'}</td><td className="amount">{formatBDT(p.amountMinor)}</td></tr>)}
          {!payments.length&&<tr><td colSpan={4}>এখনও কোনো পেমেন্ট রেকর্ড করা হয়নি।</td></tr>}
        </tbody></table>
    </section>
    {expense.status==='VOIDED'&&<p className="expense-voucher-void">বাতিল · {expense.voidReason}</p>}
    <footer className="expense-voucher-footer">
      <div><span>প্রস্তুতকারীর স্বাক্ষর</span><span>যাচাইকারীর স্বাক্ষর</span></div>
      <p>এটি দোকানের অভ্যন্তরীণ খরচের রেকর্ড; ভ্যাট চালান বা ব্যাংক পেমেন্টের নিশ্চয়তা নয়।</p>
    </footer>
  </div>;
}

export function ExpenseVoucher({detail,shopName,onClose}:{detail:ExpenseDetailResponse;shopName?:string;onClose:()=>void}){
  const [paper,setPaper]=useState<'A4'|'A5'>('A4');
  const page=<div id="expense-voucher-print" className={'expense-voucher-print expense-paper-'+paper.toLowerCase()} aria-hidden="true"><VoucherSheet detail={detail} shopName={shopName||'Ozzyl Billing'}/></div>;
  return <>
    <div className="expense-voucher-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
      <section className="expense-voucher-dialog" role="dialog" aria-modal="true" aria-labelledby="expense-voucher-title" onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
        <div className="expense-voucher-toolbar">
          <div><small>PRINT PREVIEW</small><h2 id="expense-voucher-title">খরচের ভাউচার</h2></div>
          <button type="button" className="expense-voucher-close" aria-label="ভাউচার বন্ধ করুন" onClick={onClose}><X size={20}/></button>
        </div>
        <div className="expense-voucher-actions">
          <label>কাগজের মাপ <select aria-label="ভাউচার কাগজের মাপ" value={paper} onChange={e=>setPaper(e.target.value as 'A4'|'A5')}><option value="A4">A4</option><option value="A5">A5</option></select></label>
          <button type="button" onClick={()=>window.print()}><Printer size={17}/>প্রিন্ট করুন</button>
          <button type="button" onClick={()=>window.print()}><Download size={17}/>PDF হিসেবে সেভ</button>
        </div>
        <p className="expense-voucher-help">PDF সেভ করতে প্রিন্ট ডায়ালগে “Save as PDF” নির্বাচন করুন।</p>
        <div className="expense-voucher-paper-preview"><VoucherSheet detail={detail} shopName={shopName||'Ozzyl Billing'}/></div>
      </section>
    </div>
    {typeof document!=='undefined'?createPortal(page,document.body):null}
  </>;
}
