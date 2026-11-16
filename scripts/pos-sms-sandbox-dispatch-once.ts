/** POS-SMS-04 disposable-only dispatch entrypoint.
 * Reuses the one existing transactional outbox. No live gateway and NO
 * G11 promotional SMS sender. Never start this from normal POS startup.
 */
import {createHash} from 'node:crypto';
import {config} from '../src/config.js';
import {readEmiPlan} from '../src/showroom-emi-repository.js';
import {issueCustomerInvoiceNotificationLink} from '../src/customer-invoice-routes.js';
import {
  runPosSmsSandboxOnce,reconcilePosSmsLeases,type SmsAdapter
} from '../src/pos-transactional-sms.js';
import {withPosSmsDispatchTx} from '../src/pos-sms-write-db.js';

const shopId=process.env.POS_SMS_DISPATCH_SHOP_ID??'';
if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(shopId))
  throw new Error('POS_SMS_DISPATCH_EXPLICIT_SHOP_REQUIRED');
if(process.env.NODE_ENV!=='test'||process.env.POS_SMS_SANDBOX!=='YES')
  throw new Error('POS_SMS_SANDBOX_REQUIRED');
const fake:SmsAdapter={
  async send(input){
    // Stable simulated provider acceptance. No HTTP/network I/O. The
    // provider message ID is NOT evidence that any SMS was delivered.
    const id=createHash('sha256')
      .update(JSON.stringify([input.shopId,input.idempotencyKey])).digest('hex');
    return {kind:'ACCEPTED',providerMessageId:'pos-sms-sandbox-'+id};
  }
};
const expired=await withPosSmsDispatchTx(shopId,tx=>
  reconcilePosSmsLeases(tx,shopId));
const result=await runPosSmsSandboxOnce(shopId,{
  scopedTx:withPosSmsDispatchTx,
  readEmiPlan,adapter:fake,
  issueInvoiceLink:(tx,shop,invoice)=>
    issueCustomerInvoiceNotificationLink(tx,shop,invoice,config.appOrigin)
});
// Do not log recipient, text, URL, private token, or provider account.
process.stdout.write(JSON.stringify({
  recoveredAmbiguousLeases:expired,state:result.state,claimed:!!result.jobId,
  providerDeliveryConfirmed:false
})+'\n');
