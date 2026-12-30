// Yeni sipariş / personel çağrısı olduğunda görevli ve yönetici cihazlarına arka plan (Web Push) bildirimi gönderir.
// Ekran kapalı olsa da bildirim gelir. Jetonlar /pushTokens/{token} belgelerinde tutulur.
const { onDocumentCreated, onDocumentWritten, onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

initializeApp();
const db = getFirestore();

// Firestore veritabanının bulunduğu bölgeyle aynı (ya da yakın) olmalı. Gerekirse FUNCTIONS_REGION değişkeniyle değiştirin.
const REGION = process.env.PUSH_REGION || 'europe-west1';

// Yetkisi hâlâ geçerli olan jetonlar (pasife alınan görevlinin jetonu silinir).
// Kişinin bağlı olduğu çay ocağı ('' = herkese bildir)
const DEFAULT_STATIONS = ['Makam Çay Ocağı', 'Yemekhane Çay Ocağı'];
async function stationList() {
  const list = (await db.doc('settings/app').get()).data()?.stations;
  return Array.isArray(list) ? list : DEFAULT_STATIONS;
}
async function stationOf(userId) {
  if (!userId) return '';
  const name = (await db.doc(`users/${userId}`).get()).data()?.station;
  return (await stationList()).includes(name) ? name : '';
}

async function activeTokens(station) {
  const snap = await db.collection('pushTokens').get();
  if (snap.empty) return [];
  const staffCache = new Map();
  const adminCache = new Map();
  const ok = [];
  const stale = [];
  const stations = station ? await stationList() : [];
  for (const d of snap.docs) {
    const { uid, role } = d.data();
    // basın görevlisi ve kişi jetonları: sipariş bildirimi gitmez, silinmez de
    if (role === 'press' || role === 'member') continue;
    let allowed = false;
    if (role === 'admin') {
      if (!adminCache.has(uid)) adminCache.set(uid, (await db.doc(`admins/${uid}`).get()).exists);
      allowed = adminCache.get(uid);
    } else {
      if (!staffCache.has(uid)) { const s = await db.doc(`staff/${uid}`).get(); staffCache.set(uid, s.exists && s.data().active === true ? { station: s.data().station } : false); }
      allowed = staffCache.get(uid);
    }
    if (!allowed) { stale.push(d); continue; }
    // Başka ocağın görevlisi: jeton silinmez, yalnızca bu bildirim gönderilmez
    if (station && role !== 'admin' && stations.includes(allowed.station) && allowed.station !== station) continue;
    ok.push(d);
  }
  await Promise.all(stale.map((d) => d.ref.delete().catch(() => {})));
  return ok.map((d) => d.id);
}

async function push({ station, ...data }) {
  await send(await activeTokens(station), data);
}

async function send(tokens, { title, body, tag, url }) {
  if (!tokens.length) return;
  // Yalnızca "data" gönderilir; bildirimi sw.js içindeki push olayı gösterir (ses, titreşim, tekrar uyarı).
  const res = await getMessaging().sendEachForMulticast({
    tokens,
    data: { title, body, tag, url },
    webpush: { headers: { Urgency: 'high', TTL: '1800' } },
    android: { priority: 'high', ttl: 1800 * 1000 }
  });
  const dead = [];
  res.responses.forEach((r, i) => {
    const c = r.error && r.error.code;
    if (c === 'messaging/registration-token-not-registered' || c === 'messaging/invalid-registration-token') dead.push(tokens[i]);
    else if (r.error) console.warn('FCM hata', c);
  });
  await Promise.all(dead.map((t) => db.doc(`pushTokens/${t}`).delete().catch(() => {})));
}

const itemsText = (items) => (items || []).map((i) => `${i.qty || 1}× ${i.name}${i.option ? ' (' + i.option + ')' : ''}`).join(', ');

exports.notifyNewOrder = onDocumentCreated({ document: 'orders/{id}', region: REGION }, async (event) => {
  const o = event.data && event.data.data();
  if (!o || o.status !== 'new') return;
  await push({
    station: await stationOf(o.userId),
    title: `Yeni sipariş #${o.number}`,
    body: `${o.name}${o.qrName ? ' · ' + o.qrName : ''} — ${o.voice ? 'Sesli sipariş (dinlemek için açın)' : itemsText(o.items)}${o.note ? ' · Not: ' + o.note : ''}`.slice(0, 240),
    tag: `order-${event.params.id}`,
    url: './#/admin/orders'
  });
});

exports.notifyCall = onDocumentWritten({ document: 'calls/{uid}', region: REGION }, async (event) => {
  const after = event.data && event.data.after && event.data.after.data();
  const before = event.data && event.data.before && event.data.before.data();
  if (!after || after.status !== 'open') return;
  // Yeni çağrı: belge yeni oluştu ya da önceki çağrı kapanıp yenisi açıldı (createdAt değişti)
  const isNew = !before || before.status !== 'open' || String(before.createdAt && before.createdAt.toMillis()) !== String(after.createdAt && after.createdAt.toMillis());
  if (!isNew) return;
  const member = (await db.doc(`members/${event.params.uid}`).get()).data();
  await push({
    station: await stationOf(member?.userId),
    title: 'Personel çağrısı',
    body: `${after.name}${after.qrName ? ' · ' + after.qrName : ''}${after.message ? ' — ' + after.message : ''}`.slice(0, 240),
    tag: `call-${event.params.uid}-${after.createdAt ? after.createdAt.toMillis() : Date.now()}`,
    url: './#/admin/orders'
  });
});

// Sipariş sahibi görevli notuna yanıt yazınca görevli ve yönetici cihazlarına bildirim gider.
exports.notifyCustomerReply = onDocumentUpdated({ document: 'orders/{id}', region: REGION }, async (event) => {
  const before = event.data.before.data();
  const o = event.data.after.data();
  if (!o.customerReply || o.customerReply === before.customerReply || !['new', 'preparing', 'ready'].includes(o.status)) return;
  await push({
    station: await stationOf(o.userId),
    title: `Yanıt geldi · sipariş #${o.number}`,
    body: `${o.name}: ${o.customerReply}`.slice(0, 240),
    tag: `order-reply-${event.params.id}`,
    url: './#/admin/orders'
  });
});

// Personel çağrısı yanıtlanınca (yazılı yanıt ya da "ilgilenildi") çağıranın cihazlarına bildirim gider.
exports.notifyCallReply = onDocumentUpdated({ document: 'calls/{uid}', region: REGION }, async (event) => {
  const before = event.data.before.data();
  const after = event.data.after.data();
  const replied = after.reply && after.reply !== before.reply;
  const handled = before.status === 'open' && after.status === 'done';
  if (!replied && !handled) return;
  const snap = await db.collection('pushTokens').where('uid', '==', event.params.uid).get();
  await send(snap.docs.map((d) => d.id), {
    title: replied ? 'Personel yanıtladı' : 'Personel ilgileniyor',
    body: String(replied ? after.reply : 'Çağrınız alındı.').slice(0, 240),
    tag: `reply-${event.params.uid}-${after.createdAt ? after.createdAt.toMillis() : 0}`,
    url: './#/'
  });
});

// Duyuru: yönetici "bildirim de gönder" dediyse kayıtlı bütün cihazlara gider.
exports.notifyAnnouncement = onDocumentCreated({ document: 'announcements/{id}', region: REGION }, async (event) => {
  const a = event.data && event.data.data();
  if (!a || a.notify !== true) return;
  const tokens = (await db.collection('pushTokens').get()).docs.map((d) => d.id);
  for (let i = 0; i < tokens.length; i += 500) {
    await send(tokens.slice(i, i + 500), { title: 'Duyuru', body: String(a.text).slice(0, 240), tag: `news-${event.params.id}`, url: './#/' });
  }
});

// Basın görevlisi çağrısı: yalnızca çağrılan görevlinin cihazlarına bildirim gider.
// Görevli "İlgileniyorum" demediği sürece bildirim tekrarlanır (toplam PRESS_REPEAT kez).
const PRESS_REPEAT = 3;
const PRESS_WAIT_MS = 10000;

exports.notifyPressCall = onDocumentCreated({ document: 'pressCalls/{id}', region: REGION, timeoutSeconds: 120 }, async (event) => {
  const c = event.data && event.data.data();
  if (!c || c.status !== 'open') return;
  const officer = await db.doc(`press/${c.officerId}`).get();
  if (!officer.exists || officer.data().active !== true) return;
  for (let i = 0; i < PRESS_REPEAT; i++) {
    if (i > 0) {
      await new Promise((done) => setTimeout(done, PRESS_WAIT_MS));
      // Görevli ilgilendiyse, iptal edildiyse ya da silindiyse tekrar gönderilmez
      if ((await event.data.ref.get()).data()?.status !== 'open') return;
    }
    // Her seferinde yeniden okunur: arada çıkış yapılan cihaza gönderilmez
    const snap = await db.collection('pushTokens').where('uid', '==', c.officerId).get();
    await send(snap.docs.filter((d) => d.data().role === 'press').map((d) => d.id), {
      title: (i > 0 ? 'Hatırlatma: ' : '') + (c.kind === 'video' ? 'Video çekimi çağrısı' : 'Fotoğraf çekimi çağrısı'),
      body: `${c.name}${c.message ? ' — ' + c.message : ''}`.slice(0, 240),
      tag: `press-${event.params.id}`,
      url: './#/press'
    });
  }
});

// Basın görevlisi çağrıyı reddedince çağıran kişinin cihazlarına gerekçeyle bildirim gider.
exports.notifyPressReject = onDocumentUpdated({ document: 'pressCalls/{id}', region: REGION }, async (event) => {
  const before = event.data.before.data();
  const c = event.data.after.data();
  if (c.status !== 'rejected' || before.status === 'rejected') return;
  const snap = await db.collection('pushTokens').where('uid', '==', c.ownerUid).get();
  await send(snap.docs.map((d) => d.id), {
    title: 'Basın çağrınız reddedildi',
    body: `${c.officerName}: ${c.reply || ''}`.slice(0, 240),
    tag: `press-reject-${event.params.id}`,
    url: './#/press-call'
  });
});

// Yönetici, kişi ve görevli şifrelerini panelden değiştirir (tarayıcı başkasının şifresini değiştiremez).
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');

exports.setUserPassword = onCall({ region: REGION }, async (request) => {
  const caller = request.auth && request.auth.uid;
  if (!caller || !(await db.doc(`admins/${caller}`).get()).exists) {
    throw new HttpsError('permission-denied', 'Bu işlemi yalnızca yönetici yapabilir.');
  }
  const { uid, password } = request.data || {};
  if (typeof uid !== 'string' || !/^[A-Za-z0-9]{1,128}$/.test(uid) || typeof password !== 'string' || password.length < 6 || password.length > 128) {
    throw new HttpsError('invalid-argument', 'Şifre en az 6 karakter olmalı.');
  }
  const [admin, member, staff, press] = await db.getAll(db.doc(`admins/${uid}`), db.doc(`members/${uid}`), db.doc(`staff/${uid}`), db.doc(`press/${uid}`));
  if (admin.exists || !(member.exists || staff.exists || press.exists)) {
    throw new HttpsError('failed-precondition', 'Bu hesabın şifresi buradan değiştirilemez.');
  }
  await getAuth().updateUser(uid, { password });
  return { ok: true };
});
