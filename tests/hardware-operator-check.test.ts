import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hardwareOperatorReport,EMPTY_HARDWARE_CHECKS}
  from '../web/retail/hardware-operator-check.js';

test('hardware report is always operator-reported, not device-certified, and never contains scan/device IDs',()=>{
  const checks={...EMPTY_HARDWARE_CHECKS,scanner:true,paper:true,bangla:true};
  const report=hardwareOperatorReport({paper:'POS58',checks,scanCount:5,
    repeatCount:2,usbPrinters:1,when:new Date('2026-12-04T06:00:00Z')});
  assert.match(report,/NOT HARDWARE CERTIFIED/);
  assert.match(report,/2026-12-04T06:00:00\.000Z/);
  assert.match(report,/Configured print paper: POS58/);
  assert.match(report,/5/);
  assert.match(report,/1 FOUND \(NOT PRINT VERIFIED\)/);
  assert.match(report,/scanner: OPERATOR_REPORTED_CHECKED/);
  assert.match(report,/margins: NOT_CHECKED/);
  assert.doesNotMatch(report,/barcode value:|deviceId=|invoiceId=|customerId=|phone=|vendorId=/);
});
test('hardware report starts with no checks and no invented USB discovery',()=>{
  const report=hardwareOperatorReport({paper:'A4',checks:EMPTY_HARDWARE_CHECKS,
    scanCount:0,repeatCount:0,usbPrinters:null,when:new Date('2026-12-04T06:00:00Z')});
  assert.match(report,/NOT_ATTEMPTED/);
  assert.equal((report.match(/NOT_CHECKED/g)||[]).length,7);
  assert.doesNotMatch(report,/OPERATOR_REPORTED_CHECKED/);
});
test('hardware report rejects invalid counts, paper or timestamp',()=>{
  const base={paper:'POS80' as const,checks:EMPTY_HARDWARE_CHECKS,
    scanCount:2,repeatCount:1,usbPrinters:null,when:new Date()};
  for(const updates of [{repeatCount:3},{scanCount:-1},{scanCount:0.5},
    {usbPrinters:-1},{usbPrinters:1.2},{paper:'BILL' as 'POS80'},
    {when:new Date('bad')}]){
    assert.throws(()=>hardwareOperatorReport({...base,...updates}),/INVALID_LOCAL_DEVICE_CHECK/);
  }
});
