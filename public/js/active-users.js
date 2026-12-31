// Yönetici: uygulamayı şu an kullananların adı ve kullanıcı adı.
// Aktiflik /activity belgelerinden okunur; adlar yalnızca yöneticinin okuyabildiği hesap kayıtlarından eşleştirilir.
import { db, session, collection, doc, getDoc, getDocs, query, where } from './firebase.js';
import { h, modal, fmtTime } from './util.js';
import { ic } from './icons.js';

const ACTIVE_MS = 180000; // son 3 dakikada haber veren "aktif" sayılır (ana ekrandaki sayaçla aynı)
const REFRESH_MS = 30000;

const activeRows = async () => {
  const since = new Date(Date.now() - ACTIVE_MS);
  const snap = await getDocs(query(collection(db, 'activity'), where('lastSeen', '>', since)));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() })).filter((r) => r.visible !== false);
};

const one = async (col, id) => (await getDoc(doc(db, col, id))).data();
const cache = new Map(); // uid -> { name, username, role }
async function who(uid) {
  if (cache.has(uid)) return cache.get(uid);
  let found = null;
  const staff = await one('staff', uid);
  const press = staff ? null : await one('press', uid);
  const member = staff || press ? null : await one('members', uid);
  if (staff) found = { name: staff.name, username: staff.username, role: 'Görevli' };
  else if (press) found = { name: press.name, username: press.username, role: 'Basın görevlisi' };
  else if (member) found = { name: (await one('users', member.userId))?.name, username: member.username, role: 'Personel' };
  else if (uid === session.user?.uid) found = { name: 'Siz', username: '', role: 'Yönetici' };
  if (found) cache.set(uid, found);
  return found || { name: 'Bilinmeyen hesap', username: '', role: 'Yönetici olabilir' };
}

function openList() {
  const box = h('div', { class: 'stack' }, h('div', { class: 'spinner' }, 'Yükleniyor…'));
  const load = async () => {
    try {
      const rows = await activeRows();
      const people = await Promise.all(rows.map(async (r) => ({ ...r, ...(await who(r.uid)) })));
      people.sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
      box.replaceChildren(
        h('div', { class: 'muted' }, `${people.length} kişi uygulamada`),
        ...people.map((p) => h('div', { class: 'item-row' },
          h('div', { class: 'txt' }, h('b', {}, p.name || 'Adsız'),
            h('span', { class: 'muted small' }, [p.username, p.role, p.lastSeen?.toDate ? fmtTime(p.lastSeen) : ''].filter(Boolean).join(' · '))))));
    } catch (e) {
      console.error(e);
      box.replaceChildren(h('div', { class: 'alert err' }, 'Liste okunamadı: ' + (e.code || e.message)));
    }
  };
  load();
  const tick = setInterval(load, REFRESH_MS);
  modal('Aktif kullanıcılar', box, { onClose: () => clearInterval(tick) });
}

// Yönetici panelindeki düğme; sayı kendiliğinden yenilenir
export function activeUsersButton() {
  const label = h('span', {}, ' Aktif kullanıcılar');
  const el = h('button', { class: 'btn sm ghost', type: 'button', style: { width: '100%' }, onclick: openList }, ic('users'), label);
  const count = async () => {
    if (document.visibilityState !== 'visible') return;
    try { label.textContent = ` Aktif kullanıcılar (${(await activeRows()).length})`; } catch (e) { console.warn(e); }
  };
  count();
  const tick = setInterval(count, 180000);
  return { el, stop: () => clearInterval(tick) };
}
