import {test,expect} from '@playwright/test';

test('public language switch updates landing copy and persists across reload and login',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{level:1})).toContainText('বিলিংয়ের ঝামেলা কমান');
  await page.getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('heading',{level:1})).toContainText('Simplify everyday billing.');
  await expect(page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Features',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('heading',{level:1})).toContainText('Simplify everyday billing.');
  await page.goto('/login');
  await expect(page.getByRole('heading',{name:'Sign in'})).toBeVisible();
  await page.getByRole('combobox',{name:'Language'}).selectOption('bn');
  await expect(page.locator('html')).toHaveAttribute('lang','bn-BD');
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
});

test('mobile viewport can change language from public landing',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('combobox',{name:'ভাষা'}).selectOption('en');
  await expect(page.getByRole('heading',{level:1})).toContainText('Simplify everyday billing.');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
});

test('public header stays inside narrow viewport in either language',async({page})=>{
  await page.setViewportSize({width:320,height:700});
  await page.goto('/');
  for(const value of ['bn','en'] as const){
    await page.locator('.lp-header-actions .ozzyl-language-picker select').selectOption(value);
    await expect(page.locator('.lp-header-actions .ozzyl-language-picker select')).toHaveAttribute('aria-label',value==='bn'?'ভাষা':'Language');
    await expect(page.locator('html')).toHaveAttribute('lang',value==='bn'?'bn-BD':'en');
    const width=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth}));
    expect(width.document).toBeLessThanOrEqual(width.viewport+1);
    const picker=await page.locator('.lp-header-actions .ozzyl-language-picker').boundingBox();
    expect(picker).not.toBeNull();
    expect(picker!.x).toBeGreaterThanOrEqual(0);
    expect(picker!.x+picker!.width).toBeLessThanOrEqual(321);
  }
});
