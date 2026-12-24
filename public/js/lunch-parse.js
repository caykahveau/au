// Excel satırlarını yemek listesine çevirir: her satırda bir tarih ve yanındaki hücrelerde yemekler.
const MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
const p2 = (n) => String(n).padStart(2, '0');

function makeKey(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 2000 || y > 2100 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return '';
  return `${y}-${p2(m)}-${p2(d)}`;
}

// Excel tarih sayısı, "25.12.2026", "25/12/2026", "2026-12-25", "25 Aralık 2026 Cuma" -> "2026-12-25"
export function toDayKey(cell) {
  if (typeof cell === 'number') {
    if (cell < 36526 || cell > 73415) return ''; // tarih olmayan sayılar (kalori vb.)
    const t = new Date(Math.round((Math.floor(cell) - 25569) * 86400000));
    return makeKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  const s = String(cell ?? '').trim().toLocaleLowerCase('tr');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return makeKey(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) return makeKey(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = /^(\d{1,2})\s+([a-zçğıöşü]+)\s+(\d{4})/.exec(s);
  if (m) return makeKey(+m[3], MONTHS.indexOf(m[2]) + 1, +m[1]);
  return '';
}

const DAY_NAMES = /^(pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|gün)$/i;

// rows: sayfadaki satırlar (dizi dizisi). Dönüş: { days: { tarih: [yemekler] }, skipped: okunamayan satır sayısı }
export function parseLunch(rows) {
  const days = {};
  let skipped = 0;
  let dateCol = -1;
  let calorieCols = new Set();
  for (const row of rows) {
    const cells = Array.from(row || [], (c) => (c ?? ''));
    if (cells.every((c) => String(c).trim() === '')) continue;
    const i = cells.findIndex((c) => toDayKey(c));
    if (i < 0) {
      // Başlık satırı: kalori sütunlarını hatırla. Tarihli satırlardan sonra gelen tarihsiz satır okunamamış sayılır.
      if (dateCol < 0) calorieCols = new Set(cells.map((c, k) => (/kalori|kcal|kkal/i.test(String(c)) ? k : -1)).filter((k) => k >= 0));
      // Alttaki açıklama ve imza satırları sayılmaz; yalnızca tarihe benzeyip okunamayanlar bildirilir
      else if (cells.slice(0, 2).some((c) => /^\s*\d{1,2}[./ -]/.test(String(c)))) skipped += 1;
      continue;
    }
    dateCol = i;
    const key = toDayKey(cells[i]);
    const dishes = [];
    cells.forEach((c, k) => {
      if (k === i) return;
      if (calorieCols.has(k)) {
        const v = String(c).trim().replace(/\s*(kkal|kcal)\.?$/i, '');
        if (v) dishes.push(`Toplam: ${v} kkal`);
        return;
      }
      if (typeof c === 'number') return;
      String(c).split(/\r?\n/).map((t) => t.trim().slice(0, 80)).forEach((t) => {
        if (t && !DAY_NAMES.test(t) && !toDayKey(t)) dishes.push(t);
      });
    });
    if (dishes.length) days[key] = [...(days[key] || []), ...dishes].slice(0, 12);
  }
  return { days, skipped };
}
