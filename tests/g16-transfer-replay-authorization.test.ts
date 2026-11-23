import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import type {G16Tx,G16Principal} from '../src/branch/g16-common.js';
import {g16DispatchTransferTx,g16ReceiveTransferTx,g16ReceiveReturnAtOriginTx} from '../src/branch/g16-transfers.js';

const principal={actor:{id:'cashier',shopId:'shop',role:'CASHIER'},sessionHash:'test-session'} as G16Principal;
const id='transfer',key='transfer-replay-key';
const source='source',destination='destination',quarantine='quarantine';
const lineId='line';
const routes=[
  {action:'G16_TRANSFER_DISPATCH',body:{expectedRevision:1,lines:[{lineId,dispatchBase:2}]},run:g16DispatchTransferTx,branches:['src'],counterparty:'dst'},
  {action:'G16_TRANSFER_RECEIVE',body:{expectedRevision:2,inspectionEvidence:'receipt physical proof',quarantineLocationId:quarantine,lines:[{lineId,acceptedBase:1,quarantinedBase:1,lostBase:0,returnedBase:0}]},run:g16ReceiveTransferTx,branches:['dst'],counterparty:'src'},
  {action:'G16_TRANSFER_RETURN_RECEIVE',body:{expectedRevision:3,inspectionEvidence:'origin physical proof',lines:[{lineId,receivedBackBase:1}]},run:g16ReceiveReturnAtOriginTx,branches:['src'],counterparty:null}
] as const;
function fixture(action:string,body:unknown,denied?:string){
  const digest=createHash('sha256').update(JSON.stringify({action,body:{id,...body as object}})).digest('hex');
  const response={transferId:id,status:'RECEIVED',revision:4};
  const locks:string[]=[];
  const tx={query:async(sql:string,args:unknown[]=[])=>{
    if(sql.includes('current_setting'))return {rows:[{scope:'shop'}]};
    if(sql.includes('g16_assert_actor'))return {rows:[]};
    if(sql.includes('FROM g16_shop_authority'))return {rows:[{mode:'ACTIVE',epoch:'1'}]};
    if(sql.includes('INSERT INTO g16_command_replays'))return {rows:[]};
    if(sql.includes('FROM g16_command_replays'))return {rows:[{actor_user_id:'cashier',request_digest:digest,response_json:response}]};
    if(sql.includes('FROM branch_transfers'))return {rows:[{id,shop_id:'shop',source_location_id:source,destination_location_id:destination,status:'RECEIVED'}]};
    if(sql.includes('FROM branch_transfer_lines'))return {rows:[]};
    if(sql.includes('session_user'))return {rows:[{role:'g16_writer'}]};
    if(sql.includes('FROM inventory_locations'))return {rows:[{id:args[1],shop_id:'shop',branch_id:args[1]===source?'src':'dst',kind:args[1]===quarantine?'QUARANTINE':'SALEABLE',active:true,branch_active:true}]};
    if(sql.includes('g16_lock_active_branch')){
      const branch=String(args[1]);locks.push(branch);
      if(branch===denied)throw Object.assign(new Error('revoked'),{code:'42501'});
      return {rows:[]};
    }
    if(sql.includes('FROM branches'))return {rows:[{id:args[1],shop_id:'shop',active:true}]};
    if(sql.includes('FROM branch_memberships'))return {rows:[{shop_id:'shop',branch_id:args[1],user_id:'cashier',active:true}]};
    throw new Error('Replay attempted unexpected query: '+sql);
  }} as unknown as G16Tx;
  return {tx,locks,response};
}
for(const route of routes){
  const run=route.run as (tx:G16Tx,p:G16Principal,key:string,id:string,body:any)=>Promise<any>;
  test(route.action+' replays committed response without new stock writes',async()=>{
    const {tx,locks,response}=fixture(route.action,route.body);
    assert.deepEqual(await run(tx,principal,key,id,route.body),{...response,replayed:true});
    assert.deepEqual([...new Set(locks)],route.branches);
  });
  for(const branch of route.branches)test(route.action+' denies same-key replay after '+branch+' grant revoked',async()=>{
    const {tx}=fixture(route.action,route.body,branch);
    await assert.rejects(run(tx,principal,key,id,route.body),{statusCode:403,code:'G16_BRANCH_GRANT_REQUIRED'});
  });
  if(route.counterparty)test(route.action+' does not require unrelated counterparty grant for replay',async()=>{
    const {tx,locks,response}=fixture(route.action,route.body,route.counterparty);
    assert.deepEqual(await run(tx,principal,key,id,route.body),{...response,replayed:true});
    assert.deepEqual([...new Set(locks)],route.branches);
  });
}
