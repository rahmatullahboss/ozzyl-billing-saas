/**
 * Random bearer-token primitives for a customer-facing invoice viewer.
 * Storage/authentication/expiry/revocation are NOT implemented by this file.
 * Persist only tokenHashHex in a shop-scoped, access-controlled DB record.
 * Never include plaintext tokens in logs, analytics or audit messages.
 */
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';

const TOKEN_BYTES=32;
const HASH_BYTES=32;
const TOKEN_FORMAT=/^[A-Za-z0-9_-]{43}$/;
const HASH_FORMAT=/^[0-9a-f]{64}$/;

function tokenBytes(token:string):Buffer|null {
  if(!TOKEN_FORMAT.test(token))return null;
  try{
    const bytes=Buffer.from(token,'base64url');
    return bytes.length===TOKEN_BYTES&&bytes.toString('base64url')===token?bytes:null;
  }catch{return null;}
}

/** Create a 256-bit unpredictable, URL-safe customer-view capability token. */
export function createInvoiceShareToken():{token:string;tokenHashHex:string} {
  const token=randomBytes(TOKEN_BYTES).toString('base64url');
  return {token,tokenHashHex:hashInvoiceShareToken(token)!};
}

/** Hash valid tokens for DB storage. Invalid tokens return null. */
export function hashInvoiceShareToken(token:string):string|null {
  const bytes=tokenBytes(token);
  return bytes?createHash('sha256').update(bytes).digest('hex'):null;
}

/** Compare a supplied capability against a server-stored SHA-256 digest. */
export function verifyInvoiceShareToken(token:string,tokenHashHex:string):boolean {
  if(!HASH_FORMAT.test(tokenHashHex))return false;
  const digest=hashInvoiceShareToken(token);
  if(!digest)return false;
  return timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(tokenHashHex,'hex'));
}
