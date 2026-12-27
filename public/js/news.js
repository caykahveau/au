// Duyurular: yönetici yazar, süresi dolana kadar herkes görür.
import { db, collection, doc, addDoc, deleteDoc, onSnapshot, query, orderBy, limit, serverTimestamp } from './firebase.js';
import { h, toast, modal, fmtDateTime, toDate, dayKey } from './util.js';
import { ic } from './icons.js';

const errToast = (e) => { console.error(e); toast('Hata: ' + (e.code || e.message), 'err', 5000); };
const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
const active = (n) => (toDate(n.until)?.getTime() || 0) > Date.now();
const latest = () => query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(20));
const item = (n, actions) => h('div', { class: 'press-card st-seen' },
  h('div', { class: 'fb-text' }, n.text),
  h('div', { class: 'muted small' }, `Yayın: ${fmtDateTime(toDate(n.createdAt) || new Date())} · Bitiş: ${fmtDateTime(toDate(n.until))}`),
  actions || null);

// Tek satırlık duyuru şeridi: dokununca bütün geçerli duyurular açılır.
export function newsBar(onPaint) {
  const label = h('span');
  let list = [];
  let shown = false;
  const el = h('button', { class: 'news-bar', type: 'button', hidden: true,
    onclick: () => modal('Duyurular', h('div', { class: 'stack' }, list.map((n) => item(n)))) }, ic('alert', 18), label);
  const paint = () => {
    list = all.filter(active);
    el.hidden = !list.length;
    label.textContent = list.length ? (list.length > 1 ? `(${list.length}) ` : '') + list[0].text : '';
    if (shown !== !!list.length) { shown = !!list.length; if (onPaint) onPaint(); }
  };
  let all = [];
  const unsub = onSnapshot(latest(), (s) => { all = rows(s); paint(); }, (e) => console.warn('Duyurular okunamadı', e));
  const tick = setInterval(paint, 60000); // süresi dolan kendiliğinden kalksın
  return { el, stop: () => { unsub(); clearInterval(tick); } };
}

// ---------- Yönetici sekmesi ----------
export function newsTab(box) {
  const today = dayKey();
  const text = h('textarea', { class: 'input', maxlength: '300', rows: '3', placeholder: 'Örn: Yemekhane Çay Ocağı bugün 14.00\'te kapanacaktır.', 'aria-label': 'Duyuru metni' });
  const until = h('input', { class: 'input', type: 'date', value: today, min: today, 'aria-label': 'Bitiş tarihi' });
  const clock = h('input', { class: 'input', type: 'time', value: '23:59', 'aria-label': 'Bitiş saati' });
  const notify = h('input', { type: 'checkbox' });
  const add = h('button', { class: 'btn big', type: 'submit' }, 'Yayınla');
  const form = h('form', { class: 'card stack', style: { maxWidth: '520px' }, onsubmit: async (e) => {
    e.preventDefault();
    const end = new Date(`${until.value}T${clock.value || '23:59'}`);
    if (!text.value.trim()) { toast('Duyuru metnini yazın', 'err'); return; }
    if (!(end.getTime() > Date.now())) { toast('Bitiş tarihi ve saati ileri bir zaman olmalı', 'err'); return; }
    add.disabled = true;
    try {
      await addDoc(collection(db, 'announcements'), { text: text.value.trim(), until: end, notify: notify.checked, createdAt: serverTimestamp() });
      text.value = ''; notify.checked = false;
      toast('Duyuru yayınlandı', 'ok');
    } catch (err) { errToast(err); }
    add.disabled = false;
  } }, text, h('div', { class: 'news-end' },
    h('label', { class: 'stack' }, h('b', {}, 'Bitiş tarihi'), until),
    h('label', { class: 'stack' }, h('b', {}, 'Bitiş saati'), clock)),
  h('label', { class: 'pick' }, notify, h('span', {}, 'Telefonlara bildirim de gönder')), add);
  const list = h('div', { class: 'stack', style: { marginTop: '12px' } });
  box.append(form, list);

  return onSnapshot(latest(), (s) => {
    const all = rows(s);
    const remove = (n) => h('div', { class: 'press-actions' }, h('button', { class: 'btn sm ghost', type: 'button',
      onclick: () => { if (confirm('Duyuru kaldırılsın mı?')) deleteDoc(doc(db, 'announcements', n.id)).catch(errToast); } }, ic('trash', 16), ' Kaldır'));
    const now = all.filter(active);
    const old = all.filter((n) => !active(n));
    list.replaceChildren(
      ...(now.length ? now.map((n) => item(n, remove(n))) : [h('div', { class: 'empty' }, 'Yayında duyuru yok.')]),
      ...(old.length ? [h('details', { class: 'past-box' }, h('summary', {}, `Süresi dolanlar (${old.length})`), h('div', { class: 'stack' }, old.map((n) => item(n, remove(n)))))] : []));
  }, errToast);
}
