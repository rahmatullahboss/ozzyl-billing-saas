import {test} from 'node:test';
import assert from 'node:assert/strict';
import {floorCreateSchema,floorUpdateSchema,tableCreateSchema,tableUpdateSchema} from '../src/restaurant-floor-schema.ts';

test('restaurant floor/table schemas accept valid payloads', () => {
  assert.equal(floorCreateSchema.parse({name:'Main Floor', sortOrder:1}).name,'Main Floor');
  assert.equal(floorUpdateSchema.parse({active:false}).active,false);
  assert.equal(tableCreateSchema.parse({name:'T1', seats:4}).seats,4);
  assert.equal(tableUpdateSchema.parse({status:'OCCUPIED'}).status,'OCCUPIED');
});

test('restaurant floor/table schemas reject invalid payloads', () => {
  assert.throws(()=>floorCreateSchema.parse({name:''}));
  assert.throws(()=>floorUpdateSchema.parse({}));
  assert.throws(()=>tableCreateSchema.parse({name:'T', seats:0}));
  assert.throws(()=>tableUpdateSchema.parse({status:'BAD'}));
});
