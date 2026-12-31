// Takvim notları: herkes yalnızca kendi notunu yazar ve okur (/calNotes/{uid}/items).
import { db, auth, collection, doc, addDoc, deleteDoc, updateDoc, onSnapshot, query, where, serverTimestamp } from './firebase.js';
import { h, toast, modal } from './util.js';
import { YEAR } from './takvim-data.js';

const items = () => collection(db, 'calNotes', auth.currentUser.uid, 'items');
const errToast = (e) => { console.error(e); toast('Hata: ' + (e.code || e.message), 'err', 5000); };
const byTime = (a, b) => (a.day + (a.time || '')).localeCompare(b.day + (b.time || ''));

// day verilirse yalnızca o günün notları okunur
export function watchNotes(cb, day) {
  if (!auth.currentUser) return () => {};
  return onSnapshot(day ? query(items(), where('day', '==', day)) : items(),
    (s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byTime)),
    (e) => console.warn('Notlar okunamadı', e));
}

export function noteModal(note, day) {
  const text = h('textarea', { class: 'input', maxlength: '200', rows: '3', placeholder: 'Örn: Toplantı notlarını hazırla' });
  const date = h('input', { class: 'input', type: 'date', min: `${YEAR}-01-01`, max: `${YEAR}-12-31`, value: note?.day || day });
  const time = h('input', { class: 'input', type: 'time', value: note?.time || '' });
  text.value = note?.text || '';
  const close = modal(note ? 'Notu düzenle' : 'Not ekle', h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    const data = { day: date.value, time: time.value, text: text.value.trim() };
    if (!data.text) { toast('Notu yazın', 'err'); return; }
    if (!data.day.startsWith(`${YEAR}-`)) { toast(`${YEAR} yılından bir gün seçin`, 'err'); return; }
    close();
    // Bağlantı yokken de kayıt sıraya girer; ekran beklemez
    (note ? updateDoc(doc(db, 'calNotes', auth.currentUser.uid, 'items', note.id), data)
      : addDoc(items(), { ...data, createdAt: serverTimestamp() })).catch(errToast);
    toast('Not kaydedildi', 'ok');
  } }, text,
    h('div', { class: 'news-end' },
      h('label', { class: 'stack' }, h('b', {}, 'Gün'), date),
      h('label', { class: 'stack' }, h('b', {}, 'Saat (isteğe bağlı)'), time)),
    h('button', { class: 'btn big', type: 'submit' }, 'Kaydet')));
  setTimeout(() => text.focus(), 50);
}

export function removeNote(n) {
  if (confirm('Not silinsin mi?')) deleteDoc(doc(db, 'calNotes', auth.currentUser.uid, 'items', n.id)).catch(errToast);
}

// Telefonun kendi takvimine eklenecek dosya (.ics): alarmı telefon çalar, sunucu gerekmez
export function icsText(n) {
  const esc = (t) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const day = n.day.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  // Saat yoksa tüm gün kaydı, hatırlatma sabah 09.00'da
  const when = n.time ? [`DTSTART:${day}T${n.time.replace(':', '')}00`, 'DURATION:PT30M'] : [`DTSTART;VALUE=DATE:${day}`];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ankara Universitesi//Takvim//TR', 'BEGIN:VEVENT',
    `UID:${n.id}@au-takvim`, `DTSTAMP:${stamp}`, ...when, `SUMMARY:${esc(n.text)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(n.text)}`, `TRIGGER:${n.time ? '-PT10M' : 'PT9H'}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

export function toPhoneCalendar(n) {
  const url = URL.createObjectURL(new Blob([icsText(n)], { type: 'text/calendar;charset=utf-8' }));
  const a = h('a', { href: url, download: `hatirlatma-${n.day}.ics` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast('İndirilen dosyayı açıp takvime ekleyin', 'ok', 5000);
}
