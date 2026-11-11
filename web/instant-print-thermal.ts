import type {TicketSnapshot} from '../shared/instant-print-contract.js';

/** Raster ticket for the existing ESC/POS sender. No new printer transport. */
export async function renderInstantTicketCanvas(ticket:TicketSnapshot,paper:'POS58'|'POS80'):Promise<HTMLCanvasElement>{
  if(typeof document==='undefined')throw new Error('A browser print surface is required');
  await document.fonts?.ready;
  const width=paper==='POS58'?384:576;
  const margin=paper==='POS58'?24:36;
  const usable=width-margin*2;
  const measure=document.createElement('canvas').getContext('2d');
  if(!measure)throw new Error('Canvas rendering unavailable');
  type Op={text?:string;y:number;font:string;align:CanvasTextAlign;rule?:boolean};
  const ops:Op[]=[];
  const faces="'Hind Siliguri','Noto Sans Bengali',sans-serif";
  let y=22;
  const place=(text:string,size=22,bold=false,align:CanvasTextAlign='center')=>{
    if(!text)return;
    const font=(bold?'700 ':'500 ')+size+'px '+faces;
    measure.font=font;
    const chunks=text.split(/\s+/u).filter(Boolean);
    const lines:string[]=[];
    let current='';
    for(const word of chunks){
      const attempt=current?current+' '+word:word;
      if(current&&measure.measureText(attempt).width>usable){lines.push(current);current=word;}
      else current=attempt;
    }
    if(current)lines.push(current);
    for(const line of lines){
      y+=size+8;
      ops.push({text:line,y,font,align});
    }
  };
  const rule=()=>{y+=19;ops.push({rule:true,y,align:'center',font:''});y+=8;};
  place(ticket.shopName,24,true);
  place(ticket.profile.contact,16);
  place(ticket.profile.location,16);
  rule();
  place(ticket.profile.heading||ticket.title,23,true);
  place(ticket.profile.serviceLabel,19,true);
  place(ticket.title,18);
  rule();
  place(ticket.referenceLabel,18);
  place(ticket.reference,paper==='POS58'?46:58,true);
  if(ticket.recipient)place(ticket.recipientLabel+': '+ticket.recipient,21,true);
  place((ticket.language==='bn'?'তারিখ: ':'Date: ')+ticket.date,17);
  if(ticket.time)place((ticket.language==='bn'?'সময়: ':'Time: ')+ticket.time,17);
  rule();
  place(ticket.profile.footer,17);
  place(ticket.note,13);
  const height=Math.ceil(y+35);
  if(height>20000)throw new Error('Ticket too tall for thermal printer');
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  if(!context)throw new Error('Canvas drawing unavailable');
  context.fillStyle='#fff';context.fillRect(0,0,width,height);
  context.textBaseline='alphabetic';
  for(const op of ops){
    if(op.rule){context.fillStyle='#444';context.fillRect(margin,op.y,usable,2);continue;}
    context.fillStyle='#111';context.font=op.font;context.textAlign=op.align;
    context.fillText(op.text||'',op.align==='center'?width/2:margin,op.y,usable);
  }
  return canvas;
}
