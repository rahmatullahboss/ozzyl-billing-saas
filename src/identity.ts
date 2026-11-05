import { randomBytes, createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
export function hashIdentityToken(value: string){return createHash('sha256').update(value).digest('hex');}
export type IdentityPurpose = 'VERIFY_EMAIL' | 'STAFF_INVITE' | 'PASSWORD_RESET';
export async function issueIdentityToken(tx: PoolClient, userId: string, purpose: IdentityPurpose, shopId?: string | null) {
  const value = randomBytes(32).toString('base64url');
  const duration = purpose === 'PASSWORD_RESET' ? '30 minutes' : '24 hours';
  await tx.query(
    "INSERT INTO identity_tokens(token_hash,user_id,shop_id,purpose,expires_at) VALUES($1,$2,$3,$4,now()+$5::interval)",
    [hashIdentityToken(value), userId, shopId ?? null, purpose, duration]
  );
  return value;
}
export async function useIdentityToken(tx: PoolClient, value: string, purpose: IdentityPurpose) {
  if (value.length !== 43 || !/^[\w-]+$/.test(value)) return null;
  const tokenDigest = hashIdentityToken(value);
  const found = await tx.query(
    "SELECT user_id,shop_id,used_at,expires_at FROM identity_tokens WHERE token_hash=$1 AND purpose=$2 FOR UPDATE",
    [tokenDigest,purpose]
  );
  const item = found.rows[0];
  if (!item || item.used_at || item.expires_at <= new Date()) return null;
  await tx.query('UPDATE identity_tokens SET used_at=now() WHERE token_hash=$1',[tokenDigest]);
  return {userId:item.user_id as string,shopId:item.shop_id as string|null};
}
