// Kurum sunucusu istemcisi: veri erişimi, canlı güncelleme ve oturum.
const BASE = new URL('../api/', import.meta.url).href;
const TOKEN = 'cay.session';
const store = {
  get: () => { try { return localStorage.getItem(TOKEN); } catch { return null; } },
  set: (v) => { try { v ? localStorage.setItem(TOKEN, v) : localStorage.removeItem(TOKEN); } catch { /* yoksay */ } }
};
let token = store.get();

async function call(route, body) {
  let res;
  try {
    res = await fetch(BASE + route, body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body)
    });
  } catch { throw Object.assign(new Error('Sunucuya ulaşılamadı'), { code: 'unavailable' }); }
  const out = await res.json().catch(() => ({ code: 'unavailable' }));
  if (!res.ok) throw Object.assign(new Error(out.code), { code: out.code });
  return out;
}

export const config = await call('config').catch(() => ({ vapidKey: '', adminEmail: '' }));
export const ADMIN_EMAIL = config.adminEmail;
export const configured = true;

// ---------- Zaman damgası ----------
class Timestamp {
  constructor(ms) { this.ms = ms; }
  toMillis() { return this.ms; }
  toDate() { return new Date(this.ms); }
}
const revive = (v) => {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') return typeof v.__ts === 'number' ? new Timestamp(v.__ts) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  return v;
};
export const serverTimestamp = () => ({ __st: true });
export const deleteField = () => ({ __del: true });

// ---------- Başvurular ----------
export const db = {};
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
export const collection = (_db, col) => ({ col, where: [] });
export const doc = (a, col, id) => (a === db ? { col, id } : { col: a.col, id: newId() });
export const where = (f, op, v) => [f, op, v];
export const query = (c, ...w) => ({ col: c.col, where: [...c.where, ...w] });

const docSnap = (id, raw, ref) => ({ id, ref, exists: () => !!raw, data: () => (raw ? revive(raw) : undefined), metadata: { hasPendingWrites: false } });
async function fetchRef(ref) {
  if (ref.id !== undefined) {
    const r = await call('get', { col: ref.col, id: ref.id });
    return { raw: r.exists ? r.data : null, ver: r.ver };
  }
  return { raw: (await call('query', { col: ref.col, where: ref.where })).docs };
}
function querySnap(col, rows, prev) {
  const docs = rows.map((r) => docSnap(r.id, r.data, { col, id: r.id }));
  return {
    docs, size: docs.length, empty: !docs.length, forEach: (f) => docs.forEach(f),
    docChanges: () => [
      ...docs.filter((d, i) => prev.get(d.id) !== JSON.stringify(rows[i].data)).map((d) => ({ type: prev.has(d.id) ? 'modified' : 'added', doc: d })),
      ...[...prev].filter(([id]) => !rows.some((r) => r.id === id)).map(([id, json]) => ({ type: 'removed', doc: docSnap(id, JSON.parse(json)) }))
    ]
  };
}
export const getDoc = async (ref) => docSnap(ref.id, (await fetchRef(ref)).raw, ref);
export const getDocs = async (ref) => querySnap(ref.col, (await fetchRef(ref)).raw, new Map());

// ---------- Canlı dinleme ----------
const watchers = new Set();
let source = null;
function connect() {
  if (source) return;
  source = new EventSource(BASE + 'events');
  source.onopen = () => watchers.forEach((w) => w.refresh()); // kopukluktan sonra her şeyi tazele
  source.onmessage = (e) => {
    const cols = JSON.parse(e.data);
    watchers.forEach((w) => { if (cols.includes(w.col) || cols.includes('admins') || cols.includes('staff')) w.refresh(); });
  };
}
export function onSnapshot(ref, next, error) {
  let last = null, prev = new Map(), busy = false, again = false;
  const w = {
    col: ref.col,
    async refresh() {
      if (busy) { again = true; return; }
      busy = true;
      try {
        do {
          again = false;
          const { raw } = await fetchRef(ref);
          const json = JSON.stringify(raw);
          if (json === last || !watchers.has(w)) continue;
          last = json;
          if (ref.id !== undefined) next(docSnap(ref.id, raw, ref));
          else { next(querySnap(ref.col, raw, prev)); prev = new Map(raw.map((r) => [r.id, JSON.stringify(r.data)])); }
        } while (again);
      } catch (e) {
        console.warn(e);
        if (e.code !== 'unavailable') { watchers.delete(w); if (error) error(e); }
      } finally { busy = false; }
    }
  };
  watchers.add(w);
  connect();
  w.refresh();
  return () => watchers.delete(w);
}

// ---------- Yazma ----------
const W = (op, ref, data, opts) => ({ op, col: ref.col, id: ref.id, data, merge: !!opts?.merge });
const commit = (writes, reads) => call('commit', { writes, reads });
export const setDoc = (ref, data, opts) => commit([W('set', ref, data, opts)]);
export const updateDoc = (ref, data) => commit([W('update', ref, data)]);
export const deleteDoc = (ref) => commit([W('delete', ref)]);
export async function addDoc(col, data) { const ref = doc(col); await setDoc(ref, data); return ref; }
export function writeBatch() {
  const writes = [];
  return {
    set(r, d, o) { writes.push(W('set', r, d, o)); return this; },
    update(r, d) { writes.push(W('update', r, d)); return this; },
    delete(r) { writes.push(W('delete', r)); return this; },
    commit: () => (writes.length ? commit(writes) : Promise.resolve())
  };
}
export async function runTransaction(_db, fn) {
  for (let i = 0; ; i++) {
    const reads = [], writes = [];
    const result = await fn({
      async get(ref) { const r = await fetchRef(ref); reads.push({ col: ref.col, id: ref.id, ver: r.ver }); return docSnap(ref.id, r.raw, ref); },
      set(r, d, o) { writes.push(W('set', r, d, o)); },
      update(r, d) { writes.push(W('update', r, d)); }
    });
    try { await commit(writes, reads); return result; } catch (e) {
      if (e.code !== 'aborted' || i >= 8) throw e;
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 200));
    }
  }
}

// ---------- Oturum ----------
export const auth = { currentUser: null };
export const STAFF_EMAIL_DOMAIN = 'gorevli.local';
export function normalizeUsername(u) {
  const tr = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u' };
  return String(u || '').trim().toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => tr[c]).replace(/\s+/g, '');
}
export const staffEmail = (u) => `${normalizeUsername(u)}@${STAFF_EMAIL_DOMAIN}`;
export const createStaffAccount = async (email, password) => (await call('auth/staff', { email, password })).uid;

export const session = { user: null, isAdmin: false, isStaff: false, staffName: '', staffGender: '', error: null, ready: false };
const listeners = new Set();
let resolveReady;
const readyPromise = new Promise((r) => { resolveReady = r; });
export const whenReady = () => readyPromise;
export function onSession(cb) { listeners.add(cb); return () => listeners.delete(cb); }

async function setUser(user) {
  auth.currentUser = user;
  Object.assign(session, { user, error: null, isAdmin: false, isStaff: false, staffName: '', staffGender: '' });
  if (user && !user.isAnonymous) {
    try {
      session.isAdmin = (await getDoc(doc(db, 'admins', user.uid))).exists();
      if (!session.isAdmin) {
        const st = await getDoc(doc(db, 'staff', user.uid));
        session.isStaff = st.exists() && st.data().active === true;
        if (session.isStaff) { session.staffName = st.data().name || ''; session.staffGender = st.data().gender || ''; }
      }
    } catch (e) { console.warn('Yönetici/görevli kontrolü yapılamadı', e); }
  }
  session.ready = true;
  resolveReady();
  listeners.forEach((f) => { try { f(session); } catch (e) { console.error(e); } });
}
function useToken(t) { token = t; store.set(t); }

async function anonymous() {
  const r = await call('auth/anonymous', {});
  useToken(r.token);
  await setUser(r.user);
}
export async function signInWithEmailAndPassword(_auth, email, password) {
  const r = await call('auth/login', { email, password });
  useToken(r.token);
  await setUser(r.user);
}
export async function signOut() {
  await call('auth/logout', {}).catch(() => {});
  useToken(null);
  watchers.clear();
  await anonymous();
}
export const updatePassword = (_user, password) => call('auth/password', { password });

(async () => {
  try {
    if (token) {
      try { return await setUser((await call('auth/me', {})).user); } catch (e) { if (e.code !== 'auth/no-session') throw e; useToken(null); }
    }
    await anonymous();
  } catch (e) {
    console.error(e);
    session.error = e;
    session.ready = true;
    resolveReady();
    listeners.forEach((f) => f(session));
  }
})();
