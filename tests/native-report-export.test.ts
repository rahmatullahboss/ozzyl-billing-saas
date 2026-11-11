import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeReportExportAvailable,validateReportExportArgs} from '../web/native-report-export.js';

const shop='a5b8ccef-ef13-44d0-ac0e-c59feb1ba319';
test('web stays separate; Android-only report bridge accepts scoped CSV request',()=>{
  assert.equal(nativeReportExportAvailable(),false);
  assert.doesNotThrow(()=>validateReportExportArgs(shop,'export','2026-01-01','2026-11-11'));
  assert.doesNotThrow(()=>validateReportExportArgs(shop,'events','2026-11-11','2026-11-11'));
});
test('rejects traversal, unsupported format, invalid date and reversed ranges',()=>{
  for(const args of [
    ['../../../admin','export','2026-01-01','2026-11-11'],
    [shop,'unknown','2026-01-01','2026-11-11'],
    [shop,'export','2026-02-30','2026-11-11'],
    [shop,'export','2026-11-12','2026-11-11'],
    [shop,'export','2026-01-01\nCookie:x','2026-11-11'],
    [shop,'events','1999-01-01','2026-11-11'],
  ])assert.throws(()=>validateReportExportArgs(
    args[0],args[1] as 'export'|'events',args[2],args[3]));
});
