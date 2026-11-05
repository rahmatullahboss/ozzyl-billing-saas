import Fastify, { type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { z, ZodError } from 'zod';
import { randomUUID, createHash } from 'node:crypto';
import { pool, scopedTx } from './db.js';
import { config } from './config.js';
import { passwordHash, passwordMatches, createSession, actorFromRequest, shopActor, activeSubscription, sessionTokenHash, cookieName, type ShopActor } from './auth.js';
import { calculateLines, type BillLine } from './money.js';
import { makeCsv } from './csv.js';

export class HttpError extends Error {
  constructor(public statusCode: number, public code: string, message: string) { super(message); }
}
const bad = (code: string, message: string, status=400): never => { throw new HttpError(status,code,message); };
const uuid = z.string().uuid();
const authInput = z.object({ email: z.email().max(254).transform(x=>x.trim().toLowerCase()), password: z.string().min(8).max(128) });
const signupInput = authInput.extend({ displayName: z.string().trim().min(2).max(80), shopName: z.string().trim().min(2).max(100) });
const staffInput = authInput.extend({ displayName: z.string().trim().min(2).max(80) });
const billInput = z.object({
  lines: z.array(z.object({
    description: z.string().trim().min(1).max(200),
    quantity: z.string(),
    unitPriceMinor: z.number().int().nonnegative().safe().max(10_000_000_000)
  })).min(1).max(50),
  payments: z.array(z.object({
    method: z.enum(['CASH','MANUAL_MOBILE','MANUAL_BANK']),
    amountMinor: z.number().int().safe().nonnegative()
  })).min(1).max(3)
});
const voidInput = z.object({ reason: z.string().trim().min(4).max(300) });
const extendInput = z.object({days:z.number().int().min(1).max(365),reason:z.string().trim().min(8).max(300)});
const idParams = z.object({ shopId: uuid });
const billParams = idParams.extend({ billId: uuid });

async function requireActor(request: FastifyRequest) {
  const actor = await actorFromRequest(request);
  if (!actor) return bad('NOT_AUTHENTICATED','লগইন করুন',401);
  return actor;
}
async function requirePlatformAdmin(request: FastifyRequest) {
  const actor=await requireActor(request);
  const permit=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
  if(!permit.rowCount) bad('FORBIDDEN','প্ল্যাটফর্ম অ্যাডমিনের অনুমতি নেই',403);
  return actor;
}
async function requireShop(request: FastifyRequest, shopId: string, ownerOnly=false): Promise<ShopActor> {
  const actor = await requireActor(request);
  const member = await shopActor(request, shopId);
  if (!member || (ownerOnly && member.role !== 'OWNER')) return bad('FORBIDDEN','এই তথ্য দেখার অনুমতি নেই',403);
  return member;
}
function requireActive(member: ShopActor) {
  if (!activeSubscription(member)) bad('SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে',403);
}
function shopToday(): { from: Date; until: Date; date: string } {
  const date = new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
  const from = new Date(date+'T00:00:00+06:00');
  return { date, from, until: new Date(from.getTime()+86400_000) };
}
function dateWindow(from: string, to: string) {
  for (const d of [from,to]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d+'T00:00:00+06:00'))) bad('INVALID_DATE','সঠিক তারিখ দিন',422);
  const begin = new Date(from+'T00:00:00+06:00');
  const end = new Date(to+'T00:00:00+06:00');
  if (begin > end || end.getTime()-begin.getTime()>366*86400_000) bad('INVALID_RANGE','তারিখের পরিসর সঠিক নয়',422);
  return {begin, endExclusive:new Date(end.getTime()+86400_000)};
}
const formatInvoice = (r: Record<string,unknown>) => ({
  id: r.id, number: String(r.invoice_no).padStart(6,'0'),
  status: r.status, totalMinor: Number(r.total_minor), paidMinor: Number(r.paid_minor),
  cashierId: r.cashier_user_id, issuedAt: r.created_at,
  voidReason: r.void_reason ?? undefined
});
async function loadBill(member: ShopActor, billId: string) {
  return scopedTx(member.shopId, async tx => {
    const {from,until} = shopToday();
    const invoice = await tx.query(
      member.role === 'OWNER'
        ? 'SELECT * FROM invoices WHERE shop_id=$1 AND id=$2'
        : 'SELECT * FROM invoices WHERE shop_id=$1 AND id=$2 AND cashier_user_id=$3 AND created_at >= $4 AND created_at < $5',
      member.role==='OWNER'?[member.shopId,billId]:[member.shopId,billId,member.id,from,until]
    );
    if (!invoice.rowCount) return null;
    const lines = await tx.query('SELECT description,quantity::text AS quantity,unit_price_minor,total_minor FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no',[member.shopId,billId]);
    const payments = await tx.query('SELECT method, amount_minor FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[member.shopId,billId]);
    return {
      ...formatInvoice(invoice.rows[0]),
      storeName: member.shopName,
      lines: lines.rows.map(x=>({description:x.description,quantity:x.quantity,unitPriceMinor:Number(x.unit_price_minor),lineTotalMinor:Number(x.total_minor)})),
      payments: payments.rows.map(x=>({method:x.method,amountMinor:Number(x.amount_minor)}))
    };
  });
}

export async function buildApp() {
  const app = Fastify({ logger: {level:'error'}, bodyLimit: 64 * 1024 });
  await app.register(cookie);
  // Local single-process protection. Production multi-instance requires a shared/edge limiter.
  await app.register(rateLimit,{global:false});
  app.addHook('onRequest', async (request) => {
    if (['POST','PUT','PATCH','DELETE'].includes(request.method)) {
      const origin = request.headers.origin;
      if (origin && origin !== config.appOrigin) bad('INVALID_ORIGIN','অবৈধ অনুরোধ',403);
      // Browser clients must provide a non-simple header, preventing cross-origin form CSRF.
      if (request.headers['x-ozzyl-client'] !== '1') bad('CSRF_CHECK_FAILED','অনুরোধ যাচাই করা যায়নি',403);
    }
  });
  app.setErrorHandler((error,request,reply)=>{
    if (error instanceof ZodError) return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    if (error instanceof HttpError) return reply.code(error.statusCode).send({code:error.code,message:error.message});
    if (error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number' && error.statusCode < 500) return reply.code(error.statusCode).send({code:'INVALID_REQUEST',message:'অনুরোধ সঠিক নয়'});
    request.log.error({err:error},'Request failed');
    return reply.code(500).send({code:'INTERNAL_ERROR',message:'সার্ভারে সমস্যা হয়েছে'});
  });
  app.get('/api/health', async ()=>({ok:true,service:'ozzyl-billing',mode:'local-qa'}));

  app.post('/api/auth/register', {config:{rateLimit:{max:6,timeWindow:'1 hour'}}}, async (request,reply)=>{
    if (!config.localSignup || config.production) bad('SIGNUP_NOT_READY','সাইনআপ শুধু লোকাল QA-তে চালু আছে',403);
    const x=signupInput.parse(request.body);
    const password=await passwordHash(x.password);
    const client=await pool.connect();
    let userId='';
    let shopId='';
    try {
      await client.query('BEGIN');
      const u=await client.query('INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id',[x.email,x.displayName,password]);
      userId=u.rows[0].id;
      const slug='demo-'+randomUUID().slice(0,12);
      const s=await client.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+ interval '14 days') RETURNING id",[slug,x.shopName,userId]);
      shopId=s.rows[0].id;
      await client.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",[shopId,userId]);
      await client.query('COMMIT');
    } catch(e) {
      await client.query('ROLLBACK');
      if ((e as {code?:string}).code==='23505') bad('ALREADY_REGISTERED','এই ইমেইল ইতিমধ্যে ব্যবহৃত হয়েছে',409);
      throw e;
    } finally { client.release(); }
    await createSession(userId,reply);
    return reply.code(201).send({shopId,userId});
  });
  app.post('/api/auth/login', {config:{rateLimit:{max:8,timeWindow:'1 minute'}}}, async (request,reply)=>{
    const x=authInput.parse(request.body);
    const user=await pool.query('SELECT id,password_hash FROM users WHERE email=$1',[x.email]);
    const valid=!!user.rowCount && await passwordMatches(user.rows[0].password_hash,x.password);
    if (!valid) bad('LOGIN_FAILED','ইমেইল অথবা পাসওয়ার্ড সঠিক নয়',401);
    await createSession(user.rows[0].id,reply);
    return {ok:true};
  });
  app.post('/api/auth/logout', async (request,reply)=>{
    const token=request.cookies[cookieName];
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash=$1',[sessionTokenHash(token)]);
    reply.clearCookie(cookieName,{path:'/'});
    return {ok:true};
  });
  app.get('/api/me', async (request)=>{
    const actor=await requireActor(request);
    const r=await pool.query("SELECT m.shop_id, m.role, s.name, s.active_until FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.user_id=$1 AND m.active=true ORDER BY s.created_at",[actor.id]);
    const platform=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
    return {user:actor,shops:r.rows.map(x=>({id:x.shop_id,name:x.name,role:x.role,activeUntil:x.active_until})),isPlatformAdmin:!!platform.rowCount};
  });
  // Platform control plane: SaaS metadata only; these routes cannot read merchant invoices.
  app.get('/api/platform/shops',async(request)=>{
    await requirePlatformAdmin(request);
    const result=await pool.query(
      'SELECT s.id,s.slug,s.name,s.active_until,s.created_at,u.email AS owner_email FROM shops s JOIN users u ON u.id=s.owner_user_id ORDER BY s.created_at DESC LIMIT 100'
    );
    return {shops:result.rows.map(x=>({
      id:x.id,slug:x.slug,name:x.name,ownerEmail:x.owner_email,
      activeUntil:x.active_until,createdAt:x.created_at,
      status:new Date(x.active_until).getTime()>Date.now()?'ACTIVE':'EXPIRED'
    })),truncated:result.rowCount===100};
  });
  app.get('/api/platform/shops/:shopId/subscription/history',async(request)=>{
    await requirePlatformAdmin(request);
    const {shopId}=idParams.parse(request.params);
    const result=await pool.query(
      'SELECT id,old_until,new_until,days_added,reason,created_at FROM platform_subscription_audit WHERE shop_id=$1 ORDER BY created_at DESC LIMIT 100',
      [shopId]
    );
    return {events:result.rows};
  });
  app.post('/api/platform/shops/:shopId/subscription/extend',async(request)=>{
    const actor=await requirePlatformAdmin(request);
    const {shopId}=idParams.parse(request.params);
    const {days,reason}=extendInput.parse(request.body);
    const requestKey=request.headers['idempotency-key'];
    if(typeof requestKey!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(requestKey))bad('IDEMPOTENCY_REQUIRED','নিরাপদ রিকোয়েস্ট আইডি নেই',422);
    const hash=createHash('sha256').update(JSON.stringify({days,reason})).digest('hex');
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      // Row lock serializes renewals and replay within the same shop.
      const target=await client.query('SELECT active_until FROM shops WHERE id=$1 FOR UPDATE',[shopId]);
      if(!target.rowCount)bad('NOT_FOUND','দোকান পাওয়া যায়নি',404);
      const previous=await client.query(
        'SELECT request_hash,new_until FROM platform_subscription_audit WHERE shop_id=$1 AND request_key=$2',
        [shopId,requestKey]
      );
      if(previous.rowCount){
        if(previous.rows[0].request_hash!==hash)bad('IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডিতে ভিন্ন পরিবর্তন',409);
        await client.query('COMMIT');
        return {shopId,activeUntil:previous.rows[0].new_until,replayed:true};
      }
      const oldUntil=new Date(target.rows[0].active_until);
      const now=Date.now();
      const base=Math.max(oldUntil.getTime(),now);
      const newUntil=new Date(base+days*86400_000);
      await client.query('UPDATE shops SET active_until=$2 WHERE id=$1',[shopId,newUntil]);
      await client.query(
        'INSERT INTO platform_subscription_audit(shop_id,actor_user_id,request_key,request_hash,old_until,new_until,days_added,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [shopId,actor.id,requestKey,hash,oldUntil,newUntil,days,reason]
      );
      await client.query('COMMIT');
      return {shopId,activeUntil:newUntil,replayed:false};
    }catch(error){
      await client.query('ROLLBACK').catch(()=>undefined);
      throw error;
    }finally{client.release();}
  });
  app.post('/api/shops/:shopId/staff', {config:{rateLimit:{max:15,timeWindow:'1 hour'}}}, async (request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    requireActive(actor);
    const input=staffInput.parse(request.body);
    const password=await passwordHash(input.password);
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const newUser=await client.query('INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id',[input.email,input.displayName,password]);
      await client.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",[shopId,newUser.rows[0].id]);
      await client.query('COMMIT');
      return reply.code(201).send({id:newUser.rows[0].id,email:input.email});
    } catch(e) {
      await client.query('ROLLBACK');
      if ((e as {code?:string}).code==='23505') bad('ALREADY_REGISTERED','ইমেইল আগে থেকেই আছে',409);
      throw e;
    } finally {client.release();}
  });
  app.get('/api/shops/:shopId/staff', async (request)=>{
    const {shopId}=idParams.parse(request.params);
    await requireShop(request,shopId,true);
    const r=await pool.query('SELECT u.id,u.display_name,u.email,m.role,m.active FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.shop_id=$1 ORDER BY u.created_at',[shopId]);
    return {staff:r.rows};
  });
  app.post('/api/shops/:shopId/staff/:userId/disable', async (request)=>{
    const p=idParams.extend({userId:uuid}).parse(request.params);
    const actor=await requireShop(request,p.shopId,true);
    if (p.userId===actor.id) bad('CANNOT_DISABLE_OWNER','নিজেকে বন্ধ করা যাবে না',409);
    const r=await pool.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2 AND role='CASHIER' RETURNING user_id",[p.shopId,p.userId]);
    if (!r.rowCount) bad('NOT_FOUND','কর্মচারী পাওয়া যায়নি',404);
    return {ok:true};
  });
  app.post('/api/shops/:shopId/bills', async (request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId);
    requireActive(actor);
    const body=billInput.parse(request.body);
    const computed=calculateLines(body.lines as BillLine[]);
    const paymentsTotal=body.payments.reduce((s,p)=>s+BigInt(p.amountMinor),0n);
    if (paymentsTotal!==BigInt(computed.totalMinor)) bad('PAYMENT_MISMATCH','বিলের মোট ও পরিশোধের পরিমাণ সমান নয়',422);
    const key=request.headers['idempotency-key'];
    if (typeof key!=='string' || !/^[A-Za-z0-9_-]{16,100}$/.test(key)) bad('IDEMPOTENCY_REQUIRED','বিলের নিরাপদ রিকোয়েস্ট আইডি নেই',422);
    const action='post_bill_'+actor.id;
    const hash=createHash('sha256').update(JSON.stringify({lines:computed.lines,payments:body.payments})).digest('hex');
    const result=await scopedTx(shopId,async tx=>{
      // Revalidate membership and subscription while holding shop row lock.
      const lock=await tx.query('SELECT active_until FROM shops WHERE id=$1',[shopId]);
      const member=await tx.query('SELECT active FROM memberships WHERE shop_id=$1 AND user_id=$2',[shopId,actor.id]);
      if (!member.rowCount || !member.rows[0].active) bad('FORBIDDEN','অনুমতি বাতিল হয়েছে',403);
      if (!lock.rowCount || lock.rows[0].active_until <= new Date()) bad('SUBSCRIPTION_EXPIRED','মেয়াদ শেষ হয়েছে',403);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shopId,action,key]);
      if (idem.rows[0].request_hash!==hash) bad('IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডিতে ভিন্ন বিল পাঠানো হয়েছে',409);
      if (idem.rows[0].response_json) return {...idem.rows[0].response_json,replayed:true};
      const seq=await tx.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1) ON CONFLICT(shop_id) DO UPDATE SET last_number=invoice_sequences.last_number+1 RETURNING last_number',[shopId]);
      const no=seq.rows[0].last_number;
      const inv=await tx.query('INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,$2,$3,$4,$4) RETURNING id,created_at',[shopId,no,actor.id,computed.totalMinor]);
      const billId=inv.rows[0].id;
      for (const [i,line] of computed.lines.entries()) await tx.query(
        'INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [shopId,billId,i+1,line.description,line.quantity,line.unitPriceMinor,line.lineTotalMinor]
      );
      for (const payment of body.payments) await tx.query(
        'INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,$3,$4)',
        [shopId,billId,payment.method,payment.amountMinor]
      );
      await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id) VALUES($1,$2,'BILL_POSTED',$3)",[shopId,actor.id,billId]);
      const output={id:billId,number:String(no).padStart(6,'0'),status:'POSTED',totalMinor:computed.totalMinor,paidMinor:computed.totalMinor,issuedAt:inv.rows[0].created_at};
      await tx.query('UPDATE idempotency_keys SET response_json=$1 WHERE shop_id=$2 AND action=$3 AND idem_key=$4',[JSON.stringify(output),shopId,action,key]);
      return output;
    });
    return reply.code(result.replayed?200:201).send(result);
  });
  app.get('/api/shops/:shopId/bills/:billId',async(request)=>{
    const p=billParams.parse(request.params);
    const actor=await requireShop(request,p.shopId);
    const result=await loadBill(actor,p.billId);
    if(!result) bad('NOT_FOUND','বিল পাওয়া যায়নি',404);
    return result;
  });
  app.get('/api/shops/:shopId/bills/:billId/receipt',async(request)=>{
    const p=billParams.parse(request.params);
    const actor=await requireShop(request,p.shopId);
    const result=await loadBill(actor,p.billId);
    if(!result) bad('NOT_FOUND','বিল পাওয়া যায়নি',404);
    return result;
  });
  app.get('/api/shops/:shopId/my/today',async(request)=>{
    const {shopId}=idParams.parse(request.params);
    const actor=await requireShop(request,shopId);
    const {from,until,date}=shopToday();
    return scopedTx(shopId,async tx=>{
      const r=await tx.query(
        "SELECT id,invoice_no,status,total_minor,paid_minor,created_at FROM invoices WHERE shop_id=$1 AND cashier_user_id=$2 AND created_at >= $3 AND created_at < $4 ORDER BY created_at DESC LIMIT 150",
        [shopId,actor.id,from,until]
      );
      const totals=await tx.query(
        "SELECT COUNT(*) FILTER(WHERE status='POSTED')::int AS count,COALESCE(SUM(total_minor) FILTER(WHERE status='POSTED'),0)::bigint AS total FROM invoices WHERE shop_id=$1 AND cashier_user_id=$2 AND created_at >= $3 AND created_at < $4",
        [shopId,actor.id,from,until]
      );
      return {date,count:totals.rows[0].count,totalMinor:Number(totals.rows[0].total),bills:r.rows.map(formatInvoice)};
    });
  });
  app.get('/api/shops/:shopId/reports',async(request)=>{
    const {shopId}=idParams.parse(request.params);
    await requireShop(request,shopId,true);
    const {from,to}=z.object({from:z.string(),to:z.string()}).parse(request.query);
    const range=dateWindow(from,to);
    return scopedTx(shopId,async tx=>{
      const list=await tx.query(
        "SELECT i.*,u.display_name AS cashier_name FROM invoices i JOIN users u ON u.id=i.cashier_user_id WHERE i.shop_id=$1 AND i.created_at >= $2 AND i.created_at < $3 ORDER BY i.created_at DESC LIMIT 500",
        [shopId,range.begin,range.endExclusive]
      );
      const totals=await tx.query(
        "SELECT COUNT(*) FILTER(WHERE status='POSTED')::int AS count,COALESCE(SUM(total_minor) FILTER(WHERE status='POSTED'),0)::bigint AS total,COUNT(*) FILTER(WHERE status='VOIDED')::int AS void_count FROM invoices WHERE shop_id=$1 AND created_at >= $2 AND created_at < $3",
        [shopId,range.begin,range.endExclusive]
      );
      const byCashier=await tx.query(
        "SELECT i.cashier_user_id,u.display_name,COUNT(*) FILTER(WHERE i.status='POSTED')::int AS count,COALESCE(SUM(i.total_minor) FILTER(WHERE i.status='POSTED'),0)::bigint AS total FROM invoices i JOIN users u ON u.id=i.cashier_user_id WHERE i.shop_id=$1 AND i.created_at >= $2 AND i.created_at < $3 GROUP BY i.cashier_user_id,u.display_name ORDER BY total DESC",
        [shopId,range.begin,range.endExclusive]
      );
      const byPayment=await tx.query(
        "SELECT p.method,COALESCE(SUM(p.amount_minor),0)::bigint AS total FROM invoice_payments p JOIN invoices i ON i.id=p.invoice_id AND i.shop_id=p.shop_id WHERE i.shop_id=$1 AND i.status='POSTED' AND i.created_at >= $2 AND i.created_at < $3 GROUP BY p.method",
        [shopId,range.begin,range.endExclusive]
      );
      return {
        from,to,count:totals.rows[0].count,totalMinor:Number(totals.rows[0].total),voidCount:totals.rows[0].void_count,
        byCashier:byCashier.rows.map(x=>({cashierId:x.cashier_user_id,name:x.display_name,count:x.count,totalMinor:Number(x.total)})),
        byPayment:byPayment.rows.map(x=>({method:x.method,totalMinor:Number(x.total)})),
        bills:list.rows.map(x=>({...formatInvoice(x),cashierName:x.cashier_name})),
        truncated:list.rowCount===500
      };
    });
  });
  app.get('/api/shops/:shopId/reports/export.csv', async (request,reply)=>{
    const {shopId}=idParams.parse(request.params);
    // Ownership is verified server-side for every CSV request.
    await requireShop(request,shopId,true);
    const {from,to}=z.object({from:z.string(),to:z.string()}).parse(request.query);
    const range=dateWindow(from,to);
    const rows=await scopedTx(shopId,async tx=>tx.query(
      "SELECT i.invoice_no,i.status,i.created_at,i.total_minor,i.paid_minor,u.display_name AS cashier_name FROM invoices i JOIN users u ON u.id=i.cashier_user_id WHERE i.shop_id=$1 AND i.created_at >= $2 AND i.created_at < $3 ORDER BY i.created_at DESC,i.invoice_no DESC LIMIT 10001",
      [shopId,range.begin,range.endExclusive]
    ));
    if (rows.rows.length>10000) bad('EXPORT_TOO_LARGE','১০,০০০ বিলের বেশি; তারিখ সীমিত করুন',422);
    const csv=makeCsv([
      ['Invoice Number','Issued at (UTC)','Cashier','Status','Billed BDT (poisha)','Collected BDT (poisha)'],
      ...rows.rows.map(x=>[String(x.invoice_no).padStart(6,'0'),new Date(x.created_at).toISOString(),x.cashier_name,x.status,x.total_minor,x.status==='POSTED'?x.paid_minor:0])
    ]);
    return reply.header('content-type','text/csv; charset=utf-8')
      .header('content-disposition','attachment; filename="ozzyl-bills-'+from+'-to-'+to+'.csv"')
      .header('cache-control','private, no-store')
      .send(csv);
  });
  app.post('/api/shops/:shopId/bills/:billId/void',async(request)=>{
    const {shopId,billId}=billParams.parse(request.params);
    const actor=await requireShop(request,shopId,true);
    requireActive(actor);
    const {reason}=voidInput.parse(request.body);
    return scopedTx(shopId,async tx=>{
      const inv=await tx.query('SELECT status FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,billId]);
      if(!inv.rowCount) bad('NOT_FOUND','বিল পাওয়া যায়নি',404);
      if(inv.rows[0].status==='VOIDED') return {ok:true,alreadyVoided:true};
      await tx.query("UPDATE invoices SET status='VOIDED',voided_at=now(),voided_by=$3,void_reason=$4 WHERE shop_id=$1 AND id=$2",[shopId,billId,actor.id,reason]);
      await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'BILL_VOIDED',$3,$4)",[shopId,actor.id,billId,JSON.stringify({reason})]);
      return {ok:true,alreadyVoided:false};
    });
  });
  return app;
}
