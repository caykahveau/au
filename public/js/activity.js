// Aktif kullanıcı sayacı: uygulaması ekranda açık olan herkes dakikada bir haber verir.
// /activity/{uid} belgesinde yalnızca son görülme zamanı ve ekranda olup olmadığı tutulur (ad yoktur).
import { db, collection, doc, setDoc, query, where, getCountFromServer, serverTimestamp } from './firebase.js';
import { h } from './util.js';

const BEAT_MS = 60000;
const ACTIVE_MS = 180000; // son 3 dakikada haber veren "aktif" sayılır

let uid = null;
let reportAway = false; // basın görevlisi: uygulama arka plana geçince hemen "kapalı" görünsün
let lastBeat = 0;
let beating = Promise.resolve();

function beat() {
  if (!uid || document.visibilityState !== 'visible' || Date.now() - lastBeat < BEAT_MS - 5000) return beating;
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
setInterval(beat, BEAT_MS);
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
  const read = async () => {
    if (document.visibilityState !== 'visible') return;
    await beat(); // kişi kendisini de saysın
    try {
      const since = new Date(Date.now() - ACTIVE_MS);
      const n = (await getCountFromServer(query(collection(db, 'activity'), where('lastSeen', '>', since)))).data().count;
      el.textContent = `${n} kişi uygulamada`;
      el.hidden = n < 1;
    } catch (e) { console.warn('Aktif kullanıcı sayısı okunamadı', e); el.hidden = true; }
  };
  read();
  const tick = setInterval(read, BEAT_MS);
  document.addEventListener('visibilitychange', read);
  return { el, stop: () => { clearInterval(tick); document.removeEventListener('visibilitychange', read); } };
}
