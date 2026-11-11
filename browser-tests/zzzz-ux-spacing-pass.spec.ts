import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('page-specific spacing and dark readability from owner screenshots',async({page})=>{
  test.setTimeout(120_000);
  const email='ux-spacing-'+randomUUID().slice(0,8)+'@example.invalid';
  await page.addInitScript(()=>localStorage.setItem('ozzyl.pos.theme.v1','dark'));
  await page.setViewportSize({width:1366,height:840});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Spacing QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Spacing QA');
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Spacing-QA-Test-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();

  for(const width of [1366,390]){
    await page.setViewportSize({width,height:width===390?844:840});
    for(const view of ['customers','purchases','staff','branding','billing']){
      await page.goto('/app/'+view);
      await expect(page.locator('.app')).toBeVisible();
      const area=view==='customers'?'.ci-panel':view==='purchases'?'.purchase-form.panel':view==='staff'?'.retail-staff-tabs button':view==='branding'?'.print-profile-selector':'.pos-hero-title';
      await expect(page.locator(area).first()).toBeVisible();
      const metrics=await page.evaluate(({view,area})=>{
        const el=document.querySelector<HTMLElement>(area)!;
        const s=getComputedStyle(el);
        const overflow=document.documentElement.scrollWidth-document.documentElement.clientWidth;
        const data:any={view,overflow,paddingLeft:s.paddingLeft,paddingTop:s.paddingTop,background:s.backgroundColor};
        if(view==='customers'){
          const heading=el.querySelector('h2')!;
          const rect=el.getBoundingClientRect(),title=heading.getBoundingClientRect();
          data.inset=title.left-rect.left;data.lineHeight=getComputedStyle(heading).lineHeight;
        }
        if(view==='purchases'){
          const heading=el.querySelector('h2')!;
          data.inset=heading.getBoundingClientRect().left-el.getBoundingClientRect().left;
        }
        if(view==='staff'){
          data.height=el.getBoundingClientRect().height;
          const badge=el.querySelector('b');
          data.badgeColor=badge?getComputedStyle(badge).color:'';
        }
        if(view==='branding'){
          data.headInk=getComputedStyle(el.querySelector('h2')!).color;
          data.selectBg=getComputedStyle(el.querySelector('select')!).backgroundColor;
        }
        if(view==='billing'){
          let toggle=document.querySelector<HTMLElement>('.pos-walkin-title-toggle');
          if(!toggle){
            toggle=document.createElement('label');
            toggle.className='pos-walkin-setting pos-walkin-title-toggle';
            toggle.innerHTML='<input type="checkbox">Walk-in Customer';
            el.appendChild(toggle);
            data.toggleSynthetic=true;
          }
          data.toggleColor=getComputedStyle(toggle).color;
          data.toggleBg=getComputedStyle(toggle).backgroundColor;
          data.toggleHeight=toggle.getBoundingClientRect().height;
        }
        return data;
      },{view,area});
      console.log('SPACING_SCREEN '+JSON.stringify({width,...metrics}));
      expect(metrics.overflow,view+' @ '+width+' horizontal scroll').toBeLessThanOrEqual(1);
      if(view==='customers'||view==='purchases'){
        expect(metrics.inset,view+' border spacing').toBeGreaterThanOrEqual(14);
      }
      if(view==='staff')expect(metrics.height).toBeGreaterThanOrEqual(42);
      if(view==='branding'){
        expect(metrics.background).toBe('rgb(33, 71, 79)');
        expect(metrics.headInk).toBe('rgb(234, 248, 244)');
        expect(metrics.selectBg).toBe('rgb(16, 45, 54)');
      }
      if(view==='billing'){
        expect(metrics.toggleColor).toBe('rgb(234, 248, 244)');
        expect(metrics.toggleBg).toBe('rgb(34, 76, 80)');
        expect(metrics.toggleHeight).toBeGreaterThanOrEqual(40);
      }
      await page.screenshot({path:'test-results/spacing-'+view+'-'+width+'.png',animations:'disabled'});
    }
  }
});
