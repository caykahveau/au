// Raporlar: her bölüm aynı kalıpta çizilir — sayılar, "neye göre" seçilen dağılım ve kayıt listesi.
import { h } from './util.js';
import { tap } from './report-detail.js';

const TOP = 8;      // dağılımda ilk görünen satır
const ROWS = 50;    // listede gösterilen kayıt

export function kpiRow(kpis) {
  return h('div', { class: 'kpis' }, kpis.map(([v, label, open]) => tap(h('div', { class: 'kpi' }, h('b', {}, v), h('span', {}, label)), open)));
}

// rows: [{ name, n, open }]
export function barList(rows, unit, limit = TOP) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const box = h('div', {});
  const paint = (all) => {
    box.replaceChildren(...(rows.length
      ? rows.slice(0, all ? rows.length : limit).map((r) => tap(h('div', { class: 'bar-row' }, h('span', {}, r.name), h('b', {}, `${r.n} ${unit}`),
          h('div', { class: 'bar' }, h('i', { style: { width: `${(r.n / max) * 100}%` } }))), r.open))
      : [h('div', { class: 'muted' }, 'Veri yok')]),
    ...(!all && rows.length > limit ? [h('button', { type: 'button', class: 'btn sm ghost rep-more', onclick: () => paint(true) }, `Tümünü göster (${rows.length})`)] : []));
  };
  paint(false);
  return box;
}

export const card = (title, ...body) => h('div', { class: 'card' }, h('h3', {}, title), ...body);

// Dağılım kartı: groups [{ id, label, unit, rows }]; seçim state.group[key] içinde hatırlanır
function breakdown(groups, key, state) {
  const chips = h('div', { class: 'rep-chips' });
  const body = h('div', {});
  const paint = () => {
    const g = groups.find((x) => x.id === state.group[key]) || groups[0];
    chips.replaceChildren(...groups.map((x) => h('button', { type: 'button', class: 'rep-chip' + (x === g ? ' on' : ''), 'aria-pressed': String(x === g),
      onclick: () => { state.group[key] = x.id; paint(); } }, x.label)));
    body.replaceChildren(barList(g.rows, g.unit));
  };
  paint();
  return card('Dağılım', chips, body);
}

// table: { title, head: [{ text, wide }], rows: [{ cells, open }] } — "wide" sütunlar yalnızca geniş ekranda
function records(t) {
  const cell = (tag, v, i) => h(tag, { class: t.head[i].wide ? 'rep-wide' : '' }, v);
  return card(`${t.title} (${t.rows.length})`,
    t.rows.length ? h('table', { class: 't' },
      h('tr', {}, t.head.map((c, i) => cell('th', c.text, i))),
      t.rows.slice(0, ROWS).map((r) => tap(h('tr', {}, r.cells.map((v, i) => cell('td', v, i))), r.open)))
      : h('div', { class: 'muted' }, 'Kayıt yok'),
    t.rows.length > ROWS ? h('div', { class: 'muted small' }, `İlk ${ROWS} kayıt gösteriliyor; tamamı Excel'de.`) : null);
}

export function section(model, key, state) {
  return h('div', {}, kpiRow(model.kpis), h('div', { class: 'rep-split' }, breakdown(model.groups, key, state), records(model.table)));
}
