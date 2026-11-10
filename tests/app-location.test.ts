import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appPath,appViewFromPath,appViews,canOpenAppView} from '../web/retail/app-location.js';

test('every authenticated view gets a stable same-origin app URL',()=>{
  for(const view of appViews){
    const url=appPath(view);
    assert.equal(url,'/app/'+view);
    assert.equal(appViewFromPath(url),view);
    assert.equal(appViewFromPath(url+'/'),view);
  }
  for(const invalid of ['/login','/signup','/','/app','/app/nonexistent','/app/billing/../../login','//app/billing']){
    assert.equal(appViewFromPath(invalid),null);
  }
});

test('dedicated platform routes preserve the platform view for mixed owner/admin',()=>{
  assert.equal(appViewFromPath('/platform'),'platform');
  assert.equal(appViewFromPath('/platform/dealers'),'platform');
  assert.equal(appViewFromPath('/platform/dealers/'),'platform');
  assert.equal(canOpenAppView(appViewFromPath('/platform')!,'OWNER',true),true);
  assert.equal(canOpenAppView(appViewFromPath('/platform/dealers')!,'OWNER',false),false);
  assert.equal(appViewFromPath('/platform/not-authorized'),null);
});

test('authenticated direct-link authorization respects staff, owner and platform roles',()=>{
  for(const view of ['billing','today','shifts','customers','settings'] as const){
    assert.equal(canOpenAppView(view,'CASHIER',false),true);
    assert.equal(canOpenAppView(view,'OWNER',false),true);
  }
  for(const view of ['dashboard','orders','reports','expenses','purchases','staff','catalog','stock','audit','branding'] as const){
    assert.equal(canOpenAppView(view,'CASHIER',false),false);
    assert.equal(canOpenAppView(view,'OWNER',false),true);
  }
  assert.equal(canOpenAppView('platform',null,true),true);
  assert.equal(canOpenAppView('platform','OWNER',false),false);
  assert.equal(canOpenAppView('billing',null,false),false);
});
