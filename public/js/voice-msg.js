// Sesli sipariş: kişi en fazla 15 saniyelik kayıt gönderir, görevli dinler.
// Sipariş /orders belgesidir (voice = saniye, items boş); ses /orderAudio/{siparişNo} belgesinde ayrı tutulur.
import { h, toast, modal } from './util.js';
import { db, doc, getDoc, getDocs, deleteDoc, collection, query, where } from './firebase.js';
import { placeOrder } from './data.js';
import { ic } from './icons.js';

export const MAX_SECONDS = 15;
const MAX_CHARS = 400000; // güvenlik kuralındaki sınırla aynı
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export const voiceSupported = () => !!(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);

export const removeAudio = (orderId) => deleteDoc(doc(db, 'orderAudio', orderId)).catch((e) => console.warn(e));

// Kayıtlar gün boyu dinlenebilir; önceki günlerinkiler yönetici/görevli paneli açılınca silinir
export async function removeOldAudio() {
  try {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const snap = await getDocs(query(collection(db, 'orderAudio'), where('createdAt', '<', start)));
    await Promise.all(snap.docs.map((d) => removeAudio(d.id)));
  } catch (e) { console.warn(e); }
}

// Liste yeniden çizilse de çalan kayıt kesilmesin diye oynatıcılar saklanır
const players = new Map();
export function voicePlayer(o) {
  if (players.has(o.id)) return players.get(o.id);
  const box = h('div', { class: 'voice-play' });
  const btn = h('button', { class: 'btn alt', type: 'button' }, ic('play'), ` Sesli siparişi dinle (${o.voice} sn)`);
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const data = (await getDoc(doc(db, 'orderAudio', o.id))).data()?.data;
      if (!data) throw new Error('Kayıt silinmiş');
      const audio = h('audio', { controls: true, src: data });
      box.replaceChildren(audio);
      audio.play().catch(() => {}); // bazı telefonlar ikinci dokunuş ister
    } catch (e) { console.error(e); btn.disabled = false; toast('Ses açılamadı: ' + (e.code || e.message), 'err', 5000); }
  };
  box.append(btn);
  players.set(o.id, box);
  return box;
}

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

// Kayıt penceresi: kaydet → dinle → gönder
export function voiceMessageModal(identity) {
  let rec = null;
  let stream = null;
  let timer = null;
  let clip = null; // { data, seconds }
  let closed = false;
  let starting = false;
  const info = h('div');
  const review = h('div', { class: 'stack' });
  const recBtn = h('button', { class: 'btn big', type: 'button' }, ic('mic'), ' Kayda başla');
  const warn = (t) => info.replaceChildren(t ? h('div', { class: 'alert warn' }, t) : '');
  const release = () => {
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  };

  async function start() {
    warn(''); review.replaceChildren(); clip = null;
    starting = true; recBtn.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed) { release(); return; }
      const type = TYPES.find((t) => window.MediaRecorder.isTypeSupported?.(t));
      const r = new window.MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32000 });
      const parts = [];
      const began = Date.now();
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = async () => {
        release(); rec = null;
        if (closed) return;
        recBtn.classList.remove('danger');
        recBtn.replaceChildren(ic('mic'), ' Yeniden kaydet');
        const seconds = Math.min(MAX_SECONDS, Math.max(1, Math.round((Date.now() - began) / 1000)));
        const data = parts.length ? await toDataUrl(new Blob(parts, { type: r.mimeType || type || 'audio/webm' })) : '';
        if (!data) return warn('Kayıt alınamadı, tekrar deneyin.');
        if (data.length > MAX_CHARS) return warn('Kayıt çok büyük. Daha kısa kaydedin.');
        clip = { data, seconds };
        showReview();
      };
      r.start();
      rec = r;
      recBtn.classList.add('danger');
      const paint = () => {
        const left = MAX_SECONDS - Math.floor((Date.now() - began) / 1000);
        recBtn.replaceChildren(ic('stop'), ` Bitir (${Math.max(0, left)} sn)`);
        if (left <= 0 && r.state === 'recording') r.stop();
      };
      paint();
      timer = setInterval(paint, 250);
    } catch (e) {
      console.warn(e); release();
      warn('Mikrofon açılamadı. Tarayıcıdan mikrofon iznini açın.');
    } finally { starting = false; recBtn.disabled = false; }
  }

  function showReview() {
    const send = h('button', { class: 'btn big ok', type: 'button' }, ic('check'), ' Gönder');
    send.onclick = async () => {
      send.disabled = recBtn.disabled = true; send.textContent = 'Gönderiliyor…';
      try {
        const res = await placeOrder({ identity, items: [], note: '', voice: clip });
        close();
        location.hash = `#/done/${res.id}`;
      } catch (e) {
        console.error(e);
        send.disabled = recBtn.disabled = false; send.replaceChildren(ic('check'), ' Gönder');
        warn(e.code === 'permission-denied' ? 'Gönderilemedi. Sipariş alımı kapatılmış olabilir.' : 'Gönderilemedi: ' + (e.code || e.message));
      }
    };
    review.replaceChildren(h('audio', { controls: true, src: clip.data }), send);
  }

  recBtn.onclick = () => { if (starting) return; if (rec) rec.stop(); else start(); };
  const close = modal('Sesli sipariş', h('div', { class: 'stack' },
    h('p', { class: 'muted', style: { margin: 0 } }, `İsteğinizi söyleyin (en fazla ${MAX_SECONDS} saniye). Kayıt yalnızca bugün saklanır.`),
    recBtn, info, review),
  { onClose: () => { closed = true; if (rec?.state === 'recording') rec.stop(); release(); } });
  return close;
}
