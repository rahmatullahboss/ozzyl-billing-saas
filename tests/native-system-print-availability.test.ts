import {test} from 'node:test';
import assert from 'node:assert/strict';
import {androidSystemPrintAvailable} from '../web/native-system-print-availability.js';

test('OS PrintManager is not advertised in ordinary web or Node runtime',()=>{
  assert.equal(androidSystemPrintAvailable(),false);
});
