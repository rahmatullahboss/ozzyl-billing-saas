/** POS-SMS-04 delivery callback route CONTRACT, not registered on startup.
 * A00 must supply a signed, approved provider-specific verifier. An untrusted
 * HTTP request cannot supply a 'verified' boolean or a shop ID.
 */
import type {FastifyInstance} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {recordPosSmsVerifiedDelivery,type SmsDependencies} from './pos-transactional-sms.js';

export type VerifiedPosSmsProviderReceipt={
  shopId:string;accountRef:string;messageId:string;eventId:string;
  status:'SENT'|'DELIVERED'|'FAILED';providerTimestampMs:number;
  costMinor?:number;
};
export type PosSmsProviderSignatureVerifier=(
  rawBody:Buffer,headers:Readonly<Record<string,string|string[]|undefined>>
)=>Promise<VerifiedPosSmsProviderReceipt|null>;
export interface PosSmsCallbackDeps{
  /** This verifier must cryptographically authenticate raw bytes, sender,
   * provider account binding and replay nonce according to the signed contract.
   * A00 MUST NOT replace it with an implementation trusting JSON flags. */
  verify:PosSmsProviderSignatureVerifier;
  dispatchTx:<T>(shopId:string,fn:(tx:PoolClient)=>Promise<T>)=>Promise<T>;
  now?:()=>number;
}
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function registerPosSmsSignedCallbackRoutes(
  app:FastifyInstance,deps:PosSmsCallbackDeps
):void{
  app.register(async scope=>{
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json',{parseAs:'buffer'},(_req,body,done)=>done(null,body));
    scope.post('/callback',{logLevel:'silent',config:{rateLimit:{max:100,timeWindow:'1 minute'}}},
      async(req,reply)=>{
        if(!Buffer.isBuffer(req.body)||req.body.length<2||req.body.length>8192)
          return reply.code(422).send({code:'POS_SMS_PROVIDER_PAYLOAD_INVALID'});
        let receipt:VerifiedPosSmsProviderReceipt|null;
        try{receipt=await deps.verify(req.body,req.headers);}
        catch{return reply.code(401).send({code:'POS_SMS_SIGNATURE_NOT_VERIFIED'});}
        if(!receipt||!UUID.test(receipt.shopId)||!receipt.accountRef||
           !receipt.messageId||!receipt.eventId||receipt.eventId.length>200||
           !['SENT','DELIVERED','FAILED'].includes(receipt.status)||
           !Number.isSafeInteger(receipt.providerTimestampMs)||
           Math.abs((deps.now?.()??Date.now())-receipt.providerTimestampMs)>300_000)
          return reply.code(401).send({code:'POS_SMS_PROVIDER_EVIDENCE_INVALID'});
        // Provider verifier's shop ID MUST originate from a unique, certified
        // provider account -> shop binding, not from the HTTP JSON payload.
        try{
          const result=await deps.dispatchTx(receipt.shopId,tx=>
            recordPosSmsVerifiedDelivery(tx,{
              shopId:receipt!.shopId,providerAccountRef:receipt!.accountRef,
              providerMessageId:receipt!.messageId,eventId:receipt!.eventId,
              payloadDigest:createHash('sha256').update(req.body as Buffer).digest('hex'),
              status:receipt!.status,verified:true,costMinor:receipt!.costMinor
            }));
          return reply.send({recorded:result.recorded,delivered:result.delivered});
        }catch{
          return reply.code(503).send({code:'POS_SMS_PROVIDER_RECEIPT_UNAVAILABLE'});
        }
      });
  },{prefix:'/api/pos-sms/provider'});
}
