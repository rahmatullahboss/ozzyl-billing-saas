import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {takaToMinor,minorToTaka,pdfTermsDigest} from '../web/platform-dealers/dealer-contract-draft.js';

test('Dealer draft quote uses exact BDT minor units, never floating point',()=>{
  for(const [input,minor] of [
    ['0','0'],['0.01','1'],['0.1','10'],['1','100'],
    ['1.05','105'],['12345.67','1234567'],['10000000000000.00','1000000000000000'],
    ['9999999999999.99','999999999999999']
  ])assert.equal(takaToMinor(input),minor,input);
  for(const input of ['', '  ', '-1','01','1.001','1.234','1e3','1,000','NaN',
    'Infinity','1.','1.00.00','999999999999999','0.001']){
    assert.equal(takaToMinor(input),null,input);
  }
  assert.equal(minorToTaka('105'),'1.05');
  assert.equal(minorToTaka('100'),'1.00');
  assert.equal(minorToTaka('1'),'0.01');
  assert.equal(minorToTaka('0'),'0.00');
  assert.equal(minorToTaka('-100'),'');
  assert.equal(minorToTaka('1e3'),'');
});

test('Local draft PDF SHA-256 hashes exactly the file bytes without network upload',async()=>{
  const data=Buffer.from('%PDF-1.7\n1 0 obj<< /Type /Catalog >>endobj\n%%EOF\n');
  const file=new File([data],'real-terms.pdf',{type:'application/pdf'});
  const expected=createHash('sha256').update(data).digest('hex');
  assert.equal(await pdfTermsDigest(file),expected);
  assert.match(expected,/^[a-f0-9]{64}$/);
});
test('Wrong file format, PDF header, MIME and oversized documents fail closed',async()=>{
  const valid=Buffer.from('%PDF-1.7\nTest bytes');
  const cases=[
    new File([valid],'terms.txt',{type:'text/plain'}),
    new File([valid],'terms.pdf',{type:'text/plain'}),
    new File([Buffer.from('NOT A PDF')],'terms.pdf',{type:'application/pdf'}),
    new File([valid],'terms.pdf',{type:'application/pdf'}).slice(0,1),
    new File([new Uint8Array(5*1024*1024+1)],'terms.pdf',{type:'application/pdf'})
  ];
  for(const file of cases){
    await assert.rejects(pdfTermsDigest(file as File),/PDF|৫ MB/);
  }
});
