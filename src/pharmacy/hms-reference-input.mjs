/** Shared HMS-only reference projection. No clinical or tenant data accepted. */
const allowed=new Set(['id','brand_name','form','strength','price','pack_size','generic_name','company_name']);
function value(v,max){
 if(typeof v!=='string')return null;
 const s=v.trim();
 return s.length&&s.length<=max&&!/[\x00-\x1F]/.test(s)?s:null;
}
function minor(v){
 if(v===null||v===undefined||v==='')return null;
 if(typeof v!=='string'&&typeof v!=='number')return null;
 const s=String(v).trim();
 if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;
 const [whole,frac='']=s.split('.');
 const n=BigInt(whole)*100n+BigInt((frac+'00').slice(0,2));
 return n<=10000000000n?n.toString():null;
}
export function mapHmsMedicineRow(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||
 Object.keys(raw).some(k=>!allowed.has(k)))return null;
 const key=typeof raw.id==='number'&&Number.isSafeInteger(raw.id)&&raw.id>0?
 String(raw.id):value(raw.id,160);
 if(!key||!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(key))return null;
 const brand=value(raw.brand_name,160),generic=value(raw.generic_name,160),
 strength=value(raw.strength,120),form=value(raw.form,120),maker=value(raw.company_name,160);
 if(!brand||!generic||!strength||!form||!maker)return null;
 if(raw.price!==null&&raw.price!==undefined&&raw.price!==''&&minor(raw.price)===null)return null;
 const pack=raw.pack_size==null||raw.pack_size===''?null:value(String(raw.pack_size),160);
 if(raw.pack_size!=null&&raw.pack_size!==''&&!pack)return null;
 return [key,brand,generic,strength,form,maker,pack,minor(raw.price)];
}
