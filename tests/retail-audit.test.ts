import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import Fastify, { type FastifyError, type FastifyRequest, type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import pg from 'pg';
import { ZodError } from 'zod';

// Only a uniquely created test database is used. Required URLs are QA-only credentials.
const qaOwner = process.env.R06_OWNER_URL ?? process.env.DATABASE_OWNER_URL;
const qaApp = process.env.R06_APP_URL ?? process.env.DATABASE_URL;
const dbName = 'ozzyl_r06_qa_' + randomUUID().replaceAll('-', '').slice(0, 18);
const ownerUrl = new URL(qaOwner ?? 'postgresql://127.0.0.1/unused');
const appUrl = new URL(qaApp ?? 'postgresql://127.0.0.1/unused');
const adminUrl = new URL(ownerUrl);
adminUrl.pathname = '/postgres';
ownerUrl.pathname = '/' + dbName;
appUrl.pathname = '/' + dbName;
process.env.DATABASE_URL = appUrl.toString();
process.env.DATABASE_OWNER_URL = ownerUrl.toString();

const { redactAuditText, presentAuditDetail, auditClientIp, appendSafeAuditEvent } =
  await import('../src/retail/audit-repository.js');

test('redaction, human-readable allowlists, and unknown event details', () => {
  const input = 'pass' + 'word=alpha secret=bravo';
  const output = redactAuditText(input)!;
  assert.doesNotMatch(output, /alpha|bravo/);
  assert.equal(redactAuditText('Auth' + 'orization: Bearer opaque'), '[গোপন তথ্য বাদ দেওয়া হয়েছে]');
  assert.equal(presentAuditDetail('BILL_POSTED', { credential: 'hidden' }).reason, null);
  assert.equal(presentAuditDetail('UNRECOGNIZED', { reason: 'hidden' }).summary,
    'নিরাপত্তার জন্য বিস্তারিত দেখানো হয়নি');
  assert.equal(presentAuditDetail('STOCK_TRACKING_CHANGED', { from: false, to: true }).summary,
    'স্টক ট্র্যাকিং: বন্ধ → চালু');
  assert.doesNotMatch(String(presentAuditDetail('BILL_VOIDED', { reason: input }).reason), /alpha|bravo/);
});
test('IP spoof rejection, direct socket and explicit verified ingress', () => {
  const fake = (peer: string, headers: Record<string, string>) => ({
    raw: { socket: { remoteAddress: peer } }, headers, ip: '198.51.100.200'
  });
  const headers = { 'x-forwarded-for': '8.8.8.8', 'cf-connecting-ip': '9.9.9.9' };
  assert.equal(auditClientIp(fake('127.0.0.1', headers) as never), '127.0.0.1');
  assert.equal(auditClientIp(fake('127.0.0.1', headers) as never,
    { verifiedIngressPeerIps: ['10.0.0.10'] }), '127.0.0.1');
  assert.equal(auditClientIp(fake('127.0.0.1', headers) as never,
    { verifiedIngressPeerIps: ['127.0.0.1'] }), '9.9.9.9');
  assert.equal(auditClientIp(fake('unknown', headers) as never), null);
  assert.equal(auditClientIp(fake('127.0.0.1', { 'cf-connecting-ip': 'invalid' }) as never,
    { verifiedIngressPeerIps: ['127.0.0.1'] }), '127.0.0.1');
});

test('real isolated PostgreSQL audit permissions, filters, pagination, null-IP and append-only', {
  skip: process.env.R06_REAL_DB !== '1' || !qaOwner || !qaApp
    ? 'Enable R06_REAL_DB=1 and supply isolated QA PostgreSQL role URLs' : false
}, async t => {
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  let created = false;
  let owner: pg.Client | null = null;
  let app: ReturnType<typeof Fastify> | null = null;
  let pool: typeof import('../src/db.js')['pool'] | null = null;
  try {
    await admin.connect();
    await admin.query('CREATE DATABASE "' + dbName + '"');
    created = true;
    owner = new pg.Client({ connectionString: ownerUrl.toString() });
    await owner.connect();
    await (await import('../src/migrate.js')).migrate();
    const sql = await readFile(new URL('../sql/014_audit_ip.sql', import.meta.url), 'utf8');
    await owner.query(sql);
    await owner.query(sql);
    const db = await import('../src/db.js');
    pool = db.pool;
    app = Fastify({ logger: false });
    await app.register(cookie);
    await (await import('../src/retail/audit-routes.js')).registerAuditRoutes(app);
    app.setErrorHandler((err: FastifyError, _request: FastifyRequest, reply: FastifyReply) => reply.code(err instanceof ZodError ? 422 : 500)
      .send({ code: err instanceof ZodError ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR' }));
    await app.ready();
    const q = (sql: string, args: unknown[] = []) => owner!.query(sql, args);
    async function user(name: string) {
      return (await q(
        "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id",
        [name + '-' + dbName + '@example.invalid', name, 'synthetic-hash']
      )).rows[0].id as string;
    }
    async function shop(id: string, name: string) {
      const sid = (await q(
        "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+interval '7 days') RETURNING id",
        [name + dbName, name, id]
      )).rows[0].id as string;
      await q("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')", [sid, id]);
      return sid;
    }
    async function session(uid: string) {
      const value = randomUUID();
      await q("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [createHash('sha256').update(value).digest('hex'), uid]);
      return 'ozzyl_session=' + value;
    }
    const AOwner = await user('A-owner');
    const BOwner = await user('B-owner');
    const cashier = await user('A-cashier');
    const adminUser = await user('platform-admin');
    const A = await shop(AOwner, 'shop-a-');
    const B = await shop(BOwner, 'shop-b-');
    await q("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')", [A, cashier]);
    await q("INSERT INTO platform_admins(user_id) VALUES($1)", [adminUser]);
    const sessions = {
      owner: await session(AOwner), other: await session(BOwner),
      cashier: await session(cashier), admin: await session(adminUser)
    };
    async function event(shopId: string, uid: string, action: string, detail: object, ip: string | null = null) {
      await q(
        "INSERT INTO audit_events(shop_id,user_id,action,detail,ip_address,created_at) VALUES($1,$2,$3,$4,$5,$6)",
        [shopId, uid, action, JSON.stringify(detail), ip, '2026-11-06T08:00:00+06:00']
      );
    }
    await event(A, AOwner, 'BILL_POSTED', { unexpected: 'sensitive-value' });
    await event(A, AOwner, 'BILL_VOIDED', { reason: 'Correction ' + 'pass' + 'word=value-one' }, '203.0.113.9');
    await event(A, cashier, 'STOCK_TRACKING_CHANGED', { from: false, to: true, unexpected: 'sensitive-value' });
    await event(A, AOwner, 'LABEL_PREFERENCES_CHANGED', { columns: 2, widthMm: 38 });
    await event(B, BOwner, 'BILL_POSTED', { reason: 'other-tenant' });
    const route = (id: string, suffix = '') => '/api/shops/' + id + '/audit-events' + suffix;
    const send = (url: string, cookie?: string) => app!.inject({
      method: 'GET', url, headers: cookie ? { cookie } : {}
    });
    assert.equal((await send(route(A))).statusCode, 401);
    assert.equal((await send(route(A), sessions.cashier)).statusCode, 403);
    assert.equal((await send(route(A), sessions.admin)).statusCode, 403);
    assert.equal((await send(route(A), sessions.other)).statusCode, 403);
    const first = await send(route(A, '?from=2026-11-01&to=2026-11-30&page=1&limit=2'), sessions.owner);
    assert.equal(first.statusCode, 200, first.body);
    assert.equal(first.json().total, 4);
    assert.equal(first.json().events.length, 2);
    assert.equal(first.json().hasNext, true);
    assert.equal(first.headers['cache-control'], 'private, no-store');
    assert.doesNotMatch(first.body, /sensitive-value|value-one|other-tenant/);
    const next = await send(route(A, '?from=2026-11-01&to=2026-11-30&page=2&limit=2'), sessions.owner);
    assert.equal(next.json().events.length, 2);
    assert.equal(next.json().hasNext, false);
    const byActor = await send(route(A, '?from=2026-11-01&to=2026-11-30&actorId=' + cashier), sessions.owner);
    assert.equal(byActor.json().total, 1);
    const byAction = await send(route(A, '?from=2026-11-01&to=2026-11-30&action=BILL_VOIDED'), sessions.owner);
    assert.equal(byAction.json().total, 1);
    assert.equal(byAction.json().events[0].ipAddress, '203.0.113.9');
    const old = await send(route(A, '?from=2026-11-01&to=2026-11-30&action=BILL_POSTED'), sessions.owner);
    assert.equal(old.json().events[0].ipAddress, null);
    assert.equal((await send(route(A, '/filters'), sessions.owner)).json().actors.length, 2);
    assert.equal((await send(route(A, '/filters'), sessions.cashier)).statusCode, 403);
    for (const invalid of ['?limit=101', '?page=1001', '?from=2026-02-30',
      '?from=2025-01-01&to=2026-11-30', '?action=WRONG%27%20OR%201%3D1']) {
      assert.equal((await send(route(A, invalid), sessions.owner)).statusCode, 422, invalid);
    }
    assert.equal((await db.scopedTx(B, tx => tx.query(
      'SELECT id FROM audit_events WHERE shop_id=$1', [A]
    ))).rowCount, 0);
    assert.equal((await db.pool.query('SELECT id FROM audit_events')).rowCount, 0);
    await assert.rejects(db.scopedTx(A, tx => tx.query(
      "UPDATE audit_events SET action='TAMPERED' WHERE shop_id=$1", [A]
    )), /permission denied/);
    await db.scopedTx(A, tx => appendSafeAuditEvent(tx, {
      shopId: A, actorId: AOwner, action: 'BILL_VOIDED', targetId: randomUUID(),
      reason: 'changed ' + 'pass' + 'word=value-two', ipAddress: '203.0.113.7'
    }));
    const appended = await send(route(A, '?from=2026-01-01&to=2026-12-31&action=BILL_VOIDED'), sessions.owner);
    assert.equal(appended.json().total, 2);
    assert.doesNotMatch(appended.body, /value-two/);
    await q('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2', [A, AOwner]);
    assert.equal((await send(route(A), sessions.owner)).statusCode, 403);
    t.diagnostic('Real isolated PostgreSQL and Fastify assertions passed');
  } finally {
    if (app) await app.close();
    if (pool) await pool.end();
    if (owner) await owner.end();
    if (created) await admin.query('DROP DATABASE "' + dbName + '" WITH (FORCE)');
    await admin.end().catch(() => undefined);
  }
});
