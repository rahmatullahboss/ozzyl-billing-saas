import {test,expect} from '@playwright/test';
test('pharmacy readiness and batch custody are read-only, gated and shop-specific',async({page})=>{
 const shop='28888888-8888-4888-8888-888888888881';
 const batchA='28888888-8888-4888-8888-888888888882',batchB='28888888-8888-4888-8888-888888888883';
 const product='28888888-8888-4888-8888-888888888884';
 let pharmacyActive=false,role:'OWNER'|'CASHIER'='OWNER';
 const writes:string[]=[];
 const checks=[
  ['DEPLOYMENT_FLAG','BLOCKED'],['GLOBAL_APPROVAL','BLOCKED'],['APPROVED_HMS_SOURCE','EXTERNAL_REVIEW_REQUIRED'],
  ['REFERENCE_CATALOG','BLOCKED'],['VERIFIED_OTC_PRODUCTS','BLOCKED'],['INDEPENDENT_OPERATOR','BLOCKED'],
  ['G16_AUTHORITY','BLOCKED'],['LOCATION_STOCK','BLOCKED']
 ].map(([id,state])=>({id,state}));
 await page.route('**/api/**',route=>{
  const request=route.request(),path=new URL(request.url()).pathname,method=request.method();
  const send=(json:unknown,status=200)=>route.fulfill({status,json});
  if(path==='/api/me')return send({user:{id:'28888888-8888-4888-8888-888888888885',name:'Pharmacy Owner',email:'pharmacy@example.invalid',hasPassword:true,googleConnected:false},
    shops:[{id:shop,name:'QA Pharmacy',role,activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});
  if(path===`/api/shops/${shop}/onboarding/workspace`)return send({focus:'PHARMACY',version:1,presentationOnly:true});
  if(path===`/api/shops/${shop}/pharmacy/activation-readiness`)
   return send({shopId:shop,mode:'READ_ONLY_ACTIVATION_DIAGNOSTICS',activationAuthorized:false,saleAllowed:false,noWrites:true,
    checks,counts:{referenceRows:0,reviewedOtcProducts:0,independentlyApprovedOperators:0,provenancedSellableLots:0}});
  if(path===`/api/shops/${shop}/pharmacy/batches`){
   if(!pharmacyActive)return send({code:'PHARMACY_NOT_ACTIVATED'},404);
   return send({products:[{id:product,name:'QA medicine',legal_class:'OTC',enabled:false,provenanced_saleable_base:'0',low_stock:false}],
    batches:[
     {id:batchA,product_id:product,batch_number:'EXPIRED01',expires_on:'2026-11-01',saleable_pieces:'0',quarantined_pieces:'3',recalled:false,
      custody_status:'EXPIRED',near_expiry:false,purchase_receipt_line_id:null},
     {id:batchB,product_id:product,batch_number:'SOON02',expires_on:'2027-01-01',saleable_pieces:'20',quarantined_pieces:'0',recalled:false,
      custody_status:'GRN_PROVENANCED',near_expiry:true,purchase_receipt_line_id:batchA}
    ],truncated:false,nearExpiryDays:30,scope:'SHOP_ONLY'});
  }
  if(method!=='GET'){writes.push(path);return send({code:'UNEXPECTED_WRITE'},405)}
  return send({code:'MOCK_UNAVAILABLE'},404);
 });
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/app/catalog');
 await page.getByRole('button',{name:'ওষুধের ডাটাবেজ'}).click();
 await expect(page.getByRole('region',{name:'Pharmacy প্রস্তুতির অবস্থা'})).toContainText('Pharmacy dispensing: বন্ধ / অননুমোদিত');
 await expect(page.getByRole('region',{name:'Pharmacy প্রস্তুতির অবস্থা'})).toContainText('HMS রেফারেন্স: 0');
 await page.goto('/app/stock');
 const custody=page.getByRole('region',{name:'Pharmacy batch and expiry review'});
 await expect(custody).toBeVisible();
 await custody.getByRole('button',{name:'ব্যাচ দেখুন'}).click();
 await expect(custody.getByText(/Production-এ সক্রিয় নয়/)).toBeVisible();
 pharmacyActive=true;
 await custody.getByRole('button',{name:'বন্ধ করুন'}).click();
 await custody.getByRole('button',{name:'ব্যাচ দেখুন'}).click();
 await expect(custody.getByText('EXPIRED01')).toBeVisible();
 await expect(custody.getByText('SOON02')).toHaveCount(0);
 await custody.getByRole('button',{name:'মেয়াদ আসন্ন'}).click();
 await expect(custody.getByText('SOON02')).toBeVisible();
 await expect(custody.getByText('EXPIRED01')).toHaveCount(0);
 await custody.getByRole('button',{name:'সব ব্যাচ'}).click();
 await expect(custody.getByText('EXPIRED01')).toBeVisible();
 await expect(custody.getByText('SOON02')).toBeVisible();
 await expect(custody).toContainText('Original GRN unverified');
 role='CASHIER';await page.goto('/app/stock');
 await expect(page.getByRole('region',{name:'Pharmacy batch and expiry review'})).toHaveCount(0);
 expect(writes).toEqual([]);
});
