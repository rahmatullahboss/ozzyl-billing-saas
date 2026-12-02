import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('dark-theme stock label modal and printer preview stay readable on desktop/mobile',async({page})=>{
  test.setTimeout(90000);
  const tag=randomUUID().slice(0,8);
  await page.addInitScript(()=>localStorage.setItem('ozzyl.pos.theme.v1','dark'));
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Modal Dark QA');
  await page.getByLabel('দোকানের নাম').fill('Modal QA '+tag);
  await page.getByLabel('ইমেইল').fill('dark-modal-'+tag+'@example.invalid');
  await page.getByLabel('পাসওয়ার্ড').fill('ModalDark-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink('dark-modal-'+tag+'@example.invalid','verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  await page.goto('/app/catalog');
  await page.getByLabel('পণ্যের নাম').fill('Sample QA Label Item');
  await page.getByLabel('SKU / কোড (ঐচ্ছিক)').fill('MDL-QA-001');
  await page.getByLabel('বিক্রয় মূল্য (৳) / পিস').fill('24.50');
  await page.getByRole('button',{name:'পণ্য সেভ করুন'}).click();
  const item=page.locator('.catalog-item').filter({hasText:'Sample QA Label Item'});
  await expect(item).toBeVisible();
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:width===390?844:840});
    await item.getByRole('button',{name:'বারকোড / লেবেল প্রিন্ট'}).click();
    const dialog=page.getByRole('dialog',{name:'বারকোড / লেবেল প্রিন্ট'});
    await expect(dialog).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-ozzyl-theme','dark');
    const colors=await dialog.evaluate(node=>{
      const modal=node.querySelector('.stock-modal')!;
      const profile=node.querySelector('.stock-label-profile')!;
      return {
        modalBackground:getComputedStyle(modal).backgroundColor,
        modalText:getComputedStyle(modal).color,
        profileBackground:getComputedStyle(profile).backgroundColor,
        overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth
      };
    });
    console.log('MODAL_DARK_VISUAL '+JSON.stringify({width,...colors}));
    expect(colors.modalBackground).toBe('rgb(25, 57, 67)');
    expect(colors.modalText).toBe('rgb(234, 248, 244)');
    expect(colors.profileBackground).toBe('rgb(33, 71, 79)');
    expect(colors.overflow).toBeLessThanOrEqual(1);
    await dialog.getByRole('button',{name:'সেটিংস পরিবর্তন'}).click();
    await expect(dialog.getByLabel('কোডের ধরন')).toBeVisible();
    await expect(dialog.getByLabel('কোডের ধরন')).toHaveCSS('color','rgb(234, 248, 244)');
    await expect(dialog.locator('.stock-true-size')).toHaveCSS('background-color','rgb(255, 255, 255)');
    await page.screenshot({path:'test-results/dark-label-modal-'+width+'.png',animations:'disabled'});
    await dialog.getByRole('button',{name:'বন্ধ',exact:true}).first().click();
    await expect(dialog).not.toBeVisible();
  }
});
