// Aktif kullanıcı sayacı: uygulaması ekranda açık olan herkes dakikada bir haber verir.
// /activity/{uid} belgesinde yalnızca son görülme zamanı tutulur (ad yoktur).
import { db, collection, doc, setDoc, query, where, getCountFromServer, serverTimestamp } from './firebase.js';
import { h } from './util.js';

const BEAT_MS = 60000;
const ACTIVE_MS = 180000; // son 3 dakikada haber veren "aktif" sayılır

let uid = null;
let lastBeat = 0;
let beating = Promise.resolve();

function beat() {
  if (!uid || document.visibilityState !== 'visible' || Date.now() - lastBeat < BEAT_MS - 5000) return beating;
  lastBeat = Date.now();
  beating = setDoc(doc(db, 'activity', uid), { lastSeen: serverTimestamp() })
    .catch((e) => console.warn('Aktiflik yazılamadı', e));
  return beating;
}
setInterval(beat, BEAT_MS);
document.addEventListener('visibilitychange', beat);

// Oturum açılınca/değişince çağrılır; çıkışta null verilir.
export function setActivityUser(id) {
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
