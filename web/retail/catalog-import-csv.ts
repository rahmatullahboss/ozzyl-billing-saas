/** Strict, small CSV parser for owner-initiated product onboarding (not Excel formula evaluation). */
import {isUnitCode,quantityToBaseUnits,type UnitCode} from '../../shared/quantity-units.js';
export type ImportCategory={id:string;name:string;archivedAt:string|null};
export type ImportItem={
  name:string;sku:string;unitPriceMinor:number;costPriceMinor:number|null;
  categoryId:string|null;trackStock:boolean;initialStockPieces:number;unitCode?:UnitCode
};
export type CsvPreview={items:ImportItem[];errors:string[];rowCount:number};

const headers=['name','sku','unit_price','track_stock','initial_stock','cost_price','category','unit_code'] as const;
const required=['name','unit_price'];
const MAX_ROWS=250;
const MAX_MINOR=10_000_000_000;
const MAX_STOCK=1_000_000_000;
const formula=/^[\s]*[=+@-]/;
const fold=(value:string)=>value.trim().normalize('NFC').toLocaleLowerCase('en');

export const exampleCsv=()=>[
  headers.join(','),
  '"মিনারেল ওয়াটার ১ লিটার",WATER001,25.00,true,12,19.50,,PCS',
  '"খাতা ১০০ পৃষ্ঠা",NOTE001,60.00,false,0,,,PCS',
  '"খোলা খেজুর",DATES001,800.00,true,5.500,520.00,,KG'
].join('\r\n')+'\r\n';

export function csvCells(input:string):string[][]{
  if(input.length>180_000)throw Error('CSV ফাইল সর্বোচ্চ ১৮০ KB হতে পারে');
  const text=input.replace(/^\uFEFF/,'');
  const out:string[][]=[];let row:string[]=[],value='',quoted=false,closed=false,inCell=false;
  const append=()=>{row.push(value);value='';quoted=false;closed=false;inCell=false;};
  const endRow=()=>{append();if(row.some(cell=>cell.trim()!==''))out.push(row);row=[];};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'&&text[i+1]==='"'){value+='"';i++;continue;}
      if(c==='"'){quoted=false;closed=true;continue;}
      value+=c;continue;
    }
    if(c==='"'){
      if(inCell||closed)throw Error('CSV-এ ডাবল কোটের অবস্থান সঠিক নয়');
      quoted=true;inCell=true;continue;
    }
    if(c===','){append();continue;}
    if(c==='\r'||c==='\n'){
      endRow();if(c==='\r'&&text[i+1]==='\n')i++;
      continue;
    }
    if(closed&&c!==' '&&c!=='\t')throw Error('CSV-এ উদ্ধৃত ঘরের পরে অতিরিক্ত অক্ষর রয়েছে');
    if(!closed){value+=c;inCell=true;}
  }
  if(quoted)throw Error('CSV-এ অসম্পূর্ণ উদ্ধৃতি (double quote)');
  if(value!==''||row.length||inCell)endRow();
  return out;
}

function minor(value:string,label:string,mandatory:boolean):number|null{
  const trimmed=value.trim();
  if(!trimmed){if(mandatory)throw Error(label+' ফাঁকা রাখা যাবে না');return null;}
  if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(trimmed))throw Error(label+' টাকায় সঠিক দশমিক মূল্য দিন');
  const [whole,fraction='']=trimmed.split('.');
  const result=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(!Number.isSafeInteger(result)||result>MAX_MINOR)throw Error(label+' সর্বোচ্চ সীমা ছাড়িয়েছে');
  return result;
}
function baseStock(value:string,unit:UnitCode):number{
  if(unit!=='PCS'){
    if(!value.trim())return 0;
    try{return quantityToBaseUnits(value.trim(),unit);}
    catch{throw Error('প্রাথমিক স্টক নির্বাচিত ইউনিটে সঠিক নির্ভুল পরিমাণ দিন');}
  }
  const trimmed=value.trim();
  if(!trimmed)return 0;
  if(!/^\d{1,10}$/.test(trimmed))throw Error('প্রাথমিক স্টক পূর্ণসংখ্যা হতে হবে');
  const number=Number(trimmed);
  if(!Number.isSafeInteger(number)||number>MAX_STOCK)throw Error('প্রাথমিক স্টক সীমার বাইরে');
  return number;
}
function boolean(value:string):boolean{
  const normalized=value.trim().toLowerCase();
  if(!normalized||['false','no','0','না'].includes(normalized))return false;
  if(['true','yes','1','হ্যাঁ'].includes(normalized))return true;
  throw Error('track_stock ঘরে true/false লিখুন');
}

export function previewCsv(input:string,categories:readonly ImportCategory[]=[]):CsvPreview{
  const csv=csvCells(input);
  if(csv.length<2)throw Error('CSV-এ header ও অন্তত একটি পণ্য থাকতে হবে');
  const keys=csv[0].map(x=>x.trim().toLowerCase()),errors:string[]=[];
  for(const col of keys)if(!headers.includes(col as typeof headers[number]))errors.push('অজানা CSV column: '+col);
  for(const col of required)if(!keys.includes(col))errors.push('প্রয়োজনীয় column অনুপস্থিত: '+col);
  if(new Set(keys).size!==keys.length)errors.push('একই CSV column একাধিকবার আছে');
  if(errors.length)return {items:[],errors,rowCount:Math.max(0,csv.length-1)};
  if(csv.length-1>MAX_ROWS)throw Error('একবারে সর্বোচ্চ '+MAX_ROWS+'টি পণ্য আমদানি করুন');

  const availableCategories=new Map(categories.filter(x=>!x.archivedAt).map(x=>[fold(x.name),x.id]));
  const names=new Set<string>(),skus=new Set<string>();
  const items:ImportItem[]=[];
  for(let i=1;i<csv.length;i++){
    const row=csv[i],line=i+1;
    if(row.length!==keys.length){errors.push('সারি '+line+': column সংখ্যা সঠিক নয়');continue;}
    const map=new Map(keys.map((k,j)=>[k,row[j]]));
    const get=(key:string)=>map.get(key)??'';
    try{
      const name=get('name').trim(),sku=get('sku').trim();
      if(!name||name.length>160)throw Error('পণ্যের নাম ১–১৬০ অক্ষর দিন');
      if(sku.length>48)throw Error('SKU সর্বোচ্চ ৪৮ অক্ষর হতে পারে');
      if(formula.test(name)||formula.test(sku))throw Error('পণ্যের নাম বা SKU-তে spreadsheet formula চলবে না');
      if(names.has(fold(name)))throw Error('একই পণ্যের নাম CSV-এ একাধিকবার রয়েছে');
      if(sku&&skus.has(fold(sku)))throw Error('একই SKU CSV-এ একাধিকবার রয়েছে');
      const unitPriceMinor=minor(get('unit_price'),'বিক্রয় মূল্য',true)!;
      const costPriceMinor=minor(get('cost_price'),'ক্রয় মূল্য',false);
      const unitText=get('unit_code').trim().toUpperCase();
      if(unitText&&!isUnitCode(unitText))throw Error('অবৈধ unit_code: PCS, KG, G, L, ML, M বা CM দিন');
      const unitCode:UnitCode=unitText?unitText as UnitCode:'PCS';
      const trackStock=boolean(get('track_stock')),initialStockPieces=baseStock(get('initial_stock'),unitCode);
      if(initialStockPieces>0&&!trackStock)throw Error('প্রাথমিক স্টক থাকলে track_stock=true দিতে হবে');
      const category=get('category').trim();
      const categoryId=category?availableCategories.get(fold(category))??null:null;
      if(category&&!categoryId)throw Error('ক্যাটাগরি আগে দোকানে তৈরি করুন: '+category);
      items.push({name,sku,unitPriceMinor,costPriceMinor,categoryId,trackStock,initialStockPieces,
        ...(keys.includes('unit_code')?{unitCode}:{})});
      names.add(fold(name));if(sku)skus.add(fold(sku));
    }catch(e){errors.push('সারি '+line+': '+(e as Error).message);}
  }
  return {items,errors,rowCount:csv.length-1};
}
