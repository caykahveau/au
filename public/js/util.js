// Küçük yardımcılar: DOM, tarih, bildirim, modal, ses.
import { ic } from './icons.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// ---------- Profil fotoğrafı ----------
// Seçilen fotoğrafı ortadan kare kırpıp küçültür ve küçük bir JPEG veri adresi (data URL) döndürür.
// Firestore belgesine doğrudan yazılır (yaklaşık 5-15 KB); ayrı depolama servisi gerekmez.
export function resizeImage(file, size = 160, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('Lütfen bir fotoğraf seçin')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - side) / 2;
        const sy = (img.naturalHeight - side) / 2;
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, size, size);
        g.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(c.toDataURL('image/jpeg', quality));
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Fotoğraf okunamadı')); };
    img.src = url;
  });
}

// Yuvarlak avatar: fotoğraf varsa onu, yoksa adın baş harflerini gösterir.
export function avatar(name, photo, px = 40) {
  const st = { width: px + 'px', height: px + 'px', fontSize: Math.round(px * 0.4) + 'px' };
  if (photo) return h('img', { class: 'avatar', src: photo, alt: name || '', style: st });
  const initials = String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toLocaleUpperCase('tr')).join('');
  return h('span', { class: 'avatar', 'aria-hidden': 'true', style: st }, initials || '?');
}

// ---------- Tarih / saat ----------
const p2 = (n) => String(n).padStart(2, '0');
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}
export function toDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (ts instanceof Date) return ts;
  return null;
}
// Gün değişince karışmasın diye saat her zaman tarihle birlikte
export const fmtDateTime = (d) => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) + ' ' + fmtTime(d);
export function fmtTime(ts) {
  const d = toDate(ts);
  return d ? d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '…';
}
export function fmtDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
}
export function fmtDayShort(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', weekday: 'short' });
}
export function minutesBetween(a, b) {
  const x = toDate(a), y = toDate(b);
  if (!x || !y) return null;
  return Math.max(0, Math.round((y - x) / 60000));
}
export function durText(min) {
  if (min == null) return '';
  if (min < 1) return '1 dakikadan az';
  if (min < 60) return `${min} dk`;
  return `${Math.floor(min / 60)} sa ${min % 60} dk`;
}

// ---------- Bildirim ----------
export function toast(msg, type = '', ms = 3500) {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast ${type}` }, msg);
  box.append(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- Modal / alt sayfa ----------
export function modal(title, body, opts = {}) {
  const overlay = h('div', { class: 'overlay', onclick: (e) => { if (e.target === overlay) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'sheet-head' },
        h('h3', {}, title),
        h('button', { class: 'icon-btn', 'aria-label': 'Kapat', onclick: () => close() }, ic('close', 20))),
      h('div', { class: 'sheet-body' }, body)));
  document.body.append(overlay);
  function close() {
    overlay.remove();
    if (opts.onClose) opts.onClose();
  }
  return close;
}

// ---------- Pano / indirme ----------
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* yoksay */ }
    ta.remove();
  }
  toast('Bağlantı kopyalandı', 'ok', 1800);
}
export function downloadBlob(blob, filename) {
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
export function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Yüklenemedi: ' + src));
    document.head.append(s);
  });
}

// ---------- Sesli uyarı (Web Audio, ses dosyası gerekmez) ----------
let actx = null;
// ---------- Sesli (konuşmalı) uyarı: cihazın Türkçe okuma sesi ----------
export const speechSupported = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
export const speechOn = () => speechSupported() && localStorage.getItem('cay.speech') !== '0';
export const setSpeechOn = (on) => localStorage.setItem('cay.speech', on ? '1' : '0');
let speechPrimed = false;
export function speak(text, volume = 1) {
  if (!speechSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'tr-TR';
    u.voice = speechSynthesis.getVoices().find((v) => /^tr/i.test(v.lang)) || null;
    u.rate = 0.95;
    u.volume = volume;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* yoksay */ }
}

export function unlockAudio() {
  // iPhone, ekrana dokunulmadan konuşmaya da izin vermez: ilk dokunuşta sessizce hazırlanır
  if (!speechPrimed && speechSupported()) { speechPrimed = true; speak(' ', 0); }
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch { /* yoksay */ }
}
export function audioReady() { return !!actx && actx.state === 'running'; }
export function soundOn() { return localStorage.getItem('cay.sound') !== '0'; }
export function setSound(on) { localStorage.setItem('cay.sound', on ? '1' : '0'); }

// Personel çağrısı zili: sipariş sesinden (kısa, tiz "bip-bip-bip") açıkça ayrılsın diye
// gerçek bir kapı zili gibi tınlar: alçak, çan tınılı, uzun yankılı "dııng-dooong" (2 tekrar, ~3 sn).
export function bell(level = 1, ctx = actx) {
  try { if (navigator.vibrate) navigator.vibrate([500, 150, 500, 150, 500]); } catch { /* yoksay */ }
  if (!ctx || (ctx === actx && actx.state !== 'running')) return; // kapalıyken sıraya alınan ses, sonraki dokunuşta gecikmeli çalardı
  try {
    const now = ctx.currentTime;
    // Çan tınısı: temel ses + uyumsuz (inharmonik) üst sesler, uzun sönümle
    const strike = (freq, start, len) => {
      [[1, 0.6], [2.76, 0.3], [5.4, 0.12]].forEach(([mul, vol]) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq * mul;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(vol * level, start + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, start + len / mul ** 0.35);
        o.connect(g).connect(ctx.destination);
        o.start(start);
        o.stop(start + len + 0.05);
      });
    };
    [0, 1.6].forEach((rep) => {
      strike(659, now + rep, 1.3);        // "dıııng"
      strike(494, now + rep + 0.55, 1.3); // "doooong" (daha alçak)
    });
  } catch { /* yoksay */ }
}

// Yeni sipariş uyarısı: ses türü ve yüksekliği cihaz başına seçilir.
// notalar: [frekans, başlangıç sn, süre sn, (varsa) kayarak ulaşılacak frekans]
const triple = (r) => [[880, r, .16], [1175, r + .18, .16], [880, r + .36, .16]];
export const ORDER_TONES = {
  standart: { label: 'Standart bip', wave: 'sine', notes: triple(0) },
  guclu: { label: 'Güçlü bip', wave: 'square', notes: [0, .75, 1.5].flatMap(triple) },
  zil: { label: 'Telefon zili', wave: 'square', notes: [0, 1].flatMap((r) => Array.from({ length: 12 }, (_, i) => [i % 2 ? 1800 : 1400, r + i * .06, .06])) },
  yukselen: { label: 'Yükselen', wave: 'square', notes: [0, 1.1].flatMap((r) => [784, 988, 1175, 1568].map((f, i) => [f, r + i * .2, .19])) },
  // "dat dat": uyumsuz sesler (gerilim hissi) birlikte çalar ve hafifçe alçalır; gain aşırı bozulmayı önler
  alarm: { label: 'Acil alarm (dat dat)', wave: 'sawtooth', gain: .7, notes: Array.from({ length: 6 }, (_, i) => i * .5).flatMap((r) => [370, 523, 740, 1046].map((f) => [f, r, .38, f * .85])) }
};
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
export const orderTone = () => (Object.hasOwn(ORDER_TONES, read('cay.tone')) ? read('cay.tone') : 'standart');
export const setOrderTone = (t) => localStorage.setItem('cay.tone', t);
export const orderVolume = () => Math.min(100, Math.max(10, Number(read('cay.volume')) || 100));
export const setOrderVolume = (v) => localStorage.setItem('cay.volume', String(v));

export function playTone(tone, level, ctx = actx) {
  if (!ctx || (ctx === actx && actx.state !== 'running')) return; // kapalıyken sıraya alınan ses, sonraki dokunuşta gecikmeli çalardı
  try {
    const now = ctx.currentTime;
    const peak = level * (tone.gain || 1);
    tone.notes.forEach(([f, t, len, to]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = tone.wave;
      o.frequency.setValueAtTime(f, now + t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, now + t + len);
      g.gain.setValueAtTime(0.0001, now + t);
      g.gain.exponentialRampToValueAtTime(peak, now + t + 0.01);
      // decay: çan gibi sönen ses; yoksa nota boyunca aynı yükseklikte
      if (!tone.decay) g.gain.setValueAtTime(peak, now + t + len - 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t + len);
      o.connect(g).connect(ctx.destination);
      o.start(now + t);
      o.stop(now + t + len + 0.02);
    });
  } catch { /* yoksay */ }
}

export function orderAlarm() {
  try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch { /* yoksay */ }
  playTone(ORDER_TONES[orderTone()], orderVolume() / 100);
}

// Personel çağrısı sesi: sipariş seslerinden ayrı seçenekler, ayrı yükseklik.
export const CALL_TONES = {
  zil: { label: 'Kapı zili (şimdiki)' },
  gong: { label: 'Üçlü gong', wave: 'triangle', decay: true, notes: [0, 1.5].flatMap((r) => [784, 659, 523].map((f, i) => [f, r + i * .35, .7])) },
  resepsiyon: { label: 'Resepsiyon zili', wave: 'triangle', decay: true, notes: [0, .5, 1].flatMap((r) => [[2093, r, .45], [2637, r, .3]]), gain: .6 },
  melodi: { label: 'Melodi', wave: 'triangle', notes: [0, 1.2].flatMap((r) => [523, 784, 659, 1047].map((f, i) => [f, r + i * .18, .16])) },
  korna: { label: 'Korna', wave: 'square', notes: [0, .8, 1.6].flatMap((r) => [[311, r, .5], [392, r, .5]]), gain: .5 }
};
export const callTone = () => (Object.hasOwn(CALL_TONES, read('cay.callTone')) ? read('cay.callTone') : 'zil');
export const setCallTone = (t) => localStorage.setItem('cay.callTone', t);
export const callVolume = () => Math.min(100, Math.max(10, Number(read('cay.callVolume')) || 100));
export const setCallVolume = (v) => localStorage.setItem('cay.callVolume', String(v));

export function callAlarm() {
  if (callTone() === 'zil') { bell(callVolume() / 100); return; }
  try { if (navigator.vibrate) navigator.vibrate([500, 150, 500, 150, 500]); } catch { /* yoksay */ }
  playTone(CALL_TONES[callTone()], callVolume() / 100);
}

// Basın görevlisine yeni talep: ses türü ve yüksekliği görevlinin cihazında seçilir.
export const PRESS_TONES = {
  gur: { label: 'Gür kapı zili', wave: 'square', gain: .9, notes: [0, 1.1, 2.2].flatMap((r) => [[1319, r, .4], [988, r + .45, .55]]) },
  zil: { label: 'Yumuşak kapı zili' },
  telefon: ORDER_TONES.zil,
  korna: CALL_TONES.korna,
  alarm: ORDER_TONES.alarm
};
export const pressTone = () => (Object.hasOwn(PRESS_TONES, read('cay.pressTone')) ? read('cay.pressTone') : 'gur');
export const setPressTone = (t) => localStorage.setItem('cay.pressTone', t);
export const pressVolume = () => Math.min(100, Math.max(10, Number(read('cay.pressVolume')) || 100));
export const setPressVolume = (v) => localStorage.setItem('cay.pressVolume', String(v));

export function pressAlarm() {
  try { if (navigator.vibrate) navigator.vibrate([600, 150, 600, 150, 600]); } catch { /* yoksay */ }
  if (pressTone() === 'zil') bell(pressVolume() / 100);
  else playTone(PRESS_TONES[pressTone()], pressVolume() / 100);
}

function soundSection(icon, color, title, tones, tone, setTone, volume, setVolume, play) {
  const chips = h('div', { class: 'chips', style: { flexWrap: 'wrap' } });
  const paint = () => chips.replaceChildren(...Object.entries(tones).map(([k, t]) => h('button', {
    type: 'button', class: 'chip' + (k === tone() ? ' on' : ''),
    onclick: () => { setTone(k); paint(); play(); }
  }, t.label)));
  paint();
  const percent = h('b', {}, `%${volume()}`);
  const slider = h('input', { type: 'range', min: '10', max: '100', step: '10', value: String(volume()), 'aria-label': `${title} yüksekliği`, style: { width: '100%' },
    oninput: () => { setVolume(slider.value); percent.textContent = `%${slider.value}`; },
    onchange: () => play() });
  return h('div', { class: 'card stack', style: { borderLeft: `6px solid ${color}` } },
    h('h3', { style: { margin: 0, color, display: 'flex', alignItems: 'center', gap: '8px' } }, ic(icon, 28), title), chips,
    h('div', { class: 'row between' }, h('b', {}, 'Ses yüksekliği'), percent), slider,
    h('button', { class: 'btn', type: 'button', onclick: () => play() }, 'Sesi dene'));
}

// Geciken siparişin zil yerine konuşmayla bildirilmesi
function speechSection() {
  if (!speechSupported()) return h('p', { class: 'muted small', style: { margin: 0 } }, 'Bu cihaz sesli okumayı desteklemiyor; geciken siparişlerde zil çalar.');
  return h('div', { class: 'stack', style: { gap: '8px' } },
    h('label', { class: 'pick', style: { padding: 0 } },
      h('input', { type: 'checkbox', checked: speechOn(), onchange: (e) => setSpeechOn(e.target.checked) }),
      h('b', {}, 'Geciken siparişi sesli oku')),
    h('div', { class: 'muted small' }, '10 dakikayı geçen siparişler zil yerine konuşmayla bildirilir, 2 dakikada bir tekrarlanır.'),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => speak('Dikkat. Ayşe Yılmaz için verilen sipariş 12 dakikadır bekliyor. 2 Çay.') }, '🔊 Örneği dinle'));
}

export function soundSettingsModal() {
  unlockAudio();
  modal('Ses ayarı', h('div', { class: 'stack' },
    soundSection('cup', '#1d4ed8', 'Sipariş sesi', ORDER_TONES, orderTone, setOrderTone, orderVolume, setOrderVolume, orderAlarm),
    soundSection('bell', '#b91c1c', 'Personel çağrısı sesi', CALL_TONES, callTone, setCallTone, callVolume, setCallVolume, callAlarm),
    speechSection(),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'Bu cihazda geçerlidir. Cihazın ses düzeyi de açık olmalı.')));
}

export function pressSoundModal() {
  unlockAudio();
  modal('Ses ayarı', h('div', { class: 'stack' },
    soundSection('camera', '#1d4ed8', 'Talep sesi', PRESS_TONES, pressTone, setPressTone, pressVolume, setPressVolume, pressAlarm),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'Bu cihazda geçerlidir. Uygulama arkadayken telefonun bildirim sesi çalar.')));
}

export function beep() {
  try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch { /* yoksay */ }
  if (!actx) return;
  try {
    const now = actx.currentTime;
    [[880, 0], [1175, 0.18], [880, 0.36]].forEach(([f, t]) => {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + t);
      g.gain.exponentialRampToValueAtTime(0.4, now + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.16);
      o.connect(g).connect(actx.destination);
      o.start(now + t);
      o.stop(now + t + 0.18);
    });
  } catch { /* yoksay */ }
}
