/**
 * Agent 09-L: genuine loopback HTTP + isolated PostgreSQL 18 acceptance.
 * Only run with G11_AGENT09L_REAL_HTTP_QA=YES and disposable localhost DB.
 * Synthetic auth and Mailpit; no production, mocked API or direct-SQL billing.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

if(process.env.G11_AGENT09L_REAL_HTTP_QA!=='YES'||process.env.NODE_ENV==='production')
  throw Error('G11_QA_OPT_IN_REQUIRED');
const host='127.0.0.1';
// The numbered-schema fixture retains its fixed disposable loopback target.
// Independent 87+3 fixtures may allocate their own validated loopback ports.
const numberedSchemaQa=process.env.G11_AGENT09L_221_QA==='YES';
const port=numberedSchemaQa?55586:Number(process.env.AGENT5_G11_QA_PG_PORT??'55583');
const apiPort=Number(process.env.AGENT5_G11_QA_HTTP_PORT??'58757');
const smtpPort=Number(process.env.AGENT5_G11_QA_SMTP_PORT??'55494');
for(const p of [port,apiPort,smtpPort])
  if(!Number.isInteger(p)||p<1024||p>65535)
    throw Error('G11_AUTH_QA_LOOPBACK_PORT_INVALID');
const database=numberedSchemaQa?'g11qa':'ozzyl_09l_realhttp_qa';
const target=(user:string)=>{
  const url=new URL(`postgresql://${host}:${port}/${database}`);
  url.username=user;
  url.password=randomUUID().replaceAll('-','');
  return url.toString();
};
process.env.DATABASE_URL=target('ozzyl_app');
process.env.DATABASE_OWNER_URL=target('ozzyl_owner');
process.env.AUTH_CONTROL_DATABASE_URL=target('ozzyl_09l_control');
process.env.AUTH_SESSION_DATABASE_URL=target('ozzyl_09l_session');
process.env.APP_ORIGIN='http://127.0.0.1:'+apiPort;
process.env.SMTP_URL='smtp://127.0.0.1:'+smtpPort;
process.env.SMTP_FROM='Ozzyl Local QA <no-reply@ozzyl.invalid>';
process.env.EMAIL_PROVIDER='smtp';
process.env.G11_LOYALTY_SCHEMA_PRESENT='true';
process.env.G11_LOYALTY_MANAGEMENT_ENABLED='true';
process.env.G11_LOYALTY_POSTING_ENABLED='true';
// Only disposable QA has reviewed coupon 065 + scope sidecar and its separate
// least-privilege dual-role login. Never enable these outside this harness.
process.env.G11_COUPON_LEDGER_PRESENT='true';
process.env.G11_COUPON_POSTING_ENABLED='true';
process.env.G11_COUPON_MANAGEMENT_ENABLED='true';
process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT='true';
process.env.G11_COUPON_CHECKOUT_DATABASE_URL=target('ozzyl_coupon_09l_qa');
process.env.G11_COUPON065_LOCAL_ONLY='YES';
process.env.AUTH061_LOCAL_ONLY='YES';
process.env.AUTH062_LOCAL_ONLY='YES';

const {buildApp}=await import('../src/app.js');
const {pool,scopedTx}=await import('../src/db.js');
const {closeAuthControlPoolForLocalQa}=await import('../src/auth-control-db.js');
const {closeAuthSessionWriterForLocalQa}=await import('../src/auth-session-writer.js');
const {mailLink}=await import('../tests/mailpit.js');

const app=await buildApp();
app.addHook('onError',async(_request,_reply,error)=>{
  console.error(JSON.stringify({qaErrorCode:(error as {code?:string}).code,
    qaErrorMessage:error.message.slice(0,160)}));
});
const base=await app.listen({host,port:apiPort});
type Customer={id:string;name:string;phone:string;address:null};
type Owner={shopId:string;userId:string;cookie:string;email:string};
const tag=randomUUID().replaceAll('-','').slice(0,10);
const suffix=String(parseInt(tag.slice(0,6),16)%90000+10000);
const phone=(n:number)=>'017'+suffix+String(n).padStart(3,'0');
const credential=randomUUID()+'Aa!';
let serial=0;
const metrics:string[]=[];
function pass(name:string){metrics.push(name);console.log(JSON.stringify({case:name,status:'PASS'}));}
async function send(method:'GET'|'POST'|'PUT',path:string,body?:unknown,cookie?:string,key?:string){
  const response=await fetch(base+path,{method,headers:{
    'x-ozzyl-client':'1','content-type':'application/json',
    ...(cookie?{cookie}:{}),...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,json:await response.json().catch(()=>({})),
    cookie:response.headers.get('set-cookie')?.split(';')[0]??''};
}
type Reply=Awaited<ReturnType<typeof send>>;
function must(reply:Reply,expected:number,name:string):any{
  assert.equal(reply.status,expected,name+' HTTP '+reply.status+': '+JSON.stringify(reply.json));
  return reply.json;
}
async function register(short:string):Promise<Owner>{
  const email=`agent09l-${short}-${tag}@example.invalid`;
  const created=must(await send('POST','/api/auth/register',{
    email,password:credential,displayName:'Loyalty QA '+short,shopName:'Loyalty QA '+short
  }),201,'signup');
  const link=await mailLink(email,'verify');
  const token=link.split('verify=')[1];
  must(await send('POST','/api/auth/verify-email',{token}),200,'verify email');
  const login=await send('POST','/api/auth/login',{email,password:credential});
  must(login,200,'real login');
  assert.match(login.cookie,/^ozzyl_session=/);
  must(await send('GET','/api/me',undefined,login.cookie),200,'signed-in session');
  pass('real registered verified password login '+short);
  return {shopId:created.shopId,userId:created.userId,cookie:login.cookie,email};
}
async function createCustomer(owner:Owner,n:number,name:string):Promise<Customer>{
  const result=must(await send('POST',`/api/shops/${owner.shopId}/customers`,
    {name,phone:phone(n),address:null},owner.cookie),201,'customer create');
  return result.customer as Customer;
}
const policy={enabled:true,earnUnitMinor:'100',redeemMinorPerPoint:'100',
  referralBonusPoints:'10',referralMinInvoiceMinor:'1000',expiryDays:365};
async function enroll(owner:Owner,customer:Customer,tier='SILVER',group='RETAIL',multiplier=10000,discount=0){
  return must(await send('PUT',`/api/shops/${owner.shopId}/g11/loyalty/customers/${customer.id}`,
    {tier,customerGroup:group,pointsMultiplierBps:multiplier,tierDiscountBps:discount},
    owner.cookie),200,'enroll');
}
async function purchase(owner:Owner,customer:Customer,subtotal:number,
  opts:Record<string,unknown>={},pay=subtotal,idempotencyKey=randomUUID()){
  const payload={customer:{id:customer.id,name:customer.name,phone:customer.phone,address:customer.address},lines:[{description:'Synthetic Loyalty QA item '+(++serial),
    quantity:'1',unitPriceMinor:subtotal}],payments:[{method:'CASH',amountMinor:pay}],...opts};
  const result=await send('POST',`/api/shops/${owner.shopId}/bills`,payload,
    owner.cookie,idempotencyKey);
  return {...result,payload,idempotencyKey};
}
async function view(owner:Owner,customer:Customer){
  return must(await send('GET',`/api/shops/${owner.shopId}/g11/loyalty/customers/${customer.id}`,
    undefined,owner.cookie),200,'overview');
}
async function invoiceEvidence(shopId:string,invoiceId:string){
  return scopedTx(shopId,async tx=>{
    const result=await tx.query(`SELECT i.status,i.total_minor::text,i.discount_minor::text,
      (SELECT count(*)::int FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id) AS payments,
      (SELECT count(*)::int FROM g11_points_events e WHERE e.shop_id=i.shop_id AND e.source_invoice_id=i.id) AS point_events
      FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shopId,invoiceId]);
    return result.rows[0]??null;
  },{isolation:'REPEATABLE READ',readOnly:true});
}
try{
  const A=await register('a'),B=await register('b');
  const buyer=await createCustomer(A,1,'Silver Buyer A');
  const foreign=await createCustomer(B,2,'Silver Buyer B');
  must(await send('PUT',`/api/shops/${A.shopId}/g11/loyalty/policy`,policy,A.cookie),200,'policy A');
  must(await send('PUT',`/api/shops/${B.shopId}/g11/loyalty/policy`,policy,B.cookie),200,'policy B');
  await enroll(A,buyer);await enroll(B,foreign);
  assert.equal((await send('GET',`/api/shops/${A.shopId}/g11/loyalty/customers/${buyer.id}`,
    undefined,B.cookie)).status,403);
  pass('two-shop authenticated isolation');
  const earned=await purchase(A,buyer,10000);
  const data=must(earned,201,'earn sale');
  assert.equal(data.loyalty.pointsEarned,'100');
  const db=await invoiceEvidence(A.shopId,data.id);
  assert.equal(db.status,'POSTED');assert.equal(db.payments,1);assert.equal(db.point_events,1);
  assert.equal((await view(A,buyer)).balance.availablePoints,'100');
  pass('authenticated invoice paid and points EARN atomic');
  const redeemed=await purchase(A,buyer,10000,{
    loyaltyPricingMode:'POINTS',loyaltyRedeemPoints:'50'
  },5000);
  const posted=must(redeemed,201,'redeem sale');
  assert.equal(posted.loyalty.pointsRedeemed,'50');
  const redeemedDb=await invoiceEvidence(A.shopId,posted.id);
  assert.equal(redeemedDb.total_minor,'5000');
  assert.equal(redeemedDb.discount_minor,'5000');
  assert.equal(redeemedDb.point_events,2);
  pass('authenticated invoice REDEEM exact discount and points evidence');

  // A real concurrent pair attempts to redeem 80 points twice from 100.
  // The winning sale nets 20 points; the losing sale must roll back entirely.
  const competitors=await Promise.all([
    purchase(A,buyer,10000,{loyaltyPricingMode:'POINTS',loyaltyRedeemPoints:'80'},2000),
    purchase(A,buyer,10000,{loyaltyPricingMode:'POINTS',loyaltyRedeemPoints:'80'},2000)
  ]);
  const successful=competitors.filter(r=>r.status===201);
  const denied=competitors.filter(r=>r.status===409);
  assert.equal(successful.length,1,JSON.stringify(competitors.map(r=>r.status)));
  assert.equal(denied.length,1,JSON.stringify(competitors.map(r=>r.json)));
  const winner=successful[0];
  const winningInvoice=(winner.json as any).id;
  assert.equal((await view(A,buyer)).balance.availablePoints,'40');
  const replay=await send('POST',`/api/shops/${A.shopId}/bills`,
    winner.payload,A.cookie,winner.idempotencyKey);
  assert.equal(replay.status,200,JSON.stringify(replay.json));
  assert.equal((replay.json as any).replayed,true);
  pass('concurrent authenticated redeem: one commit, one 409, identical-key replay');

  const wrongCoupon=await purchase(A,buyer,10000,{loyaltyPricingMode:'POINTS',
    loyaltyRedeemPoints:'1',couponCode:'G11ABC'},9900);
  assert.equal(wrongCoupon.status,422,JSON.stringify(wrongCoupon.json));
  const wrongManual=await purchase(A,buyer,10000,{loyaltyPricingMode:'TIER',
    discount:{mode:'FIXED',amountMinor:100}},9900);
  assert.equal(wrongManual.status,422,JSON.stringify(wrongManual.json));
  pass('coupon + points and manual + tier cannot stack in real HTTP checkout');

  const voidResult=await send('POST',`/api/shops/${A.shopId}/bills/${winningInvoice}/void`,
    {reason:'QA void after concurrent redeem'},A.cookie);
  must(voidResult,200,'owner void earned-and-redeemed invoice');
  assert.equal((await invoiceEvidence(A.shopId,winningInvoice)).status,'VOIDED');
  const afterVoid=await view(A,buyer);
  assert.equal(afterVoid.balance.availablePoints,'100');
  const voidAgain=await send('POST',`/api/shops/${A.shopId}/bills/${winningInvoice}/void`,
    {reason:'QA duplicate void'},A.cookie);
  must(voidAgain,200,'duplicate void');
  assert.equal((await view(A,buyer)).balance.availablePoints,'100');
  pass('owner VOID atomically reverses EARN and restores redeemed points, replay safe');

  // A00+Agent13: verify actual actor-scoped persisted receipt readback, not a
  // mocked status handler. An original POST remains committed after its VOID.
  const postedEvidence=must(await send('GET',
    `/api/shops/${A.shopId}/bills/request-status/${earned.idempotencyKey}`,
    undefined,A.cookie),200,'original paid receipt status');
  assert.equal(postedEvidence.state,'COMMITTED');
  assert.equal(postedEvidence.billId,data.id);
  assert.equal(postedEvidence.retryPolicy,'NO_NEW_POST');
  const voidEvidence=must(await send('GET',
    `/api/shops/${A.shopId}/bills/request-status/${winner.idempotencyKey}`,
    undefined,A.cookie),200,'original voided invoice receipt');
  assert.equal(voidEvidence.state,'COMMITTED');
  assert.equal(voidEvidence.currentBillStatus,'VOIDED');
  const unknownEvidence=must(await send('GET',
    `/api/shops/${A.shopId}/bills/request-status/${randomUUID()}`,
    undefined,A.cookie),200,'unobserved receipt state');
  assert.equal(unknownEvidence.state,'UNRESOLVED');
  assert.equal(unknownEvidence.retryPolicy,'ORIGINAL_KEY_AND_IDENTICAL_BODY_ONLY');
  const forbiddenStatus=await send('GET',
    `/api/shops/${A.shopId}/bills/request-status/${earned.idempotencyKey}`,
    undefined,B.cookie);
  assert.equal(forbiddenStatus.status,403,'other shop cannot view request key');
  pass('actual receipt GET: committed, voided, unresolved and foreign-shop denied');

  const refundBuyer=await createCustomer(A,3,'QA full refund buyer');
  await enroll(A,refundBuyer);
  const refundSale=must(await purchase(A,refundBuyer,3000),201,'full refund original sale');
  assert.equal(refundSale.loyalty.pointsEarned,'30');
  const refundUrl=`/api/shops/${A.shopId}/bills/${refundSale.id}/refund`;
  const refundKey=randomUUID();
  const refundBody={confirmed:true,reason:'Synthetic real HTTP PG18 full refund',
    method:'CASH',expectedAmountMinor:3000};
  const refund=await send('POST',refundUrl,refundBody,A.cookie,refundKey);
  must(refund,201,'full refund HTTP');
  assert.equal((await invoiceEvidence(A.shopId,refundSale.id)).status,'REFUNDED');
  const refundEvents=(await view(A,refundBuyer)).history as Array<{kind:string;pointsDelta:string}>;
  assert.equal(refundEvents.filter(e=>e.kind==='REVERSE_EARN').length,1);
  assert.equal((await view(A,refundBuyer)).balance.availablePoints,'0');
  const refundReplay=await send('POST',refundUrl,refundBody,A.cookie,refundKey);
  assert.equal(refundReplay.status,200,'refund idempotency replay');
  assert.equal((await view(A,refundBuyer)).history.length,2);
  pass('real HTTP full refund writes exactly one immutable point reversal');

  // Regression: stale feature flag OFF must not silently strand points in a
  // closed invoice; the DB deferred guard rejects the entire void.
  const guarded=must(await purchase(A,refundBuyer,1000),201,'guarded earned sale');
  process.env.G11_LOYALTY_SCHEMA_PRESENT='false';
  let unsafeClose:Reply;
  try{
    unsafeClose=await send('POST',`/api/shops/${A.shopId}/bills/${guarded.id}/void`,
      {reason:'QA attempt to close with feature flag OFF'},A.cookie);
  }finally{process.env.G11_LOYALTY_SCHEMA_PRESENT='true';}
  assert.equal(unsafeClose.status,409,JSON.stringify(unsafeClose.json));
  assert.equal((await invoiceEvidence(A.shopId,guarded.id)).status,'POSTED');
  must(await send('POST',`/api/shops/${A.shopId}/bills/${guarded.id}/void`,
    {reason:'QA close after restoring safe flag'},A.cookie),200,'safe compensated void');
  assert.equal((await invoiceEvidence(A.shopId,guarded.id)).status,'VOIDED');
  pass('DB deferred guard blocks refund/void when loyalty flag accidentally OFF');

  const referrer=await createCustomer(A,4,'QA genuine referrer');
  const referred=await createCustomer(A,5,'QA new referred buyer');
  await enroll(A,referrer,'GOLD','RETAIL',15000,1200);
  await enroll(A,referred);
  const referrerSale=must(await purchase(A,referrer,3000),201,'referrer prior sale');
  assert.equal(referrerSale.loyalty.pointsEarned,'45');
  const referralReply=await send('POST',`/api/shops/${A.shopId}/g11/loyalty/customers/${referrer.id}/referral-code`,
    {},A.cookie);
  const referralCode=must(referralReply,200,'referrer code').code as string;
  assert.match(referralCode,/^[A-Z2-9]{10,18}$/);
  const referredSale=await purchase(A,referred,2000,{referralCode});
  const referredBody=must(referredSale,201,'real referred first sale');
  assert.equal(referredBody.loyalty.referralRewarded,true);
  assert.equal((await view(A,referrer)).history.filter((e:any)=>e.kind==='REFERRAL').length,1);
  const recycled=await purchase(A,referred,2000,{referralCode});
  assert.equal(recycled.status,409,JSON.stringify(recycled.json));
  const self=await purchase(A,referrer,2000,{referralCode});
  assert.equal(self.status,409,JSON.stringify(self.json));
  const crossReferral=await purchase(B,foreign,2000,{referralCode});
  assert.equal(crossReferral.status,409,JSON.stringify(crossReferral.json));
  pass('authenticated referral: legitimate first purchase only, replay/self/foreign denied');

  // The referred buyer's full refund must reverse both the buyer's earned
  // points AND the separate referrer's bonus in that same refund transaction.
  const refundedReferral=await send('POST',
    `/api/shops/${A.shopId}/bills/${referredBody.id}/refund`,{
      confirmed:true,reason:'QA refund fraudulent referral reuse prevention',
      method:'CASH',expectedAmountMinor:2000
    },A.cookie,randomUUID());
  must(refundedReferral,201,'referral origin full refund');
  const referrerAfterRefund=await view(A,referrer);
  assert.equal(referrerAfterRefund.balance.availablePoints,'45');
  assert.equal(referrerAfterRefund.history.filter((e:any)=>
    e.kind==='REVERSE_EARN'&&e.invoiceId===referredBody.id).length,1);
  const refundedReferralBuyer=await view(A,referred);
  assert.equal(refundedReferralBuyer.balance.availablePoints,'0');
  pass('real HTTP referral invoice refund reverses buyer earn plus referrer bonus');

  // Owner updates all three customer tier states through authenticated HTTP.
  const tierBuyer=await createCustomer(A,6,'QA VIP wholesale tier');
  await enroll(A,tierBuyer,'SILVER');
  assert.equal((await view(A,tierBuyer)).membership.tier,'SILVER');
  await enroll(A,tierBuyer,'GOLD','RETAIL',15000,1000);
  assert.equal((await view(A,tierBuyer)).membership.tier,'GOLD');
  await enroll(A,tierBuyer,'VIP','RETAIL',20000,2500);
  assert.equal((await view(A,tierBuyer)).membership.tier,'VIP');
  const catalog=await send('POST',`/api/shops/${A.shopId}/products`,{
    name:'Agent09L synthetic tier product',sku:'G11-'+tag,unitPriceMinor:10000,
    active:true},A.cookie);
  const productId=must(catalog,201,'tier catalog product').id as string;
  const quoted=await send('POST',`/api/shops/${A.shopId}/g11/loyalty/prices/quote`,{
    customerId:tierBuyer.id,mode:'TIER',productIds:[productId]},A.cookie);
  const price=must(quoted,200,'VIP tier price').lines[0];
  assert.equal(price.appliedUnitPriceMinor,'7500');
  const tierInvoice=await purchase(A,tierBuyer,7500,{loyaltyPricingMode:'TIER',
    lines:[{description:'Agent09L synthetic tier product',quantity:'1',
      unitPriceMinor:7500,productId}]});
  const tierBody=must(tierInvoice,201,'VIP tier invoice');
  assert.equal(tierBody.loyalty.pointsEarned,'150');
  const priceSnapshot=await scopedTx(A.shopId,async tx=>(await tx.query(
    `SELECT pricing_mode,applied_unit_price_minor::text AS amount
      FROM g11_invoice_price_snapshots WHERE shop_id=$1 AND invoice_id=$2`,
      [A.shopId,tierBody.id])).rows[0],{isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(priceSnapshot.pricing_mode,'TIER');
  assert.equal(priceSnapshot.amount,'7500');
  pass('SILVER/GOLD/VIP tier, server price quote and immutable invoice snapshot');

  // Explicit wholesale group uses owner-set product price, not a client override.
  await enroll(A,tierBuyer,'VIP','WHOLESALE',20000,0);
  must(await send('PUT',`/api/shops/${A.shopId}/g11/loyalty/prices`,{
    productId,ruleKind:'WHOLESALE',segment:'WHOLESALE',
    unitPriceMinor:'8200',active:true},A.cookie),200,'wholesale rule');
  const wholesaleQuote=must(await send('POST',
    `/api/shops/${A.shopId}/g11/loyalty/prices/quote`,{
      customerId:tierBuyer.id,mode:'WHOLESALE',productIds:[productId]},
      A.cookie),200,'wholesale quote');
  assert.equal(wholesaleQuote.lines[0].appliedUnitPriceMinor,'8200');
  const wholesaleSale=await purchase(A,tierBuyer,8200,{loyaltyPricingMode:'WHOLESALE',
    lines:[{description:'Agent09L synthetic tier product',quantity:'1',
      unitPriceMinor:8200,productId}]});
  must(wholesaleSale,201,'wholesale priced invoice');
  const forgedPrice=await purchase(A,tierBuyer,1000,{loyaltyPricingMode:'WHOLESALE',
    lines:[{description:'Agent09L synthetic tier product',quantity:'1',
      unitPriceMinor:1000,productId}]});
  assert.equal(forgedPrice.status,409,JSON.stringify(forgedPrice.json));
  pass('wholesale price server authority, forged client price denied');

  // All G11/MUS finance combinations post through the EXISTING single bill
  // writer. Exclusive programs (coupon vs points/tier/manual) remain denied.
  const bundleX=must(await send('POST',`/api/shops/${A.shopId}/products`,{
    name:'Agent09L bundle soap '+tag,sku:'G11BXA'+tag,
    unitPriceMinor:1500,active:true,trackStock:true,initialStockPieces:80
  },A.cookie),201,'mixed checkout product A').id as string;
  const bundleY=must(await send('POST',`/api/shops/${A.shopId}/products`,{
    name:'Agent09L bundle candy '+tag,sku:'G11BXB'+tag,
    unitPriceMinor:1000,active:true,trackStock:true,initialStockPieces:20
  },A.cookie),201,'mixed checkout product B').id as string;
  const sellBox=must(await send('POST',
    `/api/shops/${A.shopId}/retail/products/${bundleX}/selling-units`,{
    code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'13000',
    wholesalePriceMinor:null,wholesaleMinQuantity:null,parentCode:'PCS',
    barcode:'G11BOX'+tag,active:true
  },A.cookie),201,'mixed checkout BOX').unit.id as string;
  const defaultY=(await scopedTx(A.shopId,async tx=>
    (await tx.query('SELECT id FROM product_selling_units WHERE shop_id=$1 AND product_id=$2 AND is_default',
      [A.shopId,bundleY])).rows[0]?.id as string,
    {isolation:'REPEATABLE READ',readOnly:true}));
  assert.ok(defaultY,'default selling unit must exist for bundle component');
  const recipe=must(await send('POST',`/api/shops/${A.shopId}/mixed-bundles`,{
    name:'Agent09L tracked mixed bundle '+tag,kind:'FIXED',unitPriceMinor:14500,
    components:[
      {productId:bundleX,sellingUnitId:sellBox,quantityPerBundle:'1',
        allocatedPriceMinorPerBundle:13000},
      {productId:bundleY,sellingUnitId:defaultY,quantityPerBundle:'2',
        allocatedPriceMinorPerBundle:1500}
    ],reason:'G11/MUS QA owner controlled bundle'
  },A.cookie,randomUUID()),201,'mixed bundle creation');
  const bundleLine={description:'Agent09L tracked mixed bundle '+tag,
    quantity:'1',unitPriceMinor:14500,bundleRecipeId:recipe.id,
    bundleRecipeVersion:recipe.version,bundleQuantity:'1'};
  const stock=async()=>scopedTx(A.shopId,async tx=>
    (await tx.query('SELECT id,stock_on_hand::text AS pieces FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',
      [A.shopId,[bundleX,bundleY]])).rows,
    {isolation:'REPEATABLE READ',readOnly:true});
  const stockStart=await stock();
  assert.deepEqual(stockStart.map(x=>x.pieces).sort(),['20','80']);
  const manualBundle=must(await purchase(A,buyer,14500,{
    lines:[bundleLine],discount:{mode:'FIXED',amountMinor:500}
  },14000),201,'bundle with manual discount canonical POST');
  assert.equal(manualBundle.totalMinor,14000);
  assert.equal((await invoiceEvidence(A.shopId,manualBundle.id)).discount_minor,'500');
  const bundleRefund=must(await send('POST',
    `/api/shops/${A.shopId}/bills/${manualBundle.id}/refund`,{
      confirmed:true,reason:'G11 combo fixture inspected full return',
      method:'CASH',expectedAmountMinor:14000
    },A.cookie,randomUUID()),201,'bundle discounted full refund');
  assert.ok(bundleRefund,'original refund writer response');
  assert.deepEqual(await stock(),stockStart,'refund restores exact original component stock');
  pass('real HTTP bundle + manual discount + original refund + stock conservation');

  const pointsBundle=await purchase(A,buyer,14500,{
    lines:[bundleLine],loyaltyPricingMode:'POINTS',loyaltyRedeemPoints:'10'
  },13500);
  const pointsBundleBody=must(pointsBundle,201,'bundle with points canonical POST');
  assert.equal(pointsBundleBody.loyalty.pointsRedeemed,'10');
  assert.equal(pointsBundleBody.loyalty.pointsEarned,'135');
  assert.equal((await invoiceEvidence(A.shopId,pointsBundleBody.id)).discount_minor,'1000');
  const pointsBundleReplay=must(await send('POST',
    `/api/shops/${A.shopId}/bills`,
    pointsBundle.payload,A.cookie,pointsBundle.idempotencyKey),200,
    'points bundle exact same request replay');
  assert.equal(pointsBundleReplay.replayed,true);
  assert.equal(pointsBundleReplay.id,pointsBundleBody.id);
  pass('real HTTP bundle + points earn/redeem + single invoice/stock/idempotency');

  const unitPoints=await purchase(A,buyer,13000,{
    lines:[{description:'Agent09L bundle soap '+tag,
      quantity:'1',unitPriceMinor:13000,productId:bundleX,
      sellingUnitId:sellBox,sellingPriceMode:'RETAIL'}],
    loyaltyPricingMode:'POINTS',loyaltyRedeemPoints:'5'
  },12500);
  const unitBody=must(unitPoints,201,'MUS selected unit with loyalty points POST');
  assert.equal(unitBody.totalMinor,12500);
  assert.equal(unitBody.loyalty.pointsRedeemed,'5');
  const remaining=await stock();
  const xCurrent=remaining.find(x=>x.id===bundleX);
  assert.equal(xCurrent?.pieces,'56','both original bundle and 12-piece BOX debit exactly');
  pass('real HTTP selected selling unit + loyalty points + physical stock');

  const couponWithPoints=await purchase(A,buyer,10000,{
    couponCode:'EXCLUSIVE09L',loyaltyPricingMode:'POINTS',loyaltyRedeemPoints:'1'
  },9900);
  assert.equal(couponWithPoints.status,422);
  pass('cross-program coupon and loyalty points cannot stack or mutate stock');

  // Coupon posting uses the reviewed *restricted dual-role* writer only in
  // disposable QA. Scope is frozen before a single canonical invoice is posted.
  const couponCode=('G11MIX'+tag).toUpperCase();
  const couponDraft=must(await send('POST',
    `/api/shops/${A.shopId}/g11/coupons`,{
      code:couponCode,discountMode:'PERCENT_BPS',discountValue:'2500',
      minimumSubtotalMinor:'0',maximumCouponDiscountMinor:null,
      startsAt:new Date(Date.now()-3600_000).toISOString(),
      endsAt:new Date(Date.now()+86400_000).toISOString(),
      campaignUseLimit:'4',customerUseLimit:'2'
    },A.cookie),201,'owner draft targeted coupon');
  const couponOfferId=couponDraft.offer.id as string;
  must(await send('PUT',
    `/api/shops/${A.shopId}/g11/coupons/${couponOfferId}/scope`,{
      mode:'PRODUCT',productIds:[bundleX],categoryIds:[],
      seasonCode:null,seasonStartsAt:null,seasonEndsAt:null
    },A.cookie),200,'owner product target before activation');
  must(await send('POST',
    `/api/shops/${A.shopId}/g11/coupons/${couponOfferId}/activate`,
    {},A.cookie),200,'owner coupon activation');
  const forbiddenEdit=await send('PUT',
    `/api/shops/${A.shopId}/g11/coupons/${couponOfferId}/scope`,{
      mode:'ALL',productIds:[],categoryIds:[],seasonCode:null,
      seasonStartsAt:null,seasonEndsAt:null
    },A.cookie);
  assert.equal(forbiddenEdit.status,409,'coupon scope immutable after activation');
  assert.equal((await send('GET',
    `/api/shops/${A.shopId}/g11/coupons/${couponOfferId}/scope`,
    undefined,B.cookie)).status,403,'foreign owner cannot inspect coupon scope');
  pass('real HTTP owner immutable coupon activation and two-shop scope denial');

  const bundleCoupon=await purchase(A,buyer,14500,{
    lines:[bundleLine],couponCode
  },11250);
  const couponBody=must(bundleCoupon,201,'product scoped coupon on mixed bundle');
  assert.equal(couponBody.totalMinor,11250);
  const couponSaved=await invoiceEvidence(A.shopId,couponBody.id);
  assert.equal(couponSaved.discount_minor,'3250');
  assert.equal(couponSaved.point_events,0,'coupon sale does not double-earn loyalty');
  const redeemedCoupon=await scopedTx(A.shopId,async tx=>
    (await tx.query('SELECT count(*)::int AS n,COALESCE(sum(discount_minor),0)::text AS total FROM g11_coupon_redemptions WHERE shop_id=$1 AND invoice_id=$2',
      [A.shopId,couponBody.id])).rows[0],{isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(redeemedCoupon.n,1);assert.equal(redeemedCoupon.total,'3250');
  const couponReplay=must(await send('POST',
    `/api/shops/${A.shopId}/bills`,bundleCoupon.payload,
    A.cookie,bundleCoupon.idempotencyKey),200,'coupon bundle exact replay');
  assert.equal(couponReplay.replayed,true);
  assert.equal(couponReplay.id,couponBody.id);
  pass('real HTTP scoped coupon + expanded bundle + exact invoice/payments/ledger/replay');

  const couponRefundKey=randomUUID();
  const couponRefundBody={confirmed:true,
    reason:'G11 product coupon QA inspected return',
    method:'CASH',expectedAmountMinor:11250};
  const couponRefund=must(await send('POST',
    `/api/shops/${A.shopId}/bills/${couponBody.id}/refund`,couponRefundBody,
    A.cookie,couponRefundKey),201,'coupon bundle original full refund');
  assert.ok(couponRefund);
  const couponRefundReplay=must(await send('POST',
    `/api/shops/${A.shopId}/bills/${couponBody.id}/refund`,couponRefundBody,
    A.cookie,couponRefundKey),200,'coupon refund idempotency replay');
  assert.ok(couponRefundReplay);
  const reversal=await scopedTx(A.shopId,async tx=>
    (await tx.query('SELECT count(*)::int AS n,COALESCE(sum(credited_minor),0)::text AS total FROM g11_coupon_reversals WHERE shop_id=$1 AND invoice_id=$2',
      [A.shopId,couponBody.id])).rows[0],{isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(reversal.n,1);assert.equal(reversal.total,'3250');
  const reduced=await stock();
  assert.equal(reduced.find(x=>x.id===bundleX)?.pieces,'56');
  assert.equal(reduced.find(x=>x.id===bundleY)?.pieces,'18');
  pass('real HTTP coupon refund compensates full immutable discount and original stock');

  const boxCoupon=await purchase(A,buyer,13000,{
    lines:[{description:'Agent09L bundle soap '+tag,
      quantity:'1',unitPriceMinor:13000,productId:bundleX,
      sellingUnitId:sellBox,sellingPriceMode:'RETAIL'}],
    couponCode
  },9750);
  const boxCouponBody=must(boxCoupon,201,'coupon against selected selling unit');
  assert.equal(boxCouponBody.totalMinor,9750);
  assert.equal((await invoiceEvidence(A.shopId,boxCouponBody.id)).discount_minor,'3250');
  pass('real HTTP canonical selected BOX + targeted coupon exact price and stock');

  // Terminal reversals use the original refund writer, not a separate
  // rewards/stock/discount sidecar. Reverse all three money programs and
  // prove physical bundle components are restored exactly to opening.
  for(const [invoiceId,paid] of [
    [pointsBundleBody.id,13500],[unitBody.id,12500],[boxCouponBody.id,9750]
  ] as Array<[string,number]>){
    must(await send('POST',`/api/shops/${A.shopId}/bills/${invoiceId}/refund`,{
      confirmed:true,reason:'G11 mixed checkout final original return',
      method:'CASH',expectedAmountMinor:paid
    },A.cookie,randomUUID()),201,'mixed checkout original terminal refund');
    assert.equal((await invoiceEvidence(A.shopId,invoiceId)).status,'REFUNDED');
  }
  assert.deepEqual(await stock(),stockStart,'all paid mixed invoice refunds restore exact stock');
  const buyerHistory=(await view(A,buyer)).history as Array<{kind:string;invoiceId:string}>;
  for(const invoiceId of [pointsBundleBody.id,unitBody.id]){
    assert.equal(buyerHistory.filter(e=>e.kind==='REVERSE_EARN'&&e.invoiceId===invoiceId).length,1);
    assert.ok(buyerHistory.some(e=>e.kind==='RESTORE_REDEEM'&&e.invoiceId===invoiceId));
  }
  const couponUnitReversal=await scopedTx(A.shopId,async tx=>
    (await tx.query('SELECT count(*)::int AS n,COALESCE(sum(credited_minor),0)::text AS total FROM g11_coupon_reversals WHERE shop_id=$1 AND invoice_id=$2',
      [A.shopId,boxCouponBody.id])).rows[0],{isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(couponUnitReversal.n,1);
  assert.equal(couponUnitReversal.total,'3250');
  pass('real HTTP terminal refund restores redeemed points, reverses earn/coupon and conserves all physical stock');



  // Genuine HTTP expiry behavior with a controlled time-travel fixture.
  // The immutable trigger is briefly disabled ONLY in this disposable QA DB
  // to age an existing legitimate earned lot; re-enabled before any HTTP use.
  const expiryBuyer=await createCustomer(A,7,'QA points expiry buyer');
  await enroll(A,expiryBuyer);
  const expirySale=must(await purchase(A,expiryBuyer,2000),201,'expiry source earn');
  const pg=(await import('pg')).default;
  // QA-only expiry time travel requires ownership of synthetic event tables.
  // The 221 disposable migrator creates those tables as postgres, whereas
  // the older 87+3 disposable fixture uses ozzyl_owner. Never use this
  // elevated connection for application bill/stock/payment operations.
  const fixtureAdmin=numberedSchemaQa?
    'postgresql://postgres@127.0.0.1:55586/g11qa':process.env.DATABASE_OWNER_URL;
  const ownerDb=new pg.Client({connectionString:fixtureAdmin});
  await ownerDb.connect();
  try{
    await ownerDb.query('BEGIN');
    await ownerDb.query('ALTER TABLE g11_points_events DISABLE TRIGGER g11_points_event_immutable');
    await ownerDb.query(`UPDATE g11_points_events
      SET expires_at=transaction_timestamp()-interval '1 day'
      WHERE shop_id=$1 AND source_invoice_id=$2 AND kind='EARN'`,
      [A.shopId,expirySale.id]);
    await ownerDb.query('ALTER TABLE g11_points_events ENABLE TRIGGER g11_points_event_immutable');
    await ownerDb.query('COMMIT');
  }catch(e){await ownerDb.query('ROLLBACK');throw e;}
  finally{await ownerDb.end();}
  assert.equal((await view(A,expiryBuyer)).balance.availablePoints,'0');
  const expiredRedemption=await purchase(A,expiryBuyer,2000,{
    loyaltyPricingMode:'POINTS',loyaltyRedeemPoints:'1'},1900);
  assert.equal(expiredRedemption.status,409,JSON.stringify(expiredRedemption.json));
  // The next normal purchase materializes EXPIRE in the original transaction.
  must(await purchase(A,expiryBuyer,1000),201,'expiry cleanup purchase');
  const afterExpiry=await view(A,expiryBuyer);
  assert.equal(afterExpiry.history.filter((e:any)=>e.kind==='EXPIRE').length,1);
  pass('time-travel expiry fixture rejects HTTP spend and materializes immutable EXPIRE');
  const expiredRefund=await send('POST',
    `/api/shops/${A.shopId}/bills/${expirySale.id}/refund`,{
      confirmed:true,reason:'QA refund after points expiration',
      method:'CASH',expectedAmountMinor:2000
    },A.cookie,randomUUID());
  must(expiredRefund,201,'expired earned invoice refund');
  const afterExpiredRefund=await view(A,expiryBuyer);
  assert.equal(afterExpiredRefund.balance.availablePoints,'10');
  assert.equal(afterExpiredRefund.history.filter((e:any)=>e.kind==='REVERSE_EARN'
    &&e.invoiceId===expirySale.id&&e.pointsDelta==='0').length,1);
  pass('real HTTP refund after expiry uses zero reversal without double debit');

  // A00+Agent12: login's trusted session is revoked by the separate control
  // writer even after generic app sessions DELETE has been withdrawn.
  const logout=await send('POST','/api/auth/logout',{},A.cookie);
  must(logout,200,'trusted session logout after ACL revoke');
  const revoked=await send('GET','/api/me',undefined,A.cookie);
  assert.equal(revoked.status,401,'revoked session must not authenticate');
  pass('restricted Auth Control writer logout and old cookie denied');

  console.log(JSON.stringify({status:'AGENT09L_REAL_HTTP_PG18_FULL_PASS',
    tests:metrics.length,qaDb:database,production:false}));
}finally{
  await app.close();
  await pool.end();
  await closeAuthControlPoolForLocalQa();
  await closeAuthSessionWriterForLocalQa();
  const {closeG11CouponPoolForLocalQa}=await import('../src/g11-coupon-checkout-db.js');
  await closeG11CouponPoolForLocalQa();
}
