import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BluetoothPrinterControls} from '../BluetoothPrinterControls.js';
import {previewInvoice} from '../InvoiceTemplates.js';
import type {PrinterConnection} from '../bluetooth-printer.js';

/** Test-only Vite harness for synthetic BLE receipt controls, without signup. */
export function mountSyntheticBleReceiptController():void{
  const host=document.createElement('div');
  host.id='issue11-ble-controller-harness';
  document.body.appendChild(host);
  function Harness(){
    const [connection,setConnection]=useState<PrinterConnection|null>(null);
    return <BluetoothPrinterControls
      bill={previewInvoice}
      paper="POS58"
      template="pos58_compact"
      connection={connection}
      onChangeConnection={setConnection}
    />;
  }
  createRoot(host).render(<Harness/>);
}
