/** Read-only DGHS terminology review. Never certifies product registration or dispensing. */
export const DGDA_SYSTEM='https://fhir.dghs.gov.bd/core/CodeSystem/dgda-drug-registry';
export const DGDA_ENDPOINT='https://tr.ocl.dghs.gov.bd/api/fhir/CodeSystem/$lookup';
const tidy=s=>typeof s==='string'?s.normalize('NFKC').trim().toLowerCase().replace(/[\s-]+/gu,' '):'';
export function dgdaLookupUrl(code){
 if(typeof code!=='string'||code.length>160||!/^[0-9]{3}-[0-9]{4}-[0-9]{3}--[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code))throw Error('DGDA_EXACT_CODE_REQUIRED');
 const u=new URL(DGDA_ENDPOINT);u.searchParams.set('system',DGDA_SYSTEM);u.searchParams.set('code',code);return u;
}
export function assessDgdaReference(code,brand,body){
 dgdaLookupUrl(code);
 if(typeof brand!=='string'||!brand.trim()||brand.length>160||/[\u0000-\u001f\u007f]/u.test(brand))throw Error('DGDA_BRAND_REQUIRED');
 if(!body||body.resourceType!=='Parameters'||!Array.isArray(body.parameter)||body.parameter.length>100)throw Error('DGDA_INVALID_LOOKUP_RESPONSE');
 const get=name=>{const v=body.parameter.filter(p=>p?.name===name);if(v.length!==1||typeof v[0].valueString!=='string'||!v[0].valueString.trim()||v[0].valueString.length>240||/[\u0000-\u001f\u007f]/u.test(v[0].valueString))throw Error('DGDA_MISSING_OR_AMBIGUOUS_'+name.toUpperCase());return v[0].valueString};
 const name=get('name'),version=get('version'),display=get('display');
 if(name!=='DGDA Registered Drug Products')throw Error('DGDA_UNEXPECTED_CODESYSTEM');
 const codes=body.parameter.filter(p=>p?.name==='code');
 if(codes.length&&(codes.length!==1||codes[0].valueCode!==code))throw Error('DGDA_RESPONSE_CODE_MISMATCH');
 const systems=body.parameter.filter(p=>p?.name==='system');
 if(systems.length&&(systems.length!==1||systems[0].valueUri!==DGDA_SYSTEM))throw Error('DGDA_RESPONSE_SYSTEM_MISMATCH');
 const match=tidy(brand)===tidy(display);
 return {status:match?'TRADE_NAME_MATCH_REVIEW_REQUIRED':'TRADE_NAME_MISMATCH',source:'DGHS_OCL_DGDA',system:DGDA_SYSTEM,code,darCandidate:code.split('--')[0],version,display,tradeNameMatch:match,productIdentityVerified:false,currentRegistrationVerified:false,missingEvidence:['manufacturer','strength','dosage_form','current_registration_status'],registrationWriteAllowed:false,pricePublicationAllowed:false,dispensingAllowed:false};
}
export async function lookupDgdaReference(code,brand,{fetchImpl=globalThis.fetch}={}){
 const url=dgdaLookupUrl(code);
 const r=await fetchImpl(url,{method:'GET',headers:{accept:'application/fhir+json, application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('DGDA_LOOKUP_HTTP_'+r.status);
 if(!/application\/(?:fhir\+)?json/i.test(r.headers.get('content-type')??''))throw Error('DGDA_LOOKUP_CONTENT_TYPE');
 const reader=r.body?.getReader();if(!reader)throw Error('DGDA_EMPTY_RESPONSE');
 let total=0;const chunks=[];
 try{while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>65536){await reader.cancel();throw Error('DGDA_RESPONSE_TOO_LARGE')}chunks.push(Buffer.from(value))}}
 finally{reader.releaseLock()}
 return assessDgdaReference(code,brand,JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
