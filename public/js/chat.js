// Sohbet: tek ortak oda (WhatsApp benzeri). Emoji tepkisi, fotoğraf/dosya, görünen ad, sesle yazma.
// Dosyalar ayrı depolama servisi gerekmeden Firestore'da /chatFiles belgesinde tutulur.
import { db, auth, session, collection, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, limit, serverTimestamp, writeBatch, deleteField, where } from './firebase.js';
import { h, toast, modal, fmtTime, toDate, dayKey } from './util.js';
import { ic } from './icons.js';

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EMOJIS = ['😀', '😂', '🙂', '😊', '😉', '😍', '🥰', '😎', '🤔', '😅', '😢', '😭', '😡', '😮', '😴', '🤒',
  '👍', '👎', '👏', '🙏', '💪', '👋', '🤝', '👌', '❤️', '💐', '🌹', '🎉', '🎂', '☕', '🍵', '🍰', '✅', '❌', '⏰', '❓'];
// Alıntıda görünen kısa metin
const snippet = (m) => Array.from(m.text || (m.file ? `📎 ${m.file.name}` : '')).slice(0, 90).join('');
const MAX_DATA = 900000; // Firestore belge sınırının (1 MB) altında kalacak veri adresi uzunluğu
const SEEN = 'cay.chatSeen';
const COLORS = ['#c2185b', '#7b1fa2', '#1565c0', '#00796b', '#e65100', '#5d4037', '#2e7d32', '#b71c1c'];
const colorOf = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const millis = (m) => toDate(m.createdAt)?.getTime() || Date.now();
const lastQuery = (n) => query(collection(db, 'chat'), orderBy('createdAt', 'desc'), limit(n));

// Son görülen mesajın zamanı; ortak cihazda karışmasın diye kullanıcı başına tutulur
const seenKey = () => `${SEEN}.${auth.currentUser?.uid || ''}`;
function markSeen(t) {
  try { localStorage.setItem(seenKey(), String(t)); } catch { /* yoksay */ }
  window.dispatchEvent(new Event('cay-chat-seen')); // açık sayaçlar hemen güncellensin
}

// Sohbet düğmesinin köşesinde okunmamış mesaj sayısı (balon)
export function watchUnread(el) {
  let recent = [];
  const paint = () => {
    let seen = 0;
    try { seen = Number(localStorage.getItem(seenKey())) || 0; } catch { /* yoksay */ }
    const n = recent.filter((m) => m.uid !== auth.currentUser?.uid && millis(m) > seen).length;
    if (n) el.dataset.unread = n > 99 ? '99+' : String(n);
    else delete el.dataset.unread;
    el.setAttribute('aria-label', n ? `Sohbet, ${n} okunmamış mesaj` : 'Sohbet');
  };
  // Yalnızca son görülenden sonraki mesajlar okunur (veritabanı okuması az olsun)
  let unsub = () => {};
  let since = -1;
  const listen = () => {
    let seen = 0;
    try { seen = Number(localStorage.getItem(seenKey())) || 0; } catch { /* yoksay */ }
    if (seen === since) { paint(); return; }
    since = seen;
    unsub();
    unsub = onSnapshot(query(collection(db, 'chat'), where('createdAt', '>', new Date(seen)), orderBy('createdAt', 'desc'), limit(100)), (s) => {
      recent = s.docs.map((d) => d.data({ serverTimestamps: 'estimate' }));
      paint();
    }, () => {});
  };
  window.addEventListener('cay-chat-seen', listen);
  listen();
  return () => { window.removeEventListener('cay-chat-seen', listen); unsub(); };
}

const readAsDataUrl = (file) => new Promise((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => bad(new Error('Dosya okunamadı'));
  r.readAsDataURL(file);
});

function scaled(img, max, quality) {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

// Fotoğraflar küçültülür; diğer dosyalar yaklaşık 650 KB ile sınırlıdır.
async function prepareFile(file) {
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Fotoğraf okunamadı')); img.src = url; });
      let data = '';
      for (const [max, q] of [[1600, .82], [1280, .75], [1024, .65], [800, .55]]) {
        data = scaled(img, max, q);
        if (data.length <= MAX_DATA) break;
      }
      const name = (file.name || 'fotograf').replace(/\.\w+$/, '') + '.jpg';
      return { name: name.slice(-100), type: 'image/jpeg', size: Math.round(data.length * 0.75), data, thumb: scaled(img, 420, .6) };
    } finally { URL.revokeObjectURL(url); }
  }
  if (file.size > 650 * 1024) throw new Error('Dosya en fazla 650 KB olabilir');
  const data = await readAsDataUrl(file);
  return { name: (file.name || 'dosya').slice(-100), type: (file.type || 'application/octet-stream').slice(0, 80), size: file.size, data };
}

const sizeText = (n) => (n > 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
// data: adresleri bazı telefonlarda (özellikle ana ekrandan açılan iPhone uygulamasında) indirilemediği için dosyaya çevrilir.
function toFile(name, data) {
  const comma = data.indexOf(',');
  const type = data.slice(5, comma).split(';')[0] || 'application/octet-stream';
  const bytes = Uint8Array.from(atob(data.slice(comma + 1)), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type });
}
const isIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// iPhone / iPad'de paylaşım penceresi ("Dosyalara Kaydet"), diğer cihazlarda indirme bağlantısı.
function fileAction(name, data) {
  const file = toFile(name, data);
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    const el = h('button', { class: 'btn big', type: 'button', onclick: async () => {
      try { await navigator.share({ files: [file] }); } catch (e) {
        if (e.name !== 'AbortError') { console.error(e); toast('Dosya paylaşılamadı', 'err'); }
      }
    } }, ic('download'), ' Kaydet / Paylaş');
    return { el, release: () => {} };
  }
  const url = URL.createObjectURL(file);
  const el = h('a', { class: 'btn big', href: url, download: name }, ic('download'), ' İndir');
  // İndirme başlamadan adres silinmesin
  return { el, release: () => setTimeout(() => URL.revokeObjectURL(url), 60000) };
}

export function chatView(main, _args, ctx) {
  ctx.setTitle('Sohbet', session.member ? '#/' : '#/admin');
  const uid = auth.currentUser.uid;
  const real = String(session.member?.name || session.staffName || 'Yönetici').slice(0, 60);
  let myName = real.slice(0, 40);
  let msgs = [];
  let pending = null;
  let picker = null;
  let reply = null; // cevap verilen mesajın alıntısı: { id, name, text }

  const list = h('div', { class: 'chat-list' }, h('div', { class: 'spinner' }, 'Yükleniyor…'));
  const nameEl = h('b', {}, myName);
  const preview = h('div', { class: 'chat-pending', hidden: true });
  const input = h('textarea', { rows: '1', maxlength: '2000', placeholder: 'Mesajınızı yazın…', 'aria-label': 'Mesaj' });
  const fileIn = h('input', { type: 'file', hidden: true });
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 110)}px`; };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); }
  });

  // ---- Cevapla ----
  const replyBar = h('div', { class: 'chat-pending chat-replying', hidden: true });
  function paintReply() {
    replyBar.hidden = !reply;
    replyBar.replaceChildren(...(reply ? [
      h('span', {}, `${reply.name} kişisine cevap`, h('small', {}, reply.text)),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cevaplamayı iptal et', onclick: () => { reply = null; paintReply(); } }, ic('close', 18))
    ] : []));
  }
  function startReply(m) {
    closePicker();
    reply = { id: m.id, name: m.name, text: snippet(m) };
    paintReply(); toggleEmoji(false); input.focus(); stick();
  }
  function showOriginal(id) {
    const el = list.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!el) { toast('Bu mesaj artık listede yok'); return; }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1500);
  }

  // ---- Emoji düğmesi: seçilen emoji imlecin olduğu yere eklenir ----
  const emojiPanel = h('div', { class: 'chat-emojis', hidden: true },
    EMOJIS.map((e) => h('button', { type: 'button', onclick: () => {
      if (input.value.length + e.length > 2000) return;
      input.setRangeText(e, input.selectionStart, input.selectionEnd, 'end');
      grow();
    } }, e)));
  const emojiBtn = h('button', { type: 'button', class: 'chat-ico chat-emoji-btn', 'aria-label': 'Emoji ekle', 'aria-expanded': 'false', onclick: () => toggleEmoji(emojiPanel.hidden) }, '😊');
  function toggleEmoji(open) {
    emojiPanel.hidden = !open;
    emojiBtn.setAttribute('aria-expanded', String(open));
    if (open && !window.matchMedia('(pointer: fine)').matches) input.blur(); // telefonda klavye paneli örtmesin
    stick();
  }

  function paintPending() {
    preview.hidden = !pending;
    preview.replaceChildren(...(pending ? [
      pending.thumb ? h('img', { src: pending.thumb, alt: '' }) : ic('note', 26),
      h('span', {}, pending.name, h('small', {}, sizeText(pending.size))),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Eki kaldır', onclick: () => { pending = null; paintPending(); } }, ic('close', 18))
    ] : []));
  }
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    try { pending = await prepareFile(f); paintPending(); } catch (e) { toast(e.message, 'err'); }
  });

  function send() {
    const text = input.value.trim();
    const file = pending;
    if (!text && !file) return;
    const ref = doc(collection(db, 'chat'));
    const msg = { uid, name: myName, real, text, createdAt: serverTimestamp() };
    const batch = writeBatch(db);
    if (file) {
      msg.file = { name: file.name, type: file.type, size: file.size };
      if (file.thumb) msg.file.thumb = file.thumb;
      batch.set(doc(db, 'chatFiles', ref.id), { uid, data: file.data, createdAt: serverTimestamp() });
    }
    const answered = reply;
    if (answered) msg.replyTo = answered;
    batch.set(ref, msg);
    input.value = ''; grow(); pending = null; paintPending(); reply = null; paintReply(); toggleEmoji(false);
    batch.commit().catch((e) => {
      console.error(e);
      if (!input.value) { input.value = text; grow(); }
      if (!pending) { pending = file; paintPending(); }
      if (!reply) { reply = answered; paintReply(); }
      toast('Gönderilemedi: ' + (e.code || e.message), 'err', 5000);
    });
    list.scrollTop = list.scrollHeight;
  }

  // ---- Sesle yazma (tarayıcının konuşma tanıma özelliği) ----
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  const micBtn = h('button', { type: 'button', class: 'chat-ico', 'aria-label': 'Sesle yaz', onclick: () => {
    if (rec) { rec.stop(); return; }
    if (!Speech) { toast('Bu tarayıcı sesle yazmayı desteklemiyor. Klavyedeki mikrofonu kullanabilirsiniz.', 'err', 5000); return; }
    const base = input.value.trim();
    rec = new Speech();
    rec.lang = 'tr-TR';
    rec.interimResults = true;
    rec.onresult = (e) => {
      const said = [...e.results].map((r) => r[0].transcript).join('');
      input.value = (base ? base + ' ' : '') + said; grow();
    };
    rec.onerror = (e) => { if (!['aborted', 'no-speech'].includes(e.error)) toast(e.error === 'not-allowed' ? 'Mikrofon izni verilmedi' : 'Ses anlaşılamadı', 'err'); };
    rec.onend = () => { rec = null; micBtn.classList.remove('on'); };
    try { rec.start(); micBtn.classList.add('on'); } catch { rec = null; }
  } }, ic('mic', 24));

  function editName() {
    const field = h('input', { class: 'input', maxlength: '40', value: myName, autocomplete: 'off' });
    const close = modal('Sohbette görünen adınız', h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      const name = field.value.trim();
      if (!name) { toast('Ad boş olamaz', 'err'); return; }
      myName = name; nameEl.textContent = name; close();
      setDoc(doc(db, 'chatNames', uid), { name }).catch((err) => toast('Ad kaydedilemedi: ' + (err.code || err.message), 'err'));
    } }, field, h('button', { class: 'btn big', type: 'submit' }, 'Kaydet')));
    setTimeout(() => field.focus(), 50);
  }

  function closePicker() { if (picker) { picker.remove(); picker = null; } }
  function react(m, emoji) {
    const mine = (m.reactions || {})[uid];
    const off = mine === emoji;
    // Tepkiyi verenin adı da saklanır ("Tepki verenler" listesi için)
    updateDoc(doc(db, 'chat', m.id), { [`reactions.${uid}`]: off ? deleteField() : emoji, [`reactionNames.${uid}`]: off ? deleteField() : myName })
      .catch((e) => toast('Tepki verilemedi: ' + (e.code || e.message), 'err'));
    closePicker();
  }
  // Emojiye dokununca kimlerin tepki verdiği gösterilir
  function showReactors(m) {
    closePicker();
    // Adı kayıtlı olmayan eski tepkilerde ad, kişinin son mesajından bulunur
    const nameOf = (id) => m.reactionNames?.[id] || (id === uid ? myName : [...msgs].reverse().find((x) => x.uid === id)?.name) || 'Bir kullanıcı';
    const rows = Object.entries(m.reactions || {}).filter(([, e]) => REACTIONS.includes(e))
      .sort((a, b) => REACTIONS.indexOf(a[1]) - REACTIONS.indexOf(b[1]))
      .map(([id, e]) => h('div', { class: 'reactor' }, h('span', { class: 'reactor-emoji' }, e), h('b', {}, nameOf(id)),
        id === uid ? h('button', { type: 'button', class: 'btn sm ghost', onclick: () => { close(); react(m, e); } }, 'Kaldır') : null));
    const close = modal('Tepki verenler', h('div', {}, rows));
  }

  function openPicker(m, bubble) {
    const was = picker?.dataset.id;
    closePicker();
    if (was === m.id) return;
    picker = h('div', { class: 'chat-picker', 'data-id': m.id },
      REACTIONS.map((e) => h('button', { type: 'button', class: (m.reactions || {})[uid] === e ? 'on' : '', onclick: () => react(m, e) }, e)),
      m.uid === uid || session.isAdmin ? h('button', { type: 'button', 'aria-label': 'Mesajı sil', onclick: () => remove(m) }, ic('trash', 20)) : null);
    bubble.append(picker);
    picker.scrollIntoView({ block: 'nearest' });
  }
  function remove(m) {
    closePicker();
    if (!confirm('Mesaj herkesten silinsin mi?')) return;
    deleteDoc(doc(db, 'chat', m.id)).then(() => (m.file ? deleteDoc(doc(db, 'chatFiles', m.id)) : null))
      .catch((e) => toast('Silinemedi: ' + (e.code || e.message), 'err'));
  }

  // Kişi yalnızca kendi mesajının yazısını düzenleyebilir; ek aynı kalır
  function editMessage(m) {
    const field = h('textarea', { class: 'input', maxlength: '2000' });
    field.value = m.text || '';
    const close = modal('Mesajı düzenle', h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      const text = field.value.trim();
      if (!text && !m.file) { toast('Mesaj boş olamaz', 'err'); return; }
      close();
      if (text === (m.text || '')) return;
      updateDoc(doc(db, 'chat', m.id), { text, editedAt: serverTimestamp() })
        .catch((err) => toast('Düzenlenemedi: ' + (err.code || err.message), 'err', 5000));
    } }, field, h('button', { class: 'btn big', type: 'submit' }, 'Kaydet')));
    setTimeout(() => field.focus(), 50);
  }

  async function openFile(m) {
    try {
      const snap = await getDoc(doc(db, 'chatFiles', m.id));
      const data = snap.exists() ? String(snap.data().data || '') : '';
      if (!data.startsWith('data:')) { toast('Dosya bulunamadı', 'err'); return; }
      const isImage = /^data:image\/(jpeg|png|webp|gif);/.test(data);
      const action = fileAction(m.file.name, data);
      modal(m.file.name, h('div', { class: 'stack' }, isImage ? h('img', { class: 'chat-full', src: data, alt: m.file.name }) : null, action.el), { onClose: action.release });
    } catch (e) { console.error(e); toast('Dosya açılamadı', 'err'); }
  }

  function filePart(m) {
    const f = m.file;
    if (!f) return null;
    if (/^data:image\/jpeg;/.test(f.thumb || '')) {
      return h('button', { type: 'button', class: 'chat-photo', onclick: () => openFile(m) }, h('img', { src: f.thumb, alt: f.name, onload: stick }));
    }
    return h('button', { type: 'button', class: 'chat-file', onclick: () => openFile(m) }, ic('note', 26), h('span', {}, f.name, h('small', {}, sizeText(f.size))));
  }

  let atBottom = true;
  const stick = () => { if (atBottom) list.scrollTop = list.scrollHeight; };
  list.addEventListener('scroll', () => { atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80; });

  function render() {
    closePicker();
    if (!msgs.length) { list.replaceChildren(h('div', { class: 'chat-day' }, 'Henüz mesaj yok. İlk mesajı siz yazın.')); return; }
    let day = '';
    const out = [];
    for (const m of msgs) {
      const when = toDate(m.createdAt) || new Date();
      if (dayKey(when) !== day) {
        day = dayKey(when);
        out.push(h('div', { class: 'chat-day' }, when.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })));
      }
      const mine = m.uid === uid;
      const counts = {};
      Object.values(m.reactions || {}).forEach((e) => { if (REACTIONS.includes(e)) counts[e] = (counts[e] || 0) + 1; });
      const bubble = h('div', { class: 'bubble' });
      bubble.append(...[
        mine ? null : h('div', { class: 'who', style: { color: colorOf(m.uid) } }, m.name,
          session.isAdmin && m.real && m.real !== m.name ? h('small', {}, ` (${m.real})`) : null),
        m.replyTo ? h('button', { type: 'button', class: 'chat-quote', onclick: () => showOriginal(m.replyTo.id) },
          h('b', {}, m.replyTo.name), h('span', {}, m.replyTo.text)) : null,
        filePart(m),
        m.text ? h('div', { class: 'text' }, m.text) : null,
        h('div', { class: 'meta' },
          h('span', {},
            h('button', { type: 'button', class: 'react-btn reply-btn', onclick: () => startReply(m) }, 'Cevapla'),
            h('button', { type: 'button', class: 'react-btn', onclick: () => openPicker(m, bubble) }, 'Tepki'),
            mine ? h('button', { type: 'button', class: 'react-btn edit-btn', onclick: () => editMessage(m) }, 'Düzenle') : null,
            session.isAdmin ? h('button', { type: 'button', class: 'react-btn del-btn', onclick: () => remove(m) }, 'Sil') : null),
          h('span', {}, (m.editedAt ? 'düzenlendi · ' : '') + fmtTime(m.createdAt)))
      ].filter(Boolean));
      const chips = Object.entries(counts).map(([e, n]) => h('button', {
        type: 'button', class: (m.reactions || {})[uid] === e ? 'on' : '', 'aria-label': `${e} tepkisi verenleri göster`, onclick: () => showReactors(m)
      }, n > 1 ? `${e} ${n}` : e));
      out.push(h('div', { class: 'msg' + (mine ? ' mine' : ''), 'data-id': m.id }, bubble, chips.length ? h('div', { class: 'reacts' }, chips) : null));
    }
    list.replaceChildren(...out);
    stick();
  }

  const box = h('div', { class: 'chat' }, list,
    h('div', { class: 'chat-compose' },
      h('div', { class: 'chat-me' }, 'Adınız: ', nameEl, h('button', { type: 'button', class: 'link', onclick: editName }, 'değiştir')),
      replyBar,
      preview,
      emojiPanel,
      h('div', { class: 'chat-row' },
        h('div', { class: 'chat-pill' },
          h('button', { type: 'button', class: 'chat-ico', 'aria-label': 'Dosya veya fotoğraf ekle', onclick: () => fileIn.click() }, ic('clip', 24)),
          emojiBtn, input, micBtn),
        h('button', { type: 'button', class: 'chat-send', 'aria-label': 'Gönder', onclick: send }, ic('send', 22))),
      fileIn));
  box.style.top = `${document.querySelector('.topbar')?.offsetHeight || 56}px`;
  document.body.classList.add('chat-on');
  main.append(box);

  getDoc(doc(db, 'chatNames', uid)).then((s) => {
    const n = s.exists() ? String(s.data().name || '') : '';
    if (n) { myName = n; nameEl.textContent = n; }
  }).catch(() => {});

  // Uygulama arka plandayken gelen mesajlar okunmuş sayılmaz
  function seeAll() { if (msgs.length && document.visibilityState === 'visible') markSeen(millis(msgs[msgs.length - 1])); }
  document.addEventListener('visibilitychange', seeAll);

  const unsub = onSnapshot(lastQuery(100), (s) => {
    msgs = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).reverse();
    render();
    seeAll();
  }, (e) => { console.error(e); list.replaceChildren(h('div', { class: 'chat-day' }, 'Sohbet açılamadı: ' + (e.code || e.message))); });
  window.addEventListener('resize', stick);

  return () => {
    unsub(); if (rec) rec.abort();
    window.removeEventListener('resize', stick);
    document.removeEventListener('visibilitychange', seeAll);
    document.body.classList.remove('chat-on');
  };
}
