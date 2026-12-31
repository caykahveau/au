// Dijital takvim: aylık görünüm, kategori süzgeci ve arama. Veriler uygulamayla gelir (veritabanı okuması yok).
import { h } from './util.js';
import { ic } from './icons.js';
import { YEAR, EVENTS } from './takvim-data.js';
import { watchNotes, noteModal, removeNote, toPhoneCalendar } from './takvim-notes.js';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const WEEK = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const COLORS = {
  'Resmî Tatil': '#d32f2f', 'Dinî Gün': '#2e7d32', 'Millî / Anma': '#8e24aa', 'Kurumsal': '#0f4c8a', 'Akademik Takvim': '#ef6c00',
  'Meslek Günü': '#00838f', 'Sağlık Günü': '#c2185b', 'Uluslararası Gün': '#5c6bc0', 'Toplumsal Gün': '#8d6e63'
};
const pad = (n) => String(n).padStart(2, '0');
const key = (m, d) => `${pad(m + 1)}-${pad(d)}`;
const nice = (k) => `${+k.slice(3)} ${MONTHS[+k.slice(0, 2) - 1]}`;
const range = (s, e) => (s === e ? nice(s) : s.slice(0, 2) === e.slice(0, 2) ? `${+s.slice(3)}-${nice(e)}` : `${nice(s)} - ${nice(e)}`);
const weekday = (k) => new Date(YEAR, +k.slice(0, 2) - 1, +k.slice(3)).toLocaleDateString('tr-TR', { weekday: 'long' });
const days = ([s, e]) => Math.round((new Date(YEAR, +e.slice(0, 2) - 1, +e.slice(3)) - new Date(YEAR, +s.slice(0, 2) - 1, +s.slice(3))) / 86400000) + 1;
// Uzun dönemler (dersler gibi) her güne nokta koymaz; yalnızca başladığı ve bittiği gün işaretlenir
const marks = (ev, k) => (days(ev) > 14 ? ev[0] === k || ev[1] === k : ev[0] <= k && k <= ev[1]);
const fold = (t) => t.toLocaleLowerCase('tr').replace(/[âî]/g, (c) => (c === 'â' ? 'a' : 'i'));

// Ana ekran kartı için üniversitenin önemli günleri (resmî tatiller kartta zaten var)
const CARD_CATS = ['Akademik Takvim', 'Kurumsal', 'Millî / Anma'];
export function universityDays(date = new Date(), ahead = 7, max = 2) {
  const t0 = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const at = (k) => new Date(YEAR, +k.slice(0, 2) - 1, +k.slice(3));
  const list = EVENTS.filter((ev) => CARD_CATS.includes(ev[3]));
  // Aylar süren dönemler (dersler gibi) yalnızca başladığı gün gösterilir
  const today = list.filter((ev) => at(ev[0]) <= t0 && t0 <= at(ev[1]) && (days(ev) <= 21 || +at(ev[0]) === +t0));
  const last = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + ahead);
  const soon = list.filter((ev) => at(ev[0]) > t0 && at(ev[0]) <= last);
  const item = (ev) => ({ name: ev[2], label: range(ev[0], ev[1]), at: at(ev[0]) });
  return { today: today.slice(0, max).map(item), soon: soon.slice(0, max).map(item) };
}

export function calendarBox() {
  const now = new Date();
  const todayKey = now.getFullYear() === YEAR ? key(now.getMonth(), now.getDate()) : '';
  let month = todayKey ? now.getMonth() : 0;
  let day = '';
  let cat = '';
  let notes = [];

  const title = h('b');
  const prev = h('button', { class: 'cal-nav', type: 'button', 'aria-label': 'Önceki ay', onclick: () => go(-1) }, '‹');
  const next = h('button', { class: 'cal-nav', type: 'button', 'aria-label': 'Sonraki ay', onclick: () => go(1) }, '›');
  const grid = h('div', { class: 'cal-grid' });
  const select = h('select', { class: 'input', 'aria-label': 'Kategori', onchange: () => { cat = select.value; paint(); } },
    h('option', { value: '' }, 'Tümü'), Object.keys(COLORS).map((c) => h('option', { value: c }, c)));
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Ara…', 'aria-label': 'Takvimde ara', oninput: () => paint() });
  const heading = h('div', { class: 'cal-heading' });
  const list = h('div', { class: 'stack' });

  function go(step) { month = Math.min(11, Math.max(0, month + step)); day = ''; paint(); }

  const card = (ev) => {
    const [s, e, name, c, unit, holiday, note] = ev;
    return h('div', { class: 'cal-ev', style: { borderLeftColor: COLORS[c] || '#586b84' } },
      h('div', { class: 'muted small' }, `${range(s, e)}${s === e ? ' · ' + weekday(s) : ''} · ${c}`),
      h('b', {}, name),
      holiday ? h('span', { class: 'cal-tag' }, holiday === 2 ? 'Resmî tatil' : 'Yarım gün (öğleden sonra)') : null,
      unit ? h('div', { class: 'small' }, unit) : null,
      note ? h('div', { class: 'muted small' }, note) : null);
  };

  const addNote = h('button', { class: 'btn ghost', type: 'button', onclick: () => {
    const m = key(month, 1);
    noteModal(null, `${YEAR}-${day || (todayKey.slice(0, 2) === m.slice(0, 2) ? todayKey : m)}`);
  } }, ic('edit', 18), ' Not / hatırlatma ekle');
  const noteCard = (n) => h('div', { class: 'cal-ev cal-note' },
    h('div', { class: 'muted small' }, `${nice(n.day.slice(5))}${n.time ? ' · ' + n.time : ''} · Notum`),
    h('div', { class: 'cal-note-text' }, n.text),
    h('div', { class: 'press-actions' },
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => toPhoneCalendar(n) }, ic('bell', 18), ' Telefona ekle'),
      h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Notu düzenle', onclick: () => noteModal(n) }, ic('edit', 18)),
      h('button', { class: 'btn sm ghost', type: 'button', 'aria-label': 'Notu sil', onclick: () => removeNote(n) }, ic('trash', 18))));

  function paint() {
    const q = fold(search.value.trim());
    const shown = EVENTS.filter((ev) => !cat || ev[3] === cat);
    title.textContent = `${MONTHS[month]} ${YEAR}`;
    prev.disabled = month === 0;
    next.disabled = month === 11;

    const offset = (new Date(YEAR, month, 1).getDay() + 6) % 7;
    const count = new Date(YEAR, month + 1, 0).getDate();
    const cells = [...WEEK.map((w) => h('span', { class: 'cal-week' }, w)), ...Array.from({ length: offset }, () => h('span'))];
    for (let d = 1; d <= count; d++) {
      const k = key(month, d);
      const evs = shown.filter((ev) => marks(ev, k));
      const off = evs.some((ev) => ev[5] === 2);
      const half = !off && evs.some((ev) => ev[5] === 1);
      const weekend = (offset + d - 1) % 7 > 4;
      const noted = notes.some((n) => n.day === `${YEAR}-${k}`);
      cells.push(h('button', {
        type: 'button', class: 'cal-day' + (off ? ' off' : '') + (half ? ' half' : '') + (weekend ? ' weekend' : '') + (k === todayKey ? ' today' : '') + (k === day ? ' on' : '') + (noted ? ' noted' : ''),
        'aria-label': `${d} ${MONTHS[month]}${noted ? ', notunuz var' : ''}${evs.length ? ', ' + evs.map((ev) => ev[2]).join(', ') : ''}`,
        onclick: () => { day = day === k ? '' : k; search.value = ''; paint(); }
      }, h('span', {}, d), h('span', { class: 'cal-dots' }, evs.slice(0, 3).map((ev) => h('i', { style: { background: COLORS[ev[3]] } })))));
    }
    grid.replaceChildren(...cells);

    let rows;
    if (q) {
      rows = shown.filter((ev) => fold([ev[2], ev[4], ev[6], range(ev[0], ev[1])].join(' ')).includes(q));
      heading.textContent = `Yıl içinde arama: ${rows.length} sonuç`;
    } else if (day) {
      rows = shown.filter((ev) => ev[0] <= day && day <= ev[1]);
      heading.textContent = `${nice(day)} ${weekday(day)}`;
    } else {
      rows = shown.filter((ev) => +ev[0].slice(0, 2) <= month + 1 && month + 1 <= +ev[1].slice(0, 2));
      heading.textContent = `${MONTHS[month]} ayında ${rows.length} kayıt`;
    }
    // Notlar seçili güne, aramaya ya da aya göre süzülür; kategori süzgeci onları gizlemez
    const mine = notes.filter((n) => (q ? fold(n.text).includes(q) : day ? n.day === `${YEAR}-${day}` : n.day.startsWith(`${YEAR}-${pad(month + 1)}`)));
    const all = [...mine.map(noteCard), ...rows.map(card)];
    list.replaceChildren(...(all.length ? all : [h('div', { class: 'empty' }, 'Kayıt yok.')]));
  }

  paint();
  const stop = watchNotes((list_) => { notes = list_; paint(); });
  const el = h('div', { class: 'cal' },
    h('div', { class: 'card cal-card' }, h('div', { class: 'cal-head' }, prev, title, next), grid),
    h('div', { class: 'cal-filters' }, select, search),
    addNote, heading, list);
  return { el, stop };
}

export function calendarView(main, _args, ctx) {
  ctx.setTitle('Takvim', '#/');
  const box = calendarBox();
  main.append(box.el);
  return box.stop;
}
