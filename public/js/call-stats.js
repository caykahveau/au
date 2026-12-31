// Raporlar: personel çağrısı ve basın görevlisi çağrısı istatistikleri.
import { db, collection, getDocs, query, where } from './firebase.js';
import { toDate, dayKey, fmtDayShort, fmtTime, durText } from './util.js';
import { detailModal } from './report-detail.js';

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

  const only = (list, ...st) => list.filter((c) => st.includes(c.status));
  const answered = staff.filter((c) => c.status === 'done' && c.handledAt);
  const kpi = (v, label, list, states) => [v, label, () => show(label, list, states)];
  const count = (list, label, states, ...st) => kpi(only(list, ...st).length, label, only(list, ...st), states);
  // Dağılım satırları: dokununca o gruptaki çağrılar açılır
  const group = (id, label, rows, list, keyOf, states) => ({ id, label, unit: 'çağrı', rows: rows.map((r) => ({
    ...r, open: () => show(r.name, list.filter((c) => (keyOf(c) || 'Belirtilmemiş') === r.name), states) })) });
  const table = (title, list, heads, cells, states) => ({ title, head: heads, rows: [...list].reverse().map((c) => ({ cells: cells(c), open: () => show(c.name, [c], states) })) });
  const at = (c) => `${fmtDayShort(c.day)} ${fmtTime(c.createdAt)}`;

  const staffModel = {
    kpis: [
      kpi(sValid.length, 'Toplam çağrı', sValid, STAFF_STATE),
      count(staff, 'İlgilenilen', STAFF_STATE, 'done'),
      count(staff, 'Cevapsız', STAFF_STATE, 'open'),
      count(staff, 'İptal edilen', STAFF_STATE, 'cancelled'),
      kpi(avg == null ? '—' : durText(avg), 'Ort. ilgilenme süresi', answered, STAFF_STATE)],
    groups: [
      group('person', 'Kişi', tally(sValid, (c) => c.name), sValid, (c) => c.name, STAFF_STATE),
      group('station', 'Çay ocağı', tally(sValid, (c) => c.station), sValid, (c) => c.station, STAFF_STATE),
      group('day', 'Gün', byDay(sValid), sValid, (c) => fmtDayShort(c.day), STAFF_STATE)],
    table: table('Personel çağrıları', staff,
      [{ text: 'Gün / Saat' }, { text: 'Kişi' }, { text: 'Çay ocağı', wide: true }, { text: 'Mesaj', wide: true }, { text: 'Durum' }],
      (c) => [at(c), c.name, c.station || '', c.message || '', STAFF_STATE[c.status] || c.status], STAFF_STATE)
  };
  const pressModel = {
    kpis: [
      kpi(pValid.length, 'Toplam çağrı', pValid, PRESS_STATE),
      count(press, 'Tamamlanan', PRESS_STATE, 'done'),
      count(press, 'Bekleyen', PRESS_STATE, 'open', 'seen'),
      count(press, 'Reddedilen', PRESS_STATE, 'rejected'),
      count(press, 'İptal edilen', PRESS_STATE, 'cancelled')],
    groups: [
      group('officer', 'Görevli', tally(pValid, (c) => c.officerName), pValid, (c) => c.officerName, PRESS_STATE),
      group('person', 'Çağıran kişi', tally(pValid, (c) => c.name), pValid, (c) => c.name, PRESS_STATE),
      group('kind', 'Fotoğraf / video', tally(pValid, (c) => KINDS[c.kind]), pValid, (c) => KINDS[c.kind], PRESS_STATE),
      group('day', 'Gün', byDay(pValid), pValid, (c) => fmtDayShort(c.day), PRESS_STATE)],
    table: table('Basın çağrıları', press,
      [{ text: 'Gün / Saat' }, { text: 'Kişi' }, { text: 'Görevli' }, { text: 'Tür', wide: true }, { text: 'Durum' }],
      (c) => [at(c), c.name, c.officerName, KINDS[c.kind] || '', PRESS_STATE[c.status] || c.status], PRESS_STATE)
  };

  const when = (c) => ({ 'Tarih': c.day, 'Saat': fmtTime(c.createdAt) });
  const sheets = {
    'Personel çağrıları': staff.map((c) => ({ ...when(c), 'Kişi': c.name, 'Çay ocağı': c.station || '', 'Mesaj': c.message || '', 'Yanıt': c.reply || '', 'İlgilenen': c.handledBy || '', 'Durum': STAFF_STATE[c.status] || c.status })),
    'Basın çağrıları': press.map((c) => ({ ...when(c), 'Kişi': c.name, 'Görevli': c.officerName, 'Tür': KINDS[c.kind] || '', 'Not': c.message || '', 'Yanıt': c.reply || '', 'Durum': PRESS_STATE[c.status] || c.status }))
  };
  return { staff: staffModel, press: pressModel, sheets };
}
