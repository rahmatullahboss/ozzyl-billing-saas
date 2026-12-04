import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('catalog intelligence and cash shift borders have real spacing in dark and light themes',async({page})=>{
  test.setTimeout(120_000);
  const email='ui-catalogcash-'+randomUUID().slice(0,8)+'@example.invalid';
  await page.setViewportSize({width:1366,height:840});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Catalog Cash UI QA');
  await page.getByLabel('দোকানের নাম').fill('CatalogCash QA');
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Catalog-Cash-2026-QA');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  for(const mode of ['dark','light']){
    await page.evaluate(theme=>localStorage.setItem('ozzyl.pos.theme.v1',theme),mode);
    for(const width of [1366,390]){
      await page.setViewportSize({width,height:width===390?844:840});
      for(const view of ['catalog','shifts']){
        await page.goto('/app/'+view);
        await expect(page.locator('html')).toHaveAttribute('data-ozzyl-theme',mode);
        await expect(page.locator('.app')).toBeVisible();
        if(view==='catalog')await page.getByRole('button',{name:'পণ্য ও লাভের বিশ্লেষণ'}).click();
        const container=view==='catalog'?page.locator('.pi-panel'):page.locator('.cash-shifts>.panel.cash-shift-form');
        await expect(container).toBeVisible();
        if(view==='catalog')await expect(page.locator('.cogs-coverage')).toBeVisible();
        await container.scrollIntoViewIfNeeded();
        const metrics=await page.evaluate(view=>{
          const root=document.querySelector<HTMLElement>(view==='catalog'?'.pi-panel':'.cash-shifts>.panel.cash-shift-form')!;
          const title=root.querySelector<HTMLElement>('h2')!;
          const pad=getComputedStyle(root);
          const rect=root.getBoundingClientRect();
          const titleRect=title.getBoundingClientRect();
          const result:any={
            view, inset:titleRect.left-rect.left,
            topInset:titleRect.top-rect.top,
            padding:getComputedStyle(root).padding,
            overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
            heading:getComputedStyle(title).color
          };
          if(view==='catalog'){
            const cogs=document.querySelector<HTMLElement>('.cogs-coverage')!;
            const cogsHeading=cogs.querySelector<HTMLElement>('h2')!;
            result.cogsInset=cogsHeading.getBoundingClientRect().left-cogs.getBoundingClientRect().left;
            result.cogsPadding=getComputedStyle(cogs).paddingLeft;
            const empty=root.querySelector<HTMLElement>('.pi-empty');
            result.emptyPad=empty?getComputedStyle(empty).paddingLeft:null;
            result.disclaimerMargin=root.querySelector<HTMLElement>('.pi-disclaimer')?getComputedStyle(root.querySelector('.pi-disclaimer')!).paddingTop:null;
          }else{
            const history=document.querySelector<HTMLElement>('.cash-shifts>.panel.cash-shift-history')!;
            const h=history.querySelector<HTMLElement>('h2')!;
            result.historyInset=h.getBoundingClientRect().left-history.getBoundingClientRect().left;
            result.inputHeight=root.querySelector('input')!.getBoundingClientRect().height;
          }
          return result;
        },view);
        console.log('CATALOG_CASH_SPACING '+JSON.stringify({mode,width,...metrics}));
        expect(metrics.inset,view+' heading touches border').toBeGreaterThanOrEqual(14);
        expect(metrics.topInset,view+' top border spacing').toBeGreaterThanOrEqual(13);
        expect(metrics.overflow,view+' horizontal overflow').toBeLessThanOrEqual(1);
        if(view==='catalog')expect(metrics.cogsInset).toBeGreaterThanOrEqual(14);
        if(view==='shifts'){
          expect(metrics.historyInset).toBeGreaterThanOrEqual(14);
          expect(metrics.inputHeight).toBeGreaterThanOrEqual(43);
        }
        if(mode==='dark')expect(metrics.heading).toBe('rgb(234, 248, 244)');
        await page.screenshot({path:'test-results/catalogcash-'+view+'-'+mode+'-'+width+'.png',animations:'disabled'});
      }
    }
  }
});
