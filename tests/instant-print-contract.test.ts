import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyTicketProfile,INSTANT_TICKET_KINDS,ticketLabels,validateTicket,type TicketInput
} from '../shared/instant-print-contract.js';

function sample(overrides:Partial<TicketInput>={}):TicketInput{
  return {kind:'DOCTOR',language:'bn',shopName:'  Clinic  ',profile:emptyTicketProfile(),
    reference:'  A-001 ',recipient:'  রহিম  ',date:'2026-11-11',time:'09:35',...overrides};
}
test('all five instant print types expose bilingual presentation without a second receipt engine',()=>{
  assert.equal(INSTANT_TICKET_KINDS.length,5);
  for(const type of INSTANT_TICKET_KINDS){
    assert.ok(ticketLabels(type,'bn').title.length>3);
    assert.ok(ticketLabels(type,'en').title.length>3);
    assert.ok(validateTicket(sample({kind:type})).reference);
  }
});
test('prints a sanitized, immutable-compatible preview rather than a POS sale',()=>{
  const ticket=validateTicket(sample({profile:{...emptyTicketProfile(),heading:'  Dr. Example  ',location:'  Room 4  '}}));
  assert.equal(ticket.reference,'A-001');
  assert.equal(ticket.recipient,'রহিম');
  assert.equal(ticket.shopName,'Clinic');
  assert.equal(ticket.profile.heading,'Dr. Example');
  assert.equal(ticket.profile.location,'Room 4');
  assert.ok(ticket.note.includes('পেমেন্ট রসিদ নয়'));
  assert.equal('totalMinor' in ticket,false);
  assert.equal('payments' in ticket,false);
});
test('requires explicit manual serial; does not silently invent global queue numbering',()=>{
  assert.throws(()=>validateTicket(sample({reference:' '})),/reference/i);
  assert.throws(()=>validateTicket(sample({reference:'<script>alert(1)</script>'})),/reference/i);
  assert.throws(()=>validateTicket(sample({date:'2026-02-30'})),/date/i);
  assert.throws(()=>validateTicket(sample({time:'25:72'})),/time/i);
  assert.equal(validateTicket(sample({time:''})).time,'');
});
test('clamps long labels and removes control characters before print',()=>{
  const ticket=validateTicket(sample({recipient:' A\n\tB '.repeat(80),
    profile:{...emptyTicketProfile(),heading:'Doctor '.repeat(90)}}));
  assert.ok(ticket.recipient.length<=100);
  assert.ok(ticket.profile.heading.length<=100);
  assert.equal(/[\n\r\t]/u.test(ticket.recipient),false);
  assert.equal(/[\n\r\t]/u.test(ticket.profile.heading),false);
});
test('English ticket wording can be independent of the app default locale',()=>{
  const ticket=validateTicket(sample({language:'en',kind:'PICKUP',reference:'ORD-22'}));
  assert.equal(ticket.title,'Order Pickup Slip');
  assert.equal(ticket.referenceLabel,'Order No.');
  assert.ok(ticket.note.includes('not a payment or sales receipt'));
});
