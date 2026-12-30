// Ortak veri yardımcıları: durumlar, varsayılan menü, sipariş oluşturma / güncelleme.
import {
  auth, db, collection, doc, runTransaction, serverTimestamp, updateDoc, setDoc, writeBatch, getDoc
} from './firebase.js';
import { dayKey } from './util.js';

export const STATUS = {
  new: { label: 'Yeni sipariş', short: 'Yeni', action: 'Yeni sipariş' },
  preparing: { label: 'Hazırlanıyor', short: 'Hazırlanıyor', action: 'Hazırlamaya başla' },
  ready: { label: 'Hazır', short: 'Hazır', action: 'Hazır' },
  delivered: { label: 'Teslim edildi', short: 'Teslim', action: 'Teslim edildi' },
  cancelled: { label: 'İptal edildi', short: 'İptal', action: 'İptal et' }
};
export const FLOW = ['new', 'preparing', 'ready', 'delivered'];
export const OPEN_STATUSES = ['new', 'preparing', 'ready'];

export const dataOf = (snap) => ({ id: snap.id, ...snap.data({ serverTimestamps: 'estimate' }) });

export const CATEGORY_ORDER = ['Çay', 'Kahve', 'Diğer'];
export function categoryRank(c) {
  const i = CATEGORY_ORDER.indexOf(c);
  return i === -1 ? 99 : i;
}
export function sortDrinks(list) {
  return [...list].sort((a, b) =>
    categoryRank(a.category) - categoryRank(b.category) ||
    (a.order ?? 999) - (b.order ?? 999) ||
    String(a.name).localeCompare(String(b.name), 'tr'));
}

// Sabit kullanıcılar: yöneticinin verdiği sıra; sırası olmayanlar sonda, ada göre.
export function sortUsers(list) {
  return [...list].sort((a, b) =>
    (a.order ?? 1e9) - (b.order ?? 1e9) ||
    String(a.name).localeCompare(String(b.name), 'tr'));
}

const SUGAR = { optionLabel: 'Şeker', optionChoices: ['Şekersiz', '1 şeker', '2 şeker', '3 şeker'] };

// Başlangıç menüsü (yönetici "Başlangıç menüsünü yükle" ile ekler)
export const DEFAULT_DRINKS = [
  { category: 'Çay', name: 'Açık çay', icon: '', ...SUGAR },
  { category: 'Çay', name: 'Normal çay', icon: '', ...SUGAR },
  { category: 'Çay', name: 'Demli çay', icon: '', ...SUGAR },
  { category: 'Çay', name: 'Bardak çay', icon: '', ...SUGAR },
  { category: 'Çay', name: 'Büyük bardak çay', icon: '', ...SUGAR },
  { category: 'Kahve', name: 'Türk kahvesi', icon: '' },
  { category: 'Kahve', name: 'Sade Türk kahvesi', icon: '' },
  { category: 'Kahve', name: 'Az şekerli Türk kahvesi', icon: '' },
  { category: 'Kahve', name: 'Orta şekerli Türk kahvesi', icon: '' },
  { category: 'Kahve', name: 'Şekerli Türk kahvesi', icon: '' },
  { category: 'Kahve', name: 'Nescafe', icon: '', ...SUGAR },
  { category: 'Kahve', name: 'Sütlü Nescafe', icon: '', ...SUGAR },
  { category: 'Kahve', name: 'Filtre kahve', icon: '', optionLabel: 'Tercih', optionChoices: ['Sade', 'Sütlü'] },
  { category: 'Diğer', name: 'Bitki çayı', icon: '', optionLabel: 'Çeşit', optionChoices: ['Ihlamur', 'Adaçayı', 'Papatya', 'Kuşburnu'] },
  { category: 'Diğer', name: 'Yeşil çay', icon: '' },
  { category: 'Diğer', name: 'Sıcak su', icon: '' },
  { category: 'Diğer', name: 'Su', icon: '' }
];

// Sipariş oluştur: günlük sayaçla artan sipariş numarası (işlem içinde).
export async function placeOrder({ identity, items, note, voice }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Oturum açılamadı');
  const key = dayKey();
  const counterRef = doc(db, 'counters', key);
  const orderRef = doc(collection(db, 'orders'));
  let number = 0;
  await runTransaction(db, async (tx) => {
    const c = await tx.get(counterRef);
    number = c.exists() ? (c.data().n || 0) + 1 : 1;
    // Ocak siparişe yazılır: kişi sonradan ocağını değiştirse de sipariş verildiği ocakta kalır
    const person = identity.type === 'user' ? await tx.get(doc(db, 'users', identity.userId)) : null;
    const station = person?.data()?.station || '';
    tx.set(counterRef, { n: number });
    tx.set(orderRef, {
      number,
      dayKey: key,
      customerType: identity.type,
      userId: identity.type === 'user' ? identity.userId : '',
      name: identity.name,
      qrId: identity.qrId || '',
      qrName: identity.qrName || '',
      ownerUid: user.uid,
      items,
      station,
      note: note || '',
      status: 'new',
      createdAt: serverTimestamp(),
      times: {},
      ...(voice ? { voice: voice.seconds } : {})
    });
    if (voice) tx.set(doc(db, 'orderAudio', orderRef.id), { ownerUid: user.uid, data: voice.data, createdAt: serverTimestamp() });
  });
  return { id: orderRef.id, number };
}

// by: durumu değiştiren kişi (kartta "İptal eden / Teslim eden" olarak görünür)
export function setOrderStatus(orderId, status, by) {
  return updateDoc(doc(db, 'orders', orderId), {
    status,
    statusBy: String(by || '').slice(0, 60),
    ['times.' + status]: serverTimestamp()
  });
}

// Yönetici / görevli: kişiye yazılı not ('' notu kaldırır)
export function setStaffNote(orderId, text) {
  return updateDoc(doc(db, 'orders', orderId), { staffNote: String(text || '').trim().slice(0, 200) });
}

// Kişinin yanıtı görevli "Gördüm" diyene kadar uyarı verir
export const unseenReply = (o) => !!o.customerReply && o.customerReply !== o.replySeen && ['new', 'preparing', 'ready'].includes(o.status);
export function setReplySeen(orderId, text) {
  return updateDoc(doc(db, 'orders', orderId), { replySeen: text });
}

export function closedText(o) {
  if (o.status !== 'cancelled' && o.status !== 'delivered') return '';
  const what = o.status === 'cancelled' ? 'İptal eden' : 'Teslim eden';
  const at = o.times?.[o.status]?.toDate?.();
  return `${what}: ${o.statusBy || 'bilinmiyor'}${at ? ' · ' + at.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : ''}`;
}

// Yönetici Ayarlar'dan değiştirmediyse kullanılan hazır çağrı cümleleri
export const DEFAULT_CALL_PHRASES = ['Arkadaşlardan biri gelsin', 'Bardakları toplar mısınız?', 'Yardım lazım'];

// ---------- Personel çağrısı ----------
// Belge kimliği = çağıranın uid'i (kişi başına tek çağrı; kurallar tekrarı 30 sn / 5 dk ile sınırlar).
export async function callStaff({ identity, message }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Oturum açılamadı');
  const msg = String(message || '').trim().slice(0, 100);
  // Çağrı geçmişi: her çağrı /callLog altında ayrı kayıt olur (ezilmez). Aynı işlemde yazılır;
  // kurallar kaydı, hız sınırı olan /calls belgesine bağlar (spam birikmez).
  const person = identity.type === 'user' ? await getDoc(doc(db, 'users', identity.userId)) : null;
  const logRef = doc(collection(db, 'callLog'));
  const base = {
    ownerUid: user.uid,
    name: identity.name,
    customerType: identity.type,
    qrName: identity.qrName || '',
    station: person?.data()?.station || '',
    ...(msg ? { message: msg } : {}),
    status: 'open',
    createdAt: serverTimestamp()
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'calls', user.uid), { ...base, logId: logRef.id });
  batch.set(logRef, { ...base, dayKey: dayKey() });
  return batch.commit();
}

export async function cancelCall() {
  const user = auth.currentUser;
  if (!user) return;
  const ref = doc(db, 'calls', user.uid);
  const logId = (await getDoc(ref)).data()?.logId;
  const batch = writeBatch(db);
  batch.update(ref, { status: 'cancelled' });
  if (logId) batch.update(doc(db, 'callLog', logId), { status: 'cancelled' });
  return batch.commit();
}

// Yönetici / görevli: çağrıya bakıldı. (logId varsa geçmiş kaydı da güncellenir)
export function answerCall(callId, by, logId) {
  const patch = { status: 'done', handledAt: serverTimestamp(), handledBy: by || '' };
  const batch = writeBatch(db);
  batch.update(doc(db, 'calls', callId), patch);
  if (logId) batch.update(doc(db, 'callLog', logId), patch);
  return batch.commit();
}

// Yönetici / görevli: çağrıya yazılı yanıt (çağrı açık kalır)
export function replyCall(callId, reply, by, logId) {
  const patch = { reply: reply.trim().slice(0, 100), repliedBy: by || '' };
  const batch = writeBatch(db);
  batch.update(doc(db, 'calls', callId), patch);
  if (logId) batch.update(doc(db, 'callLog', logId), patch);
  return batch.commit();
}

// Sipariş sahibi: görevli notuna yanıt
export function setCustomerReply(orderId, text) {
  return updateDoc(doc(db, 'orders', orderId), { customerReply: String(text || '').trim().slice(0, 200) });
}

// Sipariş sahibi: yalnızca "yeni" siparişini iptal edebilir (güvenlik kuralıyla da zorunlu).
export function cancelOwnOrder(orderId) {
  return setOrderStatus(orderId, 'cancelled', 'Siparişi veren');
}

// ---------- Stokta yok: "Gelince haber ver" ----------
// Belge kimliği = "<uid>_<içecekId>": kişi başına içecek başına tek kayıt (tekrar basınca telefon güncellenir).
export const normalizePhone = (v) => String(v || '').replace(/\D/g, '');
export const validPhone = (v) => { const n = normalizePhone(v); return n.length >= 10 && n.length <= 13; };
export const prettyPhone = (v) => {
  const n = normalizePhone(v);
  return n.length === 11 ? `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7, 9)} ${n.slice(9)}` : n;
};

export function requestStockAlert({ drink, identity, phone }) {
  const user = auth.currentUser;
  if (!user) throw new Error('Oturum açılamadı');
  return setDoc(doc(db, 'stockAlerts', `${user.uid}_${drink.id}`), {
    ownerUid: user.uid,
    drinkId: drink.id,
    drinkName: String(drink.name || '').slice(0, 60),
    name: String(identity.name || '').slice(0, 60),
    phone: normalizePhone(phone),
    status: 'waiting',
    createdAt: serverTimestamp()
  });
}
