import type {FastifyRequest} from 'fastify';
import {actorFromRequest,cookieName,sessionTokenHash,type Actor} from '../auth.js';
import {pool} from '../db.js';
import {HttpError} from '../http-error.js';
import {dealerHeader} from './dealer-schema.js';
import {withDealerAuthorityTx,type DealerAuthority} from './platform-db.js';

export type DealerPrincipal=Actor & {dealerId:string;dealerName:string};
const denied=():never=>{throw new HttpError(403,'FORBIDDEN','এই তথ্য দেখার অনুমতি নেই');};

/** Generic POS pool is used here for identity/preflight ONLY, never Dealer data. */
export async function requireVerifiedActor(request:FastifyRequest):Promise<Actor>{
  const actor=await actorFromRequest(request);
  if(!actor)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  return actor;
}
export async function requirePlatformAdmin(request:FastifyRequest):Promise<Actor>{
  const actor=await requireVerifiedActor(request);
  const result=await pool.query(
    'SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
  if(!result.rowCount)denied();
  return actor;
}

/** Only server-read HttpOnly cookie proof, never JSON/header-supplied identity. */
export function dealerAuthorityForRequest(
  request:FastifyRequest,actorId:string,dealerId?:string
):DealerAuthority{
  const token=request.cookies[cookieName];
  if(!token)throw new HttpError(401,'SESSION_REVOKED','আবার লগইন করুন');
  const evidence={actorId,tokenHash:sessionTokenHash(token)};
  return dealerId
    ?{kind:'DEALER_MEMBER',...evidence,dealerId}
    :{kind:'PLATFORM_ADMIN',...evidence};
}

/**
 * Explicit dealer selection is REQUIRED while portal remains release-disabled.
 * A selector never proves membership: a dedicated, restricted DB session locks
 * a real verified user, live cookie session, active dealer and active membership
 * before reading dealer data. Missing selector cannot enumerate memberships.
 */
export async function requireDealer(request:FastifyRequest):Promise<DealerPrincipal>{
  const actor=await requireVerifiedActor(request);
  const requested=request.headers['x-dealer-id'];
  if(Array.isArray(requested))denied();
  const selected=dealerHeader.parse(requested);
  if(!selected)throw new HttpError(409,'DEALER_CONTEXT_REQUIRED',
    'অনুমোদিত ডিলার অ্যাকাউন্ট নির্বাচন করুন');
  const evidence=dealerAuthorityForRequest(request,actor.id,selected);
  const detail=await withDealerAuthorityTx(evidence,async tx=>{
    const r=await tx.query(
      "SELECT d.id,d.display_name FROM public.dealer_memberships dm "+
      "JOIN public.dealers d ON d.id=dm.dealer_id "+
      "WHERE dm.user_id=$1 AND dm.dealer_id=$2 "+
      "AND dm.status='ACTIVE' AND dm.revoked_at IS NULL AND d.status='ACTIVE' LIMIT 1",
      [actor.id,selected]);
    if(!r.rowCount)denied();
    return {dealerId:r.rows[0].id as string,dealerName:r.rows[0].display_name as string};
  });
  return {...actor,...detail};
}
