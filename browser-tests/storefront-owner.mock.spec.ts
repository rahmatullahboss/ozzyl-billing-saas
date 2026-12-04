import {test,expect} from '@playwright/test';
test('explicit page selection publishes eligible products only and reports individual failure',async({page})=>{
  const products=[
    {id:'a',name:'Tea',sku:'A',active:true,unitCode:'PCS',published:false,availablePieces:3},
    {id:'b',name:'Milk',sku:'B',active:true,unitCode:'PCS',published:false,availablePieces:0},
    {id:'c',name:'Rice',sku:'C',active:true,unitCode:'KG',published:false,availablePieces:10},
    {id:'d',name:'Archived',sku:'D',active:false,unitCode:'PCS',published:true,availablePieces:0},
    {id:'e',name:'Private',sku:'E',active:true,unitCode:'PCS',published:false,availablePieces:null}
  ];
  const writes:string[]=[];
  let enabled=false,autoPublish=false;
  let failMilk=true;
  await page.route('**/api/shops/fixture-shop/storefront/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname.split('/storefront/')[1];
    const json=(body:unknown,status=200)=>route.fulfill({status,json:body});
    if(path==='settings'){
      if(request.method()==='PUT'){enabled=request.postDataJSON().enabled;autoPublish=request.postDataJSON().autoPublish;}
      return json({slug:'fixture',enabled,tagline:'',autoPublish});
    }
    if(path==='products')return json({products,hasMore:false,page:1,totalCount:products.length,publishedCount:products.filter(p=>p.published).length});
    if(path==='products/publish-all'){
      const eligible=products.filter(p=>p.active&&p.unitCode==='PCS'&&!p.published);
      eligible.forEach(p=>p.published=true);writes.push('all');
      return json({publishedCount:eligible.length});
    }
    if(path.startsWith('products/')){
      const id=path.split('/')[1],product=products.find(p=>p.id===id)!;
      writes.push(id);
      if(id==='b'&&failMilk)return json({message:'QA failure'},422);
      product.published=request.postDataJSON().published;
      return json({productId:id,published:product.published});
    }
    if(path==='requests')return json({requests:[]});
    if(path==='courier')return json({provider:'STEADFAST',autoBook:false,configured:false});
    if(path==='courier/shipments')return json({shipments:[]});
    if(path==='domain')return json(null);
    return json({},404);
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/__qa__/storefront-owner.html');
  await expect(page.getByText('অনলাইন স্টোর বর্তমানে বন্ধ।',{exact:false})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:'Rice নির্বাচন',exact:true})).toHaveCount(0);
  await expect(page.getByRole('checkbox',{name:'Rice অনলাইন প্রকাশ'})).toBeDisabled();
  await expect(page.getByRole('checkbox',{name:'Archived অনলাইন প্রকাশ'})).toBeEnabled();
  await page.getByRole('checkbox',{name:'Tea নির্বাচন',exact:true}).check();
  await page.getByRole('checkbox',{name:'Milk নির্বাচন',exact:true}).check();
  page.once('dialog',dialog=>dialog.dismiss());
  await page.getByRole('button',{name:'2টি নির্বাচিত পণ্য প্রকাশ'}).click();
  expect(writes).toEqual([]);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'2টি নির্বাচিত পণ্য প্রকাশ'}).click();
  await expect(page.getByText('1টি পণ্য প্রকাশ করা যায়নি।',{exact:false})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:'Tea অনলাইন প্রকাশ'})).toBeChecked();
  await expect(page.getByRole('checkbox',{name:'Milk নির্বাচন',exact:true})).toBeChecked();
  await expect(page.getByRole('checkbox',{name:'Private নির্বাচন',exact:true})).not.toBeChecked();
  expect(writes).toEqual(['a','b']);
  failMilk=false;
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'1টি নির্বাচিত পণ্য প্রকাশ'}).click();
  await expect(page.getByRole('checkbox',{name:'Milk অনলাইন প্রকাশ'})).toBeChecked();
  expect(writes).toEqual(['a','b','b']);
  await page.getByRole('checkbox',{name:'Archived অনলাইন প্রকাশ'}).click();
  await expect(page.getByRole('checkbox',{name:'Archived অনলাইন প্রকাশ'})).not.toBeChecked();
  expect(writes).toEqual(['a','b','b','d']);
  await page.getByRole('button',{name:'স্টোর সেটিংস'}).click();
  await page.locator('.oz-admin-online-switch').filter({hasText:'অনলাইন দোকান'}).locator('input').check();
  await page.locator('.oz-admin-online-switch').filter({hasText:'Auto Publish'}).locator('input').check();
  await page.getByRole('button',{name:'প্রকাশিত পণ্য'}).click();
  await expect(page.getByText('স্টোর চালু/বন্ধের পরিবর্তন এখনো সংরক্ষণ করা হয়নি।')).toBeVisible();
  await page.getByRole('button',{name:'স্টোর সেটিংস'}).click();
  await expect(page.locator('.oz-admin-online-switch input:checked')).toHaveCount(2);
  await page.getByRole('button',{name:'সেটিংস সংরক্ষণ'}).click();
  await page.getByRole('button',{name:'প্রকাশিত পণ্য'}).click();
  await expect(page.getByText('প্রকাশযোগ্য — স্টোর চালু · স্টক শেষ')).toBeVisible();
  expect(autoPublish).toBe(true);
  page.once('dialog',dialog=>dialog.dismiss());
  await page.getByRole('button',{name:'সব যোগ্য পণ্য প্রকাশ করুন'}).click();
  expect(writes).toEqual(['a','b','b','d']);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'সব যোগ্য পণ্য প্রকাশ করুন'}).click();
  await expect(page.getByRole('checkbox',{name:'Private অনলাইন প্রকাশ'})).toBeChecked();
  await expect(page.getByRole('checkbox',{name:'Rice অনলাইন প্রকাশ'})).not.toBeChecked();
  await expect(page.getByRole('checkbox',{name:'Archived অনলাইন প্রকাশ'})).not.toBeChecked();
  expect(writes).toEqual(['a','b','b','d','all']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
});
