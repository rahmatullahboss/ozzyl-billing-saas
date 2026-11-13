/** Official Meta WhatsApp signed webhook receiver.
 * The exact route alone is exempted from browser CSRF, and ONLY after HMAC
 * verification can the callback reach the tenant-scoped database writer.
 */
import type {FastifyInstance} from 'fastify';
import {createHash,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {verifyG11MetaWebhookSignature} from '../shared/g11-provider-webhooks.js';
import {persistG11VerifiedInbound} from './g11-verified-inbound.js';
import {recordG11SignedDeliveryStatus} from './g11-signed-delivery.js';

const binding=z.strictObject({
  shopId:z.uuid(),phoneNumberId:z.string().min(6).max(160)
});
function trustedBindings():Map<string,string>{
  const raw=process.env.G11_WHATSAPP_ACCOUNT_BINDINGS;
  const pairs=raw?z.array(binding).max(100).parse(JSON.parse(raw)):[];
  const result=new Map<string,string>();
  for(const value of pairs){
    if(result.has(value.phoneNumberId))
      throw Error('G11_WHATSAPP_PROVIDER_BINDING_DUPLICATE');
    result.set(value.phoneNumberId,value.shopId);
  }
  return result;
}
type MetaInbound=Readonly<{
  from?:unknown;id?:unknown;type?:unknown;text?:{body?:unknown};
}>;
type MetaStatus=Readonly<{
  id?:unknown;status?:unknown;timestamp?:unknown;
}>;
export type G11MetaMessageEvent=Readonly<{
  accountId:string;from:string;messageId:string;body:string;
}>;
export type G11MetaStatusEvent=Readonly<{
  accountId:string;messageId:string;
  status:'sent'|'delivered'|'read'|'failed';timestamp:string;
}>;
export function parseG11MetaEvents(raw:Uint8Array):Readonly<{
  inbound:readonly G11MetaMessageEvent[];
  statuses:readonly G11MetaStatusEvent[];
}>{
  const payload=z.object({
    object:z.literal('whatsapp_business_account'),
    entry:z.array(z.object({changes:z.array(z.object({
      field:z.string(),
      value:z.object({
        messaging_product:z.string(),
        metadata:z.object({phone_number_id:z.string()}).optional(),
        messages:z.array(z.any()).optional(),
        statuses:z.array(z.any()).optional()
      }).passthrough()
    })).max(100)})).max(100)
  }).parse(JSON.parse(Buffer.from(raw).toString('utf8')));
  const inbound:G11MetaMessageEvent[]=[],statuses:G11MetaStatusEvent[]=[];
  for(const entry of payload.entry)for(const change of entry.changes){
    if(change.field!=='messages'||change.value.messaging_product!=='whatsapp'||
       !change.value.metadata)continue;
    const accountId=change.value.metadata.phone_number_id;
    for(const message of (change.value.messages??[]) as MetaInbound[]){
      if(message.type!=='text'||typeof message.id!=='string'||
         typeof message.from!=='string'||typeof message.text?.body!=='string')continue;
      inbound.push({accountId,from:message.from,messageId:message.id,
        body:message.text.body});
    }
    for(const status of (change.value.statuses??[]) as MetaStatus[]){
      if(typeof status.id!=='string'||typeof status.timestamp!=='string'||
         !['sent','delivered','read','failed'].includes(String(status.status)))continue;
      statuses.push({accountId,messageId:status.id,
        status:status.status as G11MetaStatusEvent['status'],
        timestamp:status.timestamp});
    }
  }
  if(inbound.length+statuses.length>250)throw Error('G11_WEBHOOK_TOO_MANY_EVENTS');
  return {inbound,statuses};
}
export function isG11MetaCSRFExemptUrl(url:string):boolean{
  return url.split('?')[0]==='/api/g11/marketing/whatsapp/webhook';
}
export async function registerG11MetaWebhookRoutes(app:FastifyInstance):Promise<void>{
  await app.register(async scope=>{
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json',{parseAs:'buffer'},(_req,body,done)=>{
      done(null,body);
    });
    scope.get('/webhook',async(request,reply)=>{
      const query=z.object({
        'hub.mode':z.string(),'hub.verify_token':z.string(),
        'hub.challenge':z.string().max(256)
      }).safeParse(request.query);
      const configured=process.env.G11_WHATSAPP_WEBHOOK_VERIFY_TOKEN;
      if(!query.success||!configured||configured.length<24||
         query.data['hub.mode']!=='subscribe'){
        return reply.code(403).send({code:'G11_WEBHOOK_VERIFY_DENIED'});
      }
      const expected=Buffer.from(configured),actual=Buffer.from(query.data['hub.verify_token']);
      if(expected.length!==actual.length||!timingSafeEqual(expected,actual))
        return reply.code(403).send({code:'G11_WEBHOOK_VERIFY_DENIED'});
      return reply.type('text/plain').send(query.data['hub.challenge']);
    });
    scope.post('/webhook',{config:{rateLimit:{max:200,timeWindow:'1 minute'}}},
      async(request,reply)=>{
        const raw=request.body;
        const secret=process.env.G11_WHATSAPP_APP_SECRET;
        if(!secret||secret.length<32)return reply.code(503).send({
          code:'G11_OFFICIAL_WEBHOOK_NOT_CONFIGURED'});
        if(!Buffer.isBuffer(raw)||raw.length===0||raw.length>256*1024)
          return reply.code(422).send({code:'G11_RAW_BODY_REQUIRED'});
        const signature=request.headers['x-hub-signature-256'];
        if(!verifyG11MetaWebhookSignature({rawBody:raw,
          signatureHeader:typeof signature==='string'?signature:undefined,
          metaAppSecret:secret}))
          return reply.code(401).send({code:'G11_WEBHOOK_SIGNATURE_INVALID'});
        let parsed:ReturnType<typeof parseG11MetaEvents>;
        let bindings:Map<string,string>;
        try{parsed=parseG11MetaEvents(raw);bindings=trustedBindings();}
        catch{return reply.code(422).send({code:'G11_WEBHOOK_SCHEMA_INVALID'});}
        const digest=createHash('sha256').update(raw).digest('hex');
        // A signed but unbound number cannot switch tenant context.
        for(const ev of [...parsed.inbound,...parsed.statuses]){
          if(!bindings.has(ev.accountId))
            return reply.code(403).send({code:'G11_PROVIDER_ACCOUNT_UNBOUND'});
        }
        try{
          for(const event of parsed.inbound){
            await persistG11VerifiedInbound({
              shopId:bindings.get(event.accountId)!,channel:'WHATSAPP',
              providerAccountId:event.accountId,
              providerEventId:event.messageId,
              fromPhone:event.from,body:event.body,signatureDigest:digest
            });
          }
          for(const status of parsed.statuses){
            await recordG11SignedDeliveryStatus({
              shopId:bindings.get(status.accountId)!,
              providerAccountId:status.accountId,
              providerMessageId:status.messageId,status:status.status,
              providerTimestamp:status.timestamp,
              verifiedPayloadDigest:digest
            });
          }
          return reply.code(200).send({accepted:true});
        }catch{
          // A transient DB failure should cause Meta to retry signed webhooks.
          // No phone/address/token/body is disclosed in the response.
          return reply.code(503).send({code:'G11_WEBHOOK_PERSISTENCE_UNAVAILABLE'});
        }
      });
  },{prefix:'/api/g11/marketing/whatsapp'});
}
