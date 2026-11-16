import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  scaleEan13CheckDigit,parseScaleBarcode,
  assertScaleProductBinding,assertEmbeddedPriceMatchesServer
} from '../shared/scale-plu-barcode.js';
const ean=(body:string)=>body+scaleEan13CheckDigit(body);
const weight={
  prefix:'21',pluDigits:5,valueDigits:5,valueKind:'WEIGHT' as const,
  valueDecimals:3,unitCode:'KG' as const
};
const price={
  prefix:'22',pluDigits:5,valueDigits:5,valueKind:'PRICE' as const,
  valueDecimals:2
};
test('EAN13 weight barcode preserves PLU and integer gram quantity',()=>{
  const r=parseScaleBarcode(ean('210012300250'),[weight]);
  assert.equal(r.plu,'00123');
  assert.equal(r.quantity,'0.25');
  assert.equal(r.baseUnits,'250');
  assert.equal(r.embeddedPriceMinor,null);
  assertScaleProductBinding(r,'00123','KG');
});
test('wrong checksum, unknown/duplicate prefix and zero weight fail closed',()=>{
  const valid=ean('210012300250');
  assert.throws(()=>parseScaleBarcode(valid.slice(0,12)+(valid[12]==='0'?'1':'0'),[weight]),/SCALE_CHECKSUM_INVALID/);
  assert.throws(()=>parseScaleBarcode(ean('290012300250'),[weight]),/SCALE_PREFIX_NOT_CONFIGURED/);
  assert.throws(()=>parseScaleBarcode(ean('210012300250'),[weight,weight]),/SCALE_AMBIGUOUS_PREFIX/);
  assert.throws(()=>parseScaleBarcode(ean('210012300000'),[weight]),/SCALE_ZERO_VALUE/);
});
test('price-only code remains advisory and cannot set quantity',()=>{
  const r=parseScaleBarcode(ean('220012301250'),[price]);
  assert.equal(r.plu,'00123');
  assert.equal(r.valueKind,'PRICE');
  assert.equal(r.embeddedPriceMinor,'1250');
  assert.equal(r.baseUnits,null);
  assertEmbeddedPriceMatchesServer(r,'1250');
  assert.throws(()=>assertEmbeddedPriceMatchesServer(r,'1249'),/SCALE_PRICE_MISMATCH/);
  assert.throws(()=>assertEmbeddedPriceMatchesServer(r,'1.25'),/SCALE_AUTHORIZED_PRICE_INVALID/);
});
test('scanned PLU and weight unit cannot impersonate catalog binding',()=>{
  const r=parseScaleBarcode(ean('210012300250'),[weight]);
  assert.throws(()=>assertScaleProductBinding(r,'00124','KG'),/SCALE_PRODUCT_MISMATCH/);
  assert.throws(()=>assertScaleProductBinding(r,'00123','G'),/SCALE_UNIT_MISMATCH/);
});
test('scale parser rejects fractional base, excess quantities and malformed formats',()=>{
  assert.throws(()=>parseScaleBarcode(ean('210012300001'),[{...weight,unitCode:'G'}]),/SCALE_BASE_PRECISION_INVALID/);
  assert.throws(()=>parseScaleBarcode(ean('210012300250'),[{...weight,maxBaseUnits:'249'}]),/SCALE_BASE_OVERFLOW/);
  assert.throws(()=>parseScaleBarcode(ean('210012300250'),[{...weight,pluDigits:6}]),/SCALE_FORMAT_INVALID/);
});
