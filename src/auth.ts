import { randomBytes, createHash } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { pool } from './db.js';
import { config } from './config.js';
import {insertAuthenticatedSession} from './auth-session-writer.js';

export type Actor = { id: string; name: string; email: string };
export type ShopActor = Actor & { active:true; shopId: string; shopName: string; role: 'OWNER' | 'CASHIER'; activeUntil: Date; subscriptionMode:'FIXED'|'ONGOING'; subscriptionDisabledAt:Date|null };
export const cookieName = 'ozzyl_session';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function passwordHash(password: string) { return argon2.hash(password, { type: argon2.argon2id }); }
export async function passwordMatches(hash: string, password: string) { return argon2.verify(hash, password); }
export async function createSession(userId: string, reply: FastifyReply) {
  const token = randomBytes(32).toString('base64url');
  await insertAuthenticatedSession(digest(token),userId);
  await pool.query('UPDATE users SET last_login_at=now() WHERE id=$1',[userId]);
  reply.setCookie(cookieName, token, { path: '/', httpOnly: true, secure: config.production, sameSite: 'lax', maxAge: 7 * 86400 });
}
export async function actorFromRequest(request: FastifyRequest): Promise<Actor | null> {
  const token = request.cookies[cookieName];
  if (!token) return null;
  const result = await pool.query(
    "SELECT u.id,u.display_name AS name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at > now() AND u.email_verified_at IS NOT NULL",
    [digest(token)]
  );
  return result.rowCount ? result.rows[0] as Actor : null;
}
export async function shopActor(request: FastifyRequest, shopId: string): Promise<ShopActor | null> {
  const actor = await actorFromRequest(request);
  if (!actor) return null;
  const r = await pool.query(
    'SELECT m.role,s.name AS shop_name,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 AND m.active=true AND m.invite_revoked_at IS NULL',
    [shopId, actor.id]
  );
  if (!r.rowCount) return null;
  return { ...actor, active:true, shopId, role: r.rows[0].role, shopName: r.rows[0].shop_name, activeUntil: r.rows[0].active_until, subscriptionMode:r.rows[0].subscription_mode, subscriptionDisabledAt:r.rows[0].subscription_disabled_at };
}
export function activeSubscription(actor: ShopActor) { return !actor.subscriptionDisabledAt && (actor.subscriptionMode==='ONGOING'||actor.activeUntil.getTime()>Date.now()); }
export function sessionTokenHash(token: string) { return digest(token); }
