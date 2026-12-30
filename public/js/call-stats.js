// Raporlar: personel çağrısı ve basın görevlisi çağrısı istatistikleri.
import { db, collection, getDocs, query, where } from './firebase.js';
import { h, toDate, dayKey, fmtDayShort, fmtTime, durText } from './util.js';
import { ic } from './icons.js';
import { tap, detailModal } from './report-detail.js';

const PRESS_STATE = { open: 'Bekliyor', seen: 'İlgileniliyor', done: 'Tamamlandı', rejected: 'Reddedildi', cancelled: 'İptal' };
const STAFF_STATE = { open: 'Cevapsız', done: 'İlgilenildi', cancelled: 'İptal' };
const KINDS = { photo: 'Fotoğraf', video: 'Video' };

// Adet sırasına göre [{ name, n }]
const tally = (list, keyOf) => {
  const m = new Map();
  list.forEach((x) => { const k = keyOf(x) || 'Belirtilmemiş'; m.set(k, (m.get(k) || 0) + 1); });
  return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || String(a.name).localeCompare(String(b.name), 'tr'));
};
const byDay = (list) => tally(list, (c) => c.day).sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ ...r, name: fmtDayShort(r.name) }));
const read = async (q) => (await getDocs(q)).docs.map((d) => d.data()).sort((a, b) => (toDate(a.createdAt)?.getTime() || 0) - (toDate(b.createdAt)?.getTime() || 0));

export async function loadCallStats(from, to) {
  const staff = (await read(query(collection(db, 'callLog'), where('dayKey', '>=', from), where('dayKey', '<=', to))))
    .map((c) => ({ ...c, day: c.dayKey }));
  const press = (await read(query(collection(db, 'pressCalls'),
    where('createdAt', '>=', new Date(`${from}T00:00:00`)), where('createdAt', '<=', new Date(`${to}T23:59:59.999`)))))
    .map((c) => ({ ...c, day: dayKey(toDate(c.createdAt)) }));

  const sValid = staff.filter((c) => c.status !== 'cancelled');
  const pValid = press.filter((c) => c.status !== 'cancelled');
  const waits = sValid.filter((c) => c.status === 'done' && c.handledAt)
    .map((c) => (toDate(c.handledAt) - toDate(c.createdAt)) / 60000).filter((m) => m >= 0);
  const avg = waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null;

  // Sayıya dokununca ilgili çağrılar listelenir
  const show = (title, list, states) => detailModal(title, `${list.length} çağrı`, list.map((c) => ({
    day: c.day, at: c.createdAt,
    title: c.officerName ? `${c.name} → ${c.officerName}` : c.name,
    body: [KINDS[c.kind], c.station, c.message].filter(Boolean).join(' · '),
    extra: [c.reply && `Yanıt: ${c.reply}`, c.handledBy && `İlgilenen: ${c.handledBy}`],
    state: states[c.status] || c.status
  })));

  const bars = (title, rows, list, keyOf, states) => {
    const max = Math.max(1, ...rows.map((r) => r.n));
    return h('div', { class: 'card' }, h('h3', {}, title),
      rows.length ? rows.map((r) => tap(h('div', { class: 'bar-row' }, h('span', {}, r.name), h('b', {}, `${r.n} çağrı`),
        h('div', { class: 'bar' }, h('i', { style: { width: `${(r.n / max) * 100}%` } }))),
        () => show(r.name, list.filter((c) => (keyOf(c) || 'Belirtilmemiş') === r.name), states))) : h('div', { class: 'muted' }, 'Veri yok'));
  };
  const kpi = (v, l, list, states) => tap(h('div', { class: 'kpi' }, h('b', {}, v), h('span', {}, l)), () => show(l, list, states));
  const only = (list, ...st) => list.filter((c) => st.includes(c.status));
  const answered = staff.filter((c) => c.status === 'done' && c.handledAt);
  const count = (list, ...st) => list.filter((c) => st.includes(c.status)).length;

  const el = h('div', {},
    h('h3', {}, ic('bell'), ' Personel çağrıları'),
    h('div', { class: 'kpis' },
      kpi(sValid.length, 'Toplam çağrı', sValid, STAFF_STATE),
      kpi(count(staff, 'done'), 'İlgilenilen', only(staff, 'done'), STAFF_STATE),
      kpi(count(staff, 'open'), 'Cevapsız', only(staff, 'open'), STAFF_STATE),
      kpi(count(staff, 'cancelled'), 'İptal edilen', only(staff, 'cancelled'), STAFF_STATE),
      kpi(avg == null ? '—' : durText(avg), 'Ort. ilgilenme süresi', answered, STAFF_STATE)),
    h('div', { class: 'reports' },
      bars('Kişi bazında', tally(sValid, (c) => c.name), sValid, (c) => c.name, STAFF_STATE),
      bars('Çay ocağına göre', tally(sValid, (c) => c.station), sValid, (c) => c.station, STAFF_STATE),
      bars('Günlük', byDay(sValid), sValid, (c) => fmtDayShort(c.day), STAFF_STATE)),
    h('h3', {}, ic('camera'), ' Basın görevlisi çağrıları'),
    h('div', { class: 'kpis' },
      kpi(pValid.length, 'Toplam çağrı', pValid, PRESS_STATE),
      kpi(count(press, 'done'), 'Tamamlanan', only(press, 'done'), PRESS_STATE),
      kpi(count(press, 'open', 'seen'), 'Bekleyen', only(press, 'open', 'seen'), PRESS_STATE),
      kpi(count(press, 'rejected'), 'Reddedilen', only(press, 'rejected'), PRESS_STATE),
      kpi(count(press, 'cancelled'), 'İptal edilen', only(press, 'cancelled'), PRESS_STATE)),
    h('div', { class: 'reports' },
      bars('Görevli bazında', tally(pValid, (c) => c.officerName), pValid, (c) => c.officerName, PRESS_STATE),
      bars('Çağıran kişi', tally(pValid, (c) => c.name), pValid, (c) => c.name, PRESS_STATE),
      bars('Fotoğraf / video', tally(pValid, (c) => KINDS[c.kind]), pValid, (c) => KINDS[c.kind], PRESS_STATE),
      bars('Günlük', byDay(pValid), pValid, (c) => fmtDayShort(c.day), PRESS_STATE)));

  const when = (c) => ({ 'Tarih': c.day, 'Saat': fmtTime(c.createdAt) });
  const sheets = {
    'Personel çağrıları': staff.map((c) => ({ ...when(c), 'Kişi': c.name, 'Çay ocağı': c.station || '', 'Mesaj': c.message || '', 'Yanıt': c.reply || '', 'İlgilenen': c.handledBy || '', 'Durum': STAFF_STATE[c.status] || c.status })),
    'Basın çağrıları': press.map((c) => ({ ...when(c), 'Kişi': c.name, 'Görevli': c.officerName, 'Tür': KINDS[c.kind] || '', 'Not': c.message || '', 'Yanıt': c.reply || '', 'Durum': PRESS_STATE[c.status] || c.status }))
  };
  return { el, sheets };
}
