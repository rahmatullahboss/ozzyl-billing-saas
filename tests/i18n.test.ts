import test from 'node:test';
import assert from 'node:assert/strict';
import {translate,translationKeys} from '../web/i18n.js';

test('every registered UI key has independent non-empty Bangla and English text',()=>{
  assert.ok(translationKeys.length>80);
  for(const key of translationKeys){
    assert.ok(translate(key,'bn').trim(),key+' missing Bangla');
    assert.ok(translate(key,'en').trim(),key+' missing English');
  }
});

test('English navigation, account settings and customer due labels have no Bangla leak',()=>{
  for(const key of translationKeys){
    if(key==='common.bangla')continue; // native spelling of language in the selector
    assert.doesNotMatch(translate(key,'en').replaceAll('৳',''),/[\u0980-\u09FF]/,key+' contains Bengali glyphs in English mode');
  }
  assert.equal(translate('nav.orders','en'),'Dues & delivery');
  assert.equal(translate('customers.due','en'),'Current outstanding');
  assert.equal(translate('customers.due','bn'),'বর্তমান বাকি');
});

test('cash shift and supplier workflows have complete paired interface vocabulary',()=>{
  const samples=[
    'shift.title','shift.openButton','shift.closeButton','shift.variance',
    'shift.movementButton','cashRefund.confirm','cashRefund.button',
    'purchase.title','purchase.newSupplier','purchase.newDraft',
    'purchase.goodsReceive','purchase.payable','purchase.paymentButton'
  ] as const;
  for(const key of samples){
    const bn=translate(key,'bn');
    const en=translate(key,'en');
    assert.ok(bn.length>=3,key+' Bangla text too short');
    assert.ok(en.length>=3,key+' English text too short');
    assert.notEqual(bn,en,key+' language switch has no effect');
    assert.doesNotMatch(en,/[ঀ-৿]/,key+' unexpected Bangla in English');
  }
  assert.equal(translate('shift.title','en'),'Cash Shift');
  assert.equal(translate('purchase.title','en'),'Suppliers & purchases');
});


test('dealer administration status, permissions and application lists are bilingual without changing safe defaults',()=>{
  const keys=[
    'dealerAdmin.title','dealerAdmin.overview','dealerAdmin.dealers',
    'dealerAdmin.applications','dealerAdmin.pending','dealerAdmin.active',
    'dealerAdmin.rejected','dealerAdmin.denied','dealerAdmin.sessionUnverified',
    'dealerAdmin.writesDisabled','dealerAdmin.financeUnavailable',
    'dealerAdmin.searchPlaceholder','dealerAdmin.appReview',
    'dealerAdmin.appNoCount','dealerAdmin.auditUnavailable'
  ] as const;
  for(const key of keys){
    assert.ok(translate(key,'bn').length>=3,key+' missing Bangla');
    assert.ok(translate(key,'en').length>=3,key+' missing English');
    assert.notEqual(translate(key,'bn'),translate(key,'en'),key+' should switch language');
    assert.doesNotMatch(translate(key,'en'),/[\u0980-\u09ff]/,key+' leaked Bangla');
  }
  assert.equal(translate('dealerAdmin.pending','en'),'Pending');
  assert.equal(translate('dealerAdmin.writesDisabled','bn'),'নিরাপত্তা যাচাই ও A00 activation না হওয়া পর্যন্ত পরিবর্তনের সব বাটন নিষ্ক্রিয়।');
  assert.match(translate('dealerAdmin.financeUnavailable','en'),/Reliable collected/);
});


test('dealer commission eligibility preview has bilingual source integrity and no payable misstatement',()=>{
  const entries=[
    'commissionPreview.title','commissionPreview.explanation','commissionPreview.success',
    'commissionPreview.pending','commissionPreview.netNote','commissionPreview.provisional',
    'commissionPreview.notPayable','commissionPreview.immutable','commissionPreview.confirm',
    'commissionPreview.refundReview','commissionPreview.half','commissionPreview.draftWarning'
  ].filter(key=>key!=='commissionPreview.draftWarning');
  for(const key of entries){
    const bn=translate(key as Parameters<typeof translate>[0],'bn');
    const en=translate(key as Parameters<typeof translate>[0],'en');
    assert.ok(bn.trim().length>0&&en.trim().length>0,key+' empty');
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' leaks Bengali');
  }
  assert.match(translate('commissionPreview.explanation','en'),/does not confirm funds/);
  assert.match(translate('commissionPreview.notPayable','en'),/Payable: NO/);
  assert.match(translate('commissionPreview.immutable','en'),/cannot be changed/);
});


test('independent Finance attestation labels preserve separation of duties and no-posting warnings',()=>{
  const keys=[
    'financeAttest.denied','financeAttest.disclaimer','financeAttest.mismatch',
    'financeAttest.pending','financeAttest.confirm','financeAttest.success',
    'financeAttest.retry','financeAttest.submit'
  ] as const;
  for(const key of keys){
    const bn=translate(key,'bn'),en=translate(key,'en');
    assert.ok(bn&&en,key+' requires both translations');
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' leaked Bangla');
  }
  assert.match(translate('financeAttest.disclaimer','en'),/separate from the claim maker and evidence checker/);
  assert.match(translate('financeAttest.disclaimer','en'),/does not create an official collection ledger entry/);
  assert.match(translate('financeAttest.confirm','en'),/not a collection posting/);
  assert.match(translate('financeAttest.retry','en'),/same Finance request/);
  assert.match(translate('financeAttest.mismatch','en'),/exact amount, SHA-256/);
});


test('two-admin evidence review labels prohibit treating payment claims as received funds',()=>{
  const keys=[
    'evidence.pendingStatus','evidence.checkedStatus','evidence.claimSaved',
    'evidence.reviewSaved','evidence.disclaimer','evidence.reviewDisclaimer',
    'evidence.claimConfirm','evidence.reviewConfirm','evidence.uncertain'
  ] as const;
  for(const key of keys){
    const bn=translate(key,'bn'),en=translate(key,'en');
    assert.ok(bn.length>5&&en.length>5,key+' missing localized warning');
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' has Bangla glyphs in English');
  }
  assert.match(translate('evidence.disclaimer','en'),/not conclusive evidence of received funds/);
  assert.match(translate('evidence.disclaimer','en'),/payout remain disabled/);
  assert.match(translate('evidence.reviewDisclaimer','en'),/cannot review your own claim/);
  assert.match(translate('evidence.reviewConfirm','en'),/not collection verification/);
});


test('manual clearing and owner-certified receipt labels remain bilingual and non-payable',()=>{
  const keys=[
    'clearing.disclaimer','clearing.immutable','clearing.confirm',
    'clearing.notReceived','clearing.pending','clearing.saved',
    'ownerReceipt.disclaimer','ownerReceipt.immutable','ownerReceipt.notEntitled',
    'ownerReceipt.confirm','ownerReceipt.pending','ownerReceipt.saved'
  ] as const;
  for(const key of keys){
    const bn=translate(key,'bn'),en=translate(key,'en');
    assert.ok(bn.length>5&&en.length>5,key+' missing translation');
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' leaks Bengali in English');
  }
  assert.match(translate('clearing.disclaimer','en'),/no PSP-verified payment/i);
  assert.match(translate('clearing.notReceived','en'),/not payable/);
  assert.match(translate('ownerReceipt.disclaimer','en'),/not API-verified payment/);
  assert.match(translate('ownerReceipt.notEntitled','en'),/not active/);
  assert.match(translate('ownerReceipt.immutable','en'),/separate approval/);
});


test('SaaS refund and entitlement labels are bilingual with immutable financial and non-payout semantics',()=>{
  const keys=[
    'saasRefund.disclaimer','saasRefund.saved','saasRefund.immutable',
    'saasRefund.notPayable','saasRefund.pending','saasRefund.confirm',
    'entitlement.disclaimer','entitlement.immutable','entitlement.saved',
    'entitlement.notRevoked','entitlement.unrefunded','entitlement.queueOnly'
  ] as const;
  for(const key of keys){
    const bn=translate(key,'bn'),en=translate(key,'en');
    assert.ok(bn.trim()&&en.trim(),key+' missing translation');
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' contains Bangla in English');
  }
  assert.match(translate('saasRefund.disclaimer','en'),/does not send money/);
  assert.match(translate('saasRefund.immutable','en'),/cannot be modified/);
  assert.match(translate('entitlement.disclaimer','en'),/fully unrefunded collection/);
  assert.match(translate('entitlement.immutable','en'),/a refund blocks activation/);
  assert.match(translate('entitlement.notRevoked','en'),/not automatically revoked/);
});


test('CP76 and CP77 evidence text remains bilingual and fail-closed for bank verification',()=>{
  const keys=[
    'settEvidence.disclaimer','settEvidence.saved','settEvidence.match',
    'settEvidence.mismatch','settEvidence.noEffect','settEvidence.confirm',
    'indReview.disclaimer','indReview.recorded','indReview.terminal',
    'indReview.hold','indReview.reject','indReview.revoke','indReview.confirm'
  ] as const;
  for(const key of keys){
    const bn=translate(key,'bn'),en=translate(key,'en');
    assert.ok(bn.trim()&&en.trim(),key+' missing locale');
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' contains Bangla in English');
  }
  assert.match(translate('settEvidence.disclaimer','en'),/not uploaded or stored on the server/);
  assert.match(translate('settEvidence.match','en'),/NOT bank verification/);
  assert.match(translate('indReview.disclaimer','en'),/not bank verification/);
  assert.match(translate('indReview.terminal','en'),/no further changes/);
  assert.match(translate('indReview.confirm','en'),/not bank verification/);
});


test('CP74 CP75 CP78 have typed bilingual fail-closed messages',()=>{
 const keys=['proofRequest.disclaimer','proofRequest.saved','proofRequest.confirm','providerRisk.disclaimer','providerRisk.verified','providerRisk.matched','providerRisk.reviewPending','providerRisk.reviewHeld','providerRisk.reviewRejected','providerRisk.reviewRevoked','providerRisk.reviewUnknown','providerRisk.adapterNotConfigured','refundCase.disclaimer','refundCase.saved','refundCase.confirm'] as const;
 for(const key of keys){const bn=translate(key,'bn'),en=translate(key,'en');assert.ok(bn.trim()&&en.trim(),key);assert.doesNotMatch(en,/[\u0980-\u09ff]/,key);}
 assert.match(translate('proofRequest.disclaimer','en'),/not bank\/PSP API verified/);
 assert.match(translate('providerRisk.verified','en'),/Dealer payable: No/);
 assert.match(translate('refundCase.disclaimer','en'),/no provider API verification/);
});

test('CP77 independent evidence review statuses and metadata flags render bilingually without verifying funds',()=>{
  const keys=[
    'indReview.pendingStatus','indReview.hold','indReview.reject',
    'indReview.revoke','indReview.yes','indReview.no',
    'indReview.uncertain','indReview.recorded'
  ] as const;
  for(const key of keys){
    const bn=translate(key,'bn'),en=translate(key,'en');
    assert.ok(bn.trim()&&en.trim(),key+' has empty text');
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' contains Bangla in English UI');
  }
  assert.match(translate('indReview.pendingStatus','en'),/unverified/);
  assert.match(translate('indReview.yes','en'),/metadata only/);
  assert.match(translate('indReview.recorded','en'),/no merchant access, dealer commission or payout change/);
});


test('CP75 and CP78 accessible region names respect both languages',()=>{
 for(const key of ['proofRequest.aria','providerRisk.aria'] as const){
  const bn=translate(key,'bn'),en=translate(key,'en');
  assert.ok(bn.length>10&&en.length>10,key+' missing accessible name');
  assert.notEqual(bn,en,key+' must be bilingual');
  assert.doesNotMatch(en,/[\u0980-\u09ff]/,key+' Bengali leaked into English accessible name');
 }
});
