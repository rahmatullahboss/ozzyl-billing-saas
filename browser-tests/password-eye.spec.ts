import {test,expect} from '@playwright/test';

test('login password eye shows and hides without altering the value or submitting',async({page})=>{
  await page.goto('/login');
  await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
  const field=page.getByRole('textbox',{name:'পাসওয়ার্ড',exact:true}).or(page.locator('#account-password'));
  await field.fill('OnlyTest123!');
  await expect(field).toHaveAttribute('type','password');

  const show=page.getByRole('button',{name:'গোপন লেখা দেখান'});
  await expect(show).toBeVisible();
  await expect(show).toHaveAttribute('type','button');
  await show.click();
  await expect(field).toHaveAttribute('type','text');
  await expect(field).toHaveValue('OnlyTest123!');
  await expect(page.getByRole('button',{name:'গোপন লেখা লুকান'})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'গোপন লেখা লুকান'}).focus();
  await page.keyboard.press('Enter');
  await expect(field).toHaveAttribute('type','password');
  await expect(field).toHaveValue('OnlyTest123!');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({path:'test-results/password-eye-login-desktop.png'});
});

test('mobile login and invitation fields have accessible independent eye toggles',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/login');
  const password=page.locator('#account-password');
  await password.fill('MobileTest123!');
  await page.getByRole('button',{name:'গোপন লেখা দেখান'}).click();
  await expect(password).toHaveAttribute('type','text');
  const measures=await page.evaluate(()=>({
    viewport:document.documentElement.clientWidth,
    fullWidth:document.documentElement.scrollWidth,
    button:Math.round(document.querySelector('.auth-password-eye')!.getBoundingClientRect().width)
  }));
  expect(measures.fullWidth).toBeLessThanOrEqual(measures.viewport+1);
  expect(measures.button).toBeGreaterThanOrEqual(44);
  await page.screenshot({path:'test-results/password-eye-login-mobile.png'});
  await page.getByRole('button',{name:'পাসওয়ার্ড ভুলে গেছেন?'}).click();
  await expect(page.locator('.auth-password-eye')).toHaveCount(0);
  await page.getByRole('button',{name:'লগইন পেজে ফিরুন'}).click();
  await expect(page.locator('#account-password')).toHaveAttribute('type','password');

  // Only display the invite form with a dummy URL token; do not submit any credentials.
  await page.goto('/login#invite='+('A'.repeat(43)));
  await expect(page.getByRole('heading',{name:'কর্মচারীর আমন্ত্রণ'})).toBeVisible();
  const first=page.locator('#account-password');
  const confirm=page.locator('#confirm-password');
  await first.fill('SomeTestPass2026');
  await confirm.fill('SomeTestPass2026');
  await page.getByRole('button',{name:'গোপন লেখা দেখান'}).click();
  await expect(first).toHaveAttribute('type','text');
  await expect(confirm).toHaveAttribute('type','password');
  await page.getByRole('button',{name:'নিশ্চিতকরণ দেখান'}).click();
  await expect(confirm).toHaveAttribute('type','text');
  await expect(confirm).toHaveValue('SomeTestPass2026');
});
