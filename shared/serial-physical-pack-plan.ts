/**
 * SERIAL-P0: deterministic physical membership planning only.
 * This module never writes stock, serial custody, money or location rows.
 * Persistence must be posted within the existing canonical scopedTx,
 * with an immutable source event and verified G16 branch custody.
 */
import {planPackReclassification} from './physical-pack-allocations.js';
export type PackContainerKind='CARTON'|'BOX';
export type PackContainer={
  id:string;shopId:string;productId:string;locationId:string;
  receiptLineId:string;batchKey:string|null;expiryDate:string|null;
  kind:PackContainerKind;state:'SEALED'|'OPEN';capacity:number;
  parentCartonId:string|null;
};
export type PackPiece={
  unitId:string;serialKey:string;shopId:string;productId:string;
  locationId:string;receiptLineId:string;batchKey:string|null;
  expiryDate:string|null;boxId:string|null;
  state:'AVAILABLE'|'ALLOCATED'|'DELIVERED'|'RETURN_QUARANTINE'|'RETURN_NONSTOCK'|'SUPPLIER_RETURNED';
};
export type SerialPackSnapshot={
  shopId:string;productId:string;locationId:string;
  containers:readonly PackContainer[];pieces:readonly PackPiece[];
};
export type SerialPackOperation=
  |{kind:'OPEN_CARTON';containerId:string}
  |{kind:'OPEN_BOX';containerId:string}
  |{kind:'REPACK_CARTON';containerId:string;boxIds:readonly string[]}
  |{kind:'REPACK_BOX';containerId:string;unitIds:readonly string[]};
export type SerialPackPlan={
  before:SerialPackSnapshot;after:SerialPackSnapshot;
  kind:SerialPackOperation['kind'];containerId:string;
  affectedContainerIds:readonly string[];affectedUnitIds:readonly string[];
  canonicalStockDelta:'0';
};
export class SerialPackInvariantError extends Error{
  constructor(public readonly code:string){super(code);}
}
function deny(code:string):never{throw new SerialPackInvariantError(code);}
function keyOf(piece:PackPiece):string{
  return piece.serialKey.trim().toUpperCase();
}
function sameSource(
  a:Pick<PackPiece,'shopId'|'productId'|'locationId'|'receiptLineId'|'batchKey'|'expiryDate'>,
  b:Pick<PackContainer,'shopId'|'productId'|'locationId'|'receiptLineId'|'batchKey'|'expiryDate'>
):boolean{
  return a.shopId===b.shopId&&a.productId===b.productId&&
    a.locationId===b.locationId&&a.receiptLineId===b.receiptLineId&&
    a.batchKey===b.batchKey&&a.expiryDate===b.expiryDate;
}
function uniqueIds(ids:readonly string[],length:number,code:string){
  if(ids.length!==length||ids.some(id=>!id)||new Set(ids).size!==ids.length)deny(code);
}
function sorted(ids:readonly string[]):string[]{return [...ids].sort();}
function immutableSnapshot(source:SerialPackSnapshot):SerialPackSnapshot{
  return Object.freeze({
    shopId:source.shopId,productId:source.productId,locationId:source.locationId,
    containers:Object.freeze(source.containers.map(c=>Object.freeze({...c}))),
    pieces:Object.freeze(source.pieces.map(p=>Object.freeze({...p})))
  });
}
function verify(snapshot:SerialPackSnapshot):void{
  if(!snapshot.shopId||!snapshot.productId||!snapshot.locationId)
    deny('SERIAL_PACK_SCOPE_MISSING');
  const containers=new Map<string,PackContainer>();
  const pieces=new Map<string,PackPiece>();
  const serialKeys=new Set<string>();
  for(const c of snapshot.containers){
    if(!c.id||containers.has(c.id)||!Number.isSafeInteger(c.capacity)||c.capacity<1)
      deny('SERIAL_PACK_CONTAINER_INVALID');
    if(c.shopId!==snapshot.shopId||c.productId!==snapshot.productId||
       c.locationId!==snapshot.locationId||!c.receiptLineId)
      deny('SERIAL_PACK_CONTAINER_SCOPE');
    if(c.kind==='CARTON'&&c.parentCartonId!==null)
      deny('SERIAL_PACK_CARTON_PARENT_INVALID');
    containers.set(c.id,c);
  }
  for(const p of snapshot.pieces){
    const serial=keyOf(p);
    if(!p.unitId||!serial||pieces.has(p.unitId)||serialKeys.has(serial))
      deny('SERIAL_PACK_DUPLICATE_UNIT');
    if(p.shopId!==snapshot.shopId||p.productId!==snapshot.productId||
       p.locationId!==snapshot.locationId||!p.receiptLineId)
      deny('SERIAL_PACK_PIECE_SCOPE');
    pieces.set(p.unitId,p);serialKeys.add(serial);
  }
  for(const c of snapshot.containers){
    if(c.kind==='BOX'){
      if(c.parentCartonId!==null){
        const parent=containers.get(c.parentCartonId);
        if(!parent||parent.kind!=='CARTON'||parent.state!=='SEALED'||
           c.state!=='SEALED'||!sameSource(c,parent))
          deny('SERIAL_PACK_PARENT_PROVENANCE');
      }
      const assigned=snapshot.pieces.filter(p=>p.boxId===c.id);
      if(c.state==='SEALED'){
        if(assigned.length!==c.capacity||assigned.some(p=>p.state!=='AVAILABLE'||!sameSource(p,c)))
          deny('SERIAL_PACK_BOX_CONTENTS');
      }else if(assigned.length!==0)deny('SERIAL_PACK_OPEN_BOX_NOT_EMPTY');
    }else{
      const children=snapshot.containers.filter(x=>x.parentCartonId===c.id);
      if(c.state==='SEALED'){
        if(children.length!==c.capacity||children.some(x=>x.kind!=='BOX'||x.state!=='SEALED'))
          deny('SERIAL_PACK_CARTON_CONTENTS');
      }else if(children.length!==0)deny('SERIAL_PACK_OPEN_CARTON_NOT_EMPTY');
    }
  }
  for(const p of snapshot.pieces){
    if(p.boxId===null)continue;
    const box=containers.get(p.boxId);
    if(!box||box.kind!=='BOX'||box.state!=='SEALED'||!sameSource(p,box))
      deny('SERIAL_PACK_ORPHAN_PIECE');
  }
}
export function assertSerialPackSnapshot(snapshot:SerialPackSnapshot):void{verify(snapshot);}
export function assertLooseSerialSaleable(snapshot:SerialPackSnapshot,unitId:string):void{
  verify(snapshot);
  const p=snapshot.pieces.find(x=>x.unitId===unitId);
  if(!p||p.state!=='AVAILABLE'||p.boxId!==null)
    deny('SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
}
/** The caller must persist both snapshots and each affected ID atomically. */
export function planSerialPackOperation(
  source:SerialPackSnapshot,operation:SerialPackOperation
):SerialPackPlan{
  verify(source);
  const containers=source.containers.map(x=>({...x}));
  const pieces=source.pieces.map(x=>({...x}));
  const container=containers.find(x=>x.id===operation.containerId);
  if(!container)deny('SERIAL_PACK_CONTAINER_MISSING');
  let affectedContainers:string[]=[container.id];
  let affectedUnits:string[]=[];
  if(operation.kind==='OPEN_CARTON'){
    if(container.kind!=='CARTON'||container.state!=='SEALED')
      deny('SERIAL_PACK_CARTON_NOT_SEALED');
    const boxes=containers.filter(x=>x.parentCartonId===container.id);
    affectedContainers=[container.id,...boxes.map(x=>x.id)];
    affectedUnits=pieces.filter(x=>boxes.some(b=>b.id===x.boxId)).map(x=>x.unitId);
    container.state='OPEN';
    for(const box of boxes)box.parentCartonId=null;
  }else if(operation.kind==='OPEN_BOX'){
    if(container.kind!=='BOX'||container.state!=='SEALED'||container.parentCartonId!==null)
      deny('SERIAL_PACK_BOX_NOT_ACCESSIBLE');
    const assigned=pieces.filter(x=>x.boxId===container.id);
    affectedUnits=assigned.map(x=>x.unitId);
    container.state='OPEN';
    for(const p of assigned)p.boxId=null;
  }else if(operation.kind==='REPACK_BOX'){
    if(container.kind!=='BOX'||container.state!=='OPEN'||container.parentCartonId!==null)
      deny('SERIAL_PACK_REPACK_BOX_NOT_OPEN');
    uniqueIds(operation.unitIds,container.capacity,'SERIAL_PACK_REPACK_PIECE_COUNT');
    const selected=pieces.filter(p=>operation.unitIds.includes(p.unitId));
    if(selected.length!==container.capacity||selected.some(p=>p.boxId!==null||
       p.state!=='AVAILABLE'||!sameSource(p,container)))
      deny('SERIAL_PACK_REPACK_SOURCE_MISMATCH');
    for(const p of selected)p.boxId=container.id;
    affectedUnits=selected.map(x=>x.unitId);
    container.state='SEALED';
  }else{
    if(container.kind!=='CARTON'||container.state!=='OPEN')
      deny('SERIAL_PACK_REPACK_CARTON_NOT_OPEN');
    uniqueIds(operation.boxIds,container.capacity,'SERIAL_PACK_REPACK_BOX_COUNT');
    const selected=containers.filter(x=>operation.boxIds.includes(x.id));
    if(selected.length!==container.capacity||selected.some(x=>x.kind!=='BOX'||
       x.state!=='SEALED'||x.parentCartonId!==null||!sameSource(x,container)))
      deny('SERIAL_PACK_REPACK_SOURCE_MISMATCH');
    for(const box of selected)box.parentCartonId=container.id;
    affectedContainers=[container.id,...selected.map(x=>x.id)];
    affectedUnits=pieces.filter(x=>selected.some(b=>b.id===x.boxId)).map(x=>x.unitId);
    container.state='SEALED';
  }
  const after:SerialPackSnapshot={shopId:source.shopId,productId:source.productId,
    locationId:source.locationId,containers,pieces};
  verify(after);
  uniqueIds(affectedUnits,affectedUnits.length,'SERIAL_PACK_AFFECTED_UNITS_DUPLICATED');
  // Neither physical units nor original receipt/serial identities may be created or lost.
  if(after.pieces.length!==source.pieces.length||
     sorted(after.pieces.map(x=>x.unitId)).join('|')!==sorted(source.pieces.map(x=>x.unitId)).join('|'))
    deny('SERIAL_PACK_STOCK_CONSERVATION');
  // Reuse the original MUS pack reclassification engine on the EXACT affected
  // physical units; no aggregate shadow allocation and no invented unit IDs.
  // Opening a carton exposes its sealed boxes, not loose pieces. Compose
  // original OPEN/REPACK arithmetic for that real intermediate classification.
  const classify=(qty:number,kind:'OPEN'|'REPACK')=>{
    const factor=String(qty),opening=kind==='OPEN';
    const result=planPackReclassification({kind,packCount:'1',state:{
      physicalBaseUnits:factor,reservedBaseUnits:'0',baseUnitsPerSealedPack:factor,
      sealedPackCount:opening?'1':'0',looseBaseUnits:opening?'0':factor}});
    return BigInt(result.looseBaseDelta);
  };
  const opening=operation.kind==='OPEN_BOX'||operation.kind==='OPEN_CARTON';
  let expectedLooseDelta=classify(affectedUnits.length,opening?'OPEN':'REPACK');
  if(container.kind==='CARTON'){
    const affectedBoxes=containers.filter(c=>c.kind==='BOX'&&affectedContainers.includes(c.id));
    for(const box of affectedBoxes)
      expectedLooseDelta+=classify(box.capacity,opening?'REPACK':'OPEN');
  }
  const actualLoose=(snapshot:SerialPackSnapshot)=>BigInt(snapshot.pieces.filter(
    p=>affectedUnits.includes(p.unitId)&&p.boxId===null).length);
  if(actualLoose(after)-actualLoose(source)!==expectedLooseDelta)
    deny('SERIAL_PACK_MUS_RECLASSIFICATION_MISMATCH');
  return Object.freeze({
    before:immutableSnapshot(source),after:immutableSnapshot(after),
    kind:operation.kind,containerId:container.id,
    affectedContainerIds:Object.freeze(sorted(affectedContainers)),
    affectedUnitIds:Object.freeze(sorted(affectedUnits)),canonicalStockDelta:'0' as const
  });
}
