/** Disposable fake gateway signature adapter, NOT a claimed real SMS provider.
 * A00 must replace with the chosen provider's documented authentication
 * contract before any live callback route can be registered.
 */
import {createHmac,timingSafeEqual} from 'node:crypto';
import type {PosSmsProviderSignatureVerifier} from './pos-sms-provider-callback-routes.js';

export function createSandboxSmsSignatureVerifier(
  secret:string,accountToShop:Readonly<Record<string,string>>,
  now:()=>number=Date.now
):PosSmsProviderSignatureVerifier{
  if(process.env.NODE_ENV!=='test'||process.env.POS_SMS_SANDBOX!=='YES')
    throw new Error('SANDBOX_PROVIDER_VERIFIER_DISABLED');
  if(Buffer.byteLength(secret,'utf8')<32)throw new Error('SANDBOX_SECRET_TOO_SHORT');
  return async(raw,headers)=>{
    const stamp=headers['x-pos-sms-sandbox-ts'],sig=headers['x-pos-sms-sandbox-signature'];
    if(typeof stamp!=='string'||typeof sig!=='string'||
      !/^\d{10,13}$/.test(stamp)||!/^[a-f0-9]{64}$/.test(sig))return null;
    const milliseconds=stamp.length===10?Number(stamp)*1000:Number(stamp);
    if(!Number.isSafeInteger(milliseconds)||Math.abs(now()-milliseconds)>300000)return null;
    const calculated=createHmac('sha256',secret).update(stamp).update('.').update(raw).digest();
    const provided=Buffer.from(sig,'hex');
    if(provided.length!==calculated.length||!timingSafeEqual(provided,calculated))return null;
    let payload:Record<string,unknown>;
    try{
      const parsed=JSON.parse(raw.toString('utf8'));
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return null;
      payload=parsed;
    }catch{return null;}
    const accountRef=payload.accountRef,messageId=payload.messageId,
      eventId=payload.eventId,status=payload.status;
    if(typeof accountRef!=='string'||typeof messageId!=='string'||
      typeof eventId!=='string'||!['SENT','DELIVERED','FAILED'].includes(status as string))
      return null;
    const shopId=accountToShop[accountRef];
    if(!shopId||!messageId||!eventId)return null;
    const cost=payload.costMinor;
    if(cost!==undefined&&(!Number.isSafeInteger(cost)||Number(cost)<0))return null;
    return {
      shopId,accountRef,messageId,eventId,
      status:status as 'SENT'|'DELIVERED'|'FAILED',
      providerTimestampMs:milliseconds,
      ...(cost===undefined?{}:{costMinor:cost as number})
    };
  };
}
