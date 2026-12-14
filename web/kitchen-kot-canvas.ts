/** Thermal-only view of an *immutable* PostgreSQL Kitchen Queue snapshot.
 * Reuses the original BLE / Android Classic / USB ESC/POS canvas transport.
 * Does not claim physical paper acknowledgement and never posts a bill/stock.
 */
import type {KotIngredientEvidenceEnvelope} from '../src/restaurant-kot-ingredient-evidence.js';
export type KitchenSnapshot={
 kind:'RESTAURANT_KOT_QUEUED';
 ticket:{id:string;no:number;version:number;note:string|null};
 table:{id:string;name:string;floor:string};
 items:Array<{id:string;productId:string|null;name:string;quantity:number;note:string|null}>;
 ingredientEvidence?:KotIngredientEvidenceEnvelope;
};
export type KitchenDispatch={
 id:string;ticketId:string;ticketVersion:number;requestKey:string;
 snapshotSha256:string;queuedAt:string;replayed?:boolean;ticketStatus?:string;
 snapshot:KitchenSnapshot;
};
export function renderKitchenKotCanvas(dispatch:KitchenDispatch,paper:'POS58'|'POS80'='POS80'):HTMLCanvasElement{
 const w=paper==='POS58'?384:576,pad=18,content=w-2*pad;
 const scratch=document.createElement('canvas').getContext('2d');
 if(!scratch)throw new Error('KOT Canvas unavailable');
 const lines:Array<{text:string;font:string;gap:number}>=[];
 const add=(text:string,size=21,bold=false,gap=0)=>{
  const font=(bold?'700 ':'400 ')+size+'px sans-serif';
  scratch.font=font;
  // Wrap by Unicode code points, preserving long Bengali words and notes.
  const raw=String(text||'—').replace(/\s+/g,' ').trim();
  let part='';
  for(const glyph of Array.from(raw)){
   const trial=part+glyph;
   if(part&&scratch.measureText(trial).width>content){
    lines.push({text:part,font,gap:0});part=glyph;
   }else part=trial;
  }
  lines.push({text:part,font,gap});
 };
 add('KITCHEN ORDER TICKET',26,true,6);
 add('QUEUED · NOT A BILL OR PRINT ACK',16,false,6);
 add('Ticket #'+dispatch.snapshot.ticket.no+' · '+dispatch.snapshot.table.floor,21,true);
 add('Table: '+dispatch.snapshot.table.name,22,true,4);
 add('Queue: '+new Date(dispatch.queuedAt).toLocaleString('en-BD',{timeZone:'Asia/Dhaka'}),16,false,4);
 add('KOT ID: '+dispatch.id.slice(0,12),15,false,8);
 if(dispatch.snapshot.ticket.note)add('Ticket note: '+dispatch.snapshot.ticket.note,19,false,8);
 add('------------------------',19,false,2);
 for(const item of dispatch.snapshot.items){
  add(item.quantity+' × '+item.name,22,true,2);
  if(item.note)add('    Note: '+item.note,18,false,6);
 }
 add('------------------------',19,false,6);
 add('Confirm physical paper before reprint.',16,false,2);
 add('No payment or recipe stock posting.',16,false,4);
 const lineHeight=(font:string)=>Number(/(\d+)px/.exec(font)?.[1]??20)+8;
 const h=pad*2+lines.reduce((s,x)=>s+lineHeight(x.font)+x.gap,0);
 if(h>16000)throw new Error('KOT exceeds thermal printer canvas size; use browser print.');
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d');
 if(!ctx)throw new Error('KOT Canvas unavailable');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.fillStyle='#000';ctx.textBaseline='top';
 let y=pad;
 for(const line of lines){
  ctx.font=line.font;ctx.fillText(line.text,pad,y);
  y+=lineHeight(line.font)+line.gap;
 }
 return canvas;
}
