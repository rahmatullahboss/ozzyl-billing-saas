/** POS-SMS-04 approved-shop scheduler entrypoint.
 * Reuses the existing EMI reconciliation and POS transactional outbox; NOT
 * a parallel campaign engine, timer, or production auto-activated service.
 * Install with the existing operator-managed scheduled-job infrastructure
 * only after A00 migration/role/operator approval.
 */
import {scopedTx} from '../src/db.js';
import {readEmiPlan} from '../src/showroom-emi-repository.js';
import {schedulePosEmiReminders} from '../src/pos-transactional-sms.js';

const shopId=process.env.POS_SMS_SCHEDULER_SHOP_ID??'';
if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId))
  throw new Error('POS_SMS_SCHEDULER_EXPLICIT_SHOP_REQUIRED');
if(process.env.OZZYL_POS_SMS_OUTBOX_ENABLED!=='true'||
  process.env.OZZYL_POS_SMS_SCHEDULER_ENABLED!=='true')
  throw new Error('POS_SMS_SCHEDULER_DISABLED');
const queued=await scopedTx(shopId,tx=>
  schedulePosEmiReminders(tx,shopId,readEmiPlan,new Date()));
// Do not print phone, invoice URL, customer PII, or bearer tokens.
process.stdout.write(JSON.stringify({shopId,queued,calendar:'Asia/Dhaka'})+'\n');
