/** Read-only witness partition for quote/UI. The locked original PG writer
 * independently verifies group identity, state, location and immutable receipts. */
export type OriginalReturnPack={physicalId:string;factor:number;serialKeys:string[]};
export function mixedPackRestockBase(input:{receivedQuantity:string;sellingFactor:string;physicalPackIds?:string[];
 damagedPackSerialNumbers?:string[];intactSealsInspected?:true;groups:OriginalReturnPack[]}):number|null{
 const {receivedQuantity,sellingFactor,physicalPackIds,damagedPackSerialNumbers,intactSealsInspected,groups}=input;
 if(!/^[1-9]\d*(?:\.0{1,3})?$/.test(receivedQuantity)||!/^[1-9]\d*(?:\.0{1,3})?$/.test(sellingFactor)||intactSealsInspected!==true)return null;
 const count=Number(receivedQuantity),factor=Number(sellingFactor);
 if(!Number.isSafeInteger(count)||count<2||!Number.isSafeInteger(factor)||factor<2||count*factor>500||!physicalPackIds||physicalPackIds.length!==count||new Set(physicalPackIds).size!==count||!damagedPackSerialNumbers?.length)return null;
 const keys=damagedPackSerialNumbers.map(s=>s.trim().toUpperCase());
 if(keys.some(k=>!k)||new Set(keys).size!==keys.length||keys.length>=count*factor)return null;
 const wanted=new Set(keys),seen=new Set<string>(),matched=new Set<string>();
 for(const id of physicalPackIds){
   const matches=groups.filter(g=>g.physicalId===id);
   if(matches.length!==1)return null;
   const g=matches[0],members=g.serialKeys.map(k=>k.trim().toUpperCase());
   if(g.factor!==factor||members.length!==factor||new Set(members).size!==factor||members.some(k=>!k||seen.has(k)))return null;
   members.forEach(k=>seen.add(k));
   const damage=members.filter(k=>wanted.has(k));
   if(damage.length!==0&&damage.length!==factor)return null;
   damage.forEach(k=>matched.add(k));
 }
 return matched.size===wanted.size?count*factor-matched.size:null;
}
