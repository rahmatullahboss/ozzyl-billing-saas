import {test,expect} from '@playwright/test';
import pg from 'pg';
import {randomBytes,createHash} from 'node:crypto';

test('A00 real React Billing Counter: Box selection -> locked quote -> immutable PostgreSQL bill',async({page,context})=>{
  test.setTimeout(90000);
  const database=process.env.DATABASE_OWNER_URL??'postgres://ozzyl_owner@127.0.0.1:55499/postgres';
  if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
    throw Error('MUS_A00_UI_QA_DISPOSABLE_ONLY');
  const url=new URL(database);
  const localCiDatabase=process.env.OZZYL_LOCAL_CI==='1'&&process.env.OZZYL_LOCAL_CI_HOST==='pcare'&&
    /^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(url.pathname)&&Boolean(process.env.DATABASE_URL)&&(()=>{
      const appUrl=new URL(process.env.DATABASE_URL);
      return appUrl.hostname===url.hostname&&appUrl.port===url.port&&appUrl.pathname===url.pathname&&appUrl.username==='ozzyl_app';
    })();
  const dedicatedDisposable=url.hostname==='127.0.0.1'&&url.port==='55499'&&url.pathname==='/postgres';
  if(url.hostname!=='127.0.0.1'||url.username!=='ozzyl_owner'||(!dedicatedDisposable&&!localCiDatabase))
    throw Error('MUS_A00_UI_QA_DISPOSABLE_ONLY');
  const pgOwner=new pg.Client({connectionString:database});
  await pgOwner.connect();
  try{
    const serverVersion=Number((await pgOwner.query('SHOW server_version_num')).rows[0].server_version_num);
    if(serverVersion<180000||serverVersion>=190000)throw Error('MUS_A00_UI_QA_REQUIRES_POSTGRESQL_18');
    const tag=randomBytes(7).toString('hex');
    const user=(await pgOwner.query(
      "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,'A00 Browser Owner','!QA_ONLY!',now()) RETURNING id",
      ['mus-ui-'+tag+'@example.invalid'])).rows[0].id;
    const shop=(await pgOwner.query(
      "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,'A00 Browser Shop',$2,now()+interval '30 days',true) RETURNING id",
      ['mus-ui-'+tag,user])).rows[0].id;
    await pgOwner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
    const product=(await pgOwner.query(
      "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'A00 Browser Soap',$2,1500,'PCS',true,60) RETURNING id",
      [shop,'A00BR'+tag])).rows[0].id;
    const token=randomBytes(32).toString('base64url');
    await pgOwner.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '30 minutes')",
      [createHash('sha256').update(token).digest('hex'),user]);
    await context.addCookies([{name:'ozzyl_session',value:token,
      url:'http://127.0.0.1:5178/',sameSite:'Lax',httpOnly:true}]);
    const box=await page.request.post('/api/shops/'+shop+'/retail/products/'+product+'/selling-units',
      {headers:{'x-ozzyl-client':'1'},data:{
        code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'13000',
        wholesalePriceMinor:null,wholesaleMinQuantity:null,parentCode:'PCS',
        barcode:'MUS_BROWSER_BOX_'+tag,active:true}});
    expect(box.status(),await box.text()).toBe(201);
    await page.goto('/app/billing',{waitUntil:'domcontentloaded'});
    await expect(page.locator('.pos-line-name select').first()).toBeVisible();
    const select=page.locator('.pos-line-name select').first();
    await select.selectOption(product);
    const unit=page.getByRole('combobox',{name:'Selling unit'});
    await expect(unit).toBeVisible();
    await unit.selectOption((await box.json()).unit.id);
    await expect(page.getByText('Authoritative unit quote pending')).toBeHidden({timeout:15000});
    const price=page.locator('.pos-line').first().getByLabel('দাম');
    await expect(price).toHaveValue('130.00');
    const notice=page.getByRole('alert');
    expect(await notice.count()).toBe(0);
    await page.locator('.pos-walkin-title-toggle input[type=checkbox]').check({timeout:10000});
    await page.getByRole('button',{name:'বিল কনফার্ম করুন'}).first().click();
    await expect(page.locator('.billing-committed-notice')).toBeVisible({timeout:15000});
    const stock=(await pgOwner.query(
      'SELECT stock_on_hand::int AS physical FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shop,product])).rows[0].physical;
    expect(stock).toBe(48);
    const last=(await pgOwner.query(
      'SELECT l.selling_unit_code,l.base_stock_units::text AS base,l.selling_unit_price_minor::text AS amount FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id WHERE l.shop_id=$1 AND l.product_id=$2 ORDER BY i.created_at DESC LIMIT 1',
      [shop,product])).rows[0];
    expect(last).toEqual({selling_unit_code:'BOX',base:'12',amount:'13000'});
  }finally{await pgOwner.end();}
});
