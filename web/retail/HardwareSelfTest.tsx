import {useState,type KeyboardEvent} from 'react';
import type {PrintPaper} from '../../shared/print-profile-contract.js';
import './hardware-self-test.css';

/** This is intentionally a nonfinancial, browser-only hardware setup aid. */
export function HardwareSelfTest({paper}:{paper:PrintPaper}){
  const [input,setInput]=useState('');
  const [counts,setCounts]=useState<number[]>([]);
  const [message,setMessage]=useState('');
  const [printerMessage,setPrinterMessage]=useState('');

  function scan(event:KeyboardEvent<HTMLInputElement>){
    if(event.key!=='Enter')return;
    event.preventDefault();
    const code=input.trim();
    if(!code){
      setMessage('স্ক্যানার থেকে কোড এলে এখানে দেখা যাবে; শেষে Enter পাঠানোর সেটিং চালু করুন।');
      return;
    }
    setCounts(prev=>[...prev.slice(-2),code.length]);
    setInput('');
    setMessage('Enter-সহ একটি কোড ইনপুটে এসেছে। এটি ডিভাইস শনাক্তকরণ নয়—বাস্তব স্ক্যানার দিয়ে পুনরায় যাচাই করুন।');
  }

  function printSample(){
    setPrinterMessage('');
    // Open a fully synthetic, independent document. Nothing is fetched or posted.
    const popup=window.open('about:blank','_blank','width=520,height=760');
    if(!popup){
      setPrinterMessage('ব্রাউজারের pop-up blocker বন্ধ করে আবার চেষ্টা করুন।');
      return;
    }
    try{
      popup.opener=null;
      const doc=popup.document;
      doc.title='Ozzyl Billing — নমুনা প্রিন্ট পরীক্ষা';
      const width=paper==='POS58'?'58mm':paper==='POS80'?'80mm':paper==='A5'?'148mm':paper==='A4'?'210mm':'216mm';
      const printPage=paper==='POS58'?'58mm 150mm':paper==='POS80'?'80mm 150mm':paper==='A5'?'A5':paper==='A4'?'A4':'letter';
      const style=doc.createElement('style');
      // Static CSS; neither merchant settings nor arbitrary user input is interpolated.
      style.textContent=`@page{size:${printPage};margin:2mm}
        html,body{margin:0;padding:0;color:#111;background:#fff;font-family:Arial,"Noto Sans Bengali",sans-serif}
        main{box-sizing:border-box;width:${width};max-width:100%;margin:0 auto;padding:3mm;overflow-wrap:anywhere}
        h1{text-align:center;font-size:15px;margin:5mm 0 2mm}
        p{font-size:12px;line-height:1.6} .center{text-align:center}
        .rule{border-top:1px dashed #111;margin:3mm 0}
        .line{display:flex;gap:5px;justify-content:space-between;font-size:11px;margin:3mm 0}
        .bold{font-weight:bold} .actions{display:flex;gap:8px;padding:10px}
        button{padding:9px 12px;font-size:14px}
        @media print{.actions{display:none!important}main{margin:0!important}body{width:auto!important}}`;
      doc.head.append(style);
      const main=doc.createElement('main');
      const add=(tag:string,content:string,className='')=>{
        const node=doc.createElement(tag);
        node.textContent=content;
        if(className)node.className=className;
        main.append(node);
        return node;
      };
      add('h1','OZZYL BILLING');
      add('p','শুধু প্রিন্টার পরীক্ষা — এটি কোনো আসল বিল নয়','center bold');
      add('p','বাংলা পরীক্ষা: কাগজ, কলম, চা, বিস্কুট ১২৩৪৫৬৭৮৯০');
      const rule=()=>{const node=doc.createElement('div');node.className='rule';main.append(node);};
      const line=(name:string,amount:string)=>{const node=doc.createElement('div');node.className='line';
        const a=doc.createElement('span'),b=doc.createElement('span');a.textContent=name;b.textContent=amount;
        node.append(a,b);main.append(node);};
      rule();line('TEST ITEM 1 × 2','৳ 20.00');line('TEST ITEM 2 × 1','৳ 5.00');rule();
      line('TOTAL — SAMPLE ONLY','৳ 25.00');
      add('p','Print width: '+paper+' · Sample / NOT A SALE','center');
      add('p','✓ বাংলা অক্ষর, প্রান্ত, লেখা ও paper feed যাচাই করুন।','center');
      const actions=doc.createElement('div');actions.className='actions';
      const button=doc.createElement('button');button.type='button';button.textContent='এই নমুনা প্রিন্ট করুন';
      button.addEventListener('click',()=>popup.print());
      const close=doc.createElement('button');close.type='button';close.textContent='বন্ধ করুন';
      close.addEventListener('click',()=>popup.close());
      actions.append(button,close);
      doc.body.replaceChildren(actions,main);
      setPrinterMessage('নমুনার আলাদা উইন্ডো খোলা হয়েছে। সেখান থেকে প্রিন্ট করুন। কাগজ, বাংলা লেখা ও cutter নিজে যাচাই করতে হবে।');
    }catch{
      popup.close();
      setPrinterMessage('নমুনা খোলা যায়নি। ব্রাউজারের pop-up ও print permission পরীক্ষা করুন।');
    }
  }

  return <section className="panel pos-device-qa" aria-label="প্রিন্টার ও স্ক্যানার পরীক্ষা">
    <h2>প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা</h2>
    <p>কোনো নতুন বিল, পেমেন্ট বা স্টক পরিবর্তন হবে না। এই পরীক্ষার ফল সার্ভারে সংরক্ষণ করা হয় না।</p>
    <div className="pos-device-qa-grid">
      <div className="pos-device-qa-part">
        <h3>১. বারকোড স্ক্যানার</h3>
        <p>ইনপুটে ক্লিক করে স্ক্যানার দিয়ে একটি পরীক্ষামূলক বারকোড স্ক্যান করুন। স্ক্যানারের suffix হিসেবে Enter সেট করুন।</p>
        <label htmlFor="pos-device-scan-input">স্ক্যানারের ইনপুট</label>
        <input id="pos-device-scan-input" autoComplete="off" maxLength={128}
          placeholder="এখানে স্ক্যান করুন; শেষে Enter" value={input}
          onChange={event=>setInput(event.target.value)} onKeyDown={scan}/>
        <div className="pos-device-qa-actions">
          <span role="status">প্রাপ্ত Enter-সহ ইনপুট: {counts.length}</span>
          <button type="button" className="secondary" onClick={()=>{setCounts([]);setInput('');setMessage('');}}>পরিষ্কার করুন</button>
        </div>
        {counts.length>0&&<small>সর্বশেষ ইনপুটের দৈর্ঘ্য: {counts[counts.length-1]} অক্ষর। কোডটি সংরক্ষিত হয়নি।</small>}
        {message&&<p className="pos-device-qa-status" role="status">{message}</p>}
      </div>
      <div className="pos-device-qa-part">
        <h3>২. প্রিন্টার</h3>
        <p>নির্বাচিত কাগজ: <strong>{paper}</strong>। শুধুই নমুনা বাংলা-ইংরেজি লেখা প্রিন্ট করুন; কোনো গ্রাহক বা বিলের তথ্য ব্যবহার হবে না।</p>
        <button type="button" className="secondary" onClick={printSample}>নমুনা প্রিন্ট উইন্ডো খুলুন</button>
        {printerMessage&&<p className="pos-device-qa-status" role="status">{printerMessage}</p>}
        <small>পরীক্ষার পরে নিজে কাগজের মাপ, বাংলা ফন্ট, লাইন কাটছে কি না, paper feed ও cutter দেখুন। সফটওয়্যার স্বয়ংক্রিয়ভাবে hardware PASS ঘোষণা করে না।</small>
      </div>
    </div>
  </section>;
}
