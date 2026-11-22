/**
 * Agent06 canonical G10 route candidate. NEVER auto-register in src/app.ts.
 * A00 owns registration only AFTER reviewed 079, report classification,
 * real provider/stock QA, migrations and security gates.
 */
import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {z,ZodError} from 'zod';
import type {ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {scopedG10ExchangeTx} from './exchange-db.js';
import {createCanonicalExchangeWriterPorts,
  readCommittedG10ReceiptTx} from './exchange-canonical-writer-ports.js';
import {executeAtomicExchangeInTx} from './exchange-atomic-workflow.js';
import {readG10ExchangeQuoteTx} from './exchange-quote-repository.js';
import {writeG10CashierHandoffTx,listG10OwnerHandoffsTx}
  from './exchange-cashier-handoff.js';

const uuid=z.string().uuid(),params=z.strictObject({shopId:uuid});
const receiptParams=params.extend({originalInvoiceId:uuid,idempotencyKey:
  z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)});
export interface G10ExchangeRouteDeps{
  requireShop:(req:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void;
}
const ports=createCanonicalExchangeWriterPorts();
function dispatchError(e:unknown,reply:FastifyReply){
  if(e instanceof ZodError)return reply.code(422).send({code:'G10_INPUT_INVALID'});
  const error=e as {statusCode?:number;code?:string};
  if(Number.isInteger(error.statusCode)&&error.statusCode!>=400&&error.statusCode!<=599)
    return reply.code(error.statusCode!).send({code:error.code??'G10_ERROR'});
  throw e;
}
export function registerG10AtomicExchangeRoutes(app:FastifyInstance,deps:G10ExchangeRouteDeps){
  // Advisory only. An authenticated scoped server quote is never authority to
  // bypass invoice/stock/profile locks during POST; default disabled on main.
  app.post('/api/shops/:shopId/exchanges/quote',async(req,reply)=>{
    reply.header('cache-control','private, no-store');
    try{
      const {shopId}=params.parse(req.params);
      const actor=await deps.requireShop(req,shopId,false);
      if(!actor||actor.shopId!==shopId||!['OWNER','CASHIER'].includes(actor.role))
        return reply.code(403).send({code:'G10_SHOP_PERMISSION_DENIED'});
      deps.requireActive(actor);
      const quote=await scopedTx(shopId,tx=>readG10ExchangeQuoteTx(tx,actor,req.body),
        {isolation:'REPEATABLE READ',readOnly:true});
      return reply.code(200).send(quote);
    }catch(e){return dispatchError(e,reply);}
  });
  app.post('/api/shops/:shopId/exchanges/handoffs',async(req,reply)=>{
    reply.header('cache-control','private, no-store');
    try{
      const {shopId}=params.parse(req.params);
      const actor=await deps.requireShop(req,shopId,false);
      if(!actor||actor.shopId!==shopId||actor.role!=='CASHIER')
        return reply.code(403).send({code:'G10_CASHIER_REQUEST_ONLY'});
      deps.requireActive(actor);
      const key=req.headers['idempotency-key'];
      if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
        return reply.code(422).send({code:'IDEMPOTENCY_REQUIRED'});
      const result=await scopedTx(shopId,tx=>
        writeG10CashierHandoffTx(tx,actor,req.body,key));
      return reply.code(result.replayed?200:201).send(result);
    }catch(e){return dispatchError(e,reply);}
  });
  app.get('/api/shops/:shopId/exchanges/handoffs',async(req,reply)=>{
    reply.header('cache-control','private, no-store');
    try{
      const {shopId}=params.parse(req.params);
      const actor=await deps.requireShop(req,shopId,true);
      if(!actor||actor.shopId!==shopId||actor.role!=='OWNER')
        return reply.code(403).send({code:'G10_OWNER_ONLY'});
      deps.requireActive(actor);
      return await scopedTx(shopId,tx=>listG10OwnerHandoffsTx(tx,actor));
    }catch(e){return dispatchError(e,reply);}
  });
  app.post('/api/shops/:shopId/exchanges',async(req,reply)=>{
    reply.header('cache-control','private, no-store');
    try{
      const {shopId}=params.parse(req.params);
      const actor=await deps.requireShop(req,shopId,true);
      if(!actor||actor.shopId!==shopId||actor.role!=='OWNER')
        return reply.code(403).send({code:'G10_OWNER_ONLY'});
      deps.requireActive(actor);
      const key=req.headers['idempotency-key'];
      if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
        return reply.code(422).send({code:'IDEMPOTENCY_REQUIRED'});
      const result=await scopedG10ExchangeTx(shopId,async tx=>{
        const result=await executeAtomicExchangeInTx(tx,actor,req.body,key,ports);
        // Same-key replay is also a committed receipt read; cache alone is not proof.
        if(result.replayed){
          const originalInvoiceId=z.object({intent:z.object({originalInvoiceId:uuid})}).parse(req.body).intent.originalInvoiceId;
          const proof=await readCommittedG10ReceiptTx(tx,actor,originalInvoiceId,key);
          if(!proof.committed)throw Object.assign(new Error('G10_COMMITTED_RECEIPT_REQUIRED'),{statusCode:409,code:'G10_COMMITTED_RECEIPT_REQUIRED'});
        }
        return result;
      });
      return reply.code(result.replayed?200:201).send(result);
    }catch(e){return dispatchError(e,reply);}
  });
  app.get('/api/shops/:shopId/exchanges/:originalInvoiceId/receipts/:idempotencyKey',
    async(req,reply)=>{
      reply.header('cache-control','private, no-store');
      try{
        const {shopId,originalInvoiceId,idempotencyKey}=receiptParams.parse(req.params);
        const actor=await deps.requireShop(req,shopId,true);
        if(!actor||actor.shopId!==shopId||actor.role!=='OWNER')
          return reply.code(403).send({code:'G10_OWNER_ONLY'});
        const receipt=await scopedTx(shopId,tx=>
          readCommittedG10ReceiptTx(tx,actor,originalInvoiceId,idempotencyKey));
        return reply.code(receipt.committed?200:404).send(receipt);
      }catch(e){return dispatchError(e,reply);}
    });
}
