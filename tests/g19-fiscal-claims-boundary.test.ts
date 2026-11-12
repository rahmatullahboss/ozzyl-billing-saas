import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {translate} from '../web/i18n.js';

const source=(path:string)=>readFileSync(join(process.cwd(),path),'utf8');

test('Ordinary POS remains explicitly non-fiscal in both language modes',()=>{
  for(const lang of ['bn','en'] as const){
    const note=translate('tax.disclaimer',lang);
    assert.ok(note.length>25);
    assert.match(note,/NBR\/EFD\/SDC/);
    const landing=translate('landing.footerDesc',lang);
    assert.match(landing,/NBR/);
  }
});
test('Tax Settings cannot expose untrusted backend message or raw bilingual API',()=>{
  const code=source('web/retail/TaxSettings.tsx');
  assert.doesNotMatch(code,/new Error\(data\.message/);
  assert.match(code,/response\.status===401\|\|response\.status===403/);
  assert.match(code,/TAX_ACTIVATION_BLOCKED/);
  for(const key of ['tax.permissionError','tax.requestFailed','tax.activation'] as const){
    assert.ok(translate(key,'bn').trim());
    assert.ok(translate(key,'en').trim());
    assert.doesNotMatch(translate(key,'en'),/[\u0980-\u09ff]/);
  }
});
test('Production tax can never be enabled by an environment toggle alone',()=>{
  const service=source('src/retail/tax-service.ts');
  assert.match(service,/return !config\.production && process\.env\.OZZYL_TAX_QA_ENABLED==='true'/);
  assert.match(service,/if\(input\.enabled&&!taxQaActivationAvailable\(\)\)throw new TaxError/);
  const ui=source('web/retail/TaxSettings.tsx');
  assert.match(ui,/!policy\.activationAvailable/);
});
