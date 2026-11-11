import {scopedTx} from './db.js';
import {MarketingConsentError, type MarketingActor, type MarketingScope,
  type MarketingConsentEvent, type MarketingConsentTimeline} from
  '../shared/marketing-consent-contract.js';
import type {MarketingConsentAppend,MarketingConsentRepository,
  MarketingConsentTransaction,MarketingConsentReceipt} from './marketing-consent-core.js';
import type {PoolClient} from 'pg';

/** A00 PostgreSQL adapter: immutable events and command idempotency are one
 * tenant-scoped transaction. A customer row lock serializes ALL channel/purpose
 * events for one customer, preventing stale opt-in after concurrent revocation.
 */
type ConsentEventRow={
  id:string;shop_id:string;customer_id:string;channel:MarketingScope['channel'];
  purpose:MarketingScope['purpose'];revision:string;command_id:string;
  request_fingerprint:string;decision:MarketingConsentEvent['decision'];
  actor_kind:MarketingActor['kind'];actor_id:string;verification_ref:string|null;
  source:MarketingConsentEvent['source'];notice_version:string;notice_text:string;
  recorded_at:Date|string;
};
function mapped(row:ConsentEventRow):MarketingConsentEvent{
  return {eventId:row.id,shopId:row.shop_id,customerId:row.customer_id,
    channel:row.channel,purpose:row.purpose,revision:String(row.revision),
    commandId:row.command_id,decision:row.decision,
    actor:{kind:row.actor_kind,id:row.actor_id,
      ...(row.verification_ref?{verificationRef:row.verification_ref}:{})},
    source:row.source,noticeVersion:row.notice_version,noticeText:row.notice_text,
    recordedAt:new Date(row.recorded_at).toISOString()};
}
const scopeParams=(scope:MarketingScope)=>
  [scope.shopId,scope.customerId,scope.channel,scope.purpose] as const;
/** Candidate 060 containment. Keep this separate from the old write path
 * so the previously reviewed adapter type contract remains intact. */
function rejectUnavailableConsentWriter(mode:'READ'|'SERIALIZED_WRITE'):void{
  if(mode==='SERIALIZED_WRITE')
    throw new MarketingConsentError(503,'CONSENT_WRITER_NOT_READY',
      'সম্মতি সংরক্ষণ সাময়িকভাবে বন্ধ; নিরাপদ পরিচয় যাচাই চালু হয়নি');
}

export function createPgMarketingConsentRepository():MarketingConsentRepository{
  return {
    withScopeTransaction:async(scope,actor,mode,work)=>{
      // Direct verified-customer authentication/unsubscribe transport is NOT
      // installed. Reject it until an independently verified identity route
      // is implemented; owner-recorded affirmative actions are supported.
      if(actor.kind!=='SHOP_OWNER')
        throw new MarketingConsentError(403,'CUSTOMER_VERIFICATION_NOT_READY',
          'গ্রাহকের সরাসরি পরিচয় যাচাই এখনো সক্রিয় নয়');
      // 054/059 accept caller-forged Owner UUIDs under the shared SQL role.
      // Until an independently privileged session-bound writer is certified,
      // fail closed BEFORE any row lock/INSERT. Reads remain available.
      rejectUnavailableConsentWriter(mode);
      return scopedTx(scope.shopId,async(tx:PoolClient)=>{
        const customer=await tx.query<{active:boolean}>(
          'SELECT active FROM customers WHERE shop_id=$1 AND id=$2'+
          (mode==='SERIALIZED_WRITE'?' FOR UPDATE':''),
          [scope.shopId,scope.customerId]);
        if(customer.rowCount!==1)
          throw new MarketingConsentError(404,'CUSTOMER_NOT_FOUND',
            'এই দোকানে গ্রাহক পাওয়া যায়নি');
        const customerActive=customer.rows[0].active;
        if(mode==='SERIALIZED_WRITE'){
          // CP86: lock the same customer (already FOR UPDATE above), then
          // the active Owner membership FOR SHARE through a restricted
          // SECURITY DEFINER. Ordinary app SQL has no blanket UPDATE grant
          // on memberships. Concurrent revoke/archive must wait until COMMIT.
          try{
            const authority=await tx.query<{active:boolean}>(
              'SELECT public.marketing_consent_lock_authority('+
              '$1::uuid,$2::uuid,$3::uuid) AS active',
              [scope.shopId,scope.customerId,actor.id]);
            if(authority.rowCount!==1||authority.rows[0].active!==customerActive)
              throw new MarketingConsentError(409,'CONSENT_AUTHORITY_CHANGED',
                'গ্রাহক বা মালিকের সম্মতির অনুমতি বদলেছে');
          }catch(error){
            if((error as {code?:string})?.code==='42501')
              throw new MarketingConsentError(403,'OWNER_MEMBERSHIP_REVOKED',
                'এখন এই দোকানের মালিকের অনুমতি নেই');
            throw error;
          }
        }
        const adapter:MarketingConsentTransaction={
          async assertActorAuthorized(_scope,authorizedActor){
            if(authorizedActor.id!==actor.id||authorizedActor.kind!==actor.kind)
              throw new MarketingConsentError(403,'CONSENT_ACTOR_MISMATCH',
                'সম্মতির পরিচয় যাচাই করা যায়নি');
            const member=await tx.query(
              "SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 "+
              "AND role='OWNER' AND active=true AND invite_revoked_at IS NULL",
              [scope.shopId,actor.id]);
            if(member.rowCount!==1)
              throw new MarketingConsentError(403,'OWNER_MEMBERSHIP_REVOKED',
                'এখন এই দোকানের মালিকের অনুমতি নেই');
          },
          async loadCompleteTimeline(requested):Promise<MarketingConsentTimeline>{
            const q=await tx.query<ConsentEventRow>(
              `SELECT * FROM marketing_consent_events
                 WHERE shop_id=$1 AND customer_id=$2 AND channel=$3 AND purpose=$4
                 ORDER BY revision ASC LIMIT 501`,[...scopeParams(requested)]);
            const complete=q.rows.length<=500;
            return {scope:requested,customerActive,complete,
              events:complete?q.rows.map(mapped):[]};
          },
          async findCommand(requested,commandId):Promise<MarketingConsentReceipt|null>{
            const q=await tx.query<{command_id:string;request_fingerprint:string;id:string}>(
              `SELECT id,command_id,request_fingerprint FROM marketing_consent_events
                WHERE shop_id=$1 AND customer_id=$2 AND channel=$3 AND purpose=$4
                  AND command_id=$5`,[...scopeParams(requested),commandId]);
            const row=q.rows[0];
            return row?{commandId:row.command_id,requestFingerprint:row.request_fingerprint,
              eventId:row.id}:null;
          },
          async appendEventAndReceipt(input:MarketingConsentAppend):Promise<MarketingConsentEvent>{
            if(mode!=='SERIALIZED_WRITE')
              throw new MarketingConsentError(403,'CONSENT_READ_ONLY','সম্মতির লেখা অনুমোদিত নয়');
            const counter=await tx.query<{revision:string}>(`
              SELECT COALESCE(MAX(revision),0)::text AS revision
              FROM marketing_consent_events WHERE shop_id=$1 AND customer_id=$2
                AND channel=$3 AND purpose=$4`,[...scopeParams(input.scope)]);
            const revision=(BigInt(counter.rows[0].revision)+1n).toString();
            const q=await tx.query<ConsentEventRow>(`
              INSERT INTO marketing_consent_events
                (shop_id,customer_id,channel,purpose,revision,command_id,
                 request_fingerprint,decision,actor_kind,actor_id,verification_ref,
                 source,notice_version,notice_text)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
              RETURNING *`,
              [...scopeParams(input.scope),revision,input.commandId,
                input.requestFingerprint,input.decision,input.actor.kind,input.actor.id,
                input.actor.verificationRef??null,input.source,input.noticeVersion,input.noticeText]);
            if(q.rowCount!==1)
              throw new MarketingConsentError(409,'CONSENT_WRITE_FAILED','সম্মতি সংরক্ষণ হয়নি');
            return mapped(q.rows[0]);
          }
        };
        return work(adapter);
      },mode==='READ'?{isolation:'REPEATABLE READ',readOnly:true}:{});
    }
  };
}
