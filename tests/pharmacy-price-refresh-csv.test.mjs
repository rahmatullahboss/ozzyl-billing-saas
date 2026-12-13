import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMedicinePriceCsv} from '../src/pharmacy/price-refresh-csv.mjs';
import {previewMedicinePriceRefresh} from '../src/pharmacy/price-refresh-preview.mjs';
const header='source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor';
const row='HMS,101,Example,Generic,500 mg,Tablet,"Company, Ltd",10 tablets,1200';
test('Excel BOM, CRLF, comma in quoted manufacturer and canonical price',()=>{
 const [r]=parseMedicinePriceCsv('\uFEFF'+header+'\r\n'+row+'\r\n');
 assert.equal(r.manufacturer,'Company, Ltd');assert.equal(r.mrp_minor,'1200');
 assert.equal(previewMedicinePriceRefresh([{...r,mrp_minor:'1000'}],[r]).publishable,true);
});
test('escaped quotes and nullable pack field',()=>{
 const [r]=parseMedicinePriceCsv(header+'\n'+row.replace('"Company, Ltd"','"Company ""A"""').replace('10 tablets',''));
 assert.equal(r.manufacturer,'Company "A"');assert.equal(r.pack_size,null);
});
test('reject wrong columns, empty input and malformed quotes',()=>{
 for(const value of [header,header+'\nHMS,101',header+'\n'+row+',extra',header+'\n'+row.replace('"Company, Ltd"','"Company'),header+'\n'+row.replace('"Company, Ltd"','"Company, Ltd"x'),header+'\n'+row.replace('"Company, Ltd"','Co"mpany'),header+'\r'+row])
  assert.throws(()=>parseMedicinePriceCsv(value),/PRICE_CSV/);
});
test('reject formula and invalid prices, no execution or conversion',()=>{
 assert.throws(()=>parseMedicinePriceCsv(header+'\n'+row.replace('Example','=HYPERLINK()')),/PRICE_CSV_FORMULA/);
 const bad=parseMedicinePriceCsv(header+'\n'+row.replace('1200','12.00'));
 assert.throws(()=>previewMedicinePriceRefresh([],bad),/INVALID_MRP_MINOR/);
});
test('reject extra patient or clinical data columns',()=>{
 assert.throws(()=>parseMedicinePriceCsv(header+',patient_name\n'+row+',A'),/PRICE_CSV/);
});
