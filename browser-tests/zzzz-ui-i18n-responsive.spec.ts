import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

/**
 * UI-only bilingual matrix on the merged BN/EN app, never a second i18n engine.
 * Run against an isolated disposable PG database using verify-ui-i18n-qa.ts.
 */
const routes=[
  'dashboard','billing','customers','catalog','stock','expenses',
  'purchases','staff','reports','branding','settings','orders'
] as const;
const ready:Partial<Record<typeof routes[number],string>>={
  dashboard:'.saas-kpi',billing:'.pos-hero-title',customers:'.ci-panel',
  purchases:'.purchase-form.panel',staff:'.retail-staff-tabs button',
  reports:'.insight-shortcuts',branding:'.print-profile-selector',
  settings:'.account-settings-section'
};
const widths=String(process.env.OZZYL_UI_QA_WIDTHS??'1024,320').split(',').map(Number);
if(widths.length!==2||widths.some(x=>![320,390,1024,1366].includes(x)))
  throw new Error('Specify two of 1366,1024,390,320 using OZZYL_UI_QA_WIDTHS');

test('BN/EN dark/light fully loaded owner pages fit without clipping or recoloring print paper',async({page})=>{
  test.setTimeout(240_000);
  const id=randomUUID().slice(0,9);
  const email='ui-bilingual-'+id+'@example.invalid';
  await page.addInitScript(()=>{
    // addInitScript executes on every navigation; never reset deliberate
    // language/theme switches done by the test later in the same session.
    if(!localStorage.getItem('ozzyl.pos.theme.v1'))localStorage.setItem('ozzyl.pos.theme.v1','dark');
    if(!localStorage.getItem('ozzyl.billing.ui.language'))localStorage.setItem('ozzyl.billing.ui.language','bn');
  });
  await page.setViewportSize({width:1024,height:768});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Bilingual UI QA Owner');
  await page.getByLabel('দোকানের নাম').fill('UI Bilingual QA '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Bilingual-UI-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.locator('.app')).toBeVisible();

  const issues:string[]=[];
  let checked=0;
  for(const language of ['bn','en'] as const){
    for(const theme of ['dark','light'] as const){
      await page.evaluate(({language,theme})=>{
        localStorage.setItem('ozzyl.billing.ui.language',language);
        localStorage.setItem('ozzyl.pos.theme.v1',theme);
      },{language,theme});
      for(const width of widths){
        await page.setViewportSize({width,height:width<=390?844:840});
        for(const view of routes){
          await page.goto('/app/'+view);
          await expect(page.locator('.app'),language+'/'+theme+'/'+width+'/'+view).toBeVisible();
          await expect(page.locator('html')).toHaveAttribute('lang',language==='bn'?'bn-BD':'en');
          await expect(page.locator('html')).toHaveAttribute('data-ozzyl-theme',theme);
          // React.lazy fallback can show a successful empty app shell before the route mounts.
          await expect(page.locator('.app .page p[role="status"]').filter({hasText:/লোড হচ্ছে|Loading/i}),
            language+'/'+theme+'/'+width+'/'+view+' still loading').toHaveCount(0,{timeout:20_000});
          if(ready[view])await expect(page.locator(ready[view]!).first(),
            language+'/'+theme+'/'+width+'/'+view+' content missing').toBeVisible({timeout:20_000});
          const metrics=await page.evaluate(()=>{
            const html=document.documentElement;
            const app=document.querySelector<HTMLElement>('.app');
            const headingInsets=['.ci-panel','.supplier-purchases .purchase-form.panel']
              .flatMap(selector=>{
                const panel=app?.querySelector<HTMLElement>(selector);
                const heading=panel?.querySelector<HTMLElement>('h2');
                if(!panel||!heading)return [];
                return [{selector,inset:heading.getBoundingClientRect().left-panel.getBoundingClientRect().left}];
              });
            const paper=[...document.querySelectorAll<HTMLElement>('.receipt-paper,.invoice-paper,.stock-true-size')]
              .filter(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0)
              .map(el=>getComputedStyle(el).backgroundColor);
            const mobileNav=app?.querySelector<HTMLElement>('.mobile-bottom-nav');
            const navVisible=mobileNav?getComputedStyle(mobileNav).display!=='none':false;
            const navBounds=navVisible?mobileNav!.getBoundingClientRect():null;
            const billingTab=mobileNav?.querySelectorAll('button')[1]?.textContent?.trim()??'';
            return {overflow:html.scrollWidth-html.clientWidth,viewport:html.clientWidth,
              headingInsets,paper,navVisible,billingTab,
              navBounds:navBounds?{left:navBounds.left,right:navBounds.right}:null};
          });
          checked++;
          console.log('UI_BILINGUAL '+JSON.stringify({language,theme,width,view,...metrics}));
          const context=language+'/'+theme+'/'+width+'/'+view;
          if(metrics.viewport!==width||metrics.overflow>1)
            issues.push(context+' document overflow='+metrics.overflow+' viewport='+metrics.viewport);
          for(const item of metrics.headingInsets)
            if(item.inset<12)issues.push(context+' '+item.selector+' heading inset='+item.inset);
          if(metrics.paper.some(x=>x!=='rgb(255, 255, 255)'))
            issues.push(context+' printed paper background changed');
          if(width<=390){
            if(!metrics.navVisible)issues.push(context+' mobile navigation missing');
            if(metrics.navBounds&&(metrics.navBounds.left< -1||metrics.navBounds.right>width+1))
              issues.push(context+' mobile bottom navigation off screen');
            if(!metrics.billingTab.includes(language==='bn'?'নতুন বিল':'New bill'))
              issues.push(context+' mobile navigation did not translate: '+metrics.billingTab);
          }
          if(width===320&&['billing','customers','purchases','staff','branding'].includes(view))
            await page.screenshot({path:'test-results/ui-bilingual-'+language+'-'+theme+'-'+view+'-320.png',
              animations:'disabled'});
        }
      }
    }
  }
  console.log('UI_BILINGUAL_TOTAL '+checked+' pages');
  expect(issues,'Loaded BN/EN theme/viewport regressions').toEqual([]);
});
