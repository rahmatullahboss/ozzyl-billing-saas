import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(path)=>readFileSync(new URL(path,import.meta.url),'utf8');

test('previous bills are bounded and restricted to the authenticated cashier',()=>{
  const api=read('../src/app.ts');
  const start=api.indexOf("app.get('/api/shops/:shopId/my/bills'");
  const end=api.indexOf("app.get('/api/shops/:shopId/reports'",start);
  assert.ok(start>0 && end>start);
  const route=api.slice(start,end);
  assert.match(route,/requireShop\(request,shopId\)/);
  assert.match(route,/dateWindow\(from,to\)/);
  assert.match(route,/cashier_user_id=\$2/);
  assert.match(route,/LIMIT 151/);
  assert.match(route,/rows\.slice\(0,150\)/);
  assert.match(route,/readOnly:true/);
});

test('native Google sign-in uses the existing server nonce and credential verification',()=>{
  const web=read('../web/GoogleIdentityButton.tsx');
  const java=read('../android/app/src/main/java/com/ozzyl/billing/OzzylGoogleAuthPlugin.java');
  const main=read('../android/app/src/main/java/com/ozzyl/billing/MainActivity.java');
  assert.match(web,/fetch\('\/api\/auth\/google\/nonce'/);
  assert.match(web,/nativeGoogle\.signIn\(\{clientId,nonce:value\.nonce\}\)/);
  assert.match(java,/GetSignInWithGoogleOption\.Builder\(clientId\)/);
  assert.match(java,/\.setNonce\(nonce\)/);
  assert.match(main,/registerPlugin\(OzzylGoogleAuthPlugin\.class\)/);
});

test('native cookie transport respects path and never returns Set-Cookie to JS',()=>{
  const transport=read('../android/app/src/main/java/com/ozzyl/billing/OzzylNativeHttpTransport.java');
  assert.match(transport,/allowedCookieHeader\(cookies\.getCookie\(uri\.toString\(\)\)\)/);
  assert.match(transport,/ozzyl_session/);
  assert.match(transport,/ozzyl_google_nonce/);
  assert.match(transport,/ozzyl_google_nonce=/);
  assert.match(transport,/setCookie\(uri\.toString\(\), setCookie\)/);
  assert.match(transport,/return new Result\(status, data, kind/);
});

test('only receipt read opts into own historical bills; refund eligibility retains same-day fence',()=>{
  const api=read('../src/app.ts');
  assert.ok(api.includes('i.cashier_user_id=$3 AND ($4::boolean OR (i.created_at >= $5 AND i.created_at < $6))'));
  assert.ok(api.includes('member.id,historicalReceipt,from,until'));
  assert.ok(api.includes("sameDhakaDay && Boolean(profile?.cashier_refunds_enabled)"));
  const detail=api.slice(api.indexOf("app.get('/api/shops/:shopId/bills/:billId',"),api.indexOf("app.get('/api/shops/:shopId/my/today'"));
  assert.ok(detail.includes('loadBill(actor,p.billId);'));
  assert.ok(detail.includes('loadBill(actor,p.billId,true);'));
  assert.ok(detail.includes("reply.header('cache-control','private, no-store')"));
});
