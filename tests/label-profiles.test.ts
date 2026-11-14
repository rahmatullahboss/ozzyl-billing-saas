import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultLabelOptions} from '../src/labels.js';
import {labelProfileStorageKey,upsertLabelProfile,validatedLabelProfiles,type NamedLabelProfile} from '../web/retail/label-profiles.js';

test('Multiple local printer templates scoped by shop, independently selectable',()=>{
  const a=upsertLabelProfile([],'38 mm Thermal',defaultLabelOptions);
  const b=upsertLabelProfile(a,'50 mm Label',{...defaultLabelOptions,widthMm:50,heightMm:30,dpi:300});
  assert.equal(b.length,2);
  assert.equal(b[0].options.widthMm,38);
  assert.equal(b[1].options.widthMm,50);
  assert.notEqual(labelProfileStorageKey('shop-a'),labelProfileStorageKey('shop-b'));
  assert.deepEqual(validatedLabelProfiles(JSON.parse(JSON.stringify(b))),b);
  assert.equal(upsertLabelProfile(b,'50 mm Label',{...defaultLabelOptions,widthMm:60,heightMm:40}).length,2);
});
test('Rejects invalid or corrupt printer profile inputs',()=>{
  assert.throws(()=>upsertLabelProfile([],'x',defaultLabelOptions),/২–৪০/);
  assert.throws(()=>upsertLabelProfile([],'Bad paper',{...defaultLabelOptions,widthMm:300}),/প্রস্থ/);
  assert.deepEqual(validatedLabelProfiles([{name:'Invalid',options:{widthMm:-5}}]),[]);
  assert.deepEqual(validatedLabelProfiles({bad:true}),[]);
  let values:NamedLabelProfile[]=[];
  for(let i=0;i<10;i++)values=upsertLabelProfile(values,'Printer '+i,defaultLabelOptions);
  assert.throws(()=>upsertLabelProfile(values,'Extra',defaultLabelOptions),/সর্বোচ্চ/);
});
