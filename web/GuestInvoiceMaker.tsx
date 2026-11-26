import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,Download,FilePlus2,History,Plus,Printer,Save,Share2,Trash2,UploadCloud} from 'lucide-react';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {Directory,Encoding,Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {invoiceStyles} from './InvoiceTemplates.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';
import {useLanguage} from './i18n.js';
import {calculateGuestInvoice,formatGuestMoney,guestCurrencies,newGuestInvoice,
  validateGuestInvoice,type GuestInvoice,type GuestInvoiceLine,type GuestLanguage,
  type GuestTotals} from '../shared/guest-invoice-contract.js';
import {deleteGuestDraft,exportGuestBackup,importGuestBackup,listGuestDrafts,
  saveGuestDraft} from './guest-invoice-store.js';
import './guest-invoice-maker.css';

const nativePrint=registerPlugin<{
  print:(args:{paper:GuestInvoice['paper']})=>Promise<{opened:boolean}>;
  shareSavedPdf:()=>Promise<{opened:boolean;cancelled?:boolean}>;
}>('OzzylGuestInvoicePrint');
const wording={
  bn:{
    title:'ফ্রি ইনভয়েস জেনারেটর',subtitle:'দোকানের বিক্রির হিসাব নয় — শুধু আপনার নিজের লোকাল ডকুমেন্ট',
    new:'নতুন ইনভয়েস',saved:'ড্রাফট সেভ',history:'লোকাল ড্রাফট',backup:'ব্যাকআপ নিন',restore:'ব্যাকআপ ফেরত আনুন',
    business:'আপনার ব্যবসা',businessName:'ব্যবসার নাম',businessAddress:'ব্যবসার ঠিকানা',businessPhone:'ফোন / ইমেইল',
    customer:'গ্রাহকের তথ্য',customerName:'গ্রাহকের নাম',customerAddress:'গ্রাহকের ঠিকানা',customerPhone:'ফোন / ইমেইল',
    details:'ইনভয়েস সেটিংস',number:'লোকাল নম্বর',issue:'তারিখ',due:'পরিশোধের শেষ তারিখ',language:'ইনভয়েসের ভাষা',
    currency:'মুদ্রা',paper:'কাগজের মাপ',template:'ডিজাইন',item:'পণ্য বা সেবা',description:'বিবরণ',
    unit:'একক',quantity:'পরিমাণ',price:'একক মূল্য',add:'আইটেম যোগ করুন',
    discount:'ডিসকাউন্ট (টাকা)',tax:'কর (%)',shipping:'পরিবহন / অতিরিক্ত খরচ',notes:'নোট',terms:'শর্তাবলি',
    preview:'লাইভ প্রিভিউ',print:'প্রিন্ট / PDF সেভ',share:'সেভ করা PDF শেয়ার',status:'অফলাইন লোকাল ড্রাফট',
    subtotal:'উপমোট',total:'সর্বমোট',paid:'পরিশোধিত',dueAmount:'বকেয়া',invoice:'ইনভয়েস',billTo:'প্রাপক',amount:'মোট',
    noDraft:'এখনো কোনো ড্রাফট নেই',delete:'মুছে দিন',localNotice:'ড্রাফট এই ডিভাইসের browser/app profile-এ থাকে; ডেটা মুছলে হারাতে পারে। JSON ব্যাকআপ এনক্রিপ্টেড নয় এবং গ্রাহকের তথ্য থাকতে পারে—নিরাপদ জায়গায় রাখুন। শেয়ার করা একই profile-এ অন্য ব্যবহারকারী ড্রাফট দেখতে পারে।',
    fiscalNotice:'লোকাল ডকুমেন্ট—POS বিক্রি বা পেমেন্ট পোস্ট হয়নি। এটি সরকার-স্বীকৃত VAT/EFD ইনভয়েস নয়।',
    printed:'Print / Save as PDF ডায়ালগ খুলেছে। কাগজের মাপ ঠিক করে Save as PDF বেছে নিন।',
    saveError:'লোকাল ড্রাফট সেভ করা যায়নি',loadError:'লোকাল ড্রাফট লোড করা যায়নি',
    importDone:'ব্যাকআপ থেকে ড্রাফট ফিরিয়ে আনা হয়েছে',removeConfirm:'এই লোকাল ড্রাফট মুছে ফেলবেন?',
    blank:'ড্রাফট অসম্পূর্ণ। ব্যবসা, গ্রাহক ও আইটেমের তথ্য পূরণ করুন।',
    back:'মূল ওয়েবসাইট',copy:'ড্রাফট',
  },en:{
    title:'Free Invoice Maker',subtitle:'Personal local documents only — never POS sales or payments',
    new:'New Invoice',saved:'Save Draft',history:'Local Drafts',backup:'Download Backup',restore:'Import Backup',
    business:'Your Business',businessName:'Business Name',businessAddress:'Business Address',businessPhone:'Phone / Email',
    customer:'Customer Information',customerName:'Customer Name',customerAddress:'Customer Address',customerPhone:'Phone / Email',
    details:'Invoice Settings',number:'Local Number',issue:'Issue Date',due:'Due Date',language:'Invoice Language',
    currency:'Currency',paper:'Paper Size',template:'Design',item:'Products or Services',description:'Description',
    unit:'Unit',quantity:'Quantity',price:'Unit Price',add:'Add Item',
    discount:'Discount (currency)',tax:'Tax (%)',shipping:'Shipping / Extra',notes:'Notes',terms:'Terms',
    preview:'Live Preview',print:'Print / Save as PDF',share:'Share Saved PDF',status:'Offline local draft',
    subtotal:'Subtotal',total:'Total',paid:'Paid',dueAmount:'Balance Due',invoice:'Invoice',billTo:'Bill To',amount:'Amount',
    noDraft:'No saved drafts',delete:'Delete',localNotice:'Drafts stay in this browser/app profile and can be lost if data is cleared. JSON backups are not encrypted and may include customer details—store them securely. Others sharing this profile may view drafts.',
    fiscalNotice:'Local document only. No POS sale or payment was posted. Not a government-certified tax/fiscal invoice.',
    printed:'Print / Save as PDF is open. Select your paper size and Save as PDF.',
    saveError:'Unable to save local draft',loadError:'Unable to load local drafts',
    importDone:'Drafts imported from backup',removeConfirm:'Delete this local draft?',
    blank:'Complete business, customer and item details before printing.',
    back:'Main website',copy:'Draft'
  }
} as const;

// Keep domain errors canonical for exact-money and backup integrity tests.
// Translate only their presentation at the public guest editor boundary.
const guestErrorEnglish:Record<string,string>={
  'এই ডিভাইসে লোকাল ড্রাফট সাপোর্ট নেই':'Local drafts are not supported on this device.',
  'লোকাল ড্রাফট স্টোর খোলা যায়নি':'Could not open local draft storage.',
  'অন্য ট্যাবে ড্রাফট ডেটাবেজ ব্যবহার হচ্ছে':'Another tab is using local draft storage.',
  'লোকাল ড্রাফট ফল পাওয়া যায়নি':'Local draft storage did not respond.',
  'লোকাল ড্রাফট সংরক্ষণ ব্যর্থ হয়েছে':'Could not save the local draft.',
  'লোকাল ড্রাফট সংরক্ষণ বাতিল হয়েছে':'Saving the local draft was cancelled.',
  'ড্রাফটের তথ্য সঠিক নয়':'The draft data is invalid.',
  'ড্রাফটের ধরন বা পরিচয় সঠিক নয়':'The draft schema or identity is invalid.',
  'ড্রাফটের তথ্য সীমা ছাড়িয়েছে':'The draft contains an oversized field.',
  'ড্রাফটের আইটেম সঠিক নয়':'One or more draft items are invalid.',
  'ড্রাফটের সেটিং সঠিক নয়':'The draft settings are invalid.',
  '১০০টি লোকাল ড্রাফট পূর্ণ। পুরোনো ড্রাফট মুছুন বা ব্যাকআপ নিন।':
    'The 100-draft local limit is full. Delete a draft or download a backup.',
  'ড্রাফটের পরিচয় সঠিক নয়':'The draft identity is invalid.',
  'ব্যাকআপ ফাইল ২ MB-এর মধ্যে হতে হবে':'Backup files must be 2 MB or smaller.',
  'ব্যাকআপ JSON সঠিক নয়':'Invalid backup JSON.',
  'এটি Ozzyl Guest Invoice ব্যাকআপ নয়':'This is not an Ozzyl Guest Invoice backup.',
  'ব্যাকআপ ফাইলের SHA-256 মিলেনি। ফাইল পরিবর্তিত বা নষ্ট।':
    'Backup SHA-256 mismatch. The backup was modified or damaged.',
  'ব্যাকআপে একই ড্রাফট একাধিকবার আছে':'The backup contains duplicate drafts.',
  'আগে থেকে ড্রাফট আছে বা লোকাল সীমা ছাড়াবে। ব্যাকআপ বিদ্যমান ড্রাফট মুছবে না।':
    'Existing drafts or the local limit prevent import. No drafts were overwritten.',
  'টাকার পরিমাণ সঠিক নয়':'Enter a valid amount.',
  'নির্বাচিত মুদ্রায় অতিরিক্ত দশমিক ঘর আছে':'Too many decimal places for this currency.',
  'টাকার পরিমাণ সীমার বাইরে':'The amount exceeds the supported limit.',
  'পরিমাণ ৩ দশমিক পর্যন্ত লিখুন':'Quantity supports up to three decimal places.',
  'পরিমাণ শূন্য হতে পারে না':'Quantity must be greater than zero.',
  'মুদ্রা সমর্থিত নয়':'Unsupported currency.',
  'একটি থেকে ৫০টি আইটেম দিতে পারবেন':'An invoice must contain 1 to 50 items.',
  'প্রতিটি আইটেমের নাম লিখুন':'Enter a description for every item.',
  'ডিসকাউন্ট মোট মূল্যের বেশি হতে পারে না':'Discount cannot exceed the subtotal.',
  'ট্যাক্সের হার সঠিক নয়':'Enter a valid tax rate.',
  'ট্যাক্সের হার ১০০% এর বেশি হতে পারে না':'The tax rate cannot exceed 100%.',
  'মোট টাকার পরিমাণ সীমার বাইরে':'The total exceeds the supported limit.',
  'পরিশোধিত অর্থ মোটের বেশি হতে পারে না':'Paid amount cannot exceed the invoice total.',
  'লোকাল ডকুমেন্ট পরিচয় সঠিক নয়':'The local document identity is invalid.',
  'ব্যবসা ও গ্রাহকের নাম প্রয়োজন':'Business and customer names are required.',
  'ইস্যু ও নির্ধারিত তারিখ সঠিক নয়':'Enter valid issue and due dates.',
  'ডকুমেন্টের বিন্যাস সঠিক নয়':'The document layout is invalid.',
  'ডকুমেন্টে অতিরিক্ত বড় লেখা রয়েছে':'A document text field is too long.'
};
function guestErrorText(error:unknown,language:GuestLanguage):string {
  const message=error instanceof Error?error.message:String(error);
  if(language==='bn')return message;
  return guestErrorEnglish[message] ??
    (/[\u0980-\u09ff]/.test(message)?'Could not complete this local invoice action. Check the data and retry.':message);
}
const previewLabel=(lang:GuestLanguage,bn:string,en:string)=>lang==='bn'?bn:en;

function GuestInvoicePaper({invoice,totals}:{invoice:GuestInvoice;totals:GuestTotals|null}){
  const t=wording[invoice.language];
  const currency=invoice.currency;
  const fmt=(minor:bigint)=>formatGuestMoney(minor,currency,invoice.language);
  return <article className={'guest-paper guest-template-'+invoice.template+' paper-'+invoice.paper.toLowerCase()}
    aria-label={t.preview} lang={invoice.language}>
    <div className="guest-paper-band"><span>OZZYL BILLING · {t.copy.toUpperCase()}</span><span>{currency}</span></div>
    <header className="guest-paper-top">
      <div><strong className="guest-issuer">{invoice.businessName||t.businessName}</strong>
        {invoice.businessAddress&&<p>{invoice.businessAddress}</p>}
        {invoice.businessPhone&&<p>{invoice.businessPhone}</p>}</div>
      <div className="guest-paper-title"><span>{t.status}</span><h2>{t.invoice.toUpperCase()}</h2>
        <b>{invoice.number}</b></div>
    </header>
    <div className="guest-paper-meta">
      <div><small>{t.issue}</small><strong>{invoice.issueDate}</strong></div>
      <div><small>{t.due}</small><strong>{invoice.dueDate}</strong></div>
      <div><small>{t.currency}</small><strong>{currency}</strong></div>
    </div>
    <section className="guest-paper-customer"><small>{t.billTo}</small>
      <strong>{invoice.customerName||t.customerName}</strong>
      {invoice.customerAddress&&<p>{invoice.customerAddress}</p>}
      {invoice.customerPhone&&<p>{invoice.customerPhone}</p>}</section>
    <div className="guest-paper-table-wrap"><table className="guest-paper-table">
      <thead><tr><th>{t.description}</th><th>{t.quantity}</th><th>{t.price}</th><th>{t.amount}</th></tr></thead>
      <tbody>{invoice.lines.map((line,i)=><tr key={line.id}>
        <td>{line.description||'—'}<small>{line.unit}</small></td><td>{line.quantity}</td>
        <td>{line.unitPrice} {currency}</td>
        <td>{totals?fmt(totals.lines[i]?.amountMinor??0n):'—'}</td>
      </tr>)}</tbody>
    </table></div>
    <div className="guest-paper-totals">
      <div><span>{t.subtotal}</span><strong>{totals?fmt(totals.subtotalMinor):'—'}</strong></div>
      <div><span>{t.discount}</span><strong>{totals?fmt(totals.discountMinor):'—'}</strong></div>
      <div><span>{t.tax}</span><strong>{totals?fmt(totals.taxMinor):'—'}</strong></div>
      <div><span>{t.shipping}</span><strong>{totals?fmt(totals.shippingMinor):'—'}</strong></div>
      <div className="guest-total"><span>{t.total}</span><strong>{totals?fmt(totals.totalMinor):'—'}</strong></div>
      <div><span>{t.paid}</span><strong>{totals?fmt(totals.paidMinor):'—'}</strong></div>
      <div className="guest-due"><span>{t.dueAmount}</span><strong>{totals?fmt(totals.dueMinor):'—'}</strong></div>
    </div>
    {(invoice.notes||invoice.terms)&&<footer className="guest-paper-notes">
      {invoice.notes&&<div><strong>{t.notes}</strong><p>{invoice.notes}</p></div>}
      {invoice.terms&&<div><strong>{t.terms}</strong><p>{invoice.terms}</p></div>}
    </footer>}
    <p className="guest-paper-legal">{t.fiscalNotice}</p>
  </article>;
}

function hasGuestContent(invoice:GuestInvoice):boolean{
  // Partial drafts can begin with an address, phone or settings change.
  // Treat those as user work, not as an untouched empty editor.
  return Boolean(
    [invoice.businessName,invoice.businessAddress,invoice.businessPhone,invoice.customerName,
      invoice.customerAddress,invoice.customerPhone,invoice.notes,invoice.terms]
      .some(value=>value.trim())||
    invoice.lines.length!==1||
    invoice.lines.some(line=>line.description.trim()||line.unit!=='pcs'||
      line.quantity!=='1'||line.unitPrice!=='0')||
    invoice.discount!=='0'||invoice.taxRate!=='0'||invoice.shipping!=='0'||(invoice.paid??'0')!=='0'||
    invoice.currency!=='BDT'||invoice.language!=='bn'||invoice.template!=='classic'||
    invoice.paper!=='A4'||invoice.dueDate!==invoice.issueDate
  );
}

async function downloadGuestBackup(current:GuestInvoice):Promise<void>{
  // Flush the active editor first: its 800ms autosave might not have run yet.
  if(hasGuestContent(current))await saveGuestDraft(current);
  const data=await exportGuestBackup();
  const name='ozzyl-guest-invoices-'+new Date().toISOString().slice(0,10)+'.json';
  if(Capacitor.getPlatform()==='android'){
    const {uri}=await Filesystem.writeFile({path:name,data,directory:Directory.Cache,encoding:Encoding.UTF8});
    await Share.share({title:'Ozzyl Invoice Draft Backup',url:uri,dialogTitle:'Save backup'});
  }else{
    const blob=new Blob([data],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    try{const a=document.createElement('a');a.href=url;a.download=name;a.click();}
    finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }
}

export function GuestInvoiceMaker(){
  // App chrome follows the existing shared LanguageProvider. The language of
  // the saved invoice/PDF is an independent document preference.
  const {language}=useLanguage();
  const [invoice,setInvoice]=useState<GuestInvoice>(()=>newGuestInvoice());
  const [history,setHistory]=useState<GuestInvoice[]>([]);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [saving,setSaving]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [switching,setSwitching]=useState(false);
  const [initialized,setInitialized]=useState(false);
  const fileRef=useRef<HTMLInputElement>(null);
  const t=wording[language];
  const totals=React.useMemo(()=>{
    try{return calculateGuestInvoice(invoice);}catch{return null;}
  },[invoice]);
  const update=(patch:Partial<GuestInvoice>)=>{
    setInvoice(old=>({...old,...patch,updatedAt:new Date().toISOString()}));
    setNotice('');setError('');
  };
  const lineUpdate=(id:string,patch:Partial<GuestInvoiceLine>)=>update({
    lines:invoice.lines.map(line=>line.id===id?{...line,...patch}:line)
  });
  async function refresh(){
    const drafts=await listGuestDrafts();
    setHistory(drafts);
  }
  useEffect(()=>{let active=true;
    void listGuestDrafts().then(drafts=>{
      if(!active)return;
      setHistory(drafts);
      if(drafts[0])setInvoice(drafts[0]);
      setInitialized(true);
    }).catch(e=>{if(active){setError(guestErrorText(e,language));setInitialized(true);}});
    return()=>{active=false;};
  },[]);
  // Explicit local persistence with a short debounce. No server, analytics or POS API call.
  useEffect(()=>{
    if(!initialized)return;
    // Do not clutter guest history with an untouched blank invoice.
    if(!hasGuestContent(invoice))return;
    const timer=window.setTimeout(()=>{
      void saveGuestDraft(invoice).then(()=>refresh()).catch(e=>setError(guestErrorText(e,language)));
    },800);
    return()=>window.clearTimeout(timer);
  },[invoice,initialized]);
  async function changeDraft(next:GuestInvoice){
    if(switching||next.id===invoice.id)return;
    setSwitching(true);
    try{
      // Do not discard an edit made just before New or a history selection.
      if(hasGuestContent(invoice))await saveGuestDraft(invoice);
      await refresh();
      setInvoice(next);setNotice('');setError('');
    }catch(e){setError(guestErrorText(e,language));}
    finally{setSwitching(false);}
  }
  async function save(){
    setSaving(true);
    try{await saveGuestDraft(invoice);await refresh();setNotice(t.saved);}
    catch(e){setError(guestErrorText(e,language));}
    finally{setSaving(false);}
  }
  async function print(){
    try{
      validateGuestInvoice(invoice);
      await saveGuestDraft(invoice);
      if(Capacitor.getPlatform()==='android'){
        const response=await nativePrint.print({paper:invoice.paper});
        if(!response.opened)throw Error('Android print dialog unavailable');
      }else window.print();
      setNotice(t.printed);
    }catch(e){setError(guestErrorText(e,language));}
  }
  async function shareSavedPdf(){
    if(exporting||saving)return;
    setExporting(true);setError('');setNotice('');
    try{
      validateGuestInvoice(invoice);
      await saveGuestDraft(invoice);
      await refresh();
      // Android's supported PrintManager generates the PDF first. The user
      // explicitly chooses that saved file from Android Documents.
      const result=await nativePrint.shareSavedPdf();
      if(result.cancelled)return;
      if(!result.opened)throw Error('Android PDF Share পাওয়া যায়নি');
      setNotice(language==='bn'
        ?'সংরক্ষিত PDF-টি Android শেয়ার মেনুতে পাঠানো হয়েছে।'
        :'Saved PDF is ready in the Android sharing menu.');
    }catch(e){setError(guestErrorText(e,language));}
    finally{setExporting(false);}
  }
  async function remove(id:string){
    if(!window.confirm(t.removeConfirm))return;
    try{
      await deleteGuestDraft(id);
      await refresh();
      if(invoice.id===id)setInvoice(newGuestInvoice());
    }catch(e){setError(guestErrorText(e,language));}
  }
  async function importBackup(file:File){
    try{
      if(file.size>2*1024*1024)throw Error('Backup is over 2 MB');
      const count=await importGuestBackup(await file.text());
      await refresh();setNotice(t.importDone+' ('+count+')');
    }catch(e){setError(guestErrorText(e,language));}
  }
  return <main className="guest-invoice" data-guest-invoice>
    {/* CSS paged-media size shares the same authoritative paper choice as
        Android PrintManager. Let long documents flow onto subsequent pages. */}
    <style media="print">{`@page { size: ${invoice.paper==='LETTER'?'letter':invoice.paper==='A5'?'A5':'A4'}; margin: 10mm; }`}</style>
    <header className="guest-header"><a href="/" className="guest-back"><ArrowLeft size={17}/> {t.back}</a>
      <div className="guest-brand"><img className="ozzyl-wordmark" src="/branding/ozzyl-wordmark.svg" width="148" height="37" alt="Ozzyl Billing" /></div>
      <div className="guest-header-actions"><LanguageSwitcher compact/>
        <a href="/login" className="guest-signin">{language==='bn'?'লগইন':'Sign in'}</a>
      </div>
    </header>
    <div className="guest-intro"><div><span className="guest-eyebrow">FREE · LOCAL · WEB + ANDROID</span>
      <h1>{t.title}</h1><p>{t.subtitle}</p></div>
      <div className="guest-intro-actions"><button type="button" disabled={switching} onClick={()=>void changeDraft(newGuestInvoice())}>
        <FilePlus2 size={16}/>{t.new}</button>
        <button type="button" onClick={()=>void save()} disabled={saving}><Save size={16}/>{t.saved}</button>
      </div></div>
    {error&&<p className="guest-alert" role="alert">{error}</p>}
    {notice&&<p className="guest-notice" role="status">{notice}</p>}
    <div className="guest-layout">
      <div className="guest-editor">
        <section className="guest-panel"><h2>{t.business}</h2>
          <div className="guest-form-grid">
            <label>{t.businessName}<input value={invoice.businessName} maxLength={150}
              onChange={e=>update({businessName:e.target.value})} required/></label>
            <label>{t.businessPhone}<input value={invoice.businessPhone} maxLength={150}
              onChange={e=>update({businessPhone:e.target.value})}/></label>
            <label className="guest-wide">{t.businessAddress}<textarea rows={2} maxLength={1500}
              value={invoice.businessAddress} onChange={e=>update({businessAddress:e.target.value})}/></label>
          </div>
        </section>
        <section className="guest-panel"><h2>{t.customer}</h2>
          <div className="guest-form-grid">
            <label>{t.customerName}<input value={invoice.customerName} maxLength={150}
              onChange={e=>update({customerName:e.target.value})} required/></label>
            <label>{t.customerPhone}<input value={invoice.customerPhone} maxLength={150}
              onChange={e=>update({customerPhone:e.target.value})}/></label>
            <label className="guest-wide">{t.customerAddress}<textarea rows={2} maxLength={1500}
              value={invoice.customerAddress} onChange={e=>update({customerAddress:e.target.value})}/></label>
          </div>
        </section>
        <section className="guest-panel"><h2>{t.details}</h2>
          <div className="guest-form-grid guest-options">
            <label>{t.issue}<input type="date" value={invoice.issueDate}
              onChange={e=>update({issueDate:e.target.value})}/></label>
            <label>{t.due}<input type="date" value={invoice.dueDate}
              onChange={e=>update({dueDate:e.target.value})}/></label>
            <label>{t.language}<select value={invoice.language}
              onChange={e=>update({language:e.target.value as GuestLanguage})}>
              <option value="bn">বাংলা</option><option value="en">English</option></select></label>
            <label>{t.currency}<select value={invoice.currency}
              onChange={e=>update({currency:e.target.value as GuestInvoice['currency']})}>
              {Object.keys(guestCurrencies).map(code=><option key={code} value={code}>{code}</option>)}
            </select></label>
            <label>{t.paper}<select value={invoice.paper}
              onChange={e=>update({paper:e.target.value as GuestInvoice['paper']})}>
              <option>A4</option><option>A5</option><option>LETTER</option></select></label>
            <label>{t.template}<select value={invoice.template}
              onChange={e=>update({template:e.target.value as GuestInvoice['template']})}>
              {invoiceStyles.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}
            </select></label>
          </div>
          <p className="guest-local-number">{t.number}: {invoice.number}</p>
        </section>
        <section className="guest-panel"><div className="guest-panel-heading"><h2>{t.item}</h2>
          <span>{invoice.lines.length}/50</span></div>
          {invoice.lines.map((line,index)=><div className="guest-line" key={line.id}>
            <div className="guest-line-heading"><strong>#{index+1}</strong>
              <button type="button" aria-label={t.delete+' '+(index+1)}
                disabled={invoice.lines.length===1} onClick={()=>update({
                  lines:invoice.lines.filter(x=>x.id!==line.id)})}><Trash2 size={16}/></button></div>
            <label>{t.description}<input value={line.description} maxLength={240}
              onChange={e=>lineUpdate(line.id,{description:e.target.value})}/></label>
            <div className="guest-line-values">
              <label>{t.unit}<input value={line.unit} maxLength={20}
                onChange={e=>lineUpdate(line.id,{unit:e.target.value})}/></label>
              <label>{t.quantity}<input inputMode="decimal" value={line.quantity}
                onChange={e=>lineUpdate(line.id,{quantity:e.target.value})}/></label>
              <label>{t.price}<input inputMode="decimal" value={line.unitPrice}
                onChange={e=>lineUpdate(line.id,{unitPrice:e.target.value})}/></label>
            </div>
          </div>)}
          <button type="button" className="guest-add-line" disabled={invoice.lines.length>=50}
            onClick={()=>update({lines:[...invoice.lines,{id:crypto.randomUUID(),description:'',unit:'pcs',quantity:'1',unitPrice:'0'}]})}>
            <Plus size={16}/>{t.add}</button>
        </section>
        <section className="guest-panel"><div className="guest-form-grid guest-options">
          <label>{t.discount}<input inputMode="decimal" value={invoice.discount}
            onChange={e=>update({discount:e.target.value})}/></label>
          <label>{t.tax}<input inputMode="decimal" value={invoice.taxRate}
            onChange={e=>update({taxRate:e.target.value})}/></label>
          <label>{t.shipping}<input inputMode="decimal" value={invoice.shipping}
            onChange={e=>update({shipping:e.target.value})}/></label>
           <label>{t.paid}<input inputMode="decimal" value={invoice.paid??'0'}
             onChange={e=>update({paid:e.target.value})}/></label>
          <label>{t.notes}<textarea value={invoice.notes} rows={2} maxLength={1500}
            onChange={e=>update({notes:e.target.value})}/></label>
          <label className="guest-wide">{t.terms}<textarea value={invoice.terms} rows={2} maxLength={1500}
            onChange={e=>update({terms:e.target.value})}/></label>
        </div></section>
      </div>
      <div className="guest-side">
        <section className="guest-preview-panel"><div className="guest-panel-heading"><h2>{t.preview}</h2>
          <span>{invoice.paper} · {invoice.currency}</span></div>
          <div className="guest-paper-scroll"><GuestInvoicePaper invoice={invoice} totals={totals}/></div>
          <div className="guest-print-actions"><button className="guest-primary" type="button"
              disabled={exporting} onClick={()=>void print()}>
            <Printer size={17}/>{t.print}</button>
            {Capacitor.getPlatform()==='android'&&<button type="button" title="প্রথমে Print / Save as PDF দিয়ে সংরক্ষণ করুন; তারপর এই বাটনে সেই PDF নির্বাচন করুন।" disabled={exporting}
              onClick={()=>void shareSavedPdf()}><Share2 size={16}/>{exporting?'PDF…':t.share}</button>}
            <button type="button" onClick={()=>void save()}><Save size={16}/>{t.saved}</button>
          </div>
          {Capacitor.getPlatform()==='android'&&<p className="guest-share-instructions">
            {invoice.language==='bn'
              ?'প্রথমে Print / PDF সেভ থেকে “Save as PDF” বেছে ফাইল রাখুন। এরপর “সেভ করা PDF শেয়ার” চাপুন এবং সেই ফাইলটি নির্বাচন করুন।'
              :'First choose “Save as PDF” from Print and save the file. Then select “Share Saved PDF” and pick that file.'}
          </p>}
        </section>
        <section className="guest-history guest-panel"><div className="guest-panel-heading">
          <h2><History size={18}/>{t.history}</h2>
          <span>{history.length}</span></div>
          {history.length?history.map(x=><div className="guest-history-item" key={x.id}>
            <button type="button" disabled={switching} onClick={()=>void changeDraft(x)}
              className={x.id===invoice.id?'selected':''}>
              <strong>{x.businessName||x.number}</strong><small>{x.customerName||x.number} · {x.issueDate}</small>
            </button>
            <button type="button" aria-label={t.delete+' '+x.number} onClick={()=>void remove(x.id)}>
              <Trash2 size={16}/></button>
          </div>):<p>{t.noDraft}</p>}
          <div className="guest-backup-actions"><button type="button" onClick={()=>void downloadGuestBackup(invoice).catch(e=>setError(guestErrorText(e,language)))}>
            <Download size={16}/>{t.backup}</button>
            <button type="button" onClick={()=>fileRef.current?.click()}><UploadCloud size={16}/>{t.restore}</button>
            <input type="file" ref={fileRef} accept="application/json,.json" hidden
              onChange={e=>{const file=e.target.files?.[0];if(file)void importBackup(file);e.currentTarget.value='';}}/>
          </div>
          <p className="guest-privacy">{t.localNotice}</p>
        </section>
      </div>
    </div>
  </main>;
}
