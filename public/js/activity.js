// Aktif kullanıcı sayacı: uygulaması ekranda açık olan herkes 2 dakikada bir haber verir
// (basın görevlisi dakikada bir; "açık/kapalı" durumu güncel kalsın).
// /activity/{uid} belgesinde yalnızca son görülme zamanı ve ekranda olup olmadığı tutulur (ad yoktur).
import { db, collection, doc, setDoc, query, where, getCountFromServer, serverTimestamp } from './firebase.js';
import { h } from './util.js';

const BEAT_MS = 120000; // yazma sayısını azaltmak için
const PRESS_BEAT_MS = 60000;
const TICK_MS = 60000;
const COUNT_MS = 180000; // sayı en fazla 3 dakikada bir okunur
let last = { at: 0, n: 0 };
const ACTIVE_MS = 180000; // son 3 dakikada haber veren "aktif" sayılır

let uid = null;
let reportAway = false; // basın görevlisi: uygulama arka plana geçince hemen "kapalı" görünsün
let lastBeat = 0;
let beating = Promise.resolve();

function beat() {
  if (!uid || document.visibilityState !== 'visible' || Date.now() - lastBeat < (reportAway ? PRESS_BEAT_MS : BEAT_MS) - 5000) return beating;
  lastBeat = Date.now();
  return write(true);
}
function write(visible) {
  beating = setDoc(doc(db, 'activity', uid), { lastSeen: serverTimestamp(), visible })
    .catch((e) => console.warn('Aktiflik yazılamadı', e));
  return beating;
}
// Çıkıştan önce veya ekran kapanınca
export function leaveActivity() {
  if (!uid || !reportAway) return Promise.resolve();
  lastBeat = 0; // geri dönünce beklemeden yeniden haber ver
  return write(false);
}
setInterval(beat, TICK_MS);
document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? beat() : leaveActivity()));

// Oturum açılınca/değişince çağrılır; çıkışta null verilir.
export function setActivityUser(id, isPress) {
  reportAway = !!isPress;
  if (id === uid) return;
  uid = id;
  lastBeat = 0;
  beat();
}

// Ana ekranda "N kişi uygulamada" yazısı
export function activeCount() {
  const el = h('div', { class: 'active-count', hidden: true });
  const show = (n) => { el.textContent = `${n} kişi uygulamada`; el.hidden = n < 1; };
  if (last.n) show(last.n);
  const read = async () => {
    if (document.visibilityState !== 'visible') return;
    await beat(); // kişi kendisini de saysın
    if (Date.now() - last.at < COUNT_MS - 5000) return;
    try {
      const since = new Date(Date.now() - ACTIVE_MS);
      const n = (await getCountFromServer(query(collection(db, 'activity'), where('lastSeen', '>', since)))).data().count;
      last = { at: Date.now(), n };
      show(n);
    } catch (e) { console.warn('Aktif kullanıcı sayısı okunamadı', e); el.hidden = true; }
  };
  read();
  const tick = setInterval(read, TICK_MS);
  document.addEventListener('visibilitychange', read);
  return { el, stop: () => { clearInterval(tick); document.removeEventListener('visibilitychange', read); } };
}
