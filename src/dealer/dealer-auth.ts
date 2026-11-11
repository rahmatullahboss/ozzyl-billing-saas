import type { FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { actorFromRequest, cookieName, sessionTokenHash, type Actor } from '../auth.js';
import { pool } from '../db.js';
import { HttpError } from '../http-error.js';
import { dealerHeader } from './dealer-schema.js';

export type DealerPrincipal = Actor & { dealerId:string; dealerName:string };
const denied = () => {throw new HttpError(403,'FORBIDDEN','এই তথ্য দেখার অনুমতি নেই');};
export async function requireVerifiedActor(request:FastifyRequest):Promise<Actor>{
  const actor=await actorFromRequest(request);
  if(!actor)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  return actor;
}
export async function requirePlatformAdmin(request:FastifyRequest):Promise<Actor>{
  const actor=await requireVerifiedActor(request);
  const result=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
  if(!result.rowCount)denied();
  return actor;
}
/** Explicit header is ONLY a selector, never authority. Multi-dealer identity must select. */
export async function requireDealer(request:FastifyRequest):Promise<DealerPrincipal>{
  const actor=await requireVerifiedActor(request);
  const requested=request.headers['x-dealer-id'];
  if(Array.isArray(requested))denied();
  const selected=dealerHeader.parse(requested);
  const r=await pool.query(
    "SELECT d.id,d.display_name FROM dealer_memberships dm JOIN dealers d ON d.id=dm.dealer_id "+
    "WHERE dm.user_id=$1 AND dm.status='ACTIVE' AND dm.revoked_at IS NULL AND d.status='ACTIVE' "+
    "AND ($2::uuid IS NULL OR d.id=$2::uuid) ORDER BY d.id LIMIT 2",
    [actor.id,selected??null]);
  if(!r.rowCount)denied();
  if(!selected && (r.rowCount??0)>1)
    throw new HttpError(409,'DEALER_CONTEXT_REQUIRED','অনুমোদিত ডিলার অ্যাকাউন্ট নির্বাচন করুন');
  return {...actor,dealerId:r.rows[0].id as string,dealerName:r.rows[0].display_name as string};
}
async function requireLiveSession(tx:PoolClient,request:FastifyRequest,actorId:string){
  const token=request.cookies[cookieName];
  if(!token)throw new HttpError(401,'SESSION_REVOKED','আবার লগইন করুন');
  const hash=sessionTokenHash(token);
  const session=await tx.query(
    'SELECT s.user_id FROM sessions s JOIN users u ON u.id=s.user_id '+
    'WHERE s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>now() AND u.email_verified_at IS NOT NULL',
    [hash,actorId]);
  if(!session.rowCount)throw new HttpError(401,'SESSION_REVOKED','আবার লগইন করুন');
  return hash;
}
/** Revalidate under row locks at write time, not merely before the transaction. */
export async function requirePlatformAdminTx(tx:PoolClient,request:FastifyRequest,actorId:string){
  const hash=await requireLiveSession(tx,request,actorId);
  const r=await tx.query('SELECT public.dealer_lock_admin_authority($1,$2) AS authorized',
    [actorId,hash]);
  if(r.rows[0]?.authorized!==true)denied();
}
export async function requireDealerTx(tx:PoolClient,request:FastifyRequest,principal:DealerPrincipal){
  const hash=await requireLiveSession(tx,request,principal.id);
  const r=await tx.query('SELECT public.dealer_lock_member_authority($1,$2,$3) AS authorized',
    [principal.id,hash,principal.dealerId]);
  if(r.rows[0]?.authorized!==true)denied();
}
