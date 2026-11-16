import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {schedulePosEmiReminders} from '../src/pos-transactional-sms.js';
import type {SmsDependencies} from '../src/pos-transactional-sms.js';

const oldKey=process.env.POS_SMS_PHONE_HMAC_KEY;
process.env.POS_SMS_PHONE_HMAC_KEY='isolated-scheduler-test-key-32-chars-minimum';
process.on('exit',()=>{
  if(oldKey===undefined)delete process.env.POS_SMS_PHONE_HMAC_KEY;
  else process.env.POS_SMS_PHONE_HMAC_KEY=oldKey;
});
const shop=randomUUID(), invoice=randomUUID(), customer=randomUUID(), plan=randomUUID();
const settings={enabled:true,language:'bn',sender_identity:'Sandbox',
  approved_provider_account:'sandbox-only',provider_approved_at:new Date(),
  sender_approved_at:new Date(),shop_authorized_at:new Date(),
  early_3_days:false,early_1_day:false,overdue_enabled:false,
  monthly_cost_cap_minor:'50000',max_per_hour:5,max_per_day:10,
  template_overrides:{}};

test('two identical daily scheduler executions create a single due reminder',async()=>{
  const unique=new Set<string>();
  const tx={query:async (sql:string,args:unknown[]=[])=>{
    if(sql.startsWith('SELECT * FROM pos_sms_settings'))
      return {rowCount:1,rows:[settings]};
    if(sql.startsWith('SELECT p.id AS plan_id'))
      return {rowCount:1,rows:[{plan_id:plan,invoice_id:invoice,
        current_revision:2,installment_no:1,due_on:'2026-11-16'}]};
    if(sql.includes('FROM invoices i JOIN customers c'))
      return {rowCount:1,rows:[{id:invoice,status:'POSTED',
        customer_id:customer,total_minor:'12550',invoice_no:'123',
        delivery_stage:'PENDING',tracked_order:true,active:true,
        phone:'01712345678',shop_name:'Local Sandbox',
        suppressed:false,consent_granted:true}]};
    if(sql.startsWith('INSERT INTO pos_sms_outbox')){
      const dedupe=String(args[9]);if(unique.has(dedupe))return {rowCount:0,rows:[]};
      unique.add(dedupe);return {rowCount:1,rows:[{id:randomUUID()}]};
    }
    throw new Error('Unexpected SQL: '+sql.slice(0,75));
  }} as unknown as PoolClient;
  const readEmi:SmsDependencies['readEmiPlan']=async (_tx,shopId)=>{
    assert.equal(shopId,shop,'shop context');
    return {revisionNo:2,planStatus:'ACTIVE',effectiveStatus:'ACTIVE',
      remainingMinor:12550,finances:{invoiceStatus:'POSTED',
        remainingDueMinor:12550,returnCreditMinor:0,refundMinor:0},
      installments:[{installmentNo:1,dueOn:'2026-11-16',remainingMinor:12550}]};
  };
  const date=new Date('2026-11-15T18:00:00Z');
  assert.equal(await schedulePosEmiReminders(tx,shop,readEmi,date),1);
  assert.equal(await schedulePosEmiReminders(tx,shop,readEmi,date),0);
  assert.equal(unique.size,1);
});
