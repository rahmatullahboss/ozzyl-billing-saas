import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../src/auth.js';
import {
  createDurableHeldCart,readDurableHeldCart,listDurableHeldCarts,
  updateDurableHeldCart,discardDurableHeldCart,HeldCartError
} from '../src/commerce/held-cart-repository.js';

const shopA=randomUUID(),shopB=randomUUID(),cashierA=randomUUID(),cashierB=randomUUID(),owner=randomUUID();
const actor=(id:string,role:'OWNER'|'CASHIER',shopId=shopA)=>
  ({id,role,shopId,activeUntil:new Date('2099-01-01'),subscriptionMode:'ONGOING',
    subscriptionDisabledAt:null} as ShopActor);
const editor=()=>({
  rows:[{id:randomUUID(),description:'Held item',quantity:'1',price:'10.00',productId:randomUUID()}],
  customer:{name:'N',phone:'01700000000',address:''},
  discountMode:'NONE' as const,discountValue:'',method:'CASH' as const
});
type Stored={
  shop_id:string;id:string;owner_user_id:string;revision:number;
  editor_json:unknown;created_at:Date;updated_at:Date;expires_at:Date;db_now:Date;same_payload?:boolean
};
class FakePg{
  now=new Date('2026-11-11T12:00:00.000Z');
  records=new Map<string,Stored>();
  calls:Array<{sql:string;args:unknown[]}>= [];
  auditActions:string[]=[];
  discardedIds=new Set<string>();
  createdIds=new Set<string>();
  shopRoles=new Map<string,'OWNER'|'CASHIER'>();
  constructor(){
    this.shopRoles.set(shopA+':'+cashierA,'CASHIER');
    this.shopRoles.set(shopA+':'+cashierB,'CASHIER');
    this.shopRoles.set(shopA+':'+owner,'OWNER');
    this.shopRoles.set(shopB+':'+cashierA,'CASHIER');
  }
  row(shopId:string,id:string){return this.records.get(shopId+':'+id);}
  tx():PoolClient{return {query:this.query.bind(this)} as unknown as PoolClient;}
  async query(sql:string,args:unknown[]=[]){
    this.calls.push({sql,args});
    const shop=String(args[0]??''),id=String(args[1]??'');
    const ok=(rows:unknown[])=>({rows,rowCount:rows.length});
    if(sql.includes('JOIN memberships m ON m.shop_id=s.id')){
      const role=this.shopRoles.get(shop+':'+id);
      return ok(role?[{role,active:true,active_until:new Date('2099-01-01'),
        subscription_mode:'ONGOING',subscription_disabled_at:null}]:[]);
    }
    if(sql.includes('pg_advisory_xact_lock'))return ok([{pg_advisory_xact_lock:null}]);
    if(sql.startsWith('INSERT INTO audit_events')){
      this.auditActions.push(String(args[2]));
      if(args[2]==='HELD_CART_DISCARDED')this.discardedIds.add(shop+':'+String(args[3]));
      if(args[2]==='HELD_CART_CREATED')this.createdIds.add(shop+':'+String(args[3]));
      return ok([]);
    }
    if(sql.includes('FROM audit_events WHERE shop_id=$1 AND target_id=$2'))
      return ok(this.discardedIds.has(shop+':'+id)?[{action:'HELD_CART_DISCARDED'}]:
        this.createdIds.has(shop+':'+id)?[{action:'HELD_CART_CREATED'}]:[]);
    if(sql.startsWith('SELECT count(*)::text')){
      return ok([{active_count:String([...this.records.values()].filter(row=>row.shop_id===shop&&
        row.owner_user_id===id&&row.expires_at>this.now).length)}]);
    }
    if(sql.startsWith('INSERT INTO commerce_held_carts')){
      const key=shop+':'+id;
      if(this.records.has(key))return ok([]);
      const now=new Date(this.now),expires=new Date(now.getTime()+Number(args[4])*3_600_000);
      const r:Stored={shop_id:shop,id,owner_user_id:String(args[2]),
        revision:1,editor_json:JSON.parse(String(args[3])),created_at:now,
        updated_at:now,expires_at:expires,db_now:now};
      this.records.set(key,r);return ok([{...r}]);
    }
    if(sql.includes('editor_json=$3::jsonb AS same_payload')){
      const r=this.row(shop,id);
      return ok(r?[{...r,same_payload:JSON.stringify(r.editor_json)===String(args[2])}]:[]);
    }
    if(sql.startsWith('SELECT')&&sql.includes('FROM commerce_held_carts WHERE shop_id=$1 AND id=$2')){
      const r=this.row(shop,id);return ok(r?[{...r,db_now:new Date(this.now)}]:[]);
    }
    if(sql.includes('FROM commerce_held_carts')&&sql.includes('ORDER BY updated_at DESC')){
      const role=String(args[1]),user=String(args[2]);
      return ok([...this.records.values()].filter(r=>r.shop_id===shop&&r.expires_at>this.now&&
        (role==='OWNER'||r.owner_user_id===user)).map(r=>({...r,db_now:new Date(this.now)})));
    }
    if(sql.startsWith('UPDATE commerce_held_carts')){
      const r=this.row(shop,id);
      if(!r||r.revision!==args[2]||r.expires_at<=this.now)return ok([]);
      r.editor_json=JSON.parse(String(args[3]));r.revision++;r.updated_at=new Date(this.now);
      return ok([{...r,db_now:new Date(this.now)}]);
    }
    if(sql.startsWith('DELETE FROM commerce_held_carts')){
      const r=this.row(shop,id);
      if(!r||r.revision!==args[2]||r.expires_at<=this.now)return ok([]);
      this.records.delete(shop+':'+id);return ok([{id}]);
    }
    throw new Error('FakePg does not implement '+sql);
  }
}
const rejects=async(p:Promise<unknown>,code:string)=>{
  await assert.rejects(p,(error:unknown)=>
    (error instanceof HeldCartError&&error.code===code)||
    ((error as {code?:string})?.code===code));
};

test('G12 create is nonfinancial, has 7-day expiry, audit once, same ID retry',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),draftId=randomUUID(),payload=editor();
  const created=await createDurableHeldCart(pg.tx(),a,draftId,payload);
  assert.equal(created.replayed,false);
  assert.equal(created.draft.revision,1);
  assert.equal(created.draft.postingAllowed,false);
  assert.equal(created.draft.financialState,'DRAFT_ONLY');
  assert.equal(new Date(created.draft.expiresAt).getTime()-pg.now.getTime(),7*86_400_000);
  const replay=await createDurableHeldCart(pg.tx(),a,draftId,payload);
  assert.equal(replay.replayed,true);
  assert.deepEqual(pg.auditActions,['HELD_CART_CREATED']);
  assert.equal(pg.records.size,1);
  assert.ok(pg.calls.some(x=>x.sql.includes('pg_advisory_xact_lock')));
});

test('G12 wrong-shop and other cashier IDs cannot be read, edited or listed',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),b=actor(cashierB,'CASHIER');
  const id=randomUUID();await createDurableHeldCart(pg.tx(),a,id,editor());
  await rejects(readDurableHeldCart(pg.tx(),actor(cashierA,'CASHIER',shopB),id),'DRAFT_NOT_FOUND');
  await rejects(readDurableHeldCart(pg.tx(),b,id),'DRAFT_NOT_FOUND');
  await rejects(updateDurableHeldCart(pg.tx(),b,id,1,editor()),'DRAFT_NOT_FOUND');
  await rejects(discardDurableHeldCart(pg.tx(),b,id,1),'DRAFT_NOT_FOUND');
  assert.equal((await listDurableHeldCarts(pg.tx(),b)).length,0);
  assert.equal((await listDurableHeldCarts(pg.tx(),actor(owner,'OWNER'))).length,1);
});

test('G12 stale second-device edit cannot silently overwrite revision 2',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),id=randomUUID();
  await createDurableHeldCart(pg.tx(),a,id,editor());
  const firstPayload=editor(),first=await updateDurableHeldCart(pg.tx(),a,id,1,firstPayload);
  assert.equal(first.revision,2);
  await rejects(updateDurableHeldCart(pg.tx(),a,id,1,editor()),'DRAFT_STALE_VERSION');
  const remote=await readDurableHeldCart(pg.tx(),a,id);
  assert.deepEqual(remote.editor,firstPayload);
  assert.deepEqual(pg.auditActions,['HELD_CART_CREATED','HELD_CART_UPDATED']);
  assert.ok(pg.calls.some(x=>x.sql.includes('revision=$3 AND expires_at>clock_timestamp()')));
});

test('G12 owner edit is permitted, while cashier must refresh after owner revision',async()=>{
  const pg=new FakePg(),id=randomUUID(),a=actor(cashierA,'CASHIER');
  await createDurableHeldCart(pg.tx(),a,id,editor());
  const updated=await updateDurableHeldCart(pg.tx(),actor(owner,'OWNER'),id,1,editor());
  assert.equal(updated.ownerUserId,cashierA);
  await rejects(discardDurableHeldCart(pg.tx(),a,id,1),'DRAFT_STALE_VERSION');
});

test('G12 discard is revision-protected and never writes a financial table',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),id=randomUUID();
  await createDurableHeldCart(pg.tx(),a,id,editor());
  assert.deepEqual(await discardDurableHeldCart(pg.tx(),a,id,1),
    {discarded:true,draftId:id,revision:1});
  await rejects(readDurableHeldCart(pg.tx(),a,id),'DRAFT_NOT_FOUND');
  assert.deepEqual(pg.auditActions,['HELD_CART_CREATED','HELD_CART_DISCARDED']);
  const allSql=pg.calls.map(x=>x.sql.toLowerCase()).join('\n');
  assert.doesNotMatch(allSql,/\b(insert into|update|delete from)\s+(?:invoices|invoice_payments|stock_movements|refund_records|invoice_lines|catalog_products)\b/);
});

test('G15 terminal discard audit fences exact UUID replay after a lost ACK',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),id=randomUUID(),body=editor();
  await createDurableHeldCart(pg.tx(),a,id,body);
  await discardDurableHeldCart(pg.tx(),actor(owner,'OWNER'),id,1);
  await rejects(createDurableHeldCart(pg.tx(),a,id,body),'DRAFT_ID_DISCARDED');
  assert.equal(pg.records.size,0);
  assert.deepEqual(pg.auditActions,['HELD_CART_CREATED','HELD_CART_DISCARDED']);
  assert.equal(pg.discardedIds.has(shopA+':'+id),true);
});
test('G15 created-audit terminal fence denies recycled UUID after retention removes row',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),id=randomUUID(),body=editor();
  await createDurableHeldCart(pg.tx(),a,id,body);
  pg.records.delete(shopA+':'+id); // emulate authorized retention purge, not explicit discard
  await rejects(createDurableHeldCart(pg.tx(),a,id,body),'DRAFT_ID_RETIRED');
  assert.equal(pg.records.size,0);
});
test('G12 at exact 7-day expiry cannot read, edit, discard or list',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),id=randomUUID();
  await createDurableHeldCart(pg.tx(),a,id,editor());
  pg.now=new Date(pg.now.getTime()+7*86_400_000);
  await rejects(readDurableHeldCart(pg.tx(),a,id),'DRAFT_EXPIRED');
  await rejects(updateDurableHeldCart(pg.tx(),a,id,1,editor()),'DRAFT_EXPIRED');
  await rejects(discardDurableHeldCart(pg.tx(),actor(owner,'OWNER'),id,1),'DRAFT_EXPIRED');
  assert.equal((await listDurableHeldCarts(pg.tx(),a)).length,0);
});

test('G12 5-item quota and changed-payload duplicate ID reject',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER');
  for(let i=0;i<5;i++)await createDurableHeldCart(pg.tx(),a,randomUUID(),editor());
  await rejects(createDurableHeldCart(pg.tx(),a,randomUUID(),editor()),'DRAFT_LIMIT_REACHED');
  assert.equal(pg.records.size,5);
  const id=[...pg.records.values()][0].id;
  await rejects(createDurableHeldCart(pg.tx(),a,id,editor()),'DRAFT_ID_COLLISION');
});

test('G12 forged payment fields are rejected before SQL operation',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER');
  await assert.rejects(createDurableHeldCart(pg.tx(),a,randomUUID(),
    {...editor(),invoiceId:randomUUID(),paidMinor:999}));
  assert.equal(pg.records.size,0);
  assert.equal(pg.calls.length,0);
});

test('G12 session role cannot be upgraded without fresh DB membership',async()=>{
  const pg=new FakePg();pg.shopRoles.set(shopA+':'+cashierA,'OWNER');
  await rejects(createDurableHeldCart(pg.tx(),actor(cashierA,'CASHIER'),randomUUID(),editor()),'FORBIDDEN');
  assert.equal(pg.records.size,0);
});

test('G12 lists only authorized drafts scoped by active shop identity',async()=>{
  const pg=new FakePg(),a=actor(cashierA,'CASHIER'),b=actor(cashierA,'CASHIER',shopB);
  await createDurableHeldCart(pg.tx(),a,randomUUID(),editor());
  await createDurableHeldCart(pg.tx(),b,randomUUID(),editor());
  assert.equal((await listDurableHeldCarts(pg.tx(),a)).length,1);
  assert.equal((await listDurableHeldCarts(pg.tx(),b)).length,1);
  assert.ok(pg.calls.some(x=>x.sql.includes('WHERE shop_id=$1 AND expires_at>clock_timestamp()')));
});
