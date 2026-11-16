import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  createInvoiceShareToken,hashInvoiceShareToken,verifyInvoiceShareToken
} from '../src/customer-invoice-token.js';

test('invoice secret has 256 bits of random material and only hash is stored',()=>{
  const a=createInvoiceShareToken();
  const b=createInvoiceShareToken();
  assert.match(a.token,/^[A-Za-z0-9_-]{43}$/);
  assert.match(a.tokenHashHex,/^[0-9a-f]{64}$/);
  assert.notEqual(a.token,b.token);
  assert.notEqual(a.tokenHashHex,b.tokenHashHex);
  assert.ok(verifyInvoiceShareToken(a.token,a.tokenHashHex));
  assert.equal(hashInvoiceShareToken(a.token),a.tokenHashHex);
});

test('wrong, malformed and noncanonical tokens always fail closed',()=>{
  const a=createInvoiceShareToken();
  const b=createInvoiceShareToken();
  assert.equal(verifyInvoiceShareToken(a.token,b.tokenHashHex),false);
  assert.equal(verifyInvoiceShareToken(a.token,'not-a-hash'),false);
  assert.equal(verifyInvoiceShareToken(a.token+'a',a.tokenHashHex),false);
  assert.equal(verifyInvoiceShareToken('https://example.com',a.tokenHashHex),false);
  assert.equal(hashInvoiceShareToken(''),null);
  assert.equal(hashInvoiceShareToken('a'.repeat(43)),null);
  assert.equal(verifyInvoiceShareToken(a.token,a.tokenHashHex.toUpperCase()),false);
});
