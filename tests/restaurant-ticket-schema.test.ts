import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ticketCreateSchema,ticketItemAddSchema,ticketStatusSchema,ticketItemUpdateSchema} from '../src/restaurant-ticket-schema.ts';

test('restaurant ticket schemas accept valid payloads', () => {
  assert.equal(ticketCreateSchema.parse({tableId:'11111111-1111-4111-8111-111111111111'}).tableId,'11111111-1111-4111-8111-111111111111');
  assert.equal(ticketItemAddSchema.parse({nameSnapshot:'Tea',qty:2,productId:null}).qty,2);
  assert.equal(ticketStatusSchema.parse({status:'SERVED'}).status,'SERVED');
  assert.equal(ticketItemUpdateSchema.parse({qty:3,note:'less sugar'}).qty,3);
  assert.equal(ticketItemUpdateSchema.parse({status:'VOIDED'}).status,'VOIDED');
});

test('restaurant ticket schemas reject invalid payloads', () => {
  assert.throws(()=>ticketItemAddSchema.parse({nameSnapshot:'',qty:1}));
  assert.throws(()=>ticketItemAddSchema.parse({nameSnapshot:'Tea',qty:0}));
  assert.throws(()=>ticketStatusSchema.parse({status:'BILLED'}));
  assert.throws(()=>ticketItemUpdateSchema.parse({}));
  assert.throws(()=>ticketItemUpdateSchema.parse({qty:0}));
  assert.throws(()=>ticketItemUpdateSchema.parse({status:'BILLED'}));
});
