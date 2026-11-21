import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {G16TransferSerialPicker} from '../web/retail/G16TransferSerialPicker.js';
const pack={id:'carton-123',serialNumber:'carton-123',packKind:'CARTON' as const,memberIds:['unit-a','unit-b','unit-c','unit-d']};
function Harness(){
 const [selected,setSelected]=useState<string[]>([]),[expected,setExpected]=useState(4),[lane,setLane]=useState<'dispatch'|'quarantine'>('dispatch');
 return <main><button onClick={()=>{setLane('quarantine');setSelected([]);}}>Quarantine</button><button onClick={()=>{setSelected([]);setExpected(2);}}>Set 2</button>
 <G16TransferSerialPicker key={lane} shopId="shop" transferId="transfer" lineId="line" revision="2" lane={lane}
 options={[pack,{id:'loose',serialNumber:'LOOSE-123'}]} selected={selected} expected={expected} disabled={false} onChange={setSelected}/>
 <output aria-label="Selected units">{JSON.stringify(selected)}</output></main>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);