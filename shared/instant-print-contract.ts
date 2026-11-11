/** Print-only ticket presets. No POS sale, queue booking, clinical record or payment posting. */
export const INSTANT_TICKET_KINDS=['DOCTOR','QUEUE','PICKUP','SERVICE','GENERAL'] as const;
export type InstantTicketKind=typeof INSTANT_TICKET_KINDS[number];
export type TicketLanguage='bn'|'en';
export type TicketPaper='POS58'|'POS80'|'A5'|'A4'|'LETTER';
export type TicketProfile={
  heading:string;
  serviceLabel:string;
  location:string;
  contact:string;
  footer:string;
};
export type TicketInput={
  kind:InstantTicketKind;
  shopName:string;
  profile:TicketProfile;
  reference:string;
  recipient:string;
  date:string;
  time:string;
  language:TicketLanguage;
};
export type TicketSnapshot=TicketInput&{
  title:string;
  referenceLabel:string;
  recipientLabel:string;
  note:string;
};
const TEXT={
  bn:{
    DOCTOR:['ডাক্তারের সিরিয়াল টিকিট','সিরিয়াল নং','রোগীর নাম'],
    QUEUE:['সার্ভিস টোকেন','টোকেন নং','গ্রাহকের নাম'],
    PICKUP:['অর্ডার পিকআপ স্লিপ','অর্ডার নং','গ্রাহকের নাম'],
    SERVICE:['সার্ভিস / জব টিকিট','জব নং','গ্রাহকের নাম'],
    GENERAL:['ইনস্ট্যান্ট প্রিন্ট টিকিট','রেফারেন্স নং','প্রাপকের নাম']
  },
  en:{
    DOCTOR:['Doctor Serial Token','Serial No.','Patient name'],
    QUEUE:['Service Queue Token','Token No.','Customer name'],
    PICKUP:['Order Pickup Slip','Order No.','Customer name'],
    SERVICE:['Service / Job Ticket','Job No.','Customer name'],
    GENERAL:['Instant Print Ticket','Reference No.','Recipient']
  }
} as const;
export const emptyTicketProfile=():TicketProfile=>({heading:'',serviceLabel:'',location:'',contact:'',footer:''});
export function ticketLabels(kind:InstantTicketKind,language:TicketLanguage){
  const [title,referenceLabel,recipientLabel]=TEXT[language][kind];
  return {title,referenceLabel,recipientLabel};
}
function clean(value:string,length:number):string{
  return value.trim().replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').slice(0,length);
}
export function validateTicket(input:TicketInput):TicketSnapshot{
  if(!INSTANT_TICKET_KINDS.includes(input.kind))throw new Error('Unsupported ticket type');
  if(input.language!=='bn'&&input.language!=='en')throw new Error('Unsupported ticket language');
  const shopName=clean(input.shopName,100);
  const reference=clean(input.reference,42);
  const recipient=clean(input.recipient,100);
  const date=clean(input.date,10);
  const time=clean(input.time,10);
  if(!shopName)throw new Error('Business name is required');
  if(!reference||!/^[\p{L}\p{N}][\p{L}\p{N}\s\-\/#.]*$/u.test(reference))throw new Error('Enter a valid serial / reference');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)throw new Error('Enter a valid date');
  if(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Error('Enter a valid 24-hour time');
  const profile:TicketProfile={
    heading:clean(input.profile.heading,100),
    serviceLabel:clean(input.profile.serviceLabel,100),
    location:clean(input.profile.location,120),
    contact:clean(input.profile.contact,80),
    footer:clean(input.profile.footer,160)
  };
  const labels=ticketLabels(input.kind,input.language);
  return {...input,shopName,reference,recipient,date,time,profile,
    ...labels,
    note:input.kind==='DOCTOR'
      ?(input.language==='bn'
        ?'এটি কেবল সিরিয়াল টিকিট; অ্যাপয়েন্টমেন্ট নিশ্চিতকরণ, চিকিৎসা রেকর্ড বা পেমেন্ট রসিদ নয়।'
        :'Serial token only — not a confirmed appointment, medical record or payment receipt.')
      :(input.language==='bn'
        ?'শুধু তথ্যগত টিকিট; পেমেন্ট বা বিক্রির রসিদ নয়।'
        :'Information ticket only — not a payment or sales receipt.')
  };
}
