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
  state:'AVAILABLE'|'ALLOCATED'|'DELIVERED'|'RETURN_QUARANTINE'|'RETURN_NONSTOCK'|'SUPPLIER_RETURNED'|'TRANSFER_LOST'|'STOCK_DISPOSED';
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
function verify(snapshot:SerialPackSnapshot,allowCustodiedSealed=false):void{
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
        if(assigned.length!==c.capacity||assigned.some(p=>!sameSource(p,c))||
           // A whole-pack transfer loss deliberately retains the original sealed membership.
           // It is valid history, not available stock. Mixed member states still fail closed.
           (allowCustodiedSealed?(!['AVAILABLE','ALLOCATED','DELIVERED','SUPPLIER_RETURNED','RETURN_NONSTOCK','TRANSFER_LOST'].includes(assigned[0]?.state)||
             assigned.some(p=>p.state!==assigned[0].state)):assigned.some(p=>p.state!=='AVAILABLE')))
          deny('SERIAL_PACK_BOX_CONTENTS');
      }else if(assigned.length!==0)deny('SERIAL_PACK_OPEN_BOX_NOT_EMPTY');
    }else{
      const children=snapshot.containers.filter(x=>x.parentCartonId===c.id);
      if(c.state==='SEALED'){
        if(children.length!==c.capacity||children.some(x=>x.kind!=='BOX'||x.state!=='SEALED'))
          deny('SERIAL_PACK_CARTON_CONTENTS');
        if(allowCustodiedSealed){
          const ids=new Set(children.map(x=>x.id));
          const members=snapshot.pieces.filter(p=>p.boxId!==null&&ids.has(p.boxId));
          if(members.some(p=>p.state!==members[0]?.state))deny('SERIAL_PACK_CARTON_CONTENTS');
        }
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
export function assertSerialPackSnapshot(snapshot:SerialPackSnapshot):void{verify(snapshot,true);}
export function assertLooseSerialSaleable(snapshot:SerialPackSnapshot,unitId:string):void{
  verify(snapshot,true);
  const p=snapshot.pieces.find(x=>x.unitId===unitId);
  if(!p||p.state!=='AVAILABLE'||p.boxId!==null)
    deny('SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
}
/** The caller must persist both snapshots and each affected ID atomically. */
export function planSerialPackOperation(
  source:SerialPackSnapshot,operation:SerialPackOperation
):SerialPackPlan{
  verify(source,true);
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
  if(source.pieces.some(p=>affectedUnits.includes(p.unitId)&&p.state!=='AVAILABLE'))
    deny('SERIAL_PACK_SERIAL_NOT_AVAILABLE');
  verify(after,true);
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

/** A server-resolved selling line. A physical pack ID is not a catalog barcode.
 * The caller must resolve kind/factor from the original selling-unit authority,
 * then lock the product and exact membership in the original checkout Tx.
 * This planner only derives immutable selection evidence; it never posts custody.
 */
export type SerialPackSellingLine={
  lineId:string;
  kind:'PIECE'|PackContainerKind;
  quantity:number;
  baseFactor:number;
  physicalIds:readonly string[];
};
export type SerialPackSaleGroup={
  physicalId:string;
  receiptLineId:string;batchKey:string|null;expiryDate:string|null;
  containerIds:readonly string[];
  unitIds:readonly string[];
  serialKeys:readonly string[];
};
export type SerialPackSaleLine=Readonly<{
  lineId:string;kind:SerialPackSellingLine['kind'];quantity:number;baseFactor:number;
  shopId:string;productId:string;locationId:string;
  basePieces:number;groups:readonly Readonly<SerialPackSaleGroup>[];
}>;
/** Reject overlapping carton/box/piece selections across the entire transaction.
 * The input is one complete original shop/product/location snapshot.
 */
export function planExactSerialPackSale(
  source:SerialPackSnapshot,lines:readonly SerialPackSellingLine[]
):readonly SerialPackSaleLine[]{
  // Structurally intact previously reserved/sold packs can coexist with new
  // available packs. Do not consider them selectable or relax reclassification.
  verify(source,true);
  if(lines.length===0)deny('SERIAL_PACK_SALE_LINES_REQUIRED');
  const usedUnits=new Set<string>(),usedContainers=new Set<string>(),usedLines=new Set<string>();
  const result:SerialPackSaleLine[]=[];
  for(const line of lines){
    if(!line.lineId||usedLines.has(line.lineId))deny('SERIAL_PACK_SALE_DUPLICATE_LINE');
    usedLines.add(line.lineId);
    if(!Number.isSafeInteger(line.quantity)||line.quantity<1||
       !Number.isSafeInteger(line.baseFactor)||line.baseFactor<1||
       !Number.isSafeInteger(line.quantity*line.baseFactor)||
       (line.kind==='PIECE'&&line.baseFactor!==1))
      deny('SERIAL_PACK_SALE_FACTOR_INVALID');
    if(!['PIECE','BOX','CARTON'].includes(line.kind))deny('SERIAL_PACK_SALE_KIND_INVALID');
    uniqueIds(line.physicalIds,line.quantity,'SERIAL_PACK_SALE_SELECTION_COUNT');
    const groups:Readonly<SerialPackSaleGroup>[]=[];
    for(const id of line.physicalIds){
      let selected:PackPiece[];
      let containerIds:string[]=[];
      if(line.kind==='PIECE'){
        const piece=source.pieces.find(p=>p.unitId===id);
        if(!piece||piece.boxId!==null||piece.state!=='AVAILABLE')
          deny('SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
        selected=[piece];
      }else{
        const container=source.containers.find(c=>c.id===id);
        if(!container||container.kind!==line.kind||container.state!=='SEALED'||
           container.parentCartonId!==null)
          deny('SERIAL_PACK_SALE_CONTAINER_NOT_AVAILABLE');
        const boxes=container.kind==='BOX'?[container]:
          source.containers.filter(c=>c.parentCartonId===container.id);
        containerIds=container.kind==='BOX'?[id]:[id,...boxes.map(b=>b.id)];
        const boxIds=new Set(boxes.map(b=>b.id));
        selected=source.pieces.filter(p=>p.boxId!==null&&boxIds.has(p.boxId));
      }
      if(selected.length!==line.baseFactor||selected.some(p=>p.state!=='AVAILABLE'))
        deny('SERIAL_PACK_SALE_FACTOR_OR_AVAILABILITY_MISMATCH');
      for(const c of containerIds){
        if(usedContainers.has(c))deny('SERIAL_PACK_SALE_DUPLICATE_CONTAINER');
        usedContainers.add(c);
      }
      for(const p of selected){
        if(usedUnits.has(p.unitId))deny('SERIAL_PACK_SALE_DUPLICATE_UNIT');
        usedUnits.add(p.unitId);
      }
      const ordered=[...selected].sort((a,b)=>a.unitId.localeCompare(b.unitId));
      groups.push(Object.freeze({physicalId:id,receiptLineId:ordered[0].receiptLineId,
        batchKey:ordered[0].batchKey,expiryDate:ordered[0].expiryDate,
        containerIds:Object.freeze(sorted(containerIds)),
        unitIds:Object.freeze(ordered.map(p=>p.unitId)),
        serialKeys:Object.freeze(ordered.map(p=>keyOf(p)))}));
    }
    result.push(Object.freeze({lineId:line.lineId,kind:line.kind,quantity:line.quantity,
      baseFactor:line.baseFactor,shopId:source.shopId,productId:source.productId,
      locationId:source.locationId,basePieces:line.quantity*line.baseFactor,
      groups:Object.freeze(groups)}));
  }
  return Object.freeze(result);
}

/** Select a whole-pack subset of the ORIGINAL immutable invoice evidence for
 * partial handover or cancellation. Caller remains responsible for locking
 * the original invoice, verifying current ALLOCATED state and posting effects.
 * Numeric quantity is in original selling units, not base pieces.
 */
export function selectExactSerialPackHandover(
  original:SerialPackSaleLine,physicalIds:readonly string[],quantity:number,
  currentlyAllocatedUnitIds:readonly string[]
):readonly string[]{
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>original.quantity)
    deny('SERIAL_PACK_HANDOVER_QUANTITY_INVALID');
  uniqueIds(physicalIds,quantity,'SERIAL_PACK_HANDOVER_SELECTION_COUNT');
  const remaining=new Set(currentlyAllocatedUnitIds);
  if(remaining.size!==currentlyAllocatedUnitIds.length)
    deny('SERIAL_PACK_HANDOVER_DUPLICATE_ALLOCATION');
  const units:string[]=[];
  for(const id of physicalIds){
    const group=original.groups.find(g=>g.physicalId===id);
    if(!group||group.unitIds.length!==original.baseFactor||
       group.unitIds.some(unit=>!remaining.has(unit)))
      deny('SERIAL_PACK_HANDOVER_ORIGINAL_ALLOCATION_REQUIRED');
    units.push(...group.unitIds);
  }
  uniqueIds(units,quantity*original.baseFactor,'SERIAL_PACK_HANDOVER_DUPLICATE_UNIT');
  return Object.freeze(sorted(units));
}
