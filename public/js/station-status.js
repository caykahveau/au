// Kullanıcıya çay ocağında uygulaması açık görevli olup olmadığını (ve son görülmeyi) gösterir.
// /stationStatus belgelerinde ad yoktur: yalnızca ocak, açık/kapalı ve son görülme zamanı.
import { db, collection, doc, onSnapshot } from './firebase.js';
import { h, fmtTime, toDate } from './util.js';

const DEFAULT_STATIONS = ['Makam Çay Ocağı', 'Yemekhane Çay Ocağı'];
const FRESH_MS = 150000; // görevli ekranı açıkken 60 sn'de bir haber verir

const seenText = (d) => {
  if (!d) return 'henüz görülmedi';
  const sameDay = d.toDateString() === new Date().toDateString();
  return 'son görülme ' + (sameDay ? '' : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) + ' ') + fmtTime(d);
};

// Kişinin ocağı seçiliyse yalnızca o ocak, değilse bütün ocaklar gösterilir.
export function stationStatus(userId, onPaint) {
  const el = h('div', { class: 'ocak-status' });
  let stations = DEFAULT_STATIONS;
  let mine = '';
  let rows = null;
  let attached = false;
  let lines = 0;
  const paint = () => {
    if (!rows) return;
    const list = stations.includes(mine) ? [mine] : stations;
    el.replaceChildren(...list.map((n) => {
      // Ocağı seçilmemiş görevli bütün ocaklara bakar
      const here = rows.filter((r) => !stations.includes(r.station) || r.station === n);
      const times = here.map((r) => toDate(r.lastSeen)).filter(Boolean);
      const last = times.length ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;
      const open = here.some((r) => r.visible === true && Date.now() - (toDate(r.lastSeen)?.getTime() ?? 0) < FRESH_MS);
      return h('div', { class: 'ocak-line ' + (open ? 'open' : 'closed') },
        h('b', {}, `${n}: ${open ? 'görevli açık' : 'kapalı'}`), h('span', {}, seenText(last)));
    }));
    if (list.length !== lines) { lines = list.length; if (onPaint) onPaint(); }
  };
  const fail = (e) => console.warn('Ocak durumu okunamadı', e);
  const unsubs = [
    onSnapshot(collection(db, 'stationStatus'), (s) => { rows = s.docs.map((d) => d.data({ serverTimestamps: 'estimate' })); paint(); }, fail),
    onSnapshot(doc(db, 'settings', 'app'), (s) => { const l = s.data()?.stations; stations = Array.isArray(l) ? l : DEFAULT_STATIONS; paint(); }, fail),
    userId ? onSnapshot(doc(db, 'users', userId), (s) => { mine = s.data()?.station || ''; paint(); }, fail) : () => {}
  ];
  const stop = () => { clearInterval(tick); unsubs.forEach((u) => u()); };
  // Ekrandan kaldırılınca (ör. ayarlar penceresi kapanınca) dinleyiciler kendiliğinden durur
  const tick = setInterval(() => {
    if (el.isConnected) attached = true;
    else if (attached) { stop(); return; }
    paint();
  }, 15000);
  setTimeout(() => { attached = attached || el.isConnected; }, 0);
  return { el, stop };
}
