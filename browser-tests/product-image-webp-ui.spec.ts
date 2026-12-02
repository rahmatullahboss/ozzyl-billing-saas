import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

/** No live product media is touched: synthetic shop, mock media only. */
test('product photo dialog is correctly positioned; all uploaded bytes are browser-compressed WebP',async({page})=>{
  test.setTimeout(35_000);
  console.log('PHOTO_E2E: test-start');
  const id=randomUUID().slice(0,10);
  const email='media-browser-'+id+'@example.invalid';
  await page.setViewportSize({width:1280,height:844});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Media QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Media QA '+id);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill('Media-Photo-QA-2026');
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  console.log('PHOTO_E2E: signup-requested');
  await page.goto(await mailLink(email,'verify'));
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  console.log('PHOTO_E2E: authenticated');
  await page.getByRole('button',{name:'ড্যাশবোর্ডে ফিরুন'}).click();
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await page.getByLabel('পণ্যের নাম').fill('Media QA Product');
  await page.getByLabel('SKU / কোড (ঐচ্ছিক)').fill('MEDIA-QA-'+id);
  await page.getByLabel('বিক্রয় মূল্য (৳) / পিস',{exact:true}).fill('100');
  await page.getByRole('button',{name:'পণ্য সেভ করুন'}).click();
  await expect(page.getByText('পণ্য সেভ হয়েছে; এখন বিলে ব্যবহার করা যাবে।')).toBeVisible();
  console.log('PHOTO_E2E: product-created');
  await page.setViewportSize({width:390,height:844});

  let savedBytes:Buffer|null=null;
  let savedMeta:Record<string,unknown>|null=null;
  let contentType:string|null=null;
  await page.route(/\/api\/shops\/[^/]+\/products\/[^/]+\/image(?:\/meta)?(?:\?.*)?$/,async route=>{
    const request=route.request();
    if(request.url().includes('/meta')){
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({image:savedMeta})});
      return;
    }
    if(request.method()==='PUT'){
      savedBytes=request.postDataBuffer();
      contentType=request.headers()['content-type']??null;
      savedMeta={url:new URL(request.url()).pathname,version:'synthetic-webp',
        width:1024,height:768,byteSize:savedBytes?.length??0,
        mimeType:'image/webp',updatedAt:new Date().toISOString()};
      await route.fulfill({status:201,contentType:'application/json',body:JSON.stringify({image:savedMeta,replayed:false})});
      return;
    }
    if(request.method()==='GET'&&savedBytes){
      await route.fulfill({status:200,contentType:'image/webp',body:savedBytes});
      return;
    }
    await route.fulfill({status:404,contentType:'application/json',body:'{}'});
  });
  console.log('PHOTO_E2E: opening-modal');
  await page.getByRole('button',{name:'Media QA Product পণ্যের ছবি'}).click();
  const dialog=page.getByRole('dialog',{name:'Media QA Product — ছবি'});
  await expect(dialog).toBeVisible();
  console.log('PHOTO_E2E: modal-visible');
  const position=await dialog.evaluate(node=>{
    const popup=node.querySelector('.product-image-modal')!;
    return {backdrop:getComputedStyle(node).position,width:popup.getBoundingClientRect().width,
      viewport:document.documentElement.clientWidth,visible:popup.getBoundingClientRect().left>=0};
  });
  expect(position.backdrop).toBe('fixed');
  expect(position.width).toBeLessThanOrEqual(position.viewport);
  expect(position.visible).toBe(true);

  const base64=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=1500;canvas.height=1050;
    const ctx=canvas.getContext('2d')!;
    const gradient=ctx.createLinearGradient(0,0,1500,1050);
    gradient.addColorStop(0,'#1f9c8b');gradient.addColorStop(1,'#204a80');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,1500,1050);
    ctx.fillStyle='#fff';ctx.font='bold 140px sans-serif';ctx.fillText('PHOTO QA',100,550);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await dialog.getByLabel('পণ্যের ছবি নির্বাচন করুন').setInputFiles({
    name:'original-source.png',mimeType:'image/png',buffer:Buffer.from(base64,'base64')
  });
  await expect(dialog.locator('.retail-image-compression')).toContainText('WebP প্রস্তুত');
  console.log('PHOTO_E2E: compressed');
  await dialog.getByRole('button',{name:'আপলোড করুন'}).click();
  await expect(dialog.getByText('পণ্যের ছবি সংরক্ষণ হয়েছে')).toBeVisible();
  console.log('PHOTO_E2E: upload-mocked');
  expect(contentType).toBe('image/webp');
  expect(savedBytes).not.toBeNull();
  expect(savedBytes!.byteLength).toBeLessThanOrEqual(512*1024);
  expect(savedBytes!.toString('ascii',0,4)).toBe('RIFF');
  expect(savedBytes!.toString('ascii',8,12)).toBe('WEBP');
  await expect(dialog.locator('img[alt="পণ্যের সংরক্ষিত ছবি"]')).toBeVisible();
  await dialog.getByRole('button',{name:'বন্ধ'}).click();
  await expect(dialog).toHaveCount(0);
});
