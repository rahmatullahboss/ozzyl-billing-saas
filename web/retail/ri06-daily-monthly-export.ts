import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory,Encoding} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';

/** Owner-initiated, read-only CSV export. Shared Web + Android UI contract.
 * Android writes to app-private temporary cache and only opens Sharesheet on
 * explicit user action. A generated CSV is not bank/financial evidence. */
export type MarginExportKind='daily'|'monthly';
const isoDay=/^20\d{2}-\d{2}-\d{2}$/;
const validDay=(day:string)=>isoDay.test(day)&&
  Number.isFinite(Date.parse(day+'T00:00:00Z'))&&
  new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
export function verifiedMarginCsvFilename(kind:MarginExportKind,day:string):string{
  if(!['daily','monthly'].includes(kind)||!validDay(day))
    throw Error('RI06_INVALID_CSV_EXPORT_NAME');
  return 'ozzyl-verified-gross-margin-'+kind+'-'+day+'.csv';
}
export function assertVerifiedMarginCsv(source:string):void{
  if(source.length===0||source.length>128*1024||
    !source.startsWith('period,invoice_count,verified_count,unknown_count,coverage,'+
      'verified_only_revenue_minor,verified_only_cogs_minor,'+
      'verified_only_gross_margin_minor,complete_gross_margin_minor\r\n'))
    throw Error('RI06_INVALID_CSV_EXPORT');
  // Server emits only controlled YYYY-MM-DD or YYYY-MM labels and unsigned/
  // signed poisha/UNKNOWN. Reject free-text/formula payloads before sharing.
  const lines=source.trimEnd().split(/\r\n/);
  if(lines.length>182)throw Error('RI06_CSV_TOO_MANY_ROWS');
  for(const row of lines.slice(1)){
    const cells=row.split(',');
    if(cells.length!==9||!/^20\d{2}-\d{2}(?:-\d{2})?$/.test(cells[0])||
      !cells.slice(1,4).every(c=>/^(0|[1-9]\d*)$/.test(c))||
      !['COMPLETE','INCOMPLETE_UNKNOWN'].includes(cells[4])||
      !cells.slice(5,7).every(c=>/^(0|[1-9]\d*)$/.test(c))||
      !/^(0|-[1-9]\d*|[1-9]\d*)$/.test(cells[7])||
      !/^(UNKNOWN|0|-[1-9]\d*|[1-9]\d*)$/.test(cells[8]))
      throw Error('RI06_INVALID_CSV_EXPORT');
    if(BigInt(cells[1])!==BigInt(cells[2])+BigInt(cells[3])||
      BigInt(cells[5])-BigInt(cells[6])!==BigInt(cells[7]))
      throw Error('RI06_CSV_RECONCILIATION_FAILED');
    if((cells[4]==='INCOMPLETE_UNKNOWN')!==(cells[8]==='UNKNOWN')||
      (BigInt(cells[3])>0n)!==(cells[4]==='INCOMPLETE_UNKNOWN')||
      (cells[8]!=='UNKNOWN'&&cells[8]!==cells[7]))
      throw Error('RI06_UNKNOWN_CSV_COVERAGE_MISMATCH');
  }
}
export async function shareVerifiedMarginCsv(
  source:string,kind:MarginExportKind,asOfDhakaDate:string):Promise<void>{
  assertVerifiedMarginCsv(source);
  const filename=verifiedMarginCsvFilename(kind,asOfDhakaDate);
  if(Capacitor.getPlatform()==='android'){
    const possible=await Share.canShare();
    if(!possible.value)throw Error('এই Android ডিভাইসে CSV share সুবিধা নেই');
    const output=await Filesystem.writeFile({
      path:filename,data:source,encoding:Encoding.UTF8,directory:Directory.Cache
    });
    await Share.share({
      title:'Ozzyl Billing Verified Gross Margin',
      url:output.uri,dialogTitle:'CSV সংরক্ষণ বা শেয়ার করুন'
    });
    return;
  }
  const url=URL.createObjectURL(new Blob([source],{type:'text/csv;charset=utf-8'}));
  try{
    const link=document.createElement('a');
    link.href=url;link.download=filename;
    document.body.append(link);link.click();link.remove();
  }finally{
    // Allow the navigation to capture the object URL before revocation.
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}
