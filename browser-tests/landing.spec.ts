import {test,expect} from '@playwright/test';

test('public landing routes guests to real login and signup',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{level:1})).toContainText('বিলিংয়ের ঝামেলা কমান');
  const landingPalette=await page.evaluate(()=>{
    const root=getComputedStyle(document.documentElement);
    const landing=getComputedStyle(document.querySelector('.lp')!);
    return {teal:root.getPropertyValue('--brand-teal').trim(),landingTeal:landing.getPropertyValue('--lp-teal').trim(),deep:landing.getPropertyValue('--lp-deep').trim()};
  });
  expect(landingPalette).toEqual({teal:'#078875',landingTeal:'#078875',deep:'#123944'});
  await page.screenshot({path:'test-results/landing-desktop.png',fullPage:true});
  await expect(page.getByRole('link',{name:'১৪ দিন ফ্রি শুরু করুন'})).toHaveAttribute('href','/signup#signup');
  await expect(page.getByRole('heading',{name:/প্রতিদিনের যে কাজগুলো দরকার/})).toBeVisible();
  await page.getByRole('link',{name:'১৪ দিন ফ্রি শুরু করুন'}).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'})).toBeVisible();
  await page.getByRole('link',{name:'হোমে ফিরুন'}).click();
  await expect(page.getByRole('heading',{level:1})).toContainText('বিলিংয়ের ঝামেলা কমান');
  await page.getByRole('link',{name:'লগইন',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
});

test('landing page fits a 390px mobile viewport without horizontal overflow',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.getByRole('heading',{level:1})).toBeVisible();
  const sizes=await page.evaluate(()=>({
    viewport:document.documentElement.clientWidth,
    body:document.body.scrollWidth,
    page:document.querySelector('.lp')?.scrollWidth??0
  }));
  expect(sizes.body).toBeLessThanOrEqual(sizes.viewport+1);
  expect(sizes.page).toBeLessThanOrEqual(sizes.viewport+1);
  await page.screenshot({path:'test-results/landing-mobile.png',fullPage:true});
  await page.getByRole('link',{name:'ফ্রি শুরু করুন'}).first().click();
  await expect(page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'})).toBeVisible();
});
