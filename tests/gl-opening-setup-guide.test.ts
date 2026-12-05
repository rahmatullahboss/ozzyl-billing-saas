import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openingSetupGuide,type GuideRow} from '../shared/gl-opening-setup-guide.js';
import type {OpeningAccount} from '../shared/gl-opening-draft.js';

const cashAccount:OpeningAccount={id:'11111111-1111-4111-8111-111111111111',
 code:'CASH-01',name:'Cash',kind:'ASSET',active:true,revision:'3'};
const bankAccount:OpeningAccount={...cashAccount,id:'22222222-2222-4222-8222-222222222222',
 code:'BANK-01',name:'Bank',revision:'1'};
const cash:GuideRow={source:'CASH',key:2,accountId:cashAccount.id,
 accountRevision:'3',evidenceRef:'OWNER-CASH-2020',taka:'123.45',side:'DEBIT'};
const bank:GuideRow={...cash,source:'BANK',key:3,accountId:bankAccount.id,
 accountRevision:'1',evidenceRef:'BANK-2020'};
const fixture:Parameters<typeof openingSetupGuide>[0]={
 loaded:true,hasFiscalPolicy:true,validDate:true,
 accounts:[cashAccount,bankAccount],rows:[cash],canSaveDraft:true,
 matchesSaved:false,savedRevision:null
};
const guide=(overrides:Partial<typeof fixture>={})=>openingSetupGuide({...fixture,...overrides});

test('GL04K guides first use and missing policy/date/chart without making amounts',()=>{
 assert.equal(guide({loaded:false}).step,'LOADING');
 assert.equal(guide({hasFiscalPolicy:false}).step,'FISCAL_REQUIRED');
 assert.equal(guide({validDate:false}).step,'DATE_REQUIRED');
 assert.equal(guide({accounts:[],rows:[]}).step,'CHART_REQUIRED');
 const blank:GuideRow={...cash,accountId:'',accountRevision:'',evidenceRef:'',taka:''};
 const start=guide({rows:[blank]});
 assert.equal(start.step,'START_LINE');
 assert.equal(start.source,'CASH');
 assert.equal(start.field,'account');
 assert.equal(start.rowKey,2);
 assert.equal(start.startedLines,0);
 assert.equal(start.validLines,0);
 assert.equal(start.canPostJournal,false);
 assert.equal(start.canImportOpeningBalances,false);
 assert.equal(start.independentSourceVerified,false);
});
test('GL04K always shows the exact next missing field without inferring zero',()=>{
 const withoutAccount=guide({rows:[{...cash,accountId:'',accountRevision:''}]});
 assert.equal(withoutAccount.step,'CHOOSE_ACCOUNT');
 assert.equal(withoutAccount.field,'account');
 const stale=guide({rows:[{...cash,accountRevision:'2'}]});
 assert.equal(stale.step,'CHOOSE_ACCOUNT');
 assert.equal(guide({rows:[{...cash,taka:''}]}).step,'ENTER_AMOUNT');
 assert.equal(guide({rows:[{...cash,taka:'-123.45'}]}).step,'FIX_AMOUNT');
 assert.equal(guide({rows:[{...cash,taka:'123.456'}]}).step,'FIX_AMOUNT');
 assert.equal(guide({rows:[{...cash,evidenceRef:''}]}).step,'ENTER_REFERENCE');
 const oneValid=guide({rows:[cash,{...bank,taka:''}]});
 assert.equal(oneValid.step,'ENTER_AMOUNT');
 assert.equal(oneValid.source,'BANK');
 assert.equal(oneValid.rowKey,3);
 assert.equal(oneValid.startedLines,2);
 assert.equal(oneValid.validLines,1);
});
test('GL04K saves only through existing validation, warns on revision changes',()=>{
 const ready=guide();
 assert.equal(ready.step,'SAVE_DRAFT');
 assert.equal(ready.editingSavedRevision,false);
 const saved=guide({savedRevision:'6',matchesSaved:true,canSaveDraft:true});
 assert.equal(saved.step,'SAVED_REVIEW');
 assert.equal(saved.editingSavedRevision,false);
 assert.equal(saved.draftRevision,'6');
 const edited=guide({savedRevision:'6',matchesSaved:false});
 assert.equal(edited.step,'SAVE_DRAFT');
 assert.equal(edited.editingSavedRevision,true);
 assert.equal(edited.canPostJournal,false);
 assert.equal(guide({canSaveDraft:false}).step,'FIX_DRAFT');
 const enteredZero=guide({rows:[{...cash,taka:'0'}]});
 assert.equal(enteredZero.step,'SAVE_DRAFT');
 assert.equal(enteredZero.validLines,1);
});
