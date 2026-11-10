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
