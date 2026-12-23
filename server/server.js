import http from 'node:http';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import webpush from 'web-push';
import { COLLECTIONS, canRead, canWrite, isAdmin, isStaff } from './rules.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(DIR, '../public');
const PORT = Number(process.env.PORT || 8080);
const STAFF_DOMAIN = '@gorevli.local';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? no(e) : ok(k))));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newId = () => crypto.randomBytes(15).toString('base64url');

class HttpError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
const denied = () => new HttpError(403, 'permission-denied');

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + (await scrypt(pw, salt)).toString('hex');
}
async function checkPassword(pw, stored) {
  const [salt, key] = String(stored).split(':');
  if (!key) return false;
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), await scrypt(pw, Buffer.from(salt, 'hex')));
}

async function init() {
  for (let i = 0; ; i++) {
    try { await pool.query('select 1'); break; } catch (e) { if (i > 30) throw e; await new Promise((r) => setTimeout(r, 1000)); }
  }
  await pool.query(`
    create sequence if not exists doc_ver;
    create table if not exists docs (col text, id text, data jsonb not null, ver bigint not null default nextval('doc_ver'), primary key (col, id));
    create table if not exists accounts (uid text primary key, email text unique, pass text, created timestamptz default now());
    create table if not exists sessions (token text primary key, uid text not null references accounts(uid) on delete cascade, seen timestamptz default now());
    create table if not exists config (key text primary key, value text not null);`);
  // İlk yönetici (yalnızca hiç yönetici yoksa oluşturulur)
  const { rowCount } = await pool.query("select 1 from docs where col='admins' limit 1");
  if (!rowCount) {
    const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const pw = process.env.ADMIN_PASSWORD || '';
    if (!email || pw.length < 8) console.warn('UYARI: Yönetici yok. ADMIN_EMAIL ve en az 8 karakterli ADMIN_PASSWORD verip yeniden başlatın.');
    else {
      const uid = newId();
      await pool.query('insert into accounts(uid,email,pass) values($1,$2,$3)', [uid, email, await hashPassword(pw)]);
      await pool.query("insert into docs(col,id,data) values('admins',$1,$2)", [uid, { role: 'admin' }]);
      console.log('Yönetici hesabı oluşturuldu:', email);
    }
  }
  const keys = webpush.generateVAPIDKeys();
  await pool.query("insert into config values('vapid',$1) on conflict do nothing", [JSON.stringify(keys)]);
  const vapid = JSON.parse((await pool.query("select value from config where key='vapid'")).rows[0].value);
  webpush.setVapidDetails(process.env.PUSH_CONTACT || `mailto:${process.env.ADMIN_EMAIL || 'admin@example.com'}`, vapid.publicKey, vapid.privateKey);
  return vapid.publicKey;
}

// ---------- Basit hız sınırı ----------
const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < ms);
  if (list.length >= max) throw new HttpError(429, 'auth/too-many-requests');
  list.push(now); hits.set(key, list);
}
setInterval(() => hits.clear(), 3600_000).unref();

// ---------- Oturum ----------
async function createSession(uid) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query('insert into sessions(token,uid) values($1,$2)', [sha(token), uid]);
  return token;
}
async function userOf(req) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) throw new HttpError(401, 'auth/no-session');
  const { rows } = await pool.query('select a.uid, a.email from sessions s join accounts a using(uid) where s.token=$1', [sha(token)]);
  if (!rows[0]) throw new HttpError(401, 'auth/no-session');
  return { ...rows[0], token };
}
const userJson = (u) => ({ uid: u.uid, email: u.email || null, isAnonymous: !u.email });

// ---------- Belgeler ----------
const readDoc = async (db, col, id) => (await db.query('select data, ver from docs where col=$1 and id=$2', [col, id])).rows[0] || null;
function checkRef(col, id) {
  if (!COLLECTIONS.includes(col)) throw new HttpError(400, 'invalid-argument');
  if (id !== undefined && (typeof id !== 'string' || !id || id.length > 400 || id.includes('/'))) throw new HttpError(400, 'invalid-argument');
}
const BAD = new Set(['__proto__', 'constructor', 'prototype']);
function resolve(v, now) {
  if (Array.isArray(v)) return v.map((x) => resolve(x, now));
  if (v && typeof v === 'object') {
    if (v.__st) return { __ts: now };
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (BAD.has(k)) throw new HttpError(400, 'invalid-argument');
      out[k] = resolve(x, now);
    }
    return out;
  }
  return v;
}
function apply(before, w, now) {
  if (w.op === 'delete') return null;
  if (!w.data || typeof w.data !== 'object' || Array.isArray(w.data)) throw new HttpError(400, 'invalid-argument');
  if (w.op === 'update' && !before) throw new HttpError(404, 'not-found');
  const out = w.op === 'update' || w.merge ? structuredClone(before || {}) : {};
  for (const [key, value] of Object.entries(w.data)) {
    const parts = w.op === 'update' ? key.split('.') : [key];
    if (parts.some((p) => BAD.has(p))) throw new HttpError(400, 'invalid-argument');
    let o = out;
    for (const p of parts.slice(0, -1)) o = o[p] = o[p] && typeof o[p] === 'object' ? o[p] : {};
    const last = parts.at(-1);
    if (value && value.__del) delete o[last]; else o[last] = resolve(value, now);
  }
  return out;
}

async function commit(uid, writes, reads) {
  if (!Array.isArray(writes) || !writes.length || writes.length > 500) throw new HttpError(400, 'invalid-argument');
  const db = await pool.connect();
  const now = Date.now();
  const done = [];
  try {
    await db.query('begin');
    await db.query('select pg_advisory_xact_lock(1)'); // yazmalar sıralı: sayaç ve kurallar tutarlı kalır
    for (const r of reads || []) {
      checkRef(r.col, r.id);
      if (String((await readDoc(db, r.col, r.id))?.ver ?? 0) !== String(r.ver)) throw new HttpError(409, 'aborted');
    }
    const before = new Map(), after = new Map();
    const get = async (col, id) => {
      const k = col + '/' + id;
      if (!before.has(k)) before.set(k, (await readDoc(db, col, id))?.data ?? null);
      return before.get(k);
    };
    for (const w of writes) {
      checkRef(w.col, w.id);
      const k = w.col + '/' + w.id;
      if (after.has(k)) throw new HttpError(400, 'invalid-argument');
      after.set(k, apply(await get(w.col, w.id), w, now));
    }
    const ctx = { uid, now, get, after: async (c, i) => (after.has(c + '/' + i) ? after.get(c + '/' + i) : get(c, i)) };
    for (const w of writes) {
      const b = await get(w.col, w.id), a = after.get(w.col + '/' + w.id);
      if (w.op === 'delete' && !b) continue;
      if (!(await canWrite(ctx, w.col, w.id, b, a))) throw denied();
      if (a) {
        await db.query("insert into docs(col,id,data) values($1,$2,$3) on conflict (col,id) do update set data=excluded.data, ver=nextval('doc_ver')", [w.col, w.id, a]);
      } else await db.query('delete from docs where col=$1 and id=$2', [w.col, w.id]);
      done.push({ col: w.col, id: w.id, before: b, after: a });
    }
    await db.query('commit');
  } catch (e) {
    await db.query('rollback').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
  broadcast([...new Set(done.map((d) => d.col))]);
  notify(done).catch((e) => console.warn('Bildirim hatası', e.message));
}

const OPS = { '==': '=', '>=': '>=', '<=': '<=' };
async function runQuery(uid, col, where = []) {
  checkRef(col);
  const params = [col];
  let sql = 'select id, data, ver from docs where col=$1';
  for (const [field, op, value] of where) {
    if (!OPS[op] || typeof value !== 'string') throw new HttpError(400, 'invalid-argument');
    params.push(field, value);
    sql += ` and data->>$${params.length - 1} ${OPS[op]} $${params.length}`;
  }
  const { rows } = await pool.query(sql + ' order by id limit 5000', params);
  const memo = new Map();
  const get = async (c, i) => { const k = c + '/' + i; if (!memo.has(k)) memo.set(k, (await readDoc(pool, c, i))?.data ?? null); return memo.get(k); };
  const out = [];
  for (const r of rows) if (await canRead({ uid, get }, col, r.id, r.data)) out.push({ id: r.id, data: r.data });
  return out;
}

// ---------- Canlı güncelleme (SSE): yalnızca "hangi koleksiyon değişti" bilgisi gider ----------
const streams = new Set();
function broadcast(cols) { if (cols.length) for (const res of streams) res.write(`data: ${JSON.stringify(cols)}\n\n`); }
setInterval(() => { for (const res of streams) res.write(': ping\n\n'); }, 25_000).unref();

// ---------- Arka plan bildirimi (Web Push) ----------
async function notify(done) {
  for (const { col, id, before, after } of done) {
    if (col === 'orders' && !before && after?.status === 'new') {
      const items = after.items.map((i) => `${i.qty || 1}× ${i.name}${i.option ? ' (' + i.option + ')' : ''}`).join(', ');
      await push({ title: `🔔 Yeni sipariş #${after.number}`, tag: 'order-' + id,
        body: `${after.name}${after.qrName ? ' · ' + after.qrName : ''} — ${items}${after.note ? ' · Not: ' + after.note : ''}`.slice(0, 240) });
    }
    if (col === 'calls' && after?.status === 'open' && (!before || before.status !== 'open' || before.createdAt?.__ts !== after.createdAt?.__ts)) {
      await push({ title: '🛎️ Personel çağrısı', tag: `call-${id}-${after.createdAt.__ts}`,
        body: `${after.name}${after.qrName ? ' · ' + after.qrName : ''}${after.message ? ' — ' + after.message : ''}`.slice(0, 240) });
    }
  }
}
async function push(data) {
  const { rows } = await pool.query("select id, data from docs where col='pushTokens'");
  const get = async (c, i) => (await readDoc(pool, c, i))?.data ?? null;
  await Promise.all(rows.map(async (r) => {
    const ctx = { uid: r.data.uid, get };
    const drop = () => pool.query("delete from docs where col='pushTokens' and id=$1", [r.id]);
    if (!(r.data.role === 'admin' ? await isAdmin(ctx) : await isStaff(ctx))) return drop();
    try {
      const sub = JSON.parse(r.data.sub);
      if (!String(sub.endpoint).startsWith('https://')) return drop();
      await webpush.sendNotification(sub, JSON.stringify({ data: { ...data, url: './#/admin/orders' } }), { TTL: 1800, urgency: 'high' });
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await drop(); else console.warn('Push', e.statusCode || e.message);
    }
  }));
}

// ---------- HTTP ----------
async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 1_500_000) throw new HttpError(413, 'invalid-argument'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { throw new HttpError(400, 'invalid-argument'); }
}
const ipOf = (req) => (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
const emailOf = (v) => String(v || '').trim().toLowerCase();

let vapidPublic;
async function api(req, res, route) {
  if (route === 'config') return { vapidKey: vapidPublic, adminEmail: process.env.ADMIN_EMAIL || '' };
  if (route === 'events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    streams.add(res);
    req.on('close', () => streams.delete(res));
    return;
  }
  if (req.method !== 'POST') throw new HttpError(405, 'invalid-argument');
  const b = await body(req);
  if (route === 'auth/anonymous') {
    limit('anon:' + ipOf(req), 3000, 3600_000);
    const uid = newId();
    await pool.query('insert into accounts(uid) values($1)', [uid]);
    return { token: await createSession(uid), user: { uid, email: null, isAnonymous: true } };
  }
  if (route === 'auth/login') {
    const email = emailOf(b.email);
    limit(`login:${ipOf(req)}:${email}`, 10, 300_000);
    const u = (await pool.query('select * from accounts where email=$1', [email])).rows[0];
    if (!u || !(await checkPassword(String(b.password || ''), u.pass))) throw new HttpError(400, 'auth/invalid-credential');
    return { token: await createSession(u.uid), user: userJson(u) };
  }
  const me = await userOf(req);
  if (route === 'auth/me') return { user: userJson(me) };
  if (route === 'auth/logout') { await pool.query('delete from sessions where token=$1', [sha(me.token)]); return {}; }
  if (route === 'auth/password') {
    if (!me.email) throw denied();
    if (String(b.password || '').length < 6) throw new HttpError(400, 'auth/weak-password');
    await pool.query('update accounts set pass=$1 where uid=$2', [await hashPassword(String(b.password)), me.uid]);
    await pool.query('delete from sessions where uid=$1 and token<>$2', [me.uid, sha(me.token)]);
    return {};
  }
  const get = async (c, i) => (await readDoc(pool, c, i))?.data ?? null;
  if (route === 'auth/staff') { // yalnızca yönetici: görevli hesabı açar
    if (!(await isAdmin({ uid: me.uid, get }))) throw denied();
    const email = emailOf(b.email), pw = String(b.password || '');
    if (!email.endsWith(STAFF_DOMAIN) || email === STAFF_DOMAIN) throw new HttpError(400, 'auth/invalid-email');
    if (pw.length < 6) throw new HttpError(400, 'auth/weak-password');
    const old = (await pool.query('select uid from accounts where email=$1', [email])).rows[0];
    if (old) {
      // Silinmiş görevli aynı adla yeniden eklenirse şifresi yenilenir; listedeki görevlinin şifresine dokunulmaz.
      if (!(await get('staff', old.uid))) {
        await pool.query('update accounts set pass=$1 where uid=$2', [await hashPassword(pw), old.uid]);
        await pool.query('delete from sessions where uid=$1', [old.uid]);
      }
      return { uid: old.uid };
    }
    const uid = newId();
    await pool.query('insert into accounts(uid,email,pass) values($1,$2,$3)', [uid, email, await hashPassword(pw)]);
    return { uid };
  }
  if (route === 'get') {
    checkRef(b.col, b.id);
    const d = await readDoc(pool, b.col, b.id);
    if (!(await canRead({ uid: me.uid, get }, b.col, b.id, d?.data))) {
      if (!d) return { exists: false, ver: 0 };
      throw denied();
    }
    return d ? { exists: true, data: d.data, ver: d.ver } : { exists: false, ver: 0 };
  }
  if (route === 'query') return { docs: await runQuery(me.uid, b.col, b.where) };
  if (route === 'commit') { await commit(me.uid, b.writes, b.reads); return {}; }
  throw new HttpError(404, 'not-found');
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
async function serveStatic(req, res, pathname) {
  let file = pathname === '/vendor/xlsx.full.min.js'
    ? path.join(DIR, 'node_modules/xlsx/dist/xlsx.full.min.js')
    : path.join(PUBLIC, pathname.endsWith('/') ? pathname + 'index.html' : pathname);
  if (pathname !== '/vendor/xlsx.full.min.js' && !file.startsWith(PUBLIC + path.sep)) throw new HttpError(404, 'not-found');
  let data;
  try { data = await readFile(file); } catch { throw new HttpError(404, 'not-found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!pathname.startsWith('/api/')) return await serveStatic(req, res, pathname);
    const out = await api(req, res, pathname.slice(5));
    if (out === undefined) return;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(out));
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: e.status ? e.code : 'internal' }));
  }
});

vapidPublic = await init();
server.listen(PORT, () => console.log('Çay-Kahve sunucusu: http://localhost:' + PORT));
