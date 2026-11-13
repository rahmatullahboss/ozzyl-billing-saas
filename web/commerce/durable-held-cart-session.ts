/**
 * G12 session-local coordinator for the shared React/Capacitor Hold UI.
 *
 * The shared Billing UI imports this coordinator. Server-side G12 remains
 * default-OFF until A00's numbered migration and security review.
 * This module does not use localStorage/IndexedDB: a network failure is an
 * UNSYNCED (uncertain) attempt, NOT a safely persisted offline draft.
 * A00 must decide PII-safe IndexedDB recovery in the unified Web/Android UI.
 */
import {z} from 'zod';
import {parseHeldCartEditor,type HeldCartEditor} from '../../src/commerce/held-cart-contract.js';
import type {createHeldCartClient,DurableCartDto} from './durable-held-cart-client.js';

type HttpClient=Pick<ReturnType<typeof createHeldCartClient>,'create'|'get'>;
type Identity={shopId:string;userId:string};
type Stage='SAVING'|'UNSYNCED'|'CONFLICT'|'SAVED'|'RESTORED_REVIEW';
type Attempt={identity:Identity;id:string;editor:HeldCartEditor;stage:Stage;revision:number|null};
export type HeldCartUiSnapshot=
  | {stage:'EMPTY';savedOnServer:false;checkoutAllowed:false}
  | {stage:Stage;shopId:string;userId:string;id:string;editor:HeldCartEditor;
     revision:number|null;savedOnServer:boolean;checkoutAllowed:false};
export type HeldCartSyncResult=
  | {outcome:'SAVED';draft:DurableCartDto;replayed:boolean}
  | {outcome:'UNSYNCED'|'CONFLICT';reason:unknown}
  | {outcome:'SESSION_CHANGED'};
export class HeldCartSessionError extends Error{
  constructor(readonly code:'NO_SESSION'|'PENDING_ATTEMPT'|'NO_PENDING_ATTEMPT'|
    'IN_FLIGHT'|'CONFLICT_REQUIRES_REVIEW'|'UNSYNCED_LOCAL_FIRST'|'UNTRUSTED_RESPONSE'){
    super(code);this.name='HeldCartSessionError';
  }
}
const uuid=z.string().uuid();
export class HeldCartSessionCoordinator{
  private identity:Identity|null=null;
  private attempt:Attempt|null=null;
  private epoch=0;
  private requestSerial=0;
  private activeRequest=0;
  constructor(private readonly client:HttpClient){}

  /**
   * Call on login, logout, shop switch, owner/cashier change or user change.
   * Old PII never survives a different (shop,user) binding in memory.
   */
  bind(shopId:string|null,userId:string|null):void{
    const next=shopId&&userId?{shopId:uuid.parse(shopId),userId:uuid.parse(userId)}:null;
    if(this.identity?.shopId===next?.shopId&&this.identity?.userId===next?.userId)return;
    this.identity=next;
    this.attempt=null;this.epoch++;this.activeRequest=0;
  }
  snapshot():HeldCartUiSnapshot{
    const p=this.attempt;
    if(!p||!this.identity)return {stage:'EMPTY',savedOnServer:false,checkoutAllowed:false};
    return {stage:p.stage,shopId:p.identity.shopId,userId:p.identity.userId,
      id:p.id,editor:parseHeldCartEditor(p.editor),revision:p.revision,
      savedOnServer:p.stage==='SAVED'||p.stage==='RESTORED_REVIEW',
      checkoutAllowed:false};
  }
  /**
   * Capture a stable UUID + normalized payload before issuing an HTTP request.
   * Calling again while uncertain must use retryUnconfirmed(), not a new UUID.
   */
  startHold(draftId:string,raw:unknown):Promise<HeldCartSyncResult>{
    if(!this.identity)throw new HeldCartSessionError('NO_SESSION');
    if(this.attempt)throw new HeldCartSessionError('PENDING_ATTEMPT');
    const id=uuid.parse(draftId),editor=parseHeldCartEditor(raw);
    this.attempt={identity:{...this.identity},id,editor,stage:'UNSYNCED',revision:null};
    return this.retryUnconfirmed();
  }
  async retryUnconfirmed():Promise<HeldCartSyncResult>{
    if(!this.identity)throw new HeldCartSessionError('NO_SESSION');
    const p=this.attempt;
    if(!p)throw new HeldCartSessionError('NO_PENDING_ATTEMPT');
    if(this.activeRequest)throw new HeldCartSessionError('IN_FLIGHT');
    if(p.stage==='CONFLICT')throw new HeldCartSessionError('CONFLICT_REQUIRES_REVIEW');
    if(p.stage!=='UNSYNCED')throw new HeldCartSessionError('PENDING_ATTEMPT');
    const token=++this.requestSerial,epoch=this.epoch;
    this.activeRequest=token;p.stage='SAVING';
    try{
      const result=await this.client.create(p.identity.shopId,p.id,p.editor);
      if(this.epoch!==epoch||this.activeRequest!==token)return {outcome:'SESSION_CHANGED'};
      if(result.draft.shopId!==p.identity.shopId||result.draft.id!==p.id||
         result.draft.financialState!=='DRAFT_ONLY'||result.draft.postingAllowed!==false||
         JSON.stringify(parseHeldCartEditor(result.draft.editor))!==JSON.stringify(p.editor))
        throw new HeldCartSessionError('UNTRUSTED_RESPONSE');
      p.stage='SAVED';p.revision=result.draft.revision;
      return {outcome:'SAVED',draft:result.draft,replayed:result.replayed};
    }catch(error){
      if(this.epoch!==epoch||this.activeRequest!==token)return {outcome:'SESSION_CHANGED'};
      // A 409 may mean this client-generated ID was claimed by another actor
      // or the server has newer data. Never automatically overwrite/re-key.
      const conflict=error&&typeof error==='object'&&'kind' in error&&
        ((error as {kind:unknown}).kind==='CONFLICT'||
         (error as {kind:unknown}).kind==='STALE_VERSION');
      p.stage=conflict?'CONFLICT':'UNSYNCED';
      return {outcome:conflict?'CONFLICT':'UNSYNCED',reason:error};
    }finally{
      if(this.activeRequest===token)this.activeRequest=0;
    }
  }
  /**
   * Reading a server draft proves server existence only, not that price/stock
   * are still valid. Caller must revalidate before an actual checkout.
   */
  async restoreForReview(draftId:string):Promise<DurableCartDto|null>{
    if(!this.identity)throw new HeldCartSessionError('NO_SESSION');
    if(this.attempt)throw new HeldCartSessionError('UNSYNCED_LOCAL_FIRST');
    if(this.activeRequest)throw new HeldCartSessionError('IN_FLIGHT');
    const id=uuid.parse(draftId),epoch=this.epoch,token=++this.requestSerial;
    this.activeRequest=token;
    try{
      const result=await this.client.get(this.identity.shopId,id);
      if(this.epoch!==epoch||this.activeRequest!==token)return null;
      if(!this.identity||result.shopId!==this.identity.shopId||result.id!==id||
         result.postingAllowed!==false||result.financialState!=='DRAFT_ONLY')
        throw new HeldCartSessionError('UNTRUSTED_RESPONSE');
      this.attempt={identity:{...this.identity},id,editor:parseHeldCartEditor(result.editor),
        stage:'RESTORED_REVIEW',revision:result.revision};
      return result;
    }finally{
      if(this.activeRequest===token)this.activeRequest=0;
    }
  }
  /**
   * Explicit UI reset only. A server-saved draft still exists until the
   * separately authenticated, revision-protected DELETE succeeds.
   */
  clearLocalView():void{
    if(this.activeRequest)throw new HeldCartSessionError('IN_FLIGHT');
    this.attempt=null;
  }
}
