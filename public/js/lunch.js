// Öğle yemeği listesi: kullanıcı ekranı ve yöneticinin Excel'den yükleme sekmesi. Veri /settings/lunch belgesinde.
import { h, toast, dayKey, addDays, fmtDay, loadScript } from './util.js';
import { db, doc, getDoc, setDoc, onSnapshot, serverTimestamp } from './firebase.js';
import { parseLunch } from './lunch-parse.js';
import { ic } from './icons.js';
import { GROUPS, kindsOf } from './lunch-kinds.js';

const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const KEEP_DAYS = 90; // bundan eski günler yeni yüklemede silinir
const ref = () => doc(db, 'settings', 'lunch');

// Yemek adına bakarak simge seçilir; eşleşme yoksa sıradaki yerine göre (çorba, ana yemek, yardımcı, tatlı)
const ICONS = [
  [/ÇORBA/, 'soup'], [/MEYVE/, 'fruit'], [/AYRAN|SÜT$|KOMPOSTO|HOŞAF/, 'glass'], [/CACIK|YOĞURT/, 'side'],
  [/BAKLAVA|TATLI|BROWNIE|SÜTLAÇ|PUDİNG|HELVA|KADAYIF|REVANİ|PASTA$|KEK|PROFİTEROL|KAZANDİBİ|MUHALLEBİ|SUPANGLE|TRİLEÇE|AŞURE|DONDURMA/, 'sweet'],
  [/BALIK|HAMSİ|SOMON|LEVREK|TAVUK|PİLİÇ|HİNDİ|KÖFTE|KEBA[PB]|(^| )ET( |Lİ|$)|DÖNER|KAVURMA/, 'main'],
  [/PİLAV|MAKARNA|SPAGET|ERİŞTE|BÖREK|MANTI|SALATA|SLAW|TURŞU/, 'side']
];
const FALLBACK = ['soup', 'main', 'side', 'sweet'];
const icon = (name, i) => (ICONS.find(([re]) => re.test(name.toLocaleUpperCase('tr'))) || [])[1] || FALLBACK[i] || 'lunch';

// Tamamı büyük harfle yazılmış adlar okunaklı hale getirilir (yalnızca ekranda)
function pretty(name) {
  if (name !== name.toLocaleUpperCase('tr')) return name;
  return name.toLocaleLowerCase('tr').replace(/(^|[\s/\-(])(\p{L})/gu, (_m, sep, c) => sep + c.toLocaleUpperCase('tr'));
}

// Aramada büyük/küçük harf ve Türkçe karakter farkı önemsenmez ("kofte" yazınca "KÖFTE" bulunur)
const fold = (t) => String(t).toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => 'cgiosuaiu'['çğıöşüâîû'.indexOf(c)]).replace(/\s+/g, ' ').trim();
const matches = (text, q) => !!q && !/^Toplam:/i.test(text) && fold(text).includes(q);

function dishRow(text, i, hit) {
  const m = text.match(/^(.*?)\s*\(?\s*(\d+)\s*(?:kkal|kcal)\s*\)?\.?$/i);
  const name = m ? m[1] : text;
  return h('li', { class: hit?.(text) ? 'hit' : '' },
    h('span', { class: 'dish-icon', 'aria-hidden': 'true' }, ic(icon(name, i), 26)),
    h('span', { class: 'dish-name' }, pretty(name)),
    m ? h('span', { class: 'kcal' }, `${m[2]} kkal`) : '');
}

// Meyve tatlı sayılmaz
const isSweet = (d) => kindsOf('sweet', d).some((k) => k !== 'Meyve');

// open: kart açık mı; onToggle: kullanıcı açıp kapatınca haber verir
function dayCard(key, dishes, open, onToggle, hit) {
  const today = key === dayKey();
  const date = new Date(key + 'T12:00:00');
  const part = (opts) => date.toLocaleDateString('tr-TR', opts);
  const total = dishes.find((d) => /^Toplam:/i.test(d));
  const food = dishes.filter((d) => d !== total);
  const sweet = food.find(isSweet);
  return h('details', { class: 'lunch-day' + (today ? ' today' : '') + (sweet ? ' has-sweet' : ''), open, ontoggle: (e) => onToggle?.(e.target.open) },
    h('summary', {},
      h('span', { class: 'date-tile' }, h('b', {}, String(date.getDate())), h('small', {}, part({ month: 'short' }))),
      h('span', { class: 'day-title' },
        h('strong', {}, part({ weekday: 'long' })),
        h('small', {}, today ? 'Bugünün menüsü' : food.map((d, i) => [ic(icon(d, i), 18), ' '])),
        sweet ? h('span', { class: 'sweet-badge' }, ic('sweet', 16), ` Tatlı: ${pretty(sweet.replace(/\s*\(?\s*\d+\s*(?:kkal|kcal)\s*\)?\.?$/i, ''))}`) : null),
      h('span', { class: 'chevron', 'aria-hidden': 'true' }, ic('chevron', 20))),
    h('ul', {}, food.map((d, i) => dishRow(d, i, hit))),
    total ? h('div', { class: 'lunch-total' }, total) : '');
}

export function lunchView(main, _args, ctx) {
  ctx.setTitle('Öğle yemeği', '#/');
  const list = h('div', { class: 'stack' }, h('div', { class: 'spinner' }, 'Yükleniyor…'));
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Yemek ara (ör. mercimek, köfte)', 'aria-label': 'Yemek ara', autocomplete: 'off', oninput: () => { group = kind = null; render(); } });
  // Tatlıya göre süzme: "Tatlı", ardından tatlı çeşidi
  let group = null, kind = null;
  const groupRow = h('div', { class: 'chips' });
  const kindRow = h('div', { class: 'chips', hidden: true });
  main.append(h('div', { class: 'stack' }, search, groupRow, kindRow, list));
  const chip = (label, on, onclick) => h('button', { class: 'chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), onclick }, label);
  const hasKind = (d) => { const k = kindsOf(group, d); return kind ? k.includes(kind) : (group === 'sweet' ? isSweet(d) : k.length > 0); };
  function renderChips() {
    groupRow.replaceChildren(...Object.entries(GROUPS).map(([id, g]) => chip(g.label, group === id, () => {
      group = group === id ? null : id; kind = null; search.value = ''; render();
    })));
    kindRow.hidden = !group;
    if (!group) { kindRow.replaceChildren(); return; }
    const present = GROUPS[group].kinds.filter((k) => Object.values(days).some((ds) => ds.some((d) => kindsOf(group, d).includes(k))));
    kindRow.replaceChildren(chip('Tümü', !kind, () => { kind = null; render(); }),
      ...present.map((k) => chip(k, kind === k, () => { kind = k; render(); })));
  }
  let showPast = false;
  let days = {};
  const opened = new Map(); // kullanıcının açıp kapattıkları; liste güncellenince korunur
  function render() {
    const today = dayKey();
    const q = fold(search.value);
    renderChips();
    if (group) { renderFound(hasKind, today, 'Bu çeşitte tatlı bulunamadı.'); return; }
    if (q === 'tatli') { renderFound(isSweet, today, 'Listede tatlı bulunamadı.'); return; } // "tatlı" yazınca tatlı olan günler
    if (q.length >= 2) { renderFound((d) => matches(d, q), today, 'Bu yemek listede bulunamadı.'); return; }
    // Tatlı olan günde kart kapalı gelir: yalnızca tatlının adı görünür, dokununca liste açılır
    const card = (k) => dayCard(k, days[k], opened.get(k) ?? (k === today && !days[k].some(isSweet)), (v) => opened.set(k, v));
    const keys = Object.keys(days).sort();
    const next = keys.filter((k) => k >= today);
    const past = keys.filter((k) => k < today).reverse();
    const nodes = next.map(card);
    if (!next.length) nodes.push(h('div', { class: 'empty' }, 'Güncel yemek listesi henüz yüklenmedi.'));
    else if (next[0] !== today) nodes.unshift(h('div', { class: 'muted' }, 'Bugün için liste yok.'));
    if (past.length) {
      nodes.push(h('button', { class: 'btn ghost', type: 'button', onclick: () => { showPast = !showPast; render(); } },
        showPast ? 'Geçmiş günleri gizle' : `Geçmiş günleri göster (${past.length})`));
      if (showPast) nodes.push(...past.map(card));
    }
    list.replaceChildren(...nodes);
  }
  // Arama sonucu: yemeğin çıktığı günler; önce bugün ve sonrası, ardından geçmiş günler
  function renderFound(hit, today, none) {
    const found = Object.keys(days).sort().filter((k) => days[k].some(hit));
    const next = found.filter((k) => k >= today);
    const past = found.filter((k) => k < today).reverse();
    // Tatlı aramasında da kartlar kapalı gelir (etikette tatlının adı var)
    const sweetList = hit === isSweet || (group === 'sweet' && kind !== 'Meyve');
    const card = (k) => dayCard(k, days[k], !(sweetList && days[k].some(isSweet)), null, hit);
    list.replaceChildren(
      h('div', { class: 'muted', role: 'status' }, found.length ? `${found.length} günde bulundu` : none),
      ...next.map(card),
      ...(past.length ? [h('b', {}, 'Geçmiş günler'), ...past.map(card)] : []));
  }
  return onSnapshot(ref(), (s) => { days = s.data()?.days || {}; render(); },
    () => list.replaceChildren(h('div', { class: 'alert err' }, 'Yemek listesi yüklenemedi.')));
}

// ---------- Yönetici sekmesi ----------
async function readRows(file) {
  if (!window.XLSX) await loadScript(XLSX_URL);
  const isCsv = /\.csv$/i.test(file.name);
  const wb = isCsv ? window.XLSX.read(await file.text(), { type: 'string', raw: true }) : window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
  // Bütün sayfalar okunur (ör. her hafta ayrı sayfa)
  return wb.SheetNames.flatMap((n) => window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }));
}

async function downloadTemplate() {
  if (!window.XLSX) await loadScript(XLSX_URL);
  const rows = [['Tarih', 'Çorba', 'Ana yemek', 'Yardımcı yemek', 'Tatlı / İçecek', 'Kalori']];
  const today = dayKey();
  const sample = ['Mercimek çorbası', 'Tavuk sote', 'Pirinç pilavı', 'Ayran', 950];
  rows.push([today.split('-').reverse().join('.'), ...sample]);
  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = rows[0].map(() => ({ wch: 22 }));
  window.XLSX.utils.book_append_sheet(wb, ws, 'Yemek Listesi');
  window.XLSX.writeFile(wb, 'yemek-listesi-sablonu.xlsx');
}

export function lunchTab(box) {
  let current = {};
  let loaded = false;
  const preview = h('div', { class: 'stack' });
  const published = h('div', { class: 'stack' });
  const input = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', class: 'input' });
  const fail = (text) => preview.replaceChildren(h('div', { class: 'alert err' }, text));

  async function save(days, message) {
    const limit = addDays(dayKey(), -KEEP_DAYS);
    const kept = Object.fromEntries(Object.entries(days).filter(([k]) => k >= limit));
    await setDoc(ref(), { days: kept, updatedAt: serverTimestamp() });
    toast(message, 'ok');
  }

  input.onchange = async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    preview.replaceChildren(h('div', { class: 'spinner' }, 'Dosya okunuyor…'));
    try {
      const { days, skipped } = parseLunch(await readRows(file));
      const keys = Object.keys(days).sort();
      if (!keys.length) { fail('Dosyada tarihli yemek satırı bulunamadı. Her satırda bir tarih (ör. 25.12.2026) ve yanında yemekler olmalı. Örnek şablonu indirip kullanabilirsiniz.'); return; }
      const changed = keys.filter((k) => current[k]).length;
      const btn = h('button', { class: 'btn big ok', type: 'button', disabled: !loaded, onclick: async () => {
        btn.disabled = true;
        try {
          // Yüklenen günler güncellenir, dosyada olmayan günler korunur
          const snap = await getDoc(ref());
          await save({ ...(snap.data()?.days || {}), ...days }, `${keys.length} günlük liste yayınlandı`);
          preview.replaceChildren(); input.value = '';
        } catch (e) { console.error(e); btn.disabled = false; toast('Kaydedilemedi: ' + (e.code || e.message), 'err', 5000); }
      } }, ic('check'), ` Listeyi yayınla · ${keys.length} gün`);
      preview.replaceChildren(
        h('h3', { style: { margin: 0 } }, 'Önizleme: kontrol edip yayınlayın'),
        changed ? h('div', { class: 'alert warn' }, `${changed} günün mevcut listesi yenisiyle değiştirilecek.`) : '',
        skipped ? h('div', { class: 'alert warn' }, `Tarihi okunamayan ${skipped} satır atlandı.`) : '',
        btn, ...keys.map((k) => dayCard(k, days[k], k === keys[0])));
    } catch (e) { console.error(e); fail('Dosya okunamadı: ' + (e.message || e)); }
  };

  box.append(h('div', { class: 'stack', style: { maxWidth: '640px' } },
    h('p', { class: 'muted', style: { margin: 0 } }, 'Excel (.xlsx, .xls) ya da CSV dosyası seçin. Her satırda bir tarih ve yanındaki hücrelerde o günün yemekleri olmalı.'),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => downloadTemplate().catch((e) => toast(e.message, 'err', 5000)) }, ic('download'), ' Örnek Excel şablonunu indir'),
    input, preview, published));

  return onSnapshot(ref(), (s) => {
    current = s.data()?.days || {};
    loaded = true;
    const keys = Object.keys(current).filter((k) => k >= dayKey()).sort();
    published.replaceChildren(
      h('h3', { style: { margin: '12px 0 0' } }, `Yayındaki liste (bugünden itibaren ${keys.length} gün)`),
      ...(keys.length ? keys.map((k) => h('div', { class: 'stack' }, dayCard(k, current[k], false),
        h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
          if (!confirm(`${fmtDay(k)} listesi silinsin mi?`)) return;
          const { [k]: _gone, ...rest } = current;
          try { await save(rest, 'Gün silindi'); } catch (e) { toast('Silinemedi: ' + (e.code || e.message), 'err', 5000); }
        } }, 'Bu günü sil'))) : [h('div', { class: 'empty' }, 'Henüz liste yok.')]));
  }, () => fail('Yayındaki liste okunamadı.'));
}
