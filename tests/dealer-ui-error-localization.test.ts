import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {translate,type TranslationKey} from '../web/i18n.js';
import {safeDealerDisplayError} from '../web/platform-dealers/dealer-display-error.js';

function label(error:unknown,lang:'bn'|'en',fallback:TranslationKey='allocation.uncertain'){
  return safeDealerDisplayError(error,k=>translate(k,lang),fallback);
}
test('Dealer errors never expose arbitrary internal exception messages',()=>{
  const marker='internal-diagnostic-only-abc';
  const error=new Error('অভ্যন্তরীণ '+marker);
  for(const lang of ['bn','en'] as const){
    const visible=label(error,lang);
    assert.ok(visible.length>12);
    assert.ok(!visible.includes(marker));
    assert.ok(!visible.includes('অভ্যন্তরীণ'));
  }
});
test('Only typed known safe codes affect the bilingual display; unknown fails closed',()=>{
  const known=[
    ['DB_COMMIT_OUTCOME_UNKNOWN','dealerError.unknownCommit'],
    ['REQUEST_OUTCOME_UNKNOWN','dealerError.unknownCommit'],
    ['FORBIDDEN','dealerError.accessDenied'],
    ['UNAUTHENTICATED','dealerError.accessDenied'],
    ['PROVIDER_NOT_CONFIGURED','dealerError.unavailable']
  ] as const;
  for(const [code,key] of known){
    for(const lang of ['bn','en'] as const)
      assert.equal(label({code,message:'internal diagnostic text'},lang),translate(key,lang));
  }
  assert.equal(label({code:'UNKNOWN_CUSTOM_ERROR',message:'internal diagnostic'},'en'),
    translate('allocation.uncertain','en'));
  assert.equal(label(null,'en'),translate('allocation.uncertain','en'));
});
test('Uncertain transactions retain original-key warning and never claim success',()=>{
  const unknown=label({code:'DB_COMMIT_OUTCOME_UNKNOWN'},'en');
  assert.match(unknown,/same request key/);
  assert.match(unknown,/do not create a new request/);
  assert.doesNotMatch(unknown,/success|confirmed paid/i);
  assert.match(translate('allocation.disclaimer','en'),/not a paid receipt/);
  assert.match(translate('allocation.saved','en'),/no paid collection/);
});
test('CP65 allocation and Dealer screen labels are registered in both languages',()=>{
  const keys=[
    'allocation.aria','allocation.title','allocation.disclaimer','allocation.gateOff',
    'allocation.pending','allocation.retry','allocation.history','allocation.noSources',
    'allocation.shop','allocation.choose','allocation.candidates','allocation.notPaid',
    'allocation.empty','allocation.formTitle','allocation.selected','allocation.pick',
    'allocation.reason','allocation.readonly','allocation.confirm','allocation.save',
    'allocation.saved','allocation.authorizationError','allocation.uncertain',
    'allocation.missing','allocation.invalidStatus','dealerError.unknownCommit',
    'dealerError.accessDenied','dealerError.unavailable'
  ] as const;
  for(const key of keys){
    assert.ok(translate(key,'bn').trim(),key);
    const en=translate(key,'en');
    assert.ok(en.trim(),key);
    assert.doesNotMatch(en,/[\u0980-\u09ff]/,key);
  }
});
test('Dealer financial panels do not render raw backend Error.message',()=>{
  const dir=join(process.cwd(),'web/platform-dealers');
  const panels=readdirSync(dir).filter(f=>f.endsWith('Panel.tsx'));
  assert.ok(panels.length>=10);
  for(const file of panels){
    const source=readFileSync(join(dir,file),'utf8');
    assert.doesNotMatch(source,/instanceof Error\s*\?\s*(?:error|e)\.message/,file+' leaks a backend error');
    if(file==='ManualAllocationCandidatePanel.tsx'){
      assert.match(source,/useLanguage\(\)/);
      assert.match(source,/t\('allocation\.disclaimer'\)/);
    }
  }
});
