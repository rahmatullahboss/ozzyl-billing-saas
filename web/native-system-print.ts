import {registerPlugin} from '@capacitor/core';
import {androidSystemPrintAvailable} from './native-system-print-availability.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';
import {saveAndroidTicketPdf} from './native-file-export.js';

type AndroidSystemPrinter={
  printCachedTicket:(request:{fileName:string;paper:PrintPaper})=>Promise<{dialogOpened:boolean}>;
};
const printer=registerPlugin<AndroidSystemPrinter>('OzzylSystemPrint');

/** System chooser only. A resolved promise never means the device printed paper. */
export async function printAndroidTicketPdf(pdf:Uint8Array,paper:PrintPaper):Promise<void>{
  if(!androidSystemPrintAvailable())throw Error('Android app is required');
  const {fileName}=await saveAndroidTicketPdf(pdf);
  const result=await printer.printCachedTicket({fileName,paper});
  if(result.dialogOpened!==true)throw Error('Android print dialog was not opened');
}
