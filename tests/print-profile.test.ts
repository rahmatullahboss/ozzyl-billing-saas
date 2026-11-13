import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 PRINT_PAPERS,PRINT_TEMPLATES,LEGACY_TEMPLATE_IDS,LEGACY_PAPER_MAP,
 defaultPrinterForPaper,papersForPrinter,templatesForPaper,defaultTemplateForPaper,
 isTemplateId,isLegacyTemplate,requiredTemplateForPaper,resolvedTemplateForPaper,resolvedPreferences
} from '../shared/print-profile-contract.js';

test('size-aware registry has exactly 25 distinct compatible render identities',()=>{
 assert.equal(PRINT_TEMPLATES.length,25);
 assert.equal(new Set(PRINT_TEMPLATES.map(x=>x.id)).size,25);
 assert.equal(new Set(PRINT_TEMPLATES.map(x=>x.previewIdentity)).size,25);
 const counts={POS58:7,POS80:7,A5:3,A4:5,LETTER:3};
 for(const paper of PRINT_PAPERS){
   const options=templatesForPaper(paper);
   assert.equal(options.length,counts[paper],paper);
   assert.equal(options.filter(x=>x.recommended).length,1,paper);
   assert.ok(options.some(x=>x.id===defaultTemplateForPaper(paper)));
   for(const x of options){
     assert.equal(x.paperSize,paper);
     assert.equal(x.printerType,defaultPrinterForPaper(paper));
     assert.equal(requiredTemplateForPaper(paper,x.id),x.id);
     assert.equal(isTemplateId(x.id),true);
     assert.equal(x.inkMode==='MONO'||x.inkMode==='COLOR',true);
   }
 }
 assert.deepEqual(papersForPrinter('THERMAL'),['POS58','POS80']);
 assert.deepEqual(papersForPrinter('PAGE'),['A5','A4','LETTER']);
});
test('historic six IDs deterministically map to each paper without cross-paper leakage',()=>{
 assert.equal(LEGACY_TEMPLATE_IDS.length,6);
 for(const old of LEGACY_TEMPLATE_IDS){
   assert.equal(isLegacyTemplate(old),true);
   for(const paper of PRINT_PAPERS){
     const current=requiredTemplateForPaper(paper,old);
     assert.equal(current,LEGACY_PAPER_MAP[paper][old]);
     assert.equal(templatesForPaper(paper).some(t=>t.id===current),true);
   }
 }
 for(const target of PRINT_PAPERS)for(const source of PRINT_PAPERS){
   if(target===source)continue;
   for(const x of templatesForPaper(source)){
     assert.throws(()=>requiredTemplateForPaper(target,x.id),/কাগজের মাপ/);
     assert.equal(resolvedTemplateForPaper(target,x.id),defaultTemplateForPaper(target));
   }
 }
 assert.throws(()=>requiredTemplateForPaper('A4','<img src=x>'));
});
test('preference hydration never changes saved source and protects defaults per paper',()=>{
 const raw={POS58:'pos58_bold',A4:'a4_emerald'};
 const copy=JSON.stringify(raw);
 const result=resolvedPreferences(raw,'minimal');
 assert.equal(result.POS58,'pos58_bold');
 assert.equal(result.A4,'a4_emerald');
 assert.equal(result.POS80,'pos80_itemized');
 assert.equal(result.A5,'a5_clean');
 assert.equal(result.LETTER,'letter_clean');
 assert.equal(JSON.stringify(raw),copy);
 assert.equal(resolvedPreferences(null,'classic').A4,'a4_corporate');
 assert.equal(resolvedTemplateForPaper('A4',undefined),'a4_corporate');
});
