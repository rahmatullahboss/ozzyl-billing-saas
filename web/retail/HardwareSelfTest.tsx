import {useRef,useState,type KeyboardEvent} from 'react';
import type {PrintPaper} from '../../shared/print-profile-contract.js';
import './hardware-self-test.css';
import {useLanguage} from '../i18n.js';
import {hasNativeUsbPrinter,listAttachedUsbPrinters} from '../native-usb-printer.js';
import {EMPTY_HARDWARE_CHECKS,HARDWARE_CHECKS,hardwareOperatorReport,
  type HardwareCheck,type HardwareCheckState} from './hardware-operator-check.js';

/** Nonfinancial, on-device self-test; Android USB enumeration is read-only. */
export function HardwareSelfTest({paper}:{paper:PrintPaper}){
  const {t,number}=useLanguage();
  const [input,setInput]=useState('');
  const [scanCount,setScanCount]=useState(0);
  const [lastLength,setLastLength]=useState<number|null>(null);
  const [repeatCount,setRepeatCount]=useState(0);
  // Only the immediately previous test input is kept in component memory.
  // No scanner value is logged, persisted, sent to the server, or displayed.
  const previousCode=useRef('');
  const [message,setMessage]=useState('');
  const [printerMessage,setPrinterMessage]=useState('');
  const [checks,setChecks]=useState<HardwareCheckState>({...EMPTY_HARDWARE_CHECKS});
  const [usbPrinters,setUsbPrinters]=useState<number|null>(null);
  const [usbMessage,setUsbMessage]=useState('');
  const [usbBusy,setUsbBusy]=useState(false);
  const [operatorReport,setOperatorReport]=useState('');
  const [copyMessage,setCopyMessage]=useState('');
  const reportRef=useRef<HTMLTextAreaElement|null>(null);
  function mark(key:HardwareCheck,checked:boolean){
    setChecks(previous=>({...previous,[key]:checked}));
    setOperatorReport('');setCopyMessage('');
  }
  async function discoverUsb(){
    if(usbBusy||!hasNativeUsbPrinter())return;
    setUsbBusy(true);setUsbMessage('');setOperatorReport('');setUsbPrinters(null);
    try{
      // This existing native API enumerates attachments only; it never prints,
      // connects, requests user credentials, or alters any financial data.
      const printers=await listAttachedUsbPrinters();
      setUsbPrinters(printers.length);
      setOperatorReport('');setCopyMessage('');
      setUsbMessage(t('device.usbNotCertified'));
    }catch{
      setUsbMessage(t('device.usbDiscoveryFailed'));
    }finally{setUsbBusy(false);}
  }
  function prepareReport(){
    setOperatorReport(hardwareOperatorReport({
      paper,checks,scanCount,repeatCount,usbPrinters
    }));
    setCopyMessage('');
  }
  async function copyReport(){
    if(!operatorReport)return;
    try{
      await navigator.clipboard.writeText(operatorReport);
      setCopyMessage(t('device.reportCopied'));
    }catch{
      reportRef.current?.focus();reportRef.current?.select();
      setCopyMessage(t('device.copyManually'));
    }
  }

  function scan(event:KeyboardEvent<HTMLInputElement>){
    if(event.key!=='Enter'&&event.key!=='Tab')return;
    event.preventDefault();
    const code=input.trim();
    if(!code){
      setMessage(t('device.noCode'));
      return;
    }
    setScanCount(prev=>prev+1);
    setLastLength(code.length);
    if(previousCode.current===code)setRepeatCount(prev=>prev+1);
    previousCode.current=code;
    setOperatorReport('');setCopyMessage('');
    setInput('');
    setMessage(t('device.received'));
  }

  function printSample(){
    setPrinterMessage('');
    // Open a fully synthetic, independent document. Nothing is fetched or posted.
    const popup=window.open('about:blank','_blank','width=520,height=760');
    if(!popup){
      setPrinterMessage(t('device.blocked'));
      return;
    }
    try{
      popup.opener=null;
      const doc=popup.document;
      doc.title=t('device.sampleTitle');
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
      add('h1','DEVICE PRINT TEST');
      add('p',t('device.sampleNotSale'),'center bold');
      add('p',t('device.fontSample'));
      // An intentional fixed Bengali font specimen is printed in either locale.
      add('p','কাগজ, কলম, চা, বিস্কুট ১২৩৪৫৬৭৮৯০');
      const rule=()=>{const node=doc.createElement('div');node.className='rule';main.append(node);};
      const line=(name:string,amount:string)=>{const node=doc.createElement('div');node.className='line';
        const a=doc.createElement('span'),b=doc.createElement('span');a.textContent=name;b.textContent=amount;
        node.append(a,b);main.append(node);};
      rule();line('TEST ITEM 1 × 2','৳ 20.00');line('TEST ITEM 2 × 1','৳ 5.00');rule();
      line('TOTAL — SAMPLE ONLY','৳ 25.00');
      add('p','Print width: '+paper+' · Sample / NOT A SALE','center');
      add('p','✓ '+t('device.checkPrint'),'center');
      const actions=doc.createElement('div');actions.className='actions';
      const button=doc.createElement('button');button.type='button';button.textContent=t('device.printButton');
      button.addEventListener('click',()=>popup.print());
      const close=doc.createElement('button');close.type='button';close.textContent=t('device.close');
      close.addEventListener('click',()=>popup.close());
      actions.append(button,close);
      doc.body.replaceChildren(actions,main);
      setPrinterMessage(t('device.printOpened'));
    }catch{
      popup.close();
      setPrinterMessage(t('device.failed'));
    }
  }

  return <section className="panel pos-device-qa" aria-label={t('device.title')}>
    <h2>{t('device.title')}</h2>
    <p>{t('device.safe')}</p>
    <div className="pos-device-qa-grid">
      <div className="pos-device-qa-part">
        <h3>{t('device.scanner')}</h3>
        <p>{t('device.scannerHelp')}</p>
        <label htmlFor="pos-device-scan-input">{t('device.input')}</label>
        <input id="pos-device-scan-input" autoComplete="off" maxLength={128}
          placeholder={t('device.placeholder')} value={input}
          onChange={event=>setInput(event.target.value)} onKeyDown={scan}/>
        <div className="pos-device-qa-actions">
          <span role="status">{t('device.scanned')}: {number(scanCount)}</span>
          <button type="button" className="secondary" onClick={()=>{setScanCount(0);setLastLength(null);setRepeatCount(0);previousCode.current='';setInput('');setMessage('');setOperatorReport('');setCopyMessage('');}}>{t('device.clear')}</button>
        </div>
        {lastLength!==null&&<small>{t('device.latest')}: {number(lastLength)} {t('device.characters')}</small>}
        <small role="status">{t('device.repeated')}: {number(repeatCount)}</small>
        {message&&<p className="pos-device-qa-status" role="status">{message}</p>}
      </div>
      <div className="pos-device-qa-part">
        <h3>{t('device.printer')}</h3>
        <p>{t('device.paper')}: <strong>{paper}</strong>. {t('device.printHelp')}</p>
        <button type="button" className="secondary" onClick={printSample}>{t('device.openPrint')}</button>
        {printerMessage&&<p className="pos-device-qa-status" role="status">{printerMessage}</p>}
        <small>{t('device.check')}</small>
      </div>
    </div>
    <div className="pos-device-qa-checklist">
      <h3>{t('device.checklistTitle')}</h3>
      <p>{t('device.checklistHelp')}</p>
      {hasNativeUsbPrinter()?<div className="pos-device-qa-usb">
        <button type="button" className="secondary" disabled={usbBusy}
          onClick={()=>void discoverUsb()}>{t('device.discoverUsb')}</button>
        {usbPrinters!==null&&<span role="status">{t('device.usbFound')}: {number(usbPrinters)}</span>}
        {usbMessage&&<span role="status">{usbMessage}</span>}
      </div>:<p>{t('device.usbAndroidOnly')}</p>}
      <div className="pos-device-qa-checks">
        {HARDWARE_CHECKS.map(key=><label key={key}>
          <input type="checkbox" checked={checks[key]} onChange={event=>mark(key,event.target.checked)}/>
          <span>{t(('device.check_'+key) as 'device.check_scanner')}</span>
        </label>)}
      </div>
      <div className="pos-device-qa-actions">
        <button type="button" className="secondary" onClick={prepareReport}>{t('device.generateReport')}</button>
        <button type="button" className="secondary" onClick={()=>{setChecks({...EMPTY_HARDWARE_CHECKS});
          setOperatorReport('');setCopyMessage('');setUsbPrinters(null);setUsbMessage('');}}>
          {t('device.resetChecks')}</button>
      </div>
      {operatorReport&&<>
        <label htmlFor="pos-device-report">{t('device.reportLabel')}</label>
        <textarea id="pos-device-report" ref={reportRef} readOnly rows={13} value={operatorReport}/>
        <button type="button" className="secondary" onClick={()=>void copyReport()}>{t('device.copyReport')}</button>
        {copyMessage&&<p role="status">{copyMessage}</p>}
      </>}
      <small>{t('device.operatorOnly')}</small>
    </div>
  </section>;
}
