import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {HeldCartClientError,type DurableCartDto} from '../web/commerce/durable-held-cart-client.js';
import {
  HeldCartSessionCoordinator,HeldCartSessionError
} from '../web/commerce/durable-held-cart-session.js';

const shop=randomUUID(),cashier=randomUUID(),otherUser=randomUUID(),otherShop=randomUUID();
const id=randomUUID();
const draft=()=>({
  rows:[{id:randomUUID(),description:'Customer product',quantity:'1',price:'100.00'}],
  customer:{name:'Sensitive Customer',phone:'01712345678',address:'Privacy detail'},
  discountMode:'NONE' as const,discountValue:'',method:'CASH' as const
});
const saved=(editor:ReturnType<typeof draft>,overrides:Partial<DurableCartDto>={}):DurableCartDto=>({
  shopId:shop,id,ownerUserId:cashier,revision:1,editor,
  createdAt:'2026-11-11T12:00:00.000Z',updatedAt:'2026-11-11T12:00:00.000Z',
  expiresAt:'2026-11-18T12:00:00.000Z',financialState:'DRAFT_ONLY',postingAllowed:false,
  ...overrides
});
type Port=ConstructorParameters<typeof HeldCartSessionCoordinator>[0];
type CreateArgs={shopId:string;id:string;editor:unknown};
function port(create:(args:CreateArgs)=>Promise<{draft:DurableCartDto;replayed:boolean}>,
  get?:(_shop:string,_id:string)=>Promise<DurableCartDto>):Port{
  return {
    create:(shopId:string,draftId:string,editor:unknown)=>create({shopId,id:draftId,editor}),
    get:async(shopId:string,draftId:string)=>{
      if(!get)throw new Error('get not configured');
      return get(shopId,draftId);
    }
  } as Port;
}
const code=(fn:()=>unknown,expected:string)=>
  assert.throws(fn,(error:unknown)=>
    error instanceof HeldCartSessionError&&error.code===expected);

test('G12 in-memory Hold begins unsynced and becomes saved only after server proof',async()=>{
  const data=draft(),calls:CreateArgs[]=[];
  const controller=new HeldCartSessionCoordinator(port(async args=>{
    calls.push(args);return {draft:saved(data),replayed:false};
  }));
  controller.bind(shop,cashier);
  const task=controller.startHold(id,data);
  assert.equal(controller.snapshot().checkoutAllowed,false);
  const result=await task;
  assert.equal(result.outcome,'SAVED');
  assert.equal(controller.snapshot().stage,'SAVED');
  assert.equal(controller.snapshot().savedOnServer,true);
  assert.equal(controller.snapshot().checkoutAllowed,false);
  assert.deepEqual(calls,[{shopId:shop,id,editor:data}]);
});

test('G12 offline/timeout stays UNSYNCED, same ID/payload is retried only explicitly',async()=>{
  const data=draft(),calls:CreateArgs[]=[];let count=0;
  const controller=new HeldCartSessionCoordinator(port(async args=>{
    calls.push(args);count++;
    if(count===1)throw new HeldCartClientError('OFFLINE_OR_NETWORK',null);
    return {draft:saved(data),replayed:true};
  }));
  controller.bind(shop,cashier);
  const first=await controller.startHold(id,data);
  assert.equal(first.outcome,'UNSYNCED');
  assert.equal(controller.snapshot().stage,'UNSYNCED');
  assert.equal(controller.snapshot().savedOnServer,false);
  assert.equal(calls.length,1,'no background automatic retry');
  const retried=await controller.retryUnconfirmed();
  assert.equal(retried.outcome,'SAVED');
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(controller.snapshot().savedOnServer,true);
});

test('G12 active Hold cannot be overwritten by double click or different id on retry',async()=>{
  const data=draft();
  let finish:(result:{draft:DurableCartDto;replayed:boolean})=>void=()=>{};
  const pending=new Promise<{draft:DurableCartDto;replayed:boolean}>(resolve=>{finish=resolve;});
  const controller=new HeldCartSessionCoordinator(port(async()=>pending));
  controller.bind(shop,cashier);
  const first=controller.startHold(id,data);
  code(()=>controller.startHold(randomUUID(),draft()),'PENDING_ATTEMPT');
  await assert.rejects(controller.retryUnconfirmed(),
    (e:unknown)=>e instanceof HeldCartSessionError&&e.code==='IN_FLIGHT');
  code(()=>controller.clearLocalView(),'IN_FLIGHT');
  finish({draft:saved(data),replayed:false});
  assert.equal((await first).outcome,'SAVED');
});

test('G12 session switch clears held PII and ignores delayed result from previous user',async()=>{
  const data=draft();
  let finish:(result:{draft:DurableCartDto;replayed:boolean})=>void=()=>{};
  const pending=new Promise<{draft:DurableCartDto;replayed:boolean}>(resolve=>{finish=resolve;});
  const controller=new HeldCartSessionCoordinator(port(async()=>pending));
  controller.bind(shop,cashier);
  const previous=controller.startHold(id,data);
  assert.equal(JSON.stringify(controller.snapshot()).includes('Sensitive Customer'),true);
  controller.bind(shop,otherUser);
  assert.deepEqual(controller.snapshot(),{stage:'EMPTY',savedOnServer:false,checkoutAllowed:false});
  finish({draft:saved(data),replayed:false});
  assert.equal((await previous).outcome,'SESSION_CHANGED');
  assert.equal(JSON.stringify(controller.snapshot()).includes('Sensitive Customer'),false);
});

test('G12 shop switch is as strong as user switch; no retained draft is exposed',async()=>{
  const data=draft();
  const controller=new HeldCartSessionCoordinator(port(async()=>({
    draft:saved(data),replayed:false
  })));
  controller.bind(shop,cashier);
  await controller.startHold(id,data);
  controller.bind(otherShop,cashier);
  assert.equal(controller.snapshot().stage,'EMPTY');
  controller.bind(null,null);
  assert.equal(controller.snapshot().stage,'EMPTY');
  code(()=>controller.startHold(id,data),'NO_SESSION');
});

test('G12 client 409 ID collision requires explicit review, never silent overwrite',async()=>{
  const controller=new HeldCartSessionCoordinator(port(async()=>{
    throw new HeldCartClientError('CONFLICT',409,'DRAFT_ID_COLLISION');
  }));
  controller.bind(shop,cashier);
  const result=await controller.startHold(id,draft());
  assert.equal(result.outcome,'CONFLICT');
  assert.equal(controller.snapshot().stage,'CONFLICT');
  assert.equal(controller.snapshot().savedOnServer,false);
  await assert.rejects(controller.retryUnconfirmed(),
    (e:unknown)=>e instanceof HeldCartSessionError&&e.code==='CONFLICT_REQUIRES_REVIEW');
});

test('G12 server restore is read-only and requires checkout revalidation',async()=>{
  const data=draft();
  const controller=new HeldCartSessionCoordinator(port(async()=>{
    throw Error('should not create');
  },async()=>saved(data)));
  controller.bind(shop,cashier);
  const result=await controller.restoreForReview(id);
  assert.equal(result?.id,id);
  assert.equal(controller.snapshot().stage,'RESTORED_REVIEW');
  assert.equal(controller.snapshot().savedOnServer,true);
  assert.equal(controller.snapshot().checkoutAllowed,false);
  const snapshot=controller.snapshot();
  if(snapshot.stage==='EMPTY')assert.fail('restored draft must be visible for review');
  assert.equal(snapshot.revision,1);
});

test('G12 unsynced local draft must not be overwritten by remote restore',async()=>{
  const data=draft();
  const controller=new HeldCartSessionCoordinator(port(async()=>{
    throw new HeldCartClientError('OFFLINE_OR_NETWORK',null);
  },async()=>saved(data)));
  controller.bind(shop,cashier);
  await controller.startHold(id,data);
  await assert.rejects(controller.restoreForReview(id),
    (e:unknown)=>e instanceof HeldCartSessionError&&e.code==='UNSYNCED_LOCAL_FIRST');
  assert.equal(controller.snapshot().stage,'UNSYNCED');
});

test('G12 malicious or stale remote restore identity is rejected without UI adoption',async()=>{
  const data=draft();
  const controller=new HeldCartSessionCoordinator(port(async()=>{
    throw Error('should not create');
  },async()=>saved(data,{shopId:otherShop})));
  controller.bind(shop,cashier);
  await assert.rejects(controller.restoreForReview(id),
    (e:unknown)=>e instanceof HeldCartSessionError);
  assert.equal(controller.snapshot().stage,'EMPTY');
});

test('G12 snapshot gives a defensive copy and clearing UI does not delete server record',async()=>{
  const data=draft(),calls:CreateArgs[]=[];
  const controller=new HeldCartSessionCoordinator(port(async x=>{
    calls.push(x);return {draft:saved(data),replayed:false};
  }));
  controller.bind(shop,cashier);
  await controller.startHold(id,data);
  const view=controller.snapshot();
  assert.notEqual(view.stage,'EMPTY');
  if(view.stage!=='EMPTY')view.editor.customer.name='Compromised';
  const again=controller.snapshot();
  assert.equal(again.stage==='EMPTY'?null:again.editor.customer.name,'Sensitive Customer');
  controller.clearLocalView();
  assert.equal(controller.snapshot().stage,'EMPTY');
  assert.equal(calls.length,1,'clearLocalView only clears local UI, no server DELETE');
});

test('G12 after process reload an unsynced in-memory attempt is NOT falsely durable',async()=>{
  const controller=new HeldCartSessionCoordinator(port(async()=>{
    throw new HeldCartClientError('OFFLINE_OR_NETWORK',null);
  }));
  controller.bind(shop,cashier);
  await controller.startHold(id,draft());
  assert.equal(controller.snapshot().savedOnServer,false);
  const freshProcess=new HeldCartSessionCoordinator(port(async()=>{
    throw Error('unused');
  }));
  freshProcess.bind(shop,cashier);
  assert.equal(freshProcess.snapshot().stage,'EMPTY');
});

test('G12 forged success response cannot change unsynced attempt to SAVED',async()=>{
  const data=draft();
  const c=new HeldCartSessionCoordinator(port(async()=>({
    draft:saved(data,{id:randomUUID()}),replayed:false
  })));
  c.bind(shop,cashier);
  assert.equal((await c.startHold(id,data)).outcome,'UNSYNCED');
  assert.equal(c.snapshot().savedOnServer,false);
  assert.equal(c.snapshot().stage,'UNSYNCED');
});

test('G12 forged paid status and altered customer PII cannot confirm server save',async()=>{
  const data=draft();
  for(const payload of [
    saved(data,{postingAllowed:true as false}),
    saved(data,{financialState:'POSTED' as 'DRAFT_ONLY'}),
    saved({...data,customer:{...data.customer,name:'Wrong Customer'}})
  ]){
    const c=new HeldCartSessionCoordinator(port(async()=>({draft:payload,replayed:false})));
    c.bind(shop,cashier);
    assert.equal((await c.startHold(id,data)).outcome,'UNSYNCED');
    assert.equal(c.snapshot().savedOnServer,false);
  }
});
