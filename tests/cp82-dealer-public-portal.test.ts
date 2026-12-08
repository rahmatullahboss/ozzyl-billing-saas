import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dealerRouteKind} from '../web/dealer-route-contract.js';
const source=(name:string)=>readFileSync(new URL('../'+name,import.meta.url),'utf8');

test('CP82 precise Dealer information pages are public without merchant authority',()=>{
  for(const name of ['/dealers','/dealers/apply','/dealers/terms',
    '/about','/security','/contact','/privacy','/terms','/refund-policy']){
    assert.equal(dealerRouteKind(name),'public',name);
    assert.equal(dealerRouteKind(name+'/'),'public',name);
  }
});
test('CP82 /dealer/login does not get swallowed by /dealer private entry',()=>{
  assert.equal(dealerRouteKind('/dealer/login'),'login');
  assert.equal(dealerRouteKind('/dealer/login/'),'login');
  assert.equal(dealerRouteKind('/dealer'),'portal');
  assert.equal(dealerRouteKind('/dealer/'),'portal');
  assert.equal(dealerRouteKind('/dealer/shops'),'portal');
});
test('CP82 POS checkout, barcode routes, admin navigation and identity auth are unchanged',()=>{
  for(const path of ['/','/login','/signup','/app','/app/billing',
    '/app/shifts','/app/customers','/platform','/platform/dealers',
    '/dealers-internal','/dealerish','/abc','/orders/123']){
    assert.equal(dealerRouteKind(path),null,path);
  }
});
test('CP82 encoded path traversal, query, hash and external URLs cannot alias Dealer routes',()=>{
  for(const path of ['/dealer%2flogin','/dealer/%2e%2e',
    '/dealers?enable=true','/dealer#admin',
    '/dealer\\leads','//dealer','https://example.invalid/dealer']){
    assert.equal(dealerRouteKind(path),null,path);
  }
});
test('CP82 public PII, legal and contact flags remain literal OFF in imported source',()=>{
  const sourceText=source('web/DealerPublicRoutes.tsx');
  for(const name of ['DEALER_APPLICATION_ENABLED',
    'DEALER_LEGAL_PUBLISHED','DEALER_CONTACT_VERIFIED']){
    assert.match(sourceText,new RegExp('export const '+name+'=false'));
  }
  const backend=source('src/app.ts');
  assert.match(backend,/registerDealerRoutes\(app,\{adminEnabled:config\.dealerPlatformEnabled/);
  assert.match(backend,/portalEnabled:config\.dealerPlatformEnabled&&!!config\.dealerDatabaseUrl/);
  assert.doesNotMatch(backend,/registerDealerRoutes\(app,\{[^}]*Enabled:true/);
});
test('CP82 private Dealer portal is a session-scoped server-verified boundary',()=>{
  const main=source('web/main.tsx');
  assert.match(main,/if\(dealerRoute==='portal'\)/);
  assert.match(main,/sessionUserId=\{session\?\.user\.id\?\?null\}/);
  assert.match(main,/sessionScope=\{platformScope\}/);
  assert.match(main,/if\(!session&&authHash\)return <SecureAuth/);
  assert.match(main,/normalizeProductBarcode/);
  const entry=source('web/dealer-portal/DealerPortalEntry.tsx');
  assert.match(entry,/loadDealerMembershipChoices\(\)/);
  assert.match(entry,/loadDealerMe\(selected\)/);
  assert.match(entry,/me\.user\.id!==sessionUserId/);
  assert.match(entry,/verified\.scope===sessionScope/);
  assert.doesNotMatch(entry,/localStorage|sessionStorage/);
});
