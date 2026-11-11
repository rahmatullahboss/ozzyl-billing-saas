import {Capacitor,registerPlugin} from '@capacitor/core';

type ExportKind='export'|'events';
const exportPlugin=registerPlugin<{shareCsv:(args:{
  shopId:string;kind:ExportKind;from:string;to:string
})=>Promise<{opened:boolean}>}>('OzzylReportExport');

export const nativeReportExportAvailable=()=>Capacitor.getPlatform()==='android';

export function validateReportExportArgs(shopId:string,kind:ExportKind,from:string,to:string):void{
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(shopId))
    throw Error('দোকানের পরিচয় সঠিক নয়');
  if(kind!=='export'&&kind!=='events')throw Error('CSV রিপোর্টের ধরন সঠিক নয়');
  if(!/^20\d\d-\d\d-\d\d$/.test(from)||!/^20\d\d-\d\d-\d\d$/.test(to)||
    !Number.isFinite(Date.parse(from+'T00:00:00Z'))||
    !Number.isFinite(Date.parse(to+'T00:00:00Z'))||
    new Date(from+'T00:00:00Z').toISOString().slice(0,10)!==from||
    new Date(to+'T00:00:00Z').toISOString().slice(0,10)!==to||from>to)
    throw Error('রিপোর্টের তারিখ সঠিক নয়');
}

export async function shareNativeReportCsv(shopId:string,kind:ExportKind,
  from:string,to:string):Promise<void>{
  if(!nativeReportExportAvailable())throw Error('Android অ্যাপ প্রয়োজন');
  validateReportExportArgs(shopId,kind,from,to);
  const result=await exportPlugin.shareCsv({shopId,kind,from,to});
  if(result.opened!==true)throw Error('CSV শেয়ার পেজ খোলা যায়নি');
}
