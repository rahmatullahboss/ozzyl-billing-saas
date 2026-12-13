import {test} from 'node:test';
import assert from 'node:assert/strict';
import {businessFocuses} from '../shared/business-focus-contract.js';
import {workspaceProfile,orderedWorkspaceViews,isPrimaryWorkspaceView} from '../web/retail/business-workspace.js';
import {canOpenAppView,type AppView} from '../web/retail/app-location.js';

const all:AppView[]=['dashboard','billing','today','catalog','restaurant','stock','purchases','warranty','emi','orders','online-store','customers','settings','reports'];
test('every supported business focus has an actionable, complete presentation profile',()=>{
 for(const focus of businessFocuses){
  const profile=workspaceProfile(focus);
  assert.equal(profile.focus,focus);
  assert.ok(profile.nameBn&&profile.nameEn&&profile.summaryBn&&profile.summaryEn);
  assert.ok(profile.primary.includes('billing'));
  assert.ok(profile.actions.length>=2);
  assert.deepEqual(new Set(profile.primary).size,profile.primary.length);
  const sorted=orderedWorkspaceViews(focus,all);
  assert.equal(sorted.length,all.length);
  assert.deepEqual(new Set(sorted),new Set(all));
  assert.ok(sorted.indexOf('billing')<sorted.indexOf('warranty')||focus==='ELECTRONICS');
  for(const action of profile.actions)assert.ok(all.includes(action.view),action.view);
 }
});
test('pharmacy and restaurant open existing specialized workspaces without new permissions',()=>{
 const pharma=workspaceProfile('PHARMACY'),rest=workspaceProfile('RESTAURANT');
 assert.ok(pharma.actions.some(x=>x.view==='catalog'&&x.tab==='medicines'));
 assert.ok(rest.actions.some(x=>x.view==='restaurant'));
 assert.ok(isPrimaryWorkspaceView('RESTAURANT','restaurant'));
 assert.equal(isPrimaryWorkspaceView('PHARMACY','restaurant'),false);
 assert.equal(canOpenAppView('restaurant','CASHIER',false),true);
 assert.equal(canOpenAppView('restaurant','OWNER',false),true);
});
test('business focus never expands cashier or missing shop authorization',()=>{
 for(const focus of businessFocuses){
  // INSTALLMENTS is build-flag gated; the node runner intentionally has no Vite env.
  const cashierAll=all.filter(x=>x!=='emi'&&canOpenAppView(x,'CASHIER',false));
  const visible=orderedWorkspaceViews(focus,cashierAll);
  assert.ok(!visible.includes('dashboard')&&!visible.includes('reports'));
  assert.equal(visible.includes('restaurant'),true);
  assert.ok(visible.includes('billing')&&visible.includes('settings'));
  assert.equal(canOpenAppView('billing',null,false),false);
 }
});
test('focus prioritization is deterministic and does not duplicate other modules',()=>{
 const first=orderedWorkspaceViews('ONLINE',all);
 assert.deepEqual(first,orderedWorkspaceViews('ONLINE',all));
 assert.equal(first.indexOf('online-store')<first.indexOf('restaurant'),true);
 assert.ok(first.includes('settings'));
});
