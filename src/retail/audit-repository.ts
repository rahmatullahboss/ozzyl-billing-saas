import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { scopedTx } from '../db.js';

export type AuditFilter = {
  from: Date;
  until: Date;
  actorId?: string;
  action?: string;
  page: number;
  limit: number;
};

export type AuditEventView = {
  id: string;
  createdAt: string;
  actor: { id: string; name: string };
  action: string;
  targetId: string | null;
  reason: string | null;
  summary: string;
  ipAddress: string | null;
};
export type AuditPage = {
  events: AuditEventView[];
  page: number;
  limit: number;
  total: number;
  hasNext: boolean;
};
export type AuditOptions = {
  // Only supply a list of peer socket IPs behind an independently verified, access-restricted ingress.
  verifiedIngressPeerIps?: readonly string[];
};

// Do not use X-Forwarded-For or Fastify's proxy-dependent request.ip.
export function auditClientIp(request: FastifyRequest, opts: AuditOptions = {}): string | null {
  const peer = request.raw.socket.remoteAddress;
  if (!peer || !isIP(peer)) return null;
  const cloudflare = request.headers['cf-connecting-ip'];
  if (opts.verifiedIngressPeerIps?.includes(peer) &&
      typeof cloudflare === 'string' && isIP(cloudflare)) return cloudflare;
  return peer;
}

const sensitiveKeys = /(?:password|passphrase|authorization|cookie|session|token|api[_-]?key|secret|credential|private[_-]?key|access[_-]?key)/i;
const secretPattern = /\b(?:Bearer\s+\S+|sk-[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?|[A-Za-z0-9_-]{40,})\b/gi;
export function redactAuditText(value: unknown, maxLength = 240): string | null {
  if (typeof value !== 'string') return null;
  let text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!text) return null;
  // A free-text reason containing a secret-related term is hidden in full;
  // partial key=value replacement could leak multi-part header/token values.
  if (sensitiveKeys.test(text) || /\bBearer\b/i.test(text)) return '[গোপন তথ্য বাদ দেওয়া হয়েছে]';
  // Never echo key=value secrets or recognizable opaque credentials.
  text = text.replace(/\b(?:password|passphrase|authorization|cookie|session[_-]?token|refresh[_-]?token|access[_-]?token|api[_-]?key|secret|credential)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '[গোপন]');
  text = text.replace(secretPattern, '[গোপন]');
  text = text.replace(/\b\d{13,19}\b/g, '[গোপন]');
  text = text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[ইমেইল গোপন]');
  text = text.replace(/[<>]/g, '');
  return text.length > maxLength ? text.slice(0, maxLength) + '…' : text;
}
function safeDetail(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}
function safeBoolean(value: unknown): string {
  return typeof value === 'boolean' ? (value ? 'চালু' : 'বন্ধ') : 'অজানা';
}
function safeUnit(value: unknown, minimum: number, maximum: number): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum
    ? String(value) : null;
}
export function presentAuditDetail(action: string, unsafeDetail: unknown): { reason: string | null; summary: string } {
  const detail = safeDetail(unsafeDetail);
  // An explicit allowlist: unknown keys are never displayed, even for known actions.
  const reason = ['BILL_VOIDED','BILL_REFUNDED','REFUND_POLICY_CHANGED'].includes(action) ? redactAuditText(detail.reason) : null;
  switch (action) {
    case 'BILL_POSTED': return { reason: null, summary: 'নতুন বিল সংরক্ষণ করা হয়েছে' };
    case 'BILL_VOIDED': return { reason, summary: 'বিল বাতিল করা হয়েছে' };
    case 'BILL_REFUNDED': {
      const amount=safeUnit(detail.amountMinor,1,9_007_199_254_740_991);
      return {reason,summary:'পূর্ণ বিক্রির রিফান্ড রেকর্ড'+(amount?' · '+amount+' পয়সা':'')+' (স্বয়ংক্রিয় ব্যাংক রিভার্সাল নয়)'};
    }
    case 'REFUND_POLICY_CHANGED':return {reason,summary:'ক্যাশিয়ার রিফান্ড অনুমতি: '+safeBoolean(detail.from)+' → '+safeBoolean(detail.to)};
    case 'STOCK_TRACKING_CHANGED':
      return { reason: null, summary: `স্টক ট্র্যাকিং: ${safeBoolean(detail.from)} → ${safeBoolean(detail.to)}` };
    case 'LABEL_PREFERENCES_CHANGED': {
      const parts: string[] = [];
      for (const [key, label, min, max] of [
        ['widthMm', 'প্রস্থ', 20, 150], ['heightMm', 'উচ্চতা', 15, 150],
        ['gapMm', 'ফাঁক', 0, 15], ['marginMm', 'মার্জিন', 0, 12],
        ['columns', 'কলাম', 1, 8]
      ] as const) {
        const safe = safeUnit(detail[key], min, max);
        if (safe !== null) parts.push(`${label}: ${safe}${key === 'columns' ? '' : ' মিমি'}`);
      }
      if (['ROLL', 'A4', 'A5'].includes(String(detail.pageFormat))) parts.push(`পেপার: ${detail.pageFormat}`);
      return { reason: null, summary: parts.length ? parts.join(' · ') : 'লেবেল সেটিং পরিবর্তন' };
    }
    default: return { reason: null, summary: 'নিরাপত্তার জন্য বিস্তারিত দেখানো হয়নি' };
  }
}
export type SafeAuditWrite =
  | { shopId: string; actorId: string; action: 'BILL_POSTED'; targetId: string; ipAddress?: string | null }
  | { shopId: string; actorId: string; action: 'BILL_VOIDED'; targetId: string; reason: string; ipAddress?: string | null }
  | { shopId: string; actorId: string; action: 'STOCK_TRACKING_CHANGED'; targetId: string; from: boolean; to: boolean; ipAddress?: string | null }
  | { shopId: string; actorId: string; action: 'LABEL_PREFERENCES_CHANGED'; widthMm: number; heightMm: number; gapMm: number; marginMm: number; columns: number; pageFormat: 'ROLL' | 'A4' | 'A5'; ipAddress?: string | null };

// Optional future writer for Agent 00: never accepts an arbitrary request body or arbitrary JSON detail.
export async function appendSafeAuditEvent(tx: PoolClient, event: SafeAuditWrite): Promise<void> {
  let detail: Record<string, unknown> = {};
  if (event.action === 'BILL_VOIDED') detail = { reason: redactAuditText(event.reason) ?? 'কারণ দেওয়া হয়নি' };
  if (event.action === 'STOCK_TRACKING_CHANGED') detail = { from: event.from, to: event.to };
  if (event.action === 'LABEL_PREFERENCES_CHANGED') {
    const { widthMm, heightMm, gapMm, marginMm, columns, pageFormat } = event;
    detail = { widthMm, heightMm, gapMm, marginMm, columns, pageFormat };
  }
  if (Object.keys(detail).some(key => sensitiveKeys.test(key))) throw new Error('Unsafe audit key');
  const ip = event.ipAddress && isIP(event.ipAddress) ? event.ipAddress : null;
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail,ip_address) VALUES($1,$2,$3,$4,$5,$6)',
    [event.shopId, event.actorId, event.action, 'targetId' in event ? event.targetId : null, JSON.stringify(detail), ip]
  );
}

type DbEvent = {
  id: string; created_at: Date | string; user_id: string; actor_name: string;
  action: string; target_id: string | null; detail: unknown; ip_address: string | null;
};

export async function listShopAuditEvents(shopId: string, ownerId: string, filters: AuditFilter): Promise<AuditPage> {
  return scopedTx(shopId, async tx => {
    await assertActiveOwner(tx, shopId, ownerId);
    const args: unknown[] = [shopId, filters.from, filters.until];
    const where = ['e.shop_id=$1', 'e.created_at >= $2', 'e.created_at < $3'];
    if (filters.actorId) { args.push(filters.actorId); where.push(`e.user_id=$${args.length}`); }
    if (filters.action) { args.push(filters.action); where.push(`e.action=$${args.length}`); }
    const clause = where.join(' AND ');
    const count = await tx.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM audit_events e WHERE ${clause}`, args
    );
    const total = Number(count.rows[0]?.total ?? 0);
    args.push(filters.limit, (filters.page - 1) * filters.limit);
    const page = await tx.query<DbEvent>(
      `SELECT e.id, e.created_at, e.user_id, COALESCE(u.display_name,'অজানা সদস্য') AS actor_name,
       e.action, e.target_id, e.detail, host(e.ip_address) AS ip_address
       FROM audit_events e LEFT JOIN users u ON u.id=e.user_id
       WHERE ${clause} ORDER BY e.created_at DESC, e.id DESC
       LIMIT $${args.length - 1} OFFSET $${args.length}`, args
    );
    return { events: page.rows.map(x => {
      const safe = presentAuditDetail(x.action, x.detail);
      return {
        id: x.id, createdAt: new Date(x.created_at).toISOString(), actor: { id: x.user_id, name: x.actor_name },
        action: x.action, targetId: x.target_id, ...safe, ipAddress: x.ip_address ?? null
      };
    }), page: filters.page, limit: filters.limit, total, hasNext: filters.page * filters.limit < total };
  });
}
export class AuditAccessRevoked extends Error { constructor() { super('Audit owner access revoked'); } }
async function assertActiveOwner(tx: PoolClient, shopId: string, ownerId: string): Promise<void> {
  const r = await tx.query(
    "SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND active=true AND role='OWNER' FOR SHARE",
    [shopId, ownerId]
  );
  if (!r.rowCount) throw new AuditAccessRevoked();
}

export async function listAuditFilterOptions(shopId: string, ownerId: string): Promise<{
  actors: Array<{ id: string; name: string }>;
  actions: string[];
}> {
  return scopedTx(shopId, async tx => {
    await assertActiveOwner(tx, shopId, ownerId);
    const actors = await tx.query<{ id: string; name: string }>(
      `SELECT DISTINCT e.user_id AS id, COALESCE(u.display_name,'অজানা সদস্য') AS name
       FROM audit_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.shop_id=$1
       ORDER BY name, id LIMIT 500`, [shopId]
    );
    const actions = await tx.query<{ action: string }>(
      'SELECT DISTINCT action FROM audit_events WHERE shop_id=$1 ORDER BY action LIMIT 100', [shopId]
    );
    return { actors: actors.rows, actions: actions.rows.map(x => x.action) };
  });
}
