import {test} from 'node:test';
import assert from 'node:assert/strict';
import {csvCells,exampleCsv,previewCsv} from '../web/retail/catalog-import-csv.js';
import {catalogImportBatchSchema} from '../src/retail/catalog-import-schema.js';

test('CSV template imports exact integer minor-unit money and optional stock',()=>{
  const parsed=previewCsv(exampleCsv());
  assert.equal(parsed.errors.length,0);
  assert.equal(parsed.items.length,3);
  assert.equal(parsed.items[0].unitPriceMinor,2500);
  assert.equal(parsed.items[0].costPriceMinor,1950);
  assert.equal(parsed.items[0].trackStock,true);
  assert.equal(parsed.items[0].initialStockPieces,12);
  assert.equal(parsed.items[1].trackStock,false);
  assert.equal(parsed.items[1].costPriceMinor,null);
  assert.equal(parsed.items[0].unitCode,'PCS');
  assert.equal(parsed.items[2].unitCode,'KG');
  assert.equal(parsed.items[2].initialStockPieces,5500);
  assert.equal(parsed.items[2].unitPriceMinor,80000);
  assert.equal(parsed.items[2].costPriceMinor,52000);
  assert.equal(catalogImportBatchSchema.safeParse({items:parsed.items}).success,true);
});

test('weighted CSV converts decimal source unit to integer base units without JS floating stock',()=>{
  const csv='name,sku,unit_price,track_stock,initial_stock,cost_price,unit_code\n'+
    'খোলা খেজুর,DATE-KG,800.00,true,5.500,510.00,KG\n'+
    'মধু,HONEY-L,650.00,true,2.250,450.00,L\n'+
    'তার,CABLE-M,40.00,true,1.123,20.00,M';
  const parsed=previewCsv(csv);
  assert.deepEqual(parsed.errors,[]);
  assert.deepEqual(parsed.items.map(x=>[x.unitCode,x.initialStockPieces]),[['KG',5500],['L',2250],['M',1123]]);
  assert.equal(catalogImportBatchSchema.safeParse({items:parsed.items}).success,true);
});
test('CSV legacy import remains PCS with unmodified API contract, invalid units fail closed',()=>{
  const old=previewCsv('name,unit_price,track_stock,initial_stock\nখাতা,15.00,true,6');
  assert.deepEqual(old.errors,[]);
  assert.equal(old.items[0].initialStockPieces,6);
  assert.equal('unitCode' in old.items[0],false,'do not mutate legacy idempotency hash');
  assert.equal(catalogImportBatchSchema.safeParse({items:old.items}).success,true);
  assert.match(previewCsv('name,unit_price,unit_code,track_stock,initial_stock\nখাতা,5,PACK,true,5').errors.join(' '),/অবৈধ unit_code/);
  assert.match(previewCsv('name,unit_price,unit_code,track_stock,initial_stock\nচাল,5,KG,true,0.0001').errors.join(' '),/নির্ভুল পরিমাণ/);
  assert.match(previewCsv('name,unit_price,unit_code,track_stock,initial_stock\nচাল,5,G,true,0.5').errors.join(' '),/নির্ভুল পরিমাণ/);
  assert.match(previewCsv('name,unit_price,unit_code,track_stock,initial_stock\nচাল,5,KG,true,1.500000').errors.join(' '),/নির্ভুল পরিমাণ/);
  assert.equal(catalogImportBatchSchema.safeParse({items:[{...old.items[0],unitCode:'CARTON'}]}).success,false);
});

test('quoted commas, escaped quotes and multiline fields are parsed without content evaluation',()=>{
  const values=csvCells('\uFEFFname,sku,unit_price\r\n"চা, বিস্কুট",Q001,12.50\r\n"খাতা ""মাঝারি""",Q002,1.00\r\n');
  assert.equal(values.length,3);
  assert.equal(values[1][0],'চা, বিস্কুট');
  assert.equal(values[2][0],'খাতা "মাঝারি"');
  const parsed=previewCsv('name,unit_price\n"বই\nবাঁধাই",45.01');
  assert.equal(parsed.errors.length,0);
  assert.equal(parsed.items[0].name,'বই\nবাঁধাই');
});

test('rejects duplicate product names and SKU within file',()=>{
  const name=previewCsv('name,unit_price\nখাতা,10.00\nখাতা,25.00');
  assert.match(name.errors.join(' '),/একই পণ্যের নাম/);
  const sku=previewCsv('name,sku,unit_price\nখাতা,NOTE,10.00\nকলম,note,25.00');
  assert.match(sku.errors.join(' '),/একই SKU/);
});

test('rejects invalid money, negative stock and stock without tracking',()=>{
  assert.match(previewCsv('name,unit_price\nখাতা,1.333').errors.join(' '),/দশমিক/);
  assert.match(previewCsv('name,unit_price,track_stock,initial_stock\nখাতা,10,false,2').errors.join(' '),/track_stock=true/);
  assert.match(previewCsv('name,unit_price,track_stock,initial_stock\nখাতা,10,true,-1').errors.join(' '),/পূর্ণসংখ্যা/);
});

test('category name must resolve to a current active shop category',()=>{
  const csv='name,unit_price,category\nখাতা,15.00,স্টেশনারি';
  const parsed=previewCsv(csv,[{id:'00000000-0000-4000-8000-000000000001',name:'স্টেশনারি',archivedAt:null}]);
  assert.equal(parsed.errors.length,0);
  assert.equal(parsed.items[0].categoryId,'00000000-0000-4000-8000-000000000001');
  assert.match(previewCsv(csv).errors.join(' '),/ক্যাটাগরি আগে/);
});

test('rejects CSV formula injection, unknown headers, malformed quotes and >250 items',()=>{
  assert.match(previewCsv('name,unit_price\n=CMD,3.00').errors.join(' '),/spreadsheet formula/);
  assert.match(previewCsv('name,unit_price,barcode\nখাতা,5.00,123').errors.join(' '),/অজানা CSV column/);
  assert.throws(()=>csvCells('name,unit_price\n"খাতা,10.00'),/অসম্পূর্ণ উদ্ধৃতি/);
  assert.throws(()=>previewCsv('name,unit_price\n'+Array.from({length:251},(_,i)=>'পণ্য'+i+',10.00').join('\n')),/সর্বোচ্চ 250টি/);
});

test('database schema enforces independent 250 product cap and invalid stock',()=>{
  const valid={name:'খাতা',sku:'',unitPriceMinor:1000,trackStock:false,initialStockPieces:0,costPriceMinor:null,categoryId:null};
  assert.equal(catalogImportBatchSchema.safeParse({items:[valid]}).success,true);
  assert.equal(catalogImportBatchSchema.safeParse({items:[{...valid,initialStockPieces:5}]}).success,false);
  assert.equal(catalogImportBatchSchema.safeParse({items:Array.from({length:251},()=>valid)}).success,false);
});
