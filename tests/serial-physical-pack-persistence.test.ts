import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
  capturePhysicalSerialPackReceiptTx,executePersistedSerialPackOperationTx,
  type ExplicitSerialPackReceipt
} from '../src/commerce/serial-physical-pack-persistence.js';
import {planSerialPackOperation,type PackContainer,type PackPiece} from '../shared/serial-physical-pack-plan.js';

const shop=randomUUID(),product=randomUUID(),location=randomUUID(),
  owner=randomUUID(),receipt=randomUUID(),carton=randomUUID(),
  box=randomUUID(),unitA=randomUUID(),unitB=randomUUID();
const actor={id:owner,shopId:shop,role:'OWNER' as const};
const serials=['IMEI-P0-ALPHA','IMEI-P0-BETA'];
const auth={sessionHash:'f'.repeat(64),authorityEpoch:'1'};
const loosePack:ExplicitSerialPackReceipt={
  locationId:location,cartons:[],boxes:[],looseSerialNumbers:[...serials]
};
const originalPack:ExplicitSerialPackReceipt={
  locationId:location,cartons:[{id:carton,boxes:[{id:box,serialNumbers:[...serials]}]}],
  boxes:[],looseSerialNumbers:[]
};
const membership={role:'OWNER',active:true,invite_revoked_at:null,
  subscription_mode:'ONGOING',active_until:new Date(Date.now()+1000000),
  subscription_disabled_at:null};
class StubTx{
  writes:string[]=[];
  g16Active=false;locationActive=true;serialAvailable=true;seen=false;
  eventHash='';
  snapshot={
    containers:[
      {id:carton,shopId:shop,productId:product,locationId:location,
        receiptLineId:receipt,batchKey:null,expiryDate:null,
        kind:'CARTON' as const,state:'SEALED' as const,
        capacity:1,parentCartonId:null},
      {id:box,shopId:shop,productId:product,locationId:location,
        receiptLineId:receipt,batchKey:null,expiryDate:null,
        kind:'BOX' as const,state:'SEALED' as const,
        capacity:2,parentCartonId:carton}
    ] as PackContainer[],
    pieces:serials.map((s,i)=>({
      shopId:shop,productId:product,locationId:location,
      receiptLineId:receipt,batchKey:null,expiryDate:null,
      unitId:i===0?unitA:unitB,serialKey:s,boxId:box,
      state:'AVAILABLE' as const
    })) as PackPiece[]
  };
  async query(sql:string,args:any[]=[]):Promise<any>{
    const rows=(value:any[])=>({rows:value,rowCount:value.length});
    if(sql.includes('FROM memberships m JOIN shops'))return rows([membership]);
    if(sql.includes('FROM purchase_receipt_lines'))return rows([{received_base_units:'2'}]);
    if(sql.includes('FROM catalog_products')&&sql.includes('FOR UPDATE'))
      return rows([{track_stock:true,unit_code:'PCS'}]);
    if(sql.includes('FROM electronics_product_profiles'))return rows([{serial_tracking_enabled:true}]);
    if(sql.includes("to_regclass('public.electronics_serial_pack_containers')"))
      return rows([{ready:true}]);
    if(sql.includes('FROM inventory_locations'))return rows([{active:this.locationActive}]);
    if(sql.includes('electronics_pack_lock_source')){
      if(!this.locationActive)throw Error('SERIAL_PACK_LOCATION_NOT_ACTIVE');
      if(args[2]===true&&!this.g16Active)throw Error('SERIAL_PACK_ORIGINAL_G16_GRN_REQUIRED');
      if(args[2]===false&&this.g16Active)throw Error('PACK_G16_LOCATION_WRITER_REQUIRED');
      return rows([{electronics_pack_lock_source:null}]);
    }
    if(sql.includes('FROM g16_shop_authority'))return rows([{mode:this.g16Active?'ACTIVE':'LEGACY'}]);
    if(sql.includes('FROM electronics_serial_units')&&sql.includes('receipt_line_id=$3'))
      return rows(this.serialAvailable ?[
        {id:unitA,serial_key:serials[0],state:'AVAILABLE'},
        {id:unitB,serial_key:serials[1],state:'AVAILABLE'}]:[]);
    if(sql.includes('FROM electronics_serial_pack_events')&&sql.includes('idempotency_key=$2'))
      return rows([]);
    if(sql.includes('FROM electronics_serial_pack_containers')&&sql.includes('FOR UPDATE'))
      return rows(this.snapshot.containers.map(x=>({...x})));
    if(sql.includes('FROM electronics_serial_pack_memberships m')&&sql.includes('FOR UPDATE'))
      return rows(this.snapshot.pieces.map(x=>({...x})));
    if(sql.includes('public.electronics_pack_post_original_sealed_grn')){
      this.writes.push('RESTRICTED_SEALED_GRN');return rows([{event_id:args[7]}]);
    }
    if(sql.includes('public.electronics_pack_apply_operation')){
      if(!this.g16Active)throw Object.assign(Error('SERIAL_PACK_AUTHORITY_STALE'),{code:'42501'});
      const kind=args[6],containerId=args[7];
      const command=kind==='REPACK_BOX'?{kind,containerId,unitIds:args[8]}:kind==='REPACK_CARTON'?{kind,containerId,boxIds:args[8]}:{kind,containerId};
      const plan=planSerialPackOperation({shopId:shop,productId:product,locationId:location,...this.snapshot},command);
      this.snapshot={containers:plan.after.containers.map(x=>({...x})),pieces:plan.after.pieces.map(x=>({...x}))};
      this.writes.push('RESTRICTED_OPERATION');
      return rows([{outcome:{eventId:randomUUID(),plan,replayed:false}}]);
    }
    if(sql.includes('public.electronics_pack_post_original_loose_grn')){
      this.writes.push('RESTRICTED_GRN');
      return rows([{event_id:args[7]}]);
    }
    if(sql.includes('INSERT INTO electronics_serial_pack_events')){
      this.writes.push('EVENT');
      return rows([]);
    }
    if(sql.includes('INSERT INTO electronics_serial_pack_containers')){
      this.writes.push('CONTAINER');
      return rows([{id:args[1]}]);
    }
    if(sql.includes('INSERT INTO electronics_serial_pack_memberships')){
      this.writes.push('MEMBERSHIP');
      return rows([{unit_id:args[1]}]);
    }
    if(sql.includes('UPDATE electronics_serial_pack_containers')){
      this.writes.push('UPDATE_CONTAINER');
      const x=this.snapshot.containers.find(v=>v.id===args[2]);
      if(!x||x.state!==args[7]||x.parentCartonId!==args[8])return rows([]);
      x.state=args[3];x.parentCartonId=args[4];
      return rows([{id:x.id}]);
    }
    if(sql.includes('UPDATE electronics_serial_pack_memberships')){
      this.writes.push('UPDATE_MEMBER');
      const x=this.snapshot.pieces.find(v=>v.unitId===args[2]);
      if(!x||x.boxId!==args[6])return rows([]);
      x.boxId=args[3];
      return rows([{unit_id:x.unitId}]);
    }
    throw new Error('UNEXPECTED_SERIAL_PACK_SQL '+sql.slice(0,100));
  }
}
const withFlag=async(fn:()=>Promise<void>)=>{
  const prior=process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED;
  process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED='true';
  try{await fn();}finally{
    if(prior===undefined)delete process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED;
    else process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED=prior;
  }
};
test('exact loose GRN serials use only restricted original-source SQL, not direct metadata DML',async()=>{
  await withFlag(async()=>{
    const tx=new StubTx();tx.g16Active=true;
    const response=await capturePhysicalSerialPackReceiptTx(tx as never,shop,product,receipt,serials,loosePack,owner,auth);
    assert.equal(response.containers,0);
    assert.equal(response.pieces,2);
    assert.deepEqual(tx.writes,['RESTRICTED_GRN']);
  });
});
test('sealed GRN uses restricted container writer only',async()=>{
  await withFlag(async()=>{
    const tx=new StubTx();tx.g16Active=true;
    const result=await capturePhysicalSerialPackReceiptTx(tx as never,shop,product,receipt,serials,originalPack,owner,auth);
    assert.equal(result.containers,2);assert.equal(result.pieces,2);
    assert.deepEqual(tx.writes,['RESTRICTED_SEALED_GRN']);
  });
});
test('a missing / foreign / duplicated physical IMEI fails before any write',async()=>{
  await withFlag(async()=>{
    for(const bad of [
      {...originalPack,cartons:[{id:carton,boxes:[{id:box,serialNumbers:[serials[0],serials[0]]}]}]},
      {...originalPack,cartons:[{id:carton,boxes:[{id:box,serialNumbers:['OTHER-IMEI',serials[1]]}]}]}
    ]){
      const tx=new StubTx();tx.g16Active=true;
      await assert.rejects(capturePhysicalSerialPackReceiptTx(tx as never,shop,product,receipt,serials,{...bad,cartons:[],boxes:[],looseSerialNumbers:bad.cartons[0].boxes[0].serialNumbers},owner,auth));
      assert.equal(tx.writes.length,0);
    }
    const tx=new StubTx();tx.g16Active=true;tx.locationActive=false;
    await assert.rejects(capturePhysicalSerialPackReceiptTx(tx as never,shop,product,receipt,serials,loosePack,owner,auth),
      /SERIAL_PACK_LOCATION_NOT_ACTIVE/);
    assert.equal(tx.writes.length,0);
  });
});
test('OPEN_CARTON / OPEN_BOX / REPACK_BOX / REPACK_CARTON persist zero-stock-delta exact piece changes',async()=>{
  await withFlag(async()=>{
    const tx=new StubTx();tx.g16Active=true;
    const run=async(kind:any,containerId:string,extra:any={})=>
      executePersistedSerialPackOperationTx(tx as never,actor as never,product,{
        kind,containerId,locationId:location,idempotencyKey:'serial-pack-'+randomUUID(),...extra
      },{...auth,reason:'Synthetic pack operation'});
    const a=await run('OPEN_CARTON',carton);
    assert.equal(a.plan.canonicalStockDelta,'0');
    assert.equal(tx.snapshot.containers[1].parentCartonId,null);
    const b=await run('OPEN_BOX',box);
    assert.equal(b.plan.affectedUnitIds.length,2);
    assert.equal(tx.snapshot.pieces[0].boxId,null);
    const c=await run('REPACK_BOX',box,{unitIds:[unitA,unitB]});
    assert.equal(c.plan.canonicalStockDelta,'0');
    const d=await run('REPACK_CARTON',carton,{boxIds:[box]});
    assert.equal(d.plan.canonicalStockDelta,'0');
    assert.equal(tx.snapshot.containers[0].state,'SEALED');
    assert.equal(tx.snapshot.containers[1].parentCartonId,carton);
    assert.deepEqual(tx.snapshot.pieces.map(p=>p.unitId).sort(),[unitA,unitB].sort());
    assert.equal(tx.writes.filter(x=>x==='RESTRICTED_OPERATION').length,4);
    assert.ok(!tx.writes.some(x=>x.includes('STOCK')));
  });
});
test('pack mutation without transaction session proof fails closed',async()=>{
  await withFlag(async()=>{
    const tx=new StubTx();tx.g16Active=true;
    await assert.rejects(
      executePersistedSerialPackOperationTx(tx as never,actor as never,product,{
        kind:'OPEN_CARTON',containerId:carton,locationId:location,
        idempotencyKey:'serial-active-guard-00001'
      }),/SERIAL_PACK_TRUSTED_WRITER_REQUIRED/);
    assert.equal(tx.writes.length,0);
  });
});
