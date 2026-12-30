// Raporlar: bir sayıya dokununca açılan detay listesi (siparişler ve çağrılar).
import { h, modal, fmtDayShort, fmtTime, toDate } from './util.js';

// Öğeyi dokunulabilir yapar (klavyede Enter / boşluk da çalışır)
export function tap(el, onOpen) {
  el.classList.add('tap');
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.addEventListener('click', onOpen);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } });
  return el;
}

// lines: [{ day, at, title, body, extra: [], state }] — en yeni en üstte
export function detailModal(title, summary, lines) {
  const at = (l) => toDate(l.at)?.getTime() || 0;
  const sorted = [...lines].sort((a, b) => String(b.day).localeCompare(String(a.day)) || at(b) - at(a));
  modal(title, h('div', {},
    h('div', { class: 'muted' }, summary),
    sorted.length ? sorted.slice(0, 200).map((l) => h('div', { class: 'detail-row' },
      h('div', { class: 'detail-top' }, h('b', {}, l.title), h('span', { class: 'muted small' }, `${fmtDayShort(l.day)} ${fmtTime(l.at)}`)),
      l.body ? h('div', {}, l.body) : null,
      (l.extra || []).filter(Boolean).map((t) => h('div', { class: 'muted small' }, t)),
      l.state ? h('div', { class: 'small' }, l.state) : null)) : h('div', { class: 'muted' }, 'Kayıt yok'),
    sorted.length > 200 ? h('div', { class: 'muted small' }, 'İlk 200 kayıt gösteriliyor; tamamı Excel\'de.') : null));
}
