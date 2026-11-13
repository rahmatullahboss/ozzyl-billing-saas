/**
 * Explicitly configured HMAC-SHA256 timestamp SMS webhook protocol.
 * This is NOT an assumed standard for every SMS provider. Without a verified
 * provider contract+secret/binding the endpoint fails closed with 503.
 * No outbound SMS implementation is activated.
 */
import type {FastifyInstance} from 'fastify';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {verifyG11ConfiguredSmsWebhook} from '../shared/g11-provider-webhooks.js';
import {persistG11VerifiedInbound} from './g11-verified-inbound.js';

const schema=z.strictObject({
  accountId:z.string().min(6).max(160),eventId:z.string().min(8).max(160),
  from:z.string().min(11).max(20),text:z.string().min(1).max(300),
  kind:z.literal('inbound')
});
function validatedSmsAccount(accountId:string):string|null{
  const config=process.env.G11_SMS_ACCOUNT_BINDINGS;
  if(!config)return null;
  try{
    const entries=z.array(z.strictObject({
      shopId:z.uuid(),accountId:z.string().min(6).max(160)
    })).max(100).parse(JSON.parse(config));
    const matches=entries.filter(x=>x.accountId===accountId);
    if(matches.length!==1)return null;
    return matches[0].shopId;
  }catch{return null;}
}
export function isG11SmsCSRFExemptUrl(url:string):boolean{
  return url.split('?')[0]==='/api/g11/marketing/sms/webhook';
}
export async function registerG11SmsWebhookRoutes(app:FastifyInstance):Promise<void>{
  await app.register(async scope=>{
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json',{parseAs:'buffer'},(_req,body,done)=>{
      done(null,body);
    });
    scope.post('/webhook',{config:{rateLimit:{max:200,timeWindow:'1 minute'}}},
      async(request,reply)=>{
        const secret=process.env.G11_SMS_WEBHOOK_SECRET;
        if(process.env.G11_SMS_PROVIDER_PROTOCOL!=='HMAC_SHA256_TIMESTAMP_V1'||
           !secret||secret.length<32)
          return reply.code(503).send({code:'G11_SMS_PROVIDER_NOT_APPROVED'});
        const raw=request.body;
        if(!Buffer.isBuffer(raw)||raw.length<2||raw.length>4096)
          return reply.code(422).send({code:'G11_SMS_WEBHOOK_BODY_INVALID'});
        const signature=request.headers['x-g11-signature'];
        const timestamp=request.headers['x-g11-timestamp'];
        if(!verifyG11ConfiguredSmsWebhook({
          rawBody:raw,signature:typeof signature==='string'?signature:undefined,
          timestamp:typeof timestamp==='string'?timestamp:undefined,
          secret,nowEpochSeconds:Math.floor(Date.now()/1000)
        }))return reply.code(401).send({code:'G11_SMS_WEBHOOK_HMAC_DENIED'});
        let data:z.infer<typeof schema>;
        try{data=schema.parse(JSON.parse(raw.toString('utf8')));}
        catch{return reply.code(422).send({code:'G11_SMS_WEBHOOK_SCHEMA_INVALID'});}
        const shopId=validatedSmsAccount(data.accountId);
        if(!shopId)return reply.code(403).send({code:'G11_SMS_ACCOUNT_UNBOUND'});
        try{
          await persistG11VerifiedInbound({
            shopId,channel:'SMS',providerAccountId:data.accountId,
            providerEventId:data.eventId,fromPhone:data.from,body:data.text,
            signatureDigest:createHash('sha256').update(raw).digest('hex')
          });
          return reply.code(200).send({accepted:true});
        }catch{
          return reply.code(503).send({code:'G11_SMS_WEBHOOK_PERSISTENCE_UNAVAILABLE'});
        }
      });
  },{prefix:'/api/g11/marketing/sms'});
}
