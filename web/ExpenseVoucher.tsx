import React,{useState} from 'react';
import {createPortal} from 'react-dom';
import {Download,Printer,X} from 'lucide-react';
import {formatBDT} from '../src/money.js';
import type {ExpenseDetailResponse,ExpensePaymentMethod} from '../shared/expense-contract.js';
import './expense-print.css';
import {useLanguage,getStoredLanguage} from './i18n.js';

const methodText:Record<ExpensePaymentMethod,string>={
  CASH:'নগদ',MANUAL_MOBILE:'মোবাইল ব্যাংকিং (ম্যানুয়াল)',MANUAL_BANK:'ব্যাংক (ম্যানুয়াল)'
};
const dateLabel=(value:string)=>value?new Date(value+'T00:00:00Z').toLocaleDateString(getStoredLanguage()==='bn'?'bn-BD':'en-BD',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}):'—';

function VoucherSheet({detail,shopName}:{detail:ExpenseDetailResponse;shopName:string}){
  const {t}=useLanguage();
  const {expense,payments}=detail;
  return <div className="expense-voucher-sheet">
    <header className="expense-voucher-head">
      <div className="expense-voucher-mark">O</div>
      <div><div className="expense-voucher-shop">{shopName||'Ozzyl Billing'}</div><strong>{t('voucher.expenseTitle')}</strong><small>{t('voucher.expenseTitle')} · {t('voucher.paymentRecord')}</small></div>
      <span className="expense-voucher-status">{t(expense.status==='VOIDED'?'expense.void':expense.paymentStatus==='PAID'?'expense.statusPaid':expense.paymentStatus==='PARTIAL'?'expense.statusPartial':'expense.unpaid')}</span>
    </header>
    <div className="expense-voucher-meta">
      <div><small>{t('voucher.reference')}</small><strong>#{expense.id.slice(0,8).toUpperCase()}</strong></div>
      <div><small>{t('expense.expenseDate')}</small><strong>{dateLabel(expense.spentOn)}</strong></div>
      <div><small>{t('expense.createdBy')}</small><strong>{expense.createdByName}</strong></div>
    </div>
    <section className="expense-voucher-section">
      <h3>{t('expense.description')}</h3>
      <dl><div><dt>{t('voucher.expense')}</dt><dd>{expense.title}</dd></div>
        <div><dt>{t('expense.category')}</dt><dd>{expense.categoryName}</dd></div>
        <div><dt>{t('expense.payeeShort')}</dt><dd>{expense.paidTo||'—'}</dd></div>
        <div><dt>{t('expense.note')}</dt><dd>{expense.note||'—'}</dd></div>
      </dl>
    </section>
    <section className="expense-voucher-section">
      <h3>{t('voucher.amountSummary')}</h3>
      <div className="expense-voucher-total"><span>{t('expense.incurred')}</span><strong>{formatBDT(expense.amountMinor)}</strong></div>
      <div className="expense-voucher-sum"><span>{t('expense.paid')}</span><strong>{formatBDT(expense.paidMinor)}</strong></div>
      <div className="expense-voucher-sum outstanding"><span>{t('expense.dueShort')}</span><strong>{formatBDT(expense.dueMinor)}</strong></div>
    </section>
    <section className="expense-voucher-section">
      <h3>{t('expense.paymentHistory')}</h3>
      <table><thead><tr><th>{t('app.date')}</th><th>{t('voucher.method')}</th><th>{t('voucher.reference')}</th><th className="amount">{t('expense.amount')}</th></tr></thead>
        <tbody>{payments.map(p=><tr key={p.id}><td>{dateLabel(p.paidOn)}</td><td>{t(p.method==='CASH'?'expense.payMethodCash':p.method==='MANUAL_MOBILE'?'expense.payMethodMobile':'expense.payMethodBank')}</td><td>{p.reference||'—'}</td><td className="amount">{formatBDT(p.amountMinor)}</td></tr>)}
          {!payments.length&&<tr><td colSpan={4}>{t('voucher.noPayments')}</td></tr>}
        </tbody></table>
    </section>
    {expense.status==='VOIDED'&&<p className="expense-voucher-void">{t('expense.void')} · {expense.voidReason}</p>}
    <footer className="expense-voucher-footer">
      <div><span>{t('voucher.preparedBy')}</span><span>{t('voucher.verifiedBy')}</span></div>
      <p>{t('voucher.legal')}</p>
    </footer>
  </div>;
}

export function ExpenseVoucher({detail,shopName,onClose}:{detail:ExpenseDetailResponse;shopName?:string;onClose:()=>void}){
  const {t}=useLanguage();
  const [paper,setPaper]=useState<'A4'|'A5'>('A4');
  const page=<div id="expense-voucher-print" className={'expense-voucher-print expense-paper-'+paper.toLowerCase()} aria-hidden="true"><VoucherSheet detail={detail} shopName={shopName||'Ozzyl Billing'}/></div>;
  return <>
    <div className="expense-voucher-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
      <section className="expense-voucher-dialog" role="dialog" aria-modal="true" aria-labelledby="expense-voucher-title" onKeyDown={e=>{if(e.key==='Escape')onClose();}}>
        <div className="expense-voucher-toolbar">
          <div><small>{t('voucher.printPreview')}</small><h2 id="expense-voucher-title">{t('voucher.expenseTitle')}</h2></div>
          <button type="button" className="expense-voucher-close" aria-label={t('voucher.close')} onClick={onClose}><X size={20}/></button>
        </div>
        <div className="expense-voucher-actions">
          <label>{t('voucher.paperSize')} <select aria-label={t('voucher.paperSize')} value={paper} onChange={e=>setPaper(e.target.value as 'A4'|'A5')}><option value="A4">A4</option><option value="A5">A5</option></select></label>
          <button type="button" onClick={()=>window.print()}><Printer size={17}/>{t('voucher.print')}</button>
          <button type="button" onClick={()=>window.print()}><Download size={17}/>{t('voucher.savePdf')}</button>
        </div>
        <p className="expense-voucher-help">{t('voucher.pdfNote')}</p>
        <div className="expense-voucher-paper-preview"><VoucherSheet detail={detail} shopName={shopName||'Ozzyl Billing'}/></div>
      </section>
    </div>
    {typeof document!=='undefined'?createPortal(page,document.body):null}
  </>;
}
