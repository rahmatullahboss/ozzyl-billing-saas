import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeCsvCell, makeCsv } from '../src/csv.js';

test('CSV uses quoted fields and prevents spreadsheet formula execution', ()=>{
  assert.equal(safeCsvCell('=HYPERLINK("https://evil.test")'), '"\'=HYPERLINK(""https://evil.test"")"');
  assert.equal(safeCsvCell('  +SUM(1,2)'), '"\'  +SUM(1,2)"');
  assert.equal(safeCsvCell('-7'), '"\'-7"');
  assert.equal(safeCsvCell('name, with quote "here"'), '"name, with quote ""here"""');
  assert.equal(safeCsvCell('Safe Name'), '"Safe Name"');
});
test('CSV includes UTF-8 BOM and CRLF for spreadsheet import',()=>{
  const text=makeCsv([['Invoice','Amount'],['INV1','100']]);
  assert.ok(text.startsWith('\uFEFF'));
  assert.ok(text.includes('\r\n'));
  assert.equal(text.split('\r\n').length,3);
});
