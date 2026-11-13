import {test,expect} from '@playwright/test';
test('public storefront uses shared published catalog and submits one COD request',async({page})=>{
  let requests=0;
  await page.route('**/api/storefront/demo-shop**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith('/orders')){
      requests++;
      const body=JSON.parse(route.request().postData()||'{}');
      expect(body.customer.name).toBe('QA Buyer');
      expect(body.customer.phone).toBe('01712345678');
      expect(body.items).toEqual([{productId:'11111111-1111-4111-8111-111111111111',quantity:2}]);
      expect(route.request().headers()['idempotency-key']).toMatch(/^[a-z0-9-]{16,100}$/i);
      return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({
        reference:'22222222-2222-4222-8222-222222222222',status:'REQUESTED',replayed:false
      })});
    }
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      shop:{id:'33333333-3333-4333-8333-333333333333',slug:'demo-shop',name:'QA Local Store',tagline:'Fresh essentials',phone:'01700000000',logoDataUrl:null},
      page:1,hasMore:false,products:[
        {id:'11111111-1111-4111-8111-111111111111',name:'সুন্দর চা',sku:'TEA-1',unitPriceMinor:4590,categoryName:'Grocery',categoryId:null,availablePieces:9,imageUrl:null},
        {id:'44444444-4444-4444-8444-444444444444',name:'খালি স্টক',sku:'OUT-1',unitPriceMinor:5500,categoryName:'Grocery',categoryId:null,availablePieces:0,imageUrl:null}
      ]
    })});
  });
  await page.goto('/store/demo-shop');
  await expect(page.getByText('QA Local Store').first()).toBeVisible();
  const product=page.locator('.oz-store-product').filter({hasText:'সুন্দর চা'});
  await expect(product).toBeVisible();
  const unavailable=page.locator('.oz-store-product').filter({hasText:'খালি স্টক'});
  await expect(unavailable.getByRole('button',{name:'পাওয়া যাচ্ছে না'})).toBeDisabled();
  await product.getByRole('button',{name:'কার্টে যোগ করুন'}).click();
  await product.getByRole('button',{name:'বাড়াও'}).click();
  await page.locator('.oz-store-cart-launch').click();
  await expect(page.getByRole('dialog',{name:'শপিং কার্ট'})).toContainText('৳৯১.৮০');
  await page.getByRole('button',{name:/অর্ডার অনুরোধ করুন/}).click();
  const checkout=page.getByRole('dialog',{name:'অর্ডার তথ্য'});
  await checkout.getByPlaceholder('সম্পূর্ণ নাম').fill('QA Buyer');
  await checkout.getByPlaceholder('01XXXXXXXXX').fill('01712345678');
  await checkout.getByPlaceholder('বাড়ি, সড়ক, এলাকা, জেলা').fill('Barguna');
  await checkout.getByRole('button',{name:/অর্ডার রিকোয়েস্ট পাঠান/}).click();
  await expect(page.getByText('আপনার অর্ডার অনুরোধ গ্রহণ করা হয়েছে')).toBeVisible();
  expect(requests).toBe(1);
});
test('mobile storefront has horizontally contained responsive product grid',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/storefront/demo-shop**',route=>route.fulfill({status:200,contentType:'application/json',
    body:JSON.stringify({shop:{id:'33333333-3333-4333-8333-333333333333',slug:'demo-shop',name:'Mobile Shop',tagline:'',phone:'',logoDataUrl:null},
      products:[{id:'11111111-1111-4111-8111-111111111111',name:'Milk',sku:'MILK',unitPriceMinor:5000,categoryName:null,categoryId:null,availablePieces:null,imageUrl:null}],
      page:1,hasMore:false})
  }));
  await page.goto('/store/demo-shop');
  await expect(page.locator('.oz-store-product')).toHaveCount(1);
  const bounds=await page.locator('.oz-store-grid').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:window.innerWidth}));
  expect(bounds.left).toBeGreaterThanOrEqual(-1);
  expect(bounds.right).toBeLessThanOrEqual(bounds.width+1);
});
