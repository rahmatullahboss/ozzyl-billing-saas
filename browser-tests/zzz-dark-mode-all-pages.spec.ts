import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {mailLink} from '../tests/mailpit.js';

const views=['dashboard','billing','today','shifts','customers','orders','reports','expenses','purchases','staff','catalog','stock','audit','branding','settings'] as const;
test('audit dark theme across all owner pages desktop and mobile without posting bills',async({page})=>{
  test.setTimeout(110_000);
  const token=randomUUID().slice(0,8);
  const email='dark-owner-'+token+'@example.invalid';
  await page.addInitScript(()=>window.localStorage.setItem('ozzyl.pos.theme.v1','dark'));
  await page.setViewportSize({width:1366,height:840});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Dark QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Dark UI '+token);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('DarkUi-2026-Test-Only');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await expect(page.locator('html')).toHaveAttribute('data-ozzyl-theme','dark');
  await expect(page.locator('.app')).toBeVisible();

  const audits:unknown[]=[];
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:width===390?844:840});
    for(const view of views){
      await page.goto('/app/'+view);
      await page.locator('.app').waitFor({state:'visible',timeout:7000}).catch(()=>{});
      const appCount=await page.locator('.app').count();
      if(!appCount){
        const issue={view,width,appMissing:true,url:page.url(),body:(await page.locator('body').innerText()).slice(0,200)};
        audits.push(issue);
        writeFileSync('test-results/dark-pages-report.json',JSON.stringify(audits,null,2));
        continue;
      }
      await page.waitForTimeout(300);
      const result=await page.evaluate(()=>{
        const candidate='.app :is(button,label,th,td,small,p,input,select,textarea,h1,h2,h3,strong,summary,.saas-kpi,.stat,.tool-muted,.customer-hint)';
        const rgb=(s:string)=>{
          const m=s.match(/^rgba?\(([^)]+)\)/);
          if(!m)return null;
          const parts=m[1].replaceAll('/',' ').split(/[, ]+/).filter(Boolean).map(Number);
          return parts.length<3?null:parts.slice(0,3);
        };
        const lum=(colors:number[])=>{
          const [r,g,b]=colors.map(v=>{const t=v/255;return t<=.04045?t/12.92:((t+.055)/1.055)**2.4;});
          return .2126*r+.7152*g+.0722*b;
        };
        const issues:{tag:string;text:string;color:string;background:string;contrast:number}[]=[];
        const elements=[...document.querySelectorAll<HTMLElement>(candidate)];
        for(const e of elements){
          const rect=e.getBoundingClientRect();
          if(rect.width<1||rect.height<1)continue;
          const css=getComputedStyle(e);
          if(css.visibility==='hidden'||css.display==='none')continue;
          if(css.opacity==='0')continue;
          if(e.closest('.receipt-paper,.invoice-paper,.print-only,.receipt-preview'))continue;
          if(e.tagName==='BUTTON'&&(e as HTMLButtonElement).disabled)continue;
          let bg: string|null=null;
          for(let p:HTMLElement|null=e;p;p=p.parentElement){
            if(p.classList.contains('app')){bg='rgb(16, 43, 50)';break;}
            const s=getComputedStyle(p);
            const value=s.backgroundColor;
            if(value&&!value.includes('0)')&&!value.includes('0.0)')&&rgb(value)){bg=value;break;}
          }
          if(!bg)bg='rgb(16, 43, 50)'; // App radial gradient sits above light body background.
          const fg=rgb(css.color),bk=rgb(bg);
          if(!fg||!bk)continue;
          const y1=lum(fg),y2=lum(bk),contrast=(Math.max(y1,y2)+.05)/(Math.min(y1,y2)+.05);
          if(contrast>=4.5)continue;
          const text=(e.textContent||'').replace(/\s+/g,' ').trim().slice(0,48);
          if(!text&&!['INPUT','SELECT','TEXTAREA'].includes(e.tagName))continue;
          issues.push({tag:e.tagName.toLowerCase()+(e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\s+/).slice(0,2).join('.'):''),
            text,color:css.color,background:bg,contrast:Number(contrast.toFixed(2))});
        }
        return {issues:issues.slice(0,70),issueCount:issues.length,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
      });
      const finding={view,width,...result};
      audits.push(finding);
      writeFileSync('test-results/dark-pages-report.json',JSON.stringify(audits,null,2));
      console.log('DARK_AUDIT '+JSON.stringify({view,width,issueCount:result.issueCount,overflow:result.overflow}));
      if(width===1366||['dashboard','billing','expenses','catalog','settings'].includes(view)){
        await page.screenshot({path:'test-results/dark-audit-'+view+'-'+width+'.png',fullPage:false,animations:'disabled'});
      }
      // Collect all findings; report the exact failing views after the audit finishes.
    }
  }
  const failures=audits.filter((x:any)=>x.appMissing||x.overflow>1);
  expect(failures,'Dark mode page errors or mobile overflows').toEqual([]);
  // Light mode parity: ensure dark-only overrides do not leak into the original palette.
  await page.evaluate(()=>localStorage.setItem('ozzyl.pos.theme.v1','light'));
  // New tab preserves owner cookies/storage but not this page's dark-only init script.
  const lightPage=await page.context().newPage();
  for(const width of [1366,390]){
    await lightPage.setViewportSize({width,height:width===390?844:840});
    for(const view of ['dashboard','billing','branding','customers','expenses']){
      await lightPage.goto('/app/'+view);
      await expect(lightPage.locator('html')).toHaveAttribute('data-ozzyl-theme','light');
      await expect(lightPage.locator('.app')).toBeVisible();
      const dimensions=await lightPage.evaluate(()=>({
        viewport:document.documentElement.clientWidth,
        scroll:document.documentElement.scrollWidth
      }));
      expect(dimensions.scroll,'Light mode overflow '+view+' @ '+width).toBeLessThanOrEqual(dimensions.viewport+1);
    }
  }
});
