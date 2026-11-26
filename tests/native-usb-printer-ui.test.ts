import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {NativeClassicPrinterControls} from '../web/NativeClassicPrinterControls.js';

test('Android printer settings include both existing Bluetooth and new USB Host controls',()=>{
  const html=renderToStaticMarkup(
    React.createElement(NativeClassicPrinterControls,{
      paper:'POS58',language:'en',renderCanvas:async()=>{throw Error('not invoked during SSR');},
      printIdentity:'qa-ticket-001'
    })
  );
  assert.match(html,/Android Bluetooth Classic printer/);
  assert.match(html,/Android USB \/ OTG printer/);
  assert.match(html,/Find USB printers/);
  assert.match(html,/USB Host/);
  assert.match(html,/Not for BLE, USB or proprietary printers/);
  assert.doesNotMatch(html,/Print via USB/,'USB printing requires explicit connected device');
});
