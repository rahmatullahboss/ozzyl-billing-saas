import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileHistoricalValuation as reconcile} from '../src/retail/cogs-historical-valuation.js';
const opening={id:'opening',physical:'10',asset:'400',recorded:'2026-11-18T18:00:00Z'};
const cutoff='2026-11-20T18:00:00Z';
const sale={id:'sale',kind:'SALE',occurred:'2026-11-19T00:00:00Z',recorded:'2026-11-19T00:00:01Z',
 before:'10',after:'8',delta:'-2',version:'2',evidenceBefore:'10',evidenceAfter:'8',evidenceDelta:'-2',
 assetBefore:'400',assetAfter:'320',unknownBefore:'0',unknownAfter:'0',cost:'80',purchaseReason:null,receiptCost:null,sourceReceipt:null,
 sourceEvidence:[{kind:'APPROVED_OPENING',referenceId:'opening',sourceVersion:'timestamp'}],
 sourceVerified:true,reversedCost:null,reversedSaleValid:false};
const restored={...sale,id:'restored',kind:'RETURN',occurred:'2026-11-20T00:00:00Z',recorded:'2026-11-20T00:00:01Z',
 before:'8',after:'9',delta:'1',version:'3',evidenceBefore:'8',evidenceAfter:'9',evidenceDelta:'1',
 assetBefore:'320',assetAfter:'360',cost:'40'};
test('as-of opening, sale, inspected return and no future source',()=>{
 assert.equal(reconcile(opening,[],cutoff).exactAssetMinor,'400');
 assert.equal(reconcile(opening,[sale,restored],cutoff).exactAssetMinor,'360');
 assert.equal(reconcile(null,[],cutoff).exactAssetMinor,null);
});
test('historical gaps, inconsistent original physical quantities, missing source and cutoff straddles are unknown',()=>{
 for(const rows of [[{...sale,recorded:null}],[{...sale,sourceVerified:false}],[{...sale,assetAfter:'321'}],[sale,{...restored,version:'4'}],[{...sale,evidenceAfter:'9'}],[{...sale,recorded:cutoff}]])
  assert.equal(reconcile(opening,rows,cutoff).exactAssetMinor,null);
});
test('tainted unknown cost pool is never an exact asset',()=>{
 const damage={...sale,kind:'DAMAGE',cost:null,unknownAfter:'8',assetAfter:'400',sourceEvidence:[],sourceVerified:false};
 const r=reconcile(opening,[damage],cutoff);assert.equal(r.physicalBase,'8');assert.equal(r.unknownBase,'8');assert.equal(r.exactAssetMinor,null);
});
