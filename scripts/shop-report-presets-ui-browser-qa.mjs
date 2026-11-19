/** Focused, fully mocked browser smoke for owner report period controls.
 * No API/DB/finance writer is exercised or claimed by this UI contract test.
 */
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';

const bundle=await build({
  stdin:{
    contents:`import React from 'react';
import {createRoot} from 'react-dom/client';
import {RetailInsights} from './web/retail/RetailInsights.tsx';
createRoot(document.getElementById('root')).render(
  React.createElement(RetailInsights,{shopId:'00000000-0000-4000-8000-000000000001'}));`,
    resolveDir:process.cwd(),sourcefile:'report-preset-browser-smoke.ts',loader:'ts'
  },
  bundle:true,write:false,platform:'browser',format:'iife',
  loader:{'.css':'empty'},logLevel:'silent'
});
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
  const context=await browser.newContext({
    timezoneId:'America/Los_Angeles',viewport:{width:390,height:844}
  });
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date('2026-11-18T19:00:00Z'));
  await page.setContent('<!doctype html><html><body><div id="root"></div></body></html>');
  await page.evaluate(()=>{
    window.__reportDateRequests=[];
    window.fetch=async(input)=>{
      const url=new URL(String(input),'https://billing.example.invalid/');
      if(url.pathname.endsWith('/retail/categories'))
        return {ok:true,json:async()=>({categories:[]})};
      const dates={from:url.searchParams.get('from'),to:url.searchParams.get('to')};
      window.__reportDateRequests.push(dates);
      return {ok:true,json:async()=>({
        ...dates,timezone:'Asia/Dhaka',categoryId:null,topProducts:[],dailySales:[],
        valuation:{knownCostValueMinor:'0',unknownCostProducts:0,unknownCostPieces:'0',
          trackedProducts:0,trackedPieces:'0',hasMeasuredStock:false},
        statusContract:'POSTED_ONLY',partialRefundSupport:'FULL_REFUNDS_EXCLUDED'
      })};
    };
  });
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const preset=page.getByRole('group',{name:'বাংলাদেশ সময় অনুযায়ী রিপোর্টের সময়কাল'});
  await expect(preset.getByRole('button',{name:'আজ'})).toBeVisible();
  const dateInputs=page.locator('.retail-insights-filters input[type="date"]');
  for(const [label,from] of [
    ['আজ','2026-11-19'],
    ['এই সপ্তাহ','2026-11-16'],
    ['এই মাস','2026-11-01'],
    ['এই বছর','2026-01-01']
  ]){
    const button=preset.getByRole('button',{name:label,exact:true});
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(dateInputs.nth(0)).toHaveValue(from);
    await expect(dateInputs.nth(1)).toHaveValue('2026-11-19');
    await expect.poll(()=>page.evaluate(()=>window.__reportDateRequests.at(-1)))
      .toEqual({from,to:'2026-11-19'});
  }
  await dateInputs.nth(0).fill('2026-11-05');
  await expect(preset.getByRole('button',{name:'এই বছর'}))
    .toHaveAttribute('aria-pressed','false');
  await expect.poll(()=>page.evaluate(()=>window.__reportDateRequests.at(-1)))
    .toEqual({from:'2026-11-05',to:'2026-11-19'});
  await context.close();
  console.log('PASS: 4 Dhaka preset clicks, URL ranges and manual override; mocked browser');
}finally{
  await browser.close();
}
