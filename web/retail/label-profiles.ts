import {validateLabelOptions,type LabelOptions} from '../../src/labels.js';
export type NamedLabelProfile={name:string;options:LabelOptions};
export const LABEL_PROFILE_LIMIT=10;
export const labelProfileStorageKey=(shopId:string)=>'ozzyl_label_profiles_v1_'+shopId;

export function normalizeLabelProfileName(value:string):string{
  const name=value.trim().replace(/\s+/g,' ');
  if(name.length<2||name.length>40||/[<>\x00-\x1f]/.test(name))throw Error('টেমপ্লেটের নাম ২–৪০ অক্ষরের হতে হবে');
  return name;
}
export function validatedLabelProfiles(raw:unknown):NamedLabelProfile[]{
  if(!Array.isArray(raw))return [];
  const valid:NamedLabelProfile[]=[];
  const seen=new Set<string>();
  for(const entry of raw.slice(0,LABEL_PROFILE_LIMIT)){
    try{
      const name=normalizeLabelProfileName(entry?.name??'');
      if(seen.has(name.toLowerCase()))continue;
      const options={...entry.options};
      validateLabelOptions(options);
      valid.push({name,options});seen.add(name.toLowerCase());
    }catch{/* Ignore corrupted local profiles; never block safe quick-print. */}
  }
  return valid;
}
export function upsertLabelProfile(existing:NamedLabelProfile[],nameRaw:string,options:LabelOptions):NamedLabelProfile[]{
  const name=normalizeLabelProfileName(nameRaw);
  validateLabelOptions(options);
  const rest=existing.filter(x=>x.name.toLowerCase()!==name.toLowerCase());
  if(rest.length>=LABEL_PROFILE_LIMIT)throw Error('সর্বোচ্চ ১০টি প্রিন্ট টেমপ্লেট রাখা যাবে');
  return [...rest,{name,options:{...options}}];
}
export function readShopLabelProfiles(shopId:string):NamedLabelProfile[]{
  try{
    const text=localStorage.getItem(labelProfileStorageKey(shopId));
    return text?validatedLabelProfiles(JSON.parse(text)):[];
  }catch{return [];}
}
export function saveShopLabelProfiles(shopId:string,profiles:NamedLabelProfile[]){
  localStorage.setItem(labelProfileStorageKey(shopId),JSON.stringify(validatedLabelProfiles(profiles)));
}
