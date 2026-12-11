/** Strict price-list CSV (Excel UTF-8 export). No formulas or inferred units.
 * Headers are exact, prices explicitly integer poisha. All output is reference-only.
 */
const headers=['source','source_key','brand_name','generic_name','strength','dosage_form','manufacturer','pack_size','mrp_minor'];
const maxBytes=32*1024*1024;
export function parseMedicinePriceCsv(input){
 if(typeof input!=='string'||Buffer.byteLength(input,'utf8')>maxBytes)throw Error('INVALID_PRICE_CSV_SIZE');
 const data=input.replace(/^\uFEFF/u,'');
 const rows=[];let row=[],cell='',state='start';
 function field(){if(cell.length>160)throw Error('PRICE_CSV_FIELD_TOO_LONG');row.push(cell);cell='';state='start';}
 function record(){field();if(row.length!==headers.length)throw Error('PRICE_CSV_COLUMN_COUNT');rows.push(row);row=[];if(rows.length>100001)throw Error('PRICE_CSV_ROW_LIMIT');}
 for(let i=0;i<data.length;i++){
  const c=data[i];
  if(state==='quoted'){
   if(c==='"'){if(data[i+1]==='"'){cell+='"';i++;}else state='closed';}
   else {if(c==='\r'||c==='\n')throw Error('PRICE_CSV_MULTILINE_FIELD');cell+=c;}
   continue;
  }
  if(c===','){field();continue;}
  if(c==='\n'||c==='\r'){
   if(c==='\r'){if(data[i+1]!=='\n')throw Error('PRICE_CSV_INVALID_LINE_ENDING');i++;}
   record();continue;
  }
  if(state==='closed')throw Error('PRICE_CSV_TRAILING_QUOTE_CONTENT');
  if(c==='"'){if(state!=='start')throw Error('PRICE_CSV_INVALID_QUOTE');state='quoted';continue;}
  state='plain';cell+=c;
 }
 if(state==='quoted')throw Error('PRICE_CSV_UNCLOSED_QUOTE');
 if(row.length||cell.length||state!=='start')record();
 if(rows.length<2||headers.some((h,i)=>rows[0][i]!==h))throw Error('PRICE_CSV_HEADER_OR_EMPTY');
 return rows.slice(1).map(values=>Object.fromEntries(headers.map((h,i)=>{
  const v=values[i];
  if(/^[\s\u0000-\u001f]*[=+\-@]/u.test(v))throw Error('PRICE_CSV_FORMULA');
  return [h,h==='pack_size'&&v===''?null:v];
 })));
}
