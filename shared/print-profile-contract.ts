/**
 * Single source of truth for shop print profiles.  This module deliberately has
 * no browser/DB dependencies so API, UI and tests share the same compatibility policy.
 */
export const PRINT_PAPERS=['POS58','POS80','A5','A4','LETTER'] as const;
export type PrintPaper=typeof PRINT_PAPERS[number];
export type PrinterType='THERMAL'|'PAGE';
export const LEGACY_TEMPLATE_IDS=['classic','minimal','modern','ledger','blue','emerald'] as const;
export type LegacyReceiptTemplate=typeof LEGACY_TEMPLATE_IDS[number];

export const PRINT_TEMPLATES=[
  {id:'pos58_compact',name:'Compact Essentials',paperSize:'POS58',printerType:'THERMAL',description:'সবচেয়ে ছোট, দ্রুত ও পরিচ্ছন্ন রসিদ',inkMode:'MONO',recommended:true,previewIdentity:'thermal-compact'},
  {id:'pos58_minimal',name:'Minimal Strip',paperSize:'POS58',printerType:'THERMAL',description:'সাদা জায়গা বেশি, স্পষ্ট নম্বর',inkMode:'MONO',recommended:false,previewIdentity:'thermal-minimal'},
  {id:'pos58_dense',name:'Dense Ledger',paperSize:'POS58',printerType:'THERMAL',description:'বেশি আইটেমের জন্য সাশ্রয়ী',inkMode:'MONO',recommended:false,previewIdentity:'thermal-dense'},
  {id:'pos58_bold',name:'Bold Counter',paperSize:'POS58',printerType:'THERMAL',description:'বড় মোট টাকা ও মোটা শিরোনাম',inkMode:'MONO',recommended:false,previewIdentity:'thermal-bold'},
  {id:'pos80_classic',name:'Classic Receipt',paperSize:'POS80',printerType:'THERMAL',description:'পরিষ্কার পূর্ণাঙ্গ POS রসিদ',inkMode:'MONO',recommended:true,previewIdentity:'receipt-classic'},
  {id:'pos80_brand',name:'Brand Signature',paperSize:'POS80',printerType:'THERMAL',description:'দোকানের পরিচিতি অগ্রাধিকার',inkMode:'MONO',recommended:false,previewIdentity:'receipt-brand'},
  {id:'pos80_modern',name:'Modern POS',paperSize:'POS80',printerType:'THERMAL',description:'আধুনিক হেডার ও পেমেন্ট ব্লক',inkMode:'MONO',recommended:false,previewIdentity:'receipt-modern'},
  {id:'pos80_itemized',name:'Itemized Retail',paperSize:'POS80',printerType:'THERMAL',description:'লাইনভিত্তিক পরিষ্কার হিসাব',inkMode:'MONO',recommended:false,previewIdentity:'receipt-itemized'},
  {id:'a5_smart',name:'A5 Smart Invoice',paperSize:'A5',printerType:'PAGE',description:'ছোট দোকানের স্মার্ট বিল',inkMode:'COLOR',recommended:true,previewIdentity:'a5-smart'},
  {id:'a5_clean',name:'A5 Clean',paperSize:'A5',printerType:'PAGE',description:'পরিষ্কার সাদা-কালো পৃষ্ঠা',inkMode:'MONO',recommended:false,previewIdentity:'a5-clean'},
  {id:'a5_retail',name:'A5 Retail',paperSize:'A5',printerType:'PAGE',description:'রিটেইল বিক্রিতে বেশি গুরুত্ব',inkMode:'COLOR',recommended:false,previewIdentity:'a5-retail'},
  {id:'a4_corporate',name:'A4 Corporate',paperSize:'A4',printerType:'PAGE',description:'প্রফেশনাল নীল করপোরেট বিন্যাস',inkMode:'COLOR',recommended:true,previewIdentity:'a4-corporate'},
  {id:'a4_emerald',name:'A4 Emerald',paperSize:'A4',printerType:'PAGE',description:'সবুজ ব্র্যান্ডিং ও নরম প্যানেল',inkMode:'COLOR',recommended:false,previewIdentity:'a4-emerald'},
  {id:'a4_ledger',name:'A4 Ledger',paperSize:'A4',printerType:'PAGE',description:'ফরমাল গ্রিড ও অ্যাকাউন্টিং লুক',inkMode:'MONO',recommended:false,previewIdentity:'a4-ledger'},
  {id:'a4_minimal',name:'A4 Minimal',paperSize:'A4',printerType:'PAGE',description:'প্রশস্ত মার্জিন ও লাইট টাইপোগ্রাফি',inkMode:'MONO',recommended:false,previewIdentity:'a4-minimal'},
  {id:'a4_modern',name:'A4 Modern',paperSize:'A4',printerType:'PAGE',description:'ডার্ক ইনভয়েস হেডার',inkMode:'COLOR',recommended:false,previewIdentity:'a4-modern'},
  {id:'letter_executive',name:'Letter Executive',paperSize:'LETTER',printerType:'PAGE',description:'ব্যবসায়িক মার্কিন Letter ফরম্যাট',inkMode:'COLOR',recommended:true,previewIdentity:'letter-executive'},
  {id:'letter_clean',name:'Letter Clean',paperSize:'LETTER',printerType:'PAGE',description:'সাদামাটা অফিস ডকুমেন্ট',inkMode:'MONO',recommended:false,previewIdentity:'letter-clean'},
  {id:'letter_pro',name:'Letter Pro',paperSize:'LETTER',printerType:'PAGE',description:'প্রিমিয়াম লেটারহেড ও টোটাল',inkMode:'COLOR',recommended:false,previewIdentity:'letter-pro'}
] as const;
export type PrintTemplateId=typeof PRINT_TEMPLATES[number]['id'];
export type ReceiptTemplate=PrintTemplateId|LegacyReceiptTemplate;
export type InkMode='MONO'|'COLOR';
export type PrintTemplate={id:PrintTemplateId;name:string;paperSize:PrintPaper;printerType:PrinterType;description:string;inkMode:InkMode;recommended:boolean;previewIdentity:string};
export type TemplatePreferences=Partial<Record<PrintPaper,PrintTemplateId>>;
export type PrintProfile={printerType:PrinterType;defaultPaper:PrintPaper;defaultTemplate:PrintTemplateId;templatePreferences:TemplatePreferences};
const registry:ReadonlyMap<string,PrintTemplate>=new Map(PRINT_TEMPLATES.map(t=>[t.id,t as PrintTemplate]));
export const defaultPrinterForPaper=(paper:PrintPaper):PrinterType=>paper.startsWith('POS')?'THERMAL':'PAGE';
export const papersForPrinter=(type:PrinterType):PrintPaper[]=>PRINT_PAPERS.filter(p=>defaultPrinterForPaper(p)===type);
export const templatesForPaper=(paper:PrintPaper):PrintTemplate[]=>PRINT_TEMPLATES.filter(t=>t.paperSize===paper).map(x=>x as PrintTemplate);
export const defaultTemplateForPaper=(paper:PrintPaper):PrintTemplateId=>templatesForPaper(paper).find(t=>t.recommended)!.id;

/** Fixed, deterministic mapping for legacy persisted preferences (not a random fallback). */
export const LEGACY_PAPER_MAP:Record<PrintPaper,Record<LegacyReceiptTemplate,PrintTemplateId>>={
 POS58:{classic:'pos58_compact',minimal:'pos58_minimal',modern:'pos58_bold',ledger:'pos58_dense',blue:'pos58_bold',emerald:'pos58_compact'},
 POS80:{classic:'pos80_classic',minimal:'pos80_itemized',modern:'pos80_modern',ledger:'pos80_itemized',blue:'pos80_brand',emerald:'pos80_brand'},
 A5:{classic:'a5_smart',minimal:'a5_clean',modern:'a5_retail',ledger:'a5_smart',blue:'a5_smart',emerald:'a5_retail'},
 A4:{classic:'a4_corporate',minimal:'a4_minimal',modern:'a4_modern',ledger:'a4_ledger',blue:'a4_corporate',emerald:'a4_emerald'},
 LETTER:{classic:'letter_executive',minimal:'letter_clean',modern:'letter_pro',ledger:'letter_pro',blue:'letter_executive',emerald:'letter_clean'}
};
export const isLegacyTemplate=(id:string):id is LegacyReceiptTemplate=>(LEGACY_TEMPLATE_IDS as readonly string[]).includes(id);
export const isTemplateId=(id:string):id is PrintTemplateId=>registry.has(id);
export function compatibleTemplate(paper:PrintPaper,id:string):boolean{
 return isLegacyTemplate(id)||registry.get(id)?.paperSize===paper;
}
/** Reject invalid combinations at the API boundary; never silently accept a wrong-size template. */
export function requiredTemplateForPaper(paper:PrintPaper,id:string):PrintTemplateId{
 if(isLegacyTemplate(id))return LEGACY_PAPER_MAP[paper][id];
 const definition=registry.get(id);
 if(!definition||definition.paperSize!==paper)throw new Error('কাগজের মাপের সঙ্গে এই ইনভয়েস ডিজাইনটি সামঞ্জস্যপূর্ণ নয়');
 return definition.id;
}
/** For GET/old rows only: gracefully recover an unknown or incompatible historic value. */
export function resolvedTemplateForPaper(paper:PrintPaper,id:string|undefined|null):PrintTemplateId{
 if(!id)return defaultTemplateForPaper(paper);
 try{return requiredTemplateForPaper(paper,id);}catch{return defaultTemplateForPaper(paper);}
}
export function resolvedPreferences(raw:unknown,legacyTemplate:string|undefined|null):TemplatePreferences{
 const saved=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as Record<string,unknown>;
 const result:TemplatePreferences={};
 for(const paper of PRINT_PAPERS){
   const current=saved[paper];
   result[paper]=typeof current==='string'&&compatibleTemplate(paper,current)
     ?requiredTemplateForPaper(paper,current):resolvedTemplateForPaper(paper,legacyTemplate);
 }
 return result;
}
export function profileForPaper(profile:Pick<PrintProfile,'templatePreferences'>,paper:PrintPaper):PrintTemplateId{
 return resolvedTemplateForPaper(paper,profile.templatePreferences[paper]);
}
