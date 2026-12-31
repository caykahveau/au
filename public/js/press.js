// Basın görevlisi çağırma: çağıran ekranı, basın görevlisinin kendi ekranı ve yönetici sekmesi.
import {
  db, auth, session, createStaffAccount, staffEmail, normalizeUsername, setUserPassword, signOut, updatePassword,
  collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp
} from './firebase.js';
import { h, toast, modal, fmtDateTime, toDate, pressAlarm, pressSoundModal, audioReady, soundOn } from './util.js';
import { ic } from './icons.js';
import { dataOf, normalizePhone, prettyPhone } from './data.js';
import { leaveActivity } from './activity.js';
import { newsBar } from './news.js';
import { pushSupport, pushPermission, hasToken, enablePush, refreshPush, releasePush } from './push.js';

const KINDS = { photo: 'Fotoğraf', video: 'Video' };
const STATE = { open: 'Gönderildi', seen: 'İlgileniliyor', done: 'Tamamlandı', rejected: 'Reddedildi', cancelled: 'İptal edildi' };
const REJECT_REASONS = ['Başka bir çekimdeyim', 'Şu an müsait değilim', 'İzinliyim'];
const OPEN = ['open', 'seen'];
const FRESH_MS = 150000; // görevlinin ekranı açıkken 60 sn'de bir haber gelir
const seenText = (d) => (d ? 'son görülme ' + fmtDateTime(d) : 'henüz görülmedi');
const errToast = (e) => { console.error(e); toast('Hata: ' + (e.code || e.message), 'err', 5000); };
const millis = (c) => toDate(c.createdAt)?.getTime() || Date.now();
const newestFirst = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).sort((a, b) => millis(b) - millis(a));
const when = (c) => fmtDateTime(toDate(c.createdAt) || new Date());

// 05xx… / 5xx… / 90… biçimlerini uluslararası numaraya çevirir
const intl = (phone) => {
  let n = normalizePhone(phone);
  if (n.startsWith('00')) n = n.slice(2);
  else if (n.startsWith('0')) n = '90' + n.slice(1);
  else if (n.length === 10) n = '90' + n;
  return n;
};

function callCard(c, who, actions) {
  return h('div', { class: `press-card st-${c.status}` },
    h('div', { class: 'row between' }, h('b', {}, who), h('span', { class: 'press-state' }, STATE[c.status] || c.status)),
    h('div', { class: 'muted small' }, `${KINDS[c.kind] || ''} · ${when(c)}`),
    c.message ? h('div', {}, c.message) : null,
    c.reply ? h('div', { class: 'press-reply' }, ic('note'), ` ${c.reply}`) : null,
    actions && actions.length ? h('div', { class: 'press-actions' }, actions) : null);
}

// ============================================================
//  ÇAĞIRAN EKRANI (#/press-call)
// ============================================================
export function pressCallView(main, _args, ctx) {
  ctx.setTitle('Basın görevlisi çağır', '#/');
  const id = session.member;
  const uid = auth.currentUser.uid;
  let officers = [];
  let loaded = false;
  let denied = false;
  let kind = '';
  let chosen = '';
  const msg = h('textarea', { class: 'input', maxlength: '200', rows: '2', placeholder: 'Not (isteğe bağlı): yer, saat, etkinlik…' });
  const pick = h('div', { class: 'stack' });
  const mine = h('div', { class: 'stack' });
  const status = h('div', { class: 'ocak-status' });
  main.append(status, pick, mine);

  // Görevlilerin uygulaması açık mı, en son ne zaman görüldü
  const seen = new Map(); // görevli uid -> /activity belgesi
  const watching = new Map(); // görevli uid -> dinlemeyi bırakma
  function paintStatus() {
    status.replaceChildren(...officers.filter((o) => o.active !== false && seen.has(o.id)).map((o) => {
      const d = seen.get(o.id);
      const last = toDate(d?.lastSeen);
      const open = !!last && d.visible !== false && Date.now() - last.getTime() < FRESH_MS;
      return h('div', { class: 'ocak-line ' + (open ? 'open' : 'closed') },
        h('b', {}, `${o.name} (${KINDS[o.kind] || ''}): ${open ? 'açık' : 'kapalı'}`), h('span', {}, seenText(last)));
    }));
  }
  function watchOfficers() {
    officers.filter((o) => !watching.has(o.id)).forEach((o) => {
      watching.set(o.id, onSnapshot(doc(db, 'activity', o.id), (s) => { seen.set(o.id, s.data({ serverTimestamps: 'estimate' }) || null); paintStatus(); },
        (e) => console.warn('Görevli durumu okunamadı', e)));
    });
    paintStatus();
  }
  const tick = setInterval(paintStatus, 15000);

  async function send(o, btn) {
    btn.disabled = true;
    try {
      await addDoc(collection(db, 'pressCalls'), {
        officerId: o.id, officerName: o.name, kind: o.kind, userId: id.userId, name: id.name,
        ownerUid: uid, message: msg.value.trim(), status: 'open', createdAt: serverTimestamp()
      });
      msg.value = '';
      toast(`${o.name} çağrıldı`, 'ok');
    } catch (e) { errToast(e); }
    btn.disabled = false;
  }

  function paint() {
    if (denied) { pick.replaceChildren(h('div', { class: 'alert warn' }, 'Bu bölüm size açık değil. Yöneticiyle görüşün.')); return; }
    const kinds = h('div', { class: 'press-kinds' }, Object.entries(KINDS).map(([k, label]) => h('button', {
      class: 'press-kind' + (k === kind ? ' on' : ''), type: 'button', onclick: () => { kind = k; chosen = ''; paint(); }
    }, ic(k === 'photo' ? 'camera' : 'play', 30), h('span', {}, label))));
    const nodes = [h('b', {}, 'Ne için?'), kinds];
    if (kind) {
      const list = officers.filter((o) => o.kind === kind && o.active !== false);
      if (!loaded) nodes.push(h('div', { class: 'spinner' }, 'Yükleniyor…'));
      else if (!list.length) nodes.push(h('div', { class: 'empty' }, `${KINDS[kind]} için tanımlı görevli yok.`));
      else {
        if (list.length === 1) chosen = list[0].id;
        nodes.push(h('b', {}, 'Görevli'), ...list.map((o) => h('button', {
          class: 'press-officer' + (o.id === chosen ? ' on' : ''), type: 'button', onclick: () => { chosen = o.id; paint(); }
        }, ic('user'), ' ', o.name)));
        const o = list.find((x) => x.id === chosen);
        if (o) {
          const callBtn = h('button', { class: 'btn big', type: 'button', onclick: () => send(o, callBtn) }, ic('bell'), ' Görevliyi çağır');
          nodes.push(h('div', { class: 'card stack' },
            h('div', {}, h('b', {}, o.name), h('div', { class: 'press-phone' }, ic('phone'), ' ' + prettyPhone(o.phone))),
            h('div', { class: 'press-contact' },
              h('a', { class: 'btn alt', href: 'tel:+' + intl(o.phone) }, ic('phone'), ' Ara'),
              h('a', { class: 'btn ok', href: 'https://wa.me/' + intl(o.phone), target: '_blank', rel: 'noopener' }, ic('chat'), ' WhatsApp')),
            msg, callBtn));
        }
      }
    }
    pick.replaceChildren(...nodes);
  }
  paint();

  const unsubOfficers = onSnapshot(collection(db, 'press'), (s) => { officers = s.docs.map(dataOf).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr')); loaded = true; paint(); watchOfficers(); },
    (e) => { console.warn(e); denied = true; paint(); });
  // Bugünün bekleyen çağrısı açıkta durur; öncekiler kapalı bir başlığın altında toplanır
  const pastTitle = h('summary');
  const pastList = h('div', { class: 'stack' });
  const past = h('details', { class: 'past-box' }, pastTitle, pastList);
  let knownRejected = null;
  const myCard = (c) => callCard(c, c.officerName,
    c.status === 'open' ? [h('button', { class: 'btn sm ghost', type: 'button', onclick: () => updateDoc(doc(db, 'pressCalls', c.id), { status: 'cancelled' }).catch(errToast) }, 'İptal et')] : []);
  const unsubMine = onSnapshot(query(collection(db, 'pressCalls'), where('ownerUid', '==', uid)), (s) => {
    const all = newestFirst(s);
    const today = new Date().toDateString();
    // Bugün reddedilen çağrı da açıkta durur; kişi başka görevli çağırabileceğini görsün
    const active = all.filter((c) => [...OPEN, 'rejected'].includes(c.status) && new Date(millis(c)).toDateString() === today);
    // Ekran açıkken reddedilirse hemen haber ver
    const rejected = active.filter((c) => c.status === 'rejected');
    if (knownRejected) rejected.filter((c) => !knownRejected.has(c.id)).forEach((c) => toast(`${c.officerName} çağrınızı reddetti: ${c.reply || ''}`, 'err', 8000));
    knownRejected = new Set(rejected.map((c) => c.id));
    const old = all.filter((c) => !active.includes(c)).slice(0, 5);
    pastTitle.textContent = `Önceki çağrılarım (${old.length})`;
    pastList.replaceChildren(...old.map(myCard));
    mine.replaceChildren(...active.map(myCard), ...(old.length ? [past] : []));
  }, (e) => console.warn(e));
  return () => { unsubOfficers(); unsubMine(); clearInterval(tick); watching.forEach((u) => u()); };
}

// ============================================================
//  BASIN GÖREVLİSİNİN EKRANI (#/press) — yalnızca kendisine gelen çağrılar
// ============================================================
export function pressView(main, _args, ctx) {
  ctx.setTitle('Basın çağrıları', null);
  const uid = auth.currentUser.uid;
  let calls = null;
  let known = null;
  const pushBox = h('div');
  const list = h('div', { class: 'stack' }, h('div', { class: 'spinner' }, 'Yükleniyor…'));

  const set = (c, data) => updateDoc(doc(db, 'pressCalls', c.id), { ...data, handledAt: serverTimestamp() }).catch(errToast);
  function note(c) {
    const field = h('textarea', { class: 'input', maxlength: '200', placeholder: 'Örn: 10 dakikaya oradayım' });
    field.value = c.reply || '';
    const close = modal(`${c.name} için not`, h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault(); close(); set(c, { reply: field.value.trim() });
    } }, field, h('button', { class: 'btn big', type: 'submit' }, 'Gönder')));
    setTimeout(() => field.focus(), 50);
  }
  // Reddetme: gerekçe seçilir ya da yazılır; çağıran kişi gerekçeyi görür
  function reject(c) {
    const field = h('input', { class: 'input', maxlength: '200', placeholder: 'Başka bir gerekçe yazın…' });
    const send = (reason) => { if (!reason.trim()) { toast('Gerekçe seçin ya da yazın', 'err'); return; } close(); set(c, { status: 'rejected', reply: reason.trim() }); };
    const close = modal(`${c.name} · çağrıyı reddet`, h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); send(field.value); } },
      h('div', { class: 'muted' }, 'Gerekçe çağıran kişiye bildirilir.'),
      REJECT_REASONS.map((r) => h('button', { class: 'btn ghost', type: 'button', onclick: () => send(r) }, r)),
      field,
      h('button', { class: 'btn big reject-btn', type: 'submit' }, 'Reddet')));
  }
  function paint() {
    const open = calls.filter((c) => OPEN.includes(c.status));
    const past = calls.filter((c) => !OPEN.includes(c.status)).slice(0, 20);
    const card = (c) => callCard(c, c.name, [
      c.status === 'open' ? h('button', { class: 'btn sm', type: 'button', onclick: () => set(c, { status: 'seen' }) }, 'İlgileniyorum') : null,
      OPEN.includes(c.status) ? h('button', { class: 'btn sm ok', type: 'button', onclick: () => set(c, { status: 'done' }) }, ic('check'), ' Tamamlandı') : null,
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => note(c) }, ic('note'), ' Not yaz'),
      OPEN.includes(c.status) ? h('button', { class: 'btn sm reject-btn', type: 'button', onclick: () => reject(c) }, ic('close', 18), ' Reddet') : null
    ].filter(Boolean));
    list.replaceChildren(
      ...(open.length ? open.map(card) : [h('div', { class: 'empty' }, 'Bekleyen çağrı yok.')]),
      ...(past.length ? [h('b', {}, 'Geçmiş'), ...past.map(card)] : []));
  }

  function paintPush() {
    const sup = pushSupport();
    if (sup === 'need-install') { pushBox.replaceChildren(h('div', { class: 'alert warn' }, 'iPhone\'da bildirim için: Safari\'de Paylaş → "Ana Ekrana Ekle", sonra uygulamayı ana ekrandan açın.')); return; }
    if (sup !== 'ok' || (pushPermission() === 'granted' && hasToken())) { pushBox.replaceChildren(); return; }
    pushBox.replaceChildren(h('div', { class: 'alert warn' }, 'Telefon kapalıyken de çağrı almak için bildirimleri açın. ',
      h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        try { await enablePush(); toast('Bildirimler açıldı', 'ok'); } catch (e) { if (e.code !== 'push/denied') errToast(e); else toast('Bildirim izni verilmedi', 'err'); }
        paintPush();
      } }, 'Bildirimleri aç')));
  }

  const news = newsBar();
  // Tarayıcı, ekrana dokunulmadan ses çaldırmaz; kapalıysa görevliyi uyar
  const soundHint = h('div', { class: 'alert warn' }, 'Zil sesi için ekrana bir kez dokunun.');
  const paintHint = () => { soundHint.style.display = audioReady() || !soundOn() ? 'none' : ''; };
  paintHint();
  const hintTimer = setInterval(paintHint, 1000);
  main.append(news.el,
    h('div', { class: 'card who-card' }, h('b', {}, session.pressName),
      h('div', { class: 'who-actions' },
        h('a', { class: 'who-btn', href: '#/calendar', 'aria-label': 'Takvim', title: 'Takvim' }, ic('calendar', 24)),
        h('button', { class: 'who-btn', type: 'button', 'aria-label': 'Şifre değiştir', onclick: async () => {
          const np = prompt('Yeni şifreniz (en az 6 karakter):');
          if (np == null) return;
          if (np.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
          try { await updatePassword(auth.currentUser, np); toast('Şifre değiştirildi', 'ok'); } catch (e) {
            if (e.code === 'auth/requires-recent-login') toast('Çıkış yapıp tekrar girin, sonra yeniden deneyin', 'err', 5000); else errToast(e);
          }
        } }, ic('key', 24)),
        h('button', { class: 'who-btn', type: 'button', 'aria-label': 'Çıkış', onclick: async () => {
          try { await leaveActivity(); await releasePush(); await signOut(auth); } catch (e) { errToast(e); }
        } }, ic('out', 24)))),
    h('button', { class: 'btn ghost', type: 'button', style: { width: '100%' }, onclick: pressSoundModal }, ic('gear'), ' Ses ayarı'),
    soundHint, pushBox, list);
  paintPush();
  refreshPush().then(paintPush).catch((e) => console.warn(e));

  const unsub = onSnapshot(query(collection(db, 'pressCalls'), where('officerId', '==', uid)), (s) => {
    calls = newestFirst(s);
    const waiting = calls.filter((c) => c.status === 'open').map((c) => c.id);
    if (known && soundOn() && waiting.some((i) => !known.has(i))) pressAlarm();
    known = new Set(waiting);
    paint();
  }, errToast);
  // Bakılmamış çağrı varken 30 saniyede bir zil
  const alarm = setInterval(() => { if (soundOn() && calls?.some((c) => c.status === 'open')) pressAlarm(); }, 30000);
  return () => { unsub(); clearInterval(alarm); clearInterval(hintTimer); news.stop(); };
}

// ============================================================
//  YÖNETİCİ SEKMESİ
// ============================================================
export function pressTab(box) {
  let officers = [];
  let users = [];
  let allowed = [];
  let ready = false;

  const name = h('input', { class: 'input', placeholder: 'Ad soyad', maxlength: '40' });
  const phone = h('input', { class: 'input', type: 'tel', placeholder: 'Telefon (05xx xxx xx xx)', maxlength: '20' });
  const kind = h('select', { class: 'input', 'aria-label': 'Kategori' }, Object.entries(KINDS).map(([k, l]) => h('option', { value: k }, l)));
  const user = h('input', { class: 'input', placeholder: 'Kullanıcı adı (girişte kullanılır)', maxlength: '30', autocomplete: 'off', autocapitalize: 'none' });
  const pass = h('input', { class: 'input', type: 'text', placeholder: 'Geçici şifre (en az 6 karakter)', autocomplete: 'off' });
  const addBtn = h('button', { class: 'btn', type: 'submit' }, '+ Ekle');
  const list = h('div', { class: 'stack' });
  const who = h('button', { class: 'btn ghost', type: 'button', style: { width: '100%' }, onclick: pickUsers });
  const callsBox = h('div', { class: 'stack' });

  async function add(e) {
    e.preventDefault();
    const n = name.value.trim();
    const username = normalizeUsername(user.value);
    if (!n || normalizePhone(phone.value).length < 10) { toast('Ad ve geçerli bir telefon gerekli', 'err'); return; }
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) { toast('Kullanıcı adı 3-30 karakter olmalı (harf, rakam, nokta, tire)', 'err', 5000); return; }
    if (pass.value.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
    addBtn.disabled = true;
    try {
      const uid = await createStaffAccount(staffEmail(username), pass.value);
      const used = await Promise.all(['press', 'staff', 'members', 'admins'].map(async (c) => {
        try { return (await getDoc(doc(db, c, uid))).exists(); } catch { return false; }
      }));
      if (used.some(Boolean)) toast('Bu kullanıcı adı başka bir hesapta kullanılıyor. Farklı bir ad seçin.', 'err', 6000);
      else {
        await setDoc(doc(db, 'press', uid), { name: n, phone: phone.value.trim(), kind: kind.value, username, active: true, createdAt: serverTimestamp() });
        name.value = phone.value = user.value = pass.value = '';
        toast('Basın görevlisi eklendi', 'ok');
      }
    } catch (err) {
      if (err.code === 'staff/old-account-password' || err.code === 'auth/email-already-in-use') toast('Bu kullanıcı adı daha önce kullanılmış. Farklı bir ad seçin.', 'err', 6000);
      else errToast(err);
    }
    addBtn.disabled = false;
  }

  function edit(o) {
    const n = h('input', { class: 'input', value: o.name, maxlength: '40' });
    const p = h('input', { class: 'input', type: 'tel', value: o.phone, maxlength: '20' });
    const k = h('select', { class: 'input' }, Object.entries(KINDS).map(([v, l]) => h('option', { value: v, selected: v === o.kind }, l)));
    const np = h('input', { class: 'input', type: 'text', placeholder: 'Yeni şifre (boşsa değişmez)', autocomplete: 'off' });
    const close = modal('Görevliyi düzenle', h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      if (!n.value.trim() || normalizePhone(p.value).length < 10) { toast('Ad ve geçerli bir telefon gerekli', 'err'); return; }
      if (np.value && np.value.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
      try {
        await updateDoc(doc(db, 'press', o.id), { name: n.value.trim(), phone: p.value.trim(), kind: k.value });
        if (np.value) await setUserPassword(o.id, np.value);
        close(); toast('Kaydedildi', 'ok');
      } catch (err) { errToast(err); }
    } }, n, p, k, np, h('button', { class: 'btn big', type: 'submit' }, 'Kaydet')));
  }

  // Yönetici çağrı kaydını düzeltir ya da siler
  function editCall(c) {
    const m = h('textarea', { class: 'input', maxlength: '200', rows: '2' });
    const r = h('textarea', { class: 'input', maxlength: '200', rows: '2' });
    m.value = c.message || ''; r.value = c.reply || '';
    const st = h('select', { class: 'input' }, Object.entries(STATE).map(([v, l]) => h('option', { value: v, selected: v === c.status }, l)));
    const close = modal(`${c.name} → ${c.officerName}`, h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      if (st.value === 'rejected' && !r.value.trim()) { toast('Reddedilen çağrıda gerekçe yazın', 'err'); return; }
      try {
        await updateDoc(doc(db, 'pressCalls', c.id), { status: st.value, message: m.value.trim(), reply: r.value.trim() });
        close(); toast('Kaydedildi', 'ok');
      } catch (err) { errToast(err); }
    } },
      h('label', { class: 'stack' }, h('b', {}, 'Durum'), st),
      h('label', { class: 'stack' }, h('b', {}, 'Çağıranın notu'), m),
      h('label', { class: 'stack' }, h('b', {}, 'Görevlinin yanıtı'), r),
      h('button', { class: 'btn big', type: 'submit' }, 'Kaydet')));
  }
  const callActions = (c) => [
    h('button', { class: 'btn sm ghost', type: 'button', onclick: () => editCall(c) }, ic('edit', 18), ' Düzenle'),
    h('button', { class: 'btn sm ghost', type: 'button', onclick: () => {
      if (confirm(`${c.name} → ${c.officerName} çağrısı silinsin mi? Raporlardan da çıkar, geri alınamaz.`)) {
        deleteDoc(doc(db, 'pressCalls', c.id)).then(() => toast('Çağrı silindi', 'ok')).catch(errToast);
      }
    } }, ic('trash', 18), ' Sil')
  ];

  function pickUsers() {
    if (!ready) return;
    const boxes = users.map((u) => h('input', { type: 'checkbox', value: u.id, checked: allowed.includes(u.id) }));
    const all = (on) => boxes.forEach((b) => { b.checked = on; });
    const close = modal('Kimler basın görevlisi çağırabilsin?', h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      try {
        await setDoc(doc(db, 'settings', 'app'), { pressUsers: boxes.filter((b) => b.checked).map((b) => b.value) }, { merge: true });
        close(); toast('Kaydedildi', 'ok');
      } catch (err) { errToast(err); }
    } },
      h('div', { class: 'row', style: { gap: '8px' } },
        h('button', { class: 'btn sm ghost', type: 'button', onclick: () => all(true) }, 'Tümünü seç'),
        h('button', { class: 'btn sm ghost', type: 'button', onclick: () => all(false) }, 'Tümünü kaldır')),
      h('div', { class: 'pick-list' }, users.map((u, i) => h('label', { class: 'pick' }, boxes[i], h('span', {}, u.name)))),
      h('button', { class: 'btn big', type: 'submit' }, 'Kaydet')));
  }

  function paint() {
    who.replaceChildren(ic('users'), ` Bölümü görenler: ${allowed.filter((i) => users.some((u) => u.id === i)).length} kişi`);
    list.replaceChildren(...Object.entries(KINDS).flatMap(([k, label]) => {
      const rows = officers.filter((o) => o.kind === k);
      return [h('div', { class: 'group-title' }, label), ...(rows.length ? rows.map((o) => h('div', { class: 'item-row menu-row' + (o.active === false ? ' off' : '') },
        h('div', { class: 'ico' }, ic(k === 'photo' ? 'camera' : 'play', 26)),
        h('div', { class: 'txt' }, h('b', {}, o.name), h('span', { class: 'muted small' }, `${prettyPhone(o.phone)} · ${o.username}`)),
        h('label', { class: 'switch', title: 'Aktif / Pasif' },
          h('input', { type: 'checkbox', checked: o.active !== false, onchange: (e) => updateDoc(doc(db, 'press', o.id), { active: e.target.checked }).catch(errToast) }), h('span', { class: 'slider' })),
        h('button', { class: 'icon-btn', 'aria-label': 'Düzenle', onclick: () => edit(o) }, ic('edit', 20)),
        h('button', { class: 'icon-btn', 'aria-label': 'Sil', onclick: () => {
          if (confirm(`"${o.name}" silinsin mi?`)) deleteDoc(doc(db, 'press', o.id)).catch(errToast);
        } }, ic('trash', 20)))) : [h('div', { class: 'empty' }, `${label} görevlisi yok.`)])];
    }));
  }

  box.append(
    h('p', { class: 'muted' }, 'Basın görevlisi kendi kullanıcı adıyla girer ve yalnızca kendisine gelen çağrıları görür.'),
    who,
    h('form', { class: 'stack', style: { maxWidth: '520px', marginTop: '12px' }, onsubmit: add }, kind, name, phone, user, pass, addBtn),
    list, h('div', { class: 'group-title' }, 'Son çağrılar'), callsBox);

  const unsubs = [
    onSnapshot(collection(db, 'press'), (s) => { officers = s.docs.map(dataOf).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr')); paint(); }, errToast),
    onSnapshot(collection(db, 'users'), (s) => { users = s.docs.map(dataOf).filter((u) => !u.id.startsWith('yonetici-')).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr')); paint(); }, errToast),
    onSnapshot(doc(db, 'settings', 'app'), (s) => { const l = s.data()?.pressUsers; allowed = Array.isArray(l) ? l : []; ready = true; paint(); }, errToast),
    onSnapshot(query(collection(db, 'pressCalls'), orderBy('createdAt', 'desc'), limit(20)), (s) => {
      const rows = newestFirst(s);
      callsBox.replaceChildren(...(rows.length ? rows.map((c) => callCard(c, `${c.name} → ${c.officerName}`, callActions(c))) : [h('div', { class: 'empty' }, 'Henüz çağrı yok.')]));
    }, errToast)
  ];
  return () => unsubs.forEach((u) => u());
}
