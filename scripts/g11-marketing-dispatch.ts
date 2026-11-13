/** G11 opt-in dispatcher entrypoint. Never runs in normal POS startup.
 * A00 must install an independent, authorized scheduler only after provider
 * credentials, consent, security review and production operator approval.
 */
import {runG11DispatchOnce,reconcileG11ExpiredLeases} from
  '../src/g11-durable-worker.js';

const shopId=process.env.G11_MARKETING_DISPATCH_SHOP_ID??'';
const mode=process.env.G11_MARKETING_DISPATCH_MODE;
if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(shopId)||
   (mode!=='TEST'&&mode!=='OFFICIAL'))
  throw Error('G11_DISPATCH_REQUIRES_EXPLICIT_SHOP_AND_MODE');
if(mode==='TEST'&&!(process.env.NODE_ENV==='test'&&
   process.env.G11_MARKETING_DISPOSABLE_TEST==='YES'))
  throw Error('G11_TEST_WORKER_NOT_ALLOWED');
if(mode==='OFFICIAL'&&!(process.env.NODE_ENV==='production'&&
   process.env.G11_REAL_MARKETING_SEND==='true'))
  throw Error('G11_OFFICIAL_SENDING_DISABLED');
const unknown=await reconcileG11ExpiredLeases(shopId,mode);
const result=await runG11DispatchOnce(shopId,mode);
// No customer names, contacts, credentials or message contents in logs.
process.stdout.write(JSON.stringify({unknownLeases:unknown,
  claimed:result.claimed,status:result.status,
  realDeliveryConfirmed:result.realDeliveryConfirmed})+'\n');
