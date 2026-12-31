import { releasePush, pushSupport, pushPermission, hasToken, enablePush } from './push.js';
// Müşteri tarafı ekranları: ana ekran, kimlik, menü, sepet, onay, siparişlerim.
import { h, toast, modal, fmtTime, fmtDateTime, avatar, beep, fmtDay, dayKey } from './util.js';
import { drinkArt } from './drink-art.js';
import {
  db, auth, session, signOut, updatePassword, collection, doc, getDoc, onSnapshot, query, where, updateDoc, deleteField
} from './firebase.js';
import { STATUS, dataOf, sortUsers, categoryRank, sortDrinks, placeOrder, cancelOwnOrder, closedText, DEFAULT_CALL_PHRASES, callStaff, cancelCall, requestStockAlert, validPhone, prettyPhone, setCustomerReply } from './data.js';
import * as store from './store.js';
import { lockSupported, lockEnabled, enableLock, disableLock } from './lock.js';
import { cart, lineKey } from './store.js';
import { today as holidayToday, upcoming as holidayUpcoming } from './resmi-tatiller.js';
import { universityDays } from './calendar.js';
import { watchNotes } from './takvim-notes.js';
import { ic } from './icons.js';
import { watchUnread } from './chat.js';
import { activeCount } from './activity.js';
import { newsBar } from './news.js';
import { stationStatus } from './station-status.js';
import { voiceSupported, voiceMessageModal } from './voice-msg.js';
import { itemsText } from './stats.js';

// Müşteriye gösterilen sade durum etiketleri (görevli ekranı kendi etiketlerini kullanır)
const CUSTOMER_LABEL = { new: 'Alındı', preparing: 'Hazırlanıyor', ready: 'Servis ediliyor', delivered: 'Teslim edildi', cancelled: 'İptal edildi' };

const errToast = (e) => { console.error(e); toast('Bir sorun oluştu: ' + (e.code || e.message), 'err', 5000); };

// ============================================================
//  ANA EKRAN
// ============================================================
// Resmî tatiller, üniversitenin önemli günleri ve kişinin bugünkü notları: varsa kart gösterilir (yoksa çıkmaz).
// Karta dokununca takvim açılır.
function importantDaysCard(onPaint) {
  const now = new Date();
  const holidays = holidayToday(now);
  const uni = universityDays(now);
  const items = [...holidays, ...uni.today];
  const key = (i) => i.start || i.at.getFullYear() * 10000 + (i.at.getMonth() + 1) * 100 + i.at.getDate();
  const soon = [...holidayUpcoming(now, 14, 2), ...uni.soon].sort((a, b) => key(a) - key(b));
  const off = holidays.filter((i) => !i.arife);
  const el = h('a', { class: 'card special' + (off.length ? ' holiday' : ''), href: '#/calendar', 'aria-label': 'Önemli günler, takvimi aç' });
  const paint = (notes) => {
    el.hidden = !items.length && !soon.length && !notes.length;
    const shown = notes.slice(0, 2);
    el.replaceChildren(...[
      items.length || notes.length ? h('div', { class: 'special-head' }, ic('calendar'), off.length ? ' Bugün resmî tatil' : ' Bugün') : null,
      ...items.map((i) => h('div', { class: 'special-main' }, i.name)),
      ...shown.map((n) => h('div', { class: 'special-note' }, ic('edit', 15), ` ${n.time ? n.time + ' · ' : ''}${n.text}`)),
      notes.length > shown.length ? h('div', { class: 'muted small' }, `+${notes.length - shown.length} not daha`) : null,
      soon.length ? h('div', { class: 'special-soon' },
        h('div', { class: 'special-head small' }, 'Yaklaşan'),
        ...soon.map((i) => h('div', {}, h('b', {}, i.label), ' · ' + i.name))) : null].filter(Boolean));
    onPaint();
  };
  paint([]);
  return { el, stop: watchNotes(paint, dayKey(now)) };
}

// Bildirim izni düğmesi (izin zaten verilmişse boş kalır)
function pushButton(label) {
  const box = h('div');
  const paint = () => {
    const sup = pushSupport();
    if (sup === 'need-install') { box.replaceChildren(h('p', { class: 'muted small', style: { margin: 0 } }, 'iPhone\'da bildirim için: Safari\'de Paylaş → "Ana Ekrana Ekle", sonra uygulamayı ana ekrandan açın.')); return; }
    if (sup !== 'ok' || (pushPermission() === 'granted' && hasToken())) { box.replaceChildren(); return; }
    box.replaceChildren(h('button', { class: 'btn sm ghost', type: 'button', style: { width: '100%' }, onclick: async () => {
      try { await enablePush(); toast('Bildirimler açıldı', 'ok', 4000); } catch (e) {
        if (e.code === 'push/denied') toast('Bildirim izni verilmedi. Telefonun site ayarlarından açabilirsiniz.', 'err', 5000); else errToast(e);
      }
      paint();
    } }, ic('bell'), ' ' + label));
  };
  paint();
  return box;
}

// Kişinin kendi ayarları: bağlı olduğu çay ocağı ve şifresi
function accountSettings(id) {
  const select = h('select', { class: 'input', 'aria-label': 'Çay ocağım', disabled: true });
  let names = ['Makam Çay Ocağı', 'Yemekhane Çay Ocağı'];
  let current = '';
  select.addEventListener('change', async () => {
    const value = select.value;
    select.disabled = true;
    try {
      await updateDoc(doc(db, 'users', id.userId), { station: value || deleteField() });
      current = value;
      toast('Çay ocağınız kaydedildi', 'ok');
    } catch (e) { select.value = current; errToast(e); }
    select.disabled = false;
  });
  Promise.all([getDoc(doc(db, 'users', id.userId)), getDoc(doc(db, 'settings', 'app'))]).then(([person, settings]) => {
    const list = settings.data()?.stations;
    if (Array.isArray(list)) names = list;
    current = names.includes(person.data()?.station) ? person.data().station : '';
    select.replaceChildren(h('option', { value: '' }, 'Seçilmedi (bütün ocaklar görür)'),
      ...names.map((n) => h('option', { value: n, selected: n === current }, n)));
    select.disabled = false;
  }).catch(errToast);

  const field = (label) => h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: '6', placeholder: label, 'aria-label': label });
  const first = field('Yeni şifre (en az 6 karakter)');
  const second = field('Yeni şifre (tekrar)');
  const save = h('button', { class: 'btn alt', type: 'submit' }, ic('key'), ' Şifreyi değiştir');
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    if (first.value.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
    if (first.value !== second.value) { toast('İki şifre aynı değil', 'err'); return; }
    save.disabled = true;
    try {
      await updatePassword(auth.currentUser, first.value);
      first.value = second.value = '';
      toast('Şifre değiştirildi', 'ok');
    } catch (err) {
      if (err.code === 'auth/requires-recent-login') toast('Çıkış yapıp tekrar girin, sonra yeniden deneyin', 'err', 5000);
      else errToast(err);
    }
    save.disabled = false;
  } }, first, second, save);

  // Parmak iziyle kilit (yalnızca cihaz destekliyorsa görünür)
  const lockBox = h('div');
  const paintLock = () => {
    const on = lockEnabled(session.user.uid);
    lockBox.replaceChildren(h('button', { class: 'btn ghost', type: 'button', style: { width: '100%' }, onclick: async () => {
      try {
        if (on) { disableLock(session.user.uid); toast('Parmak izi kilidi kapatıldı', 'ok'); } else { await enableLock(session.user.uid, id.name); toast('Parmak izi kilidi açıldı', 'ok'); }
      } catch (e) { console.warn(e); toast('Kilit açılamadı. Telefonunuzda ekran kilidi tanımlı olmalı.', 'err', 5000); }
      paintLock();
    } }, ic('finger'), on ? ' Parmak izi kilidi: Açık (kapat)' : ' Parmak iziyle kilitle'));
  };
  lockSupported().then((ok) => { if (ok) paintLock(); });

  const pushBox = pushButton('Bildirimleri aç');
  let close = () => {};
  const report = h('button', { class: 'btn report-btn', type: 'button', style: { width: '100%' }, onclick: () => { close(); location.hash = '#/feedback'; } }, ic('edit'), ' Öneri / sorun bildir');

  close = modal('Ayarlar', h('div', { class: 'stack' },
    report,
    pushBox,
    stationStatus(id.userId).el,
    h('b', {}, ic('glass'), ' Çay ocağım'),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'Sipariş ve çağrılarınız seçtiğiniz ocağa gider. Değişiklik yeni siparişlerden itibaren geçerlidir.'),
    select,
    h('b', { style: { marginTop: '8px' } }, ic('key'), ' Şifre değiştir'),
    form,
    lockBox));
}

export function homeView(main, _args, ctx) {
  ctx.setTitle(null, null);
  const id = store.getIdentity();
  let orderingOpen = true;
  const banner = h('div');
  let fitAgain = () => {};
  const news = newsBar(() => fitAgain());

  const active = activeCount();
  const who = h('div', { class: 'card who-card' },
    h('div', { class: 'who-name' }, h('b', {}, id.name), active.el),
    h('div', { class: 'who-actions' },
      h('a', { class: 'who-btn', href: '#/calendar', 'aria-label': 'Takvim', title: 'Takvim' }, ic('calendar', 24)),
      h('a', { class: 'who-btn', href: '#/help', 'aria-label': 'Nasıl kullanılır?', title: 'Nasıl kullanılır?' }, ic('help', 24)),
      h('button', { class: 'who-btn', type: 'button', 'aria-label': 'Ayarlar', title: 'Ayarlar', onclick: () => accountSettings(id) }, ic('gear', 24)),
      h('button', { class: 'who-btn', type: 'button', 'aria-label': 'Çıkış', title: 'Çıkış', onclick: async () => {
        try { await releasePush(); await signOut(auth); } catch (e) { errToast(e); }
      } }, ic('out', 24))));

  const special = importantDaysCard(() => fitAgain());

  // Sepette unutulan ürün varsa ana ekranda hatırlat
  const pendingCart = cart.count() > 0
    ? h('a', { class: 'btn big cartbtn', href: '#/cart', style: { marginBottom: '12px' } },
        h('span', {}, ic('cart'), ` Sepetinizde ${cart.count()} ürün var · Sipariş henüz verilmedi`),
        h('small', {}, cart.all().map((l) => `${l.qty} ${l.name}`).join(', ') + ' · Siparişi tamamla →'))
    : null;

  const chatLink = h('a', { href: '#/chat' }, ic('chat', 26), h('span', {}, 'Sohbet'));
  const unsubUnread = watchUnread(chatLink);
  const pressTile = h('a', { class: 'tile', href: '#/press-call', hidden: true },
    h('span', { class: 'ico' }, ic('camera', 30)),
    h('span', { class: 'grow' }, 'Basın görevlisi çağır', h('small', {}, 'Fotoğraf ya da video için')));
  main.append(
    h('div', { class: 'home-head' },
      h('img', { class: 'home-logo', src: 'icons/logo.png', alt: 'Ankara Üniversitesi logosu' }),
      h('h2', { class: 'home-org' }, 'Ankara Üniversitesi')),
    news.el, banner, ...(pendingCart ? [pendingCart] : []), special.el, who,
    h('div', { class: 'stack' },
      h('a', { class: 'tile primary', href: '#/order' },
        h('span', { class: 'ico' }, ic('cup', 34)), h('span', {}, 'İçecek siparişi ver', h('small', {}, 'Çay, kahve ve diğer içecekler'))),
      h('a', { class: 'tile', href: '#/', onclick: (e) => {
        e.preventDefault();
        if (!voiceSupported()) toast('Bu cihaz ses kaydını desteklemiyor', 'err', 5000);
        else if (!orderingOpen) toast('Şu anda sipariş alınmıyor', 'err', 5000);
        else voiceMessageModal(id);
      } },
        h('span', { class: 'ico' }, ic('mic', 34)), h('span', {}, 'Sesli sipariş', h('small', {}, 'Ses kaydı gönderin, görevli dinlesin'))),
      h('a', { class: 'tile', href: '#/call', onclick: (e) => { e.preventDefault(); callModal(id); } },
        h('span', { class: 'ico call' }, ic('bell', 34)), h('span', {}, 'Personel çağır', h('small', {}, 'Bir şey lazımsa zil çalar, kısa mesaj yazabilirsin'))),
      pressTile),
    h('nav', { class: 'bottom-nav', 'aria-label': 'Alt menü' },
      h('a', { href: '#/lunch' }, ic('lunch', 26), h('span', {}, 'Öğle yemeği')),
      chatLink,
      h('a', { class: 'report-link', href: '#/feedback', 'aria-label': 'Öneri / sorun bildir' }, ic('edit', 26), h('span', {}, 'Öneri')),
      h('a', { href: '#/my' }, ic('list', 26), h('span', {}, 'Siparişlerim')),
      session.isAdmin ? h('a', { href: '#/admin' }, ic('chart', 26), h('span', {}, 'Yönetim')) : null)
  );

  // Tatil kartı, bekleyen sepet gibi ekler yüzünden ekran taşarsa ana ekran sıkıştırılır (sürüm yazısı görünür kalsın)
  const fitHome = () => requestAnimationFrame(() => {
    document.body.classList.remove('tight');
    if (document.documentElement.scrollHeight > window.innerHeight + 1) document.body.classList.add('tight');
  });
  window.addEventListener('resize', fitHome);
  fitAgain = fitHome;
  fitHome();

  const unsubApp = onSnapshot(doc(db, 'settings', 'app'), (s) => {
    // Basın görevlisi çağırma yalnızca yöneticinin seçtiği kişilere görünür
    const press = s.data()?.pressUsers;
    pressTile.hidden = !(session.isAdmin || (Array.isArray(press) && press.includes(id.userId)));
    const d = s.data() || {};
    orderingOpen = d.orderingOpen !== false;
    banner.replaceChildren(d.orderingOpen === false ? h('div', { class: 'alert warn' }, ic('block'), ' Şu anda sipariş alınmıyor.') : '');
    fitHome();
  }, () => {});
  return () => { unsubApp(); unsubUnread(); active.stop(); news.stop(); special.stop(); window.removeEventListener('resize', fitHome); document.body.classList.remove('tight'); };
}

// ============================================================
//  PERSONEL ÇAĞIR (zil + kısa mesaj)
// ============================================================
const CALL_COOLDOWN = 30 * 1000;       // kapanmış çağrıdan sonra
const CALL_RESEND_OPEN = 5 * 60 * 1000; // cevapsız çağrıyı tekrar göndermek için

function callModal(id) {
  let call = null;
  let tick = null;
  let unsub = () => {};
  const input = h('input', { class: 'input', maxlength: '100', placeholder: 'Kısa mesaj (isteğe bağlı)', autocomplete: 'off' });
  const info = h('div');
  // Önceki (kapanmış) çağrı kapalı bir başlığın altında durur
  const pastBody = h('div', { class: 'stack' });
  const past = h('details', { class: 'past-box' }, h('summary', {}, 'Önceki çağrı'), pastBody);
  let sawOpen = false; // bu pencere açıkken beklenen yanıt geldiyse açıkta göster
  const sendBtn = h('button', { class: 'btn big', type: 'button' });
  const cancelBtn = h('button', { class: 'btn sm ghost', type: 'button' }, 'Çağrıyı iptal et');
  const chips = h('div', { class: 'chips' });
  // Bilgisayarda fareyle kaydırma: ok düğmeleri ve tekerlek (telefonda parmakla kayar, oklar gizlidir)
  const arrow = (dir, label) => h('button', {
    class: 'chip-arrow ' + (dir < 0 ? 'prev' : 'next'), type: 'button', 'aria-label': label,
    onclick: () => chips.scrollBy({ left: dir * chips.clientWidth * 0.7, behavior: 'smooth' })
  }, ic('chevron', 22));
  const prevBtn = arrow(-1, 'Sola kaydır');
  const nextBtn = arrow(1, 'Sağa kaydır');
  const phraseRow = h('div', { class: 'chip-row' }, prevBtn, chips, nextBtn);
  const paintArrows = () => {
    prevBtn.hidden = nextBtn.hidden = !(chips.scrollWidth > chips.clientWidth + 1);
    prevBtn.disabled = chips.scrollLeft <= 1;
    nextBtn.disabled = chips.scrollLeft + chips.clientWidth >= chips.scrollWidth - 1;
  };
  chips.addEventListener('scroll', paintArrows);
  chips.addEventListener('wheel', (e) => {
    if (chips.scrollWidth <= chips.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    chips.scrollLeft += e.deltaY;
  }, { passive: false });
  const unsubPhrases = onSnapshot(doc(db, 'settings', 'app'), (s) => {
    const list = (s.data() || {}).callPhrases;
    chips.replaceChildren(...(Array.isArray(list) ? list : DEFAULT_CALL_PHRASES).map((t) => h('button', {
      class: 'chip', type: 'button', onclick: () => { input.value = t; input.focus(); }
    }, t)));
    requestAnimationFrame(paintArrows);
  }, () => {});

  const ageMs = () => (call && call.createdAt ? Date.now() - toMs(call.createdAt) : Infinity);
  const toMs = (t) => (t && t.toMillis ? t.toMillis() : Date.now());

  function paint() {
    const st = call && call.status;
    const age = ageMs();
    let wait = 0;
    const today = !call?.createdAt || new Date(toMs(call.createdAt)).toDateString() === new Date().toDateString();
    if (st === 'open' && today) sawOpen = true;
    if (st === 'open') {
      info.replaceChildren(h('div', { class: 'alert warn' }, ic('clock'), ' Çağrınız iletildi. Personel ilgilenecek.'),
        call.reply ? h('div', { class: 'alert ok' }, ic('note'), ` ${call.reply}`) : '');
      wait = Math.max(0, CALL_RESEND_OPEN - age);
    } else if (st === 'done') {
      info.replaceChildren(h('div', { class: 'alert ok' }, ic('okCircle'), ' Personel ilgilendi.'),
        call.reply ? h('div', { class: 'alert ok' }, ic('note'), ` ${call.reply}`) : '');
      wait = Math.max(0, CALL_COOLDOWN - age);
    } else {
      info.replaceChildren();
      if (st === 'cancelled') wait = Math.max(0, CALL_COOLDOWN - age);
    }
    if (info.childElementCount && (st === 'done' || (st === 'open' && !today)) && !sawOpen) {
      pastBody.replaceChildren(
        ...(call.createdAt ? [h('div', { class: 'muted small' }, fmtDateTime(new Date(toMs(call.createdAt))))] : []),
        ...[...info.children].filter((n) => n !== past));
      info.replaceChildren(past);
    }
    cancelBtn.style.display = st === 'open' ? '' : 'none';
    sendBtn.disabled = wait > 0;
    const s = Math.ceil(wait / 1000);
    if (wait > 0) {
      sendBtn.replaceChildren(st === 'open' ? `Tekrar çağır (${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})` : `Biraz bekleyin (${s} sn)`);
    } else {
      sendBtn.replaceChildren(ic('bell', 26), st === 'open' ? ' Tekrar çağır' : ' Çağır');
    }
  }

  sendBtn.onclick = async () => {
    sendBtn.disabled = true;
    try {
      await callStaff({ identity: id, message: input.value });
      input.value = '';
      toast('Çağrı iletildi', 'ok');
    } catch (e) {
      if (e && e.code === 'permission-denied') toast('Çok sık çağırdınız, biraz bekleyip tekrar deneyin', 'err', 5000);
      else errToast(e);
    }
    paint();
  };
  cancelBtn.onclick = async () => { try { await cancelCall(); } catch (e) { errToast(e); } };

  // Telefon kapalıyken de yanıtı alabilmek için bildirim izni
  const pushBox = pushButton('Yanıt bildirimini aç');

  const uid = session.user && session.user.uid;
  if (uid) {
    unsub = onSnapshot(doc(db, 'calls', uid), (s) => {
      call = s.exists() ? s.data({ serverTimestamps: 'estimate' }) : null;
      paint();
    }, () => {});
  }
  tick = setInterval(paint, 1000);
  paint();

  modal(h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, ic('bell', 30), 'Personel çağır'), h('div', { class: 'stack' },
    h('p', { class: 'muted', style: { margin: 0 } }, `${id.name}${id.qrName ? ' · ' + id.qrName : ''} olarak çağrılacak. Personelin ekranında zil çalar.`),
    info, phraseRow, input, sendBtn, cancelBtn, pushBox
  ), { onClose: () => { clearInterval(tick); unsub(); unsubPhrases(); } });
}

// ============================================================
//  SİPARİŞ EKRANI (menü)
// ============================================================
// Sepeti siparişe çevirir; sepeti temizler ve "sipariş alındı" ekranına gider.
async function sendCart(id, note) {
  const items = cart.all().map((l) => ({
    drinkId: l.drinkId, name: l.name, option: l.option, optionLabel: l.optionLabel, qty: l.qty
  }));
  const res = await placeOrder({ identity: id, items, note });
  cart.clear();
  location.hash = `#/done/${res.id}`;
}
const sendErrText = (e) => (e.code === 'permission-denied'
  ? 'Sipariş gönderilemedi. Sipariş alımı kapatılmış olabilir; lütfen daha sonra tekrar deneyin.'
  : 'Sipariş gönderilemedi: ' + (e.message || e.code));

export function orderView(main, _args, ctx) {
  const id = store.getIdentity();
  if (!id) { location.replace('#/'); return; }
  ctx.setTitle('İçecek seç', '#/');

  let drinks = [];
  let settings = {};
  let cat = null;
  let loaded = false;
  let myAlerts = new Map(); // içecekId -> bekleyen haber-ver kaydım

  const banner = h('div');
  const chips = h('div', { class: 'chips' });
  const grid = h('div', { class: 'drinks' });
  const bar = h('div', { class: 'cartbar' });
  const strips = h('div', { class: 'strips' });
  const isOpen = () => settings.orderingOpen !== false;

  const status = stationStatus(id.userId, () => fit());

  // Yönetici bir içeceği yalnızca seçtiği kişilere gösterebilir (yöneticinin kendisi hepsini görür)
  const canSee = (d) => session.isAdmin || !Array.isArray(d.visibleTo) || d.visibleTo.includes(id.userId);

  // Sabit kullanıcının fotoğrafı yönetici panelinden değişebilir; canlı izlenir.
  const avatarSlot = h('span', { style: { display: 'inline-flex' } }, avatar(id.name, '', 32));
  const unsubPhoto = id.type === 'user' && id.userId
    ? onSnapshot(doc(db, 'users', id.userId), (s) => {
        const d = s.data() || {};
        avatarSlot.replaceChildren(avatar(id.name, d.photo, 32));
      }, () => {})
    : () => {};

  main.append(
    h('div', { class: 'menu-head' }, avatarSlot, h('b', {}, id.name), h('span', { class: 'muted' }, fmtDay(dayKey()))),
    status.el, banner, strips, chips, grid
  );
  document.body.classList.add('fit-menu');
  // Kategori sekmeleri kaydırınca üst çubuğun hemen altında sabit kalır
  chips.classList.add('stick');
  chips.style.top = `${(document.querySelector('.topbar')?.offsetHeight || 56)}px`;
  document.body.append(bar);

  function categories() {
    const set = [...new Set(drinks.map((d) => d.category || 'Diğer'))];
    return set.sort((a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b, 'tr'));
  }

  function renderChips() {
    const cats = categories();
    if (!cat || !cats.includes(cat)) cat = cats[0] || null;
    chips.hidden = cats.length < 2; // tek kategoride sekmeye gerek yok
    chips.replaceChildren(...cats.map((c) => h('button', {
      class: 'chip' + (c === cat ? ' on' : ''),
      onclick: () => { cat = c; renderChips(); renderGrid(); }
    }, c)));
  }

  function renderBar() {
    const n = cart.count();
    bar.replaceChildren(n > 0
      ? h('button', { class: 'btn big cartbtn ok', type: 'button', onclick: openConfirm },
          h('span', {}, ic('check'), ` Siparişi gönder · ${n} adet`),
          h('small', {}, cart.all().map((l) => `${l.qty} ${l.name}`).join(', ')))
      : '');
    bar.style.display = n > 0 ? '' : 'none';
  }

  // Devam eden siparişlerin durumu (menüden ayrılmadan görünsün)
  function renderStrips(open) {
    strips.replaceChildren(...open.slice(0, 3).map((o) => h('a', { class: `status-strip s-${o.status}`, href: '#/my' },
      h('b', {}, CUSTOMER_LABEL[o.status]),
      h('span', {}, o.voice ? itemsText(o) : (o.items || []).map((i) => `${i.qty} ${i.name}`).join(', ')),
      o.staffNote ? h('span', {}, `Görevli: ${o.staffNote}`) : null)));
  }

  function renderBanner() {
    banner.replaceChildren(isOpen() ? '' : h('div', { class: 'alert warn' }, ic('block'), ' Şu anda sipariş alınmıyor.'));
  }

  function renderGrid() {
    if (!loaded) { grid.replaceChildren(h('div', { class: 'spinner' }, 'Menü yükleniyor…')); return; }
    const list = sortDrinks(drinks.filter((d) => (d.category || 'Diğer') === cat));
    if (!list.length) { grid.replaceChildren(h('div', { class: 'empty' }, 'Menüde içecek yok.')); return; }
    grid.replaceChildren(...list.map(drinkCard));
    fit();
  }

  // Kartları, içecek sayısına ve ekran boyuna göre kaydırmadan sığacak şekilde boyutlandırır
  function fit() {
    const n = grid.querySelectorAll('.drink').length;
    if (!n) return;
    const top = grid.getBoundingClientRect().top + window.scrollY;
    const width = grid.clientWidth;
    const height = window.innerHeight - top - 70; // altta "Siparişi gönder" çubuğunun yeri
    let best = null;
    for (const cols of [2, 3, 4]) {
      const rows = Math.ceil(n / cols);
      const rowH = Math.floor((height - 8 * (rows - 1)) / rows);
      const pic = Math.min(96, rowH - 82, Math.floor((width - 8 * (cols - 1)) / cols) - 16);
      if (pic >= 36 && (!best || pic > best.pic)) best = { cols, pic };
    }
    // Çok fazla içecek varsa okunaklı en küçük boy kullanılır (biraz kaydırma gerekir)
    const { cols, pic } = best || { cols: 3, pic: 48 };
    grid.classList.toggle('dense', cols === 4);
    grid.style.setProperty('--cols', cols);
    grid.style.setProperty('--pic', `${pic}px`);
  }
  window.addEventListener('resize', fit);

  function drinkCard(d) {
    const stockOut = d.outOfStock === true;
    const avail = d.active !== false && isOpen() && !stockOut;
    const hasOpt = Array.isArray(d.optionChoices) && d.optionChoices.length > 0;
    const qty = cart.qtyOf(d.id);
    let action;
    if (stockOut && d.active !== false) {
      const waiting = myAlerts.has(d.id);
      action = h('div', { class: 'stock-act' },
        h('span', { class: 'stock-out' }, 'Stokta yok'),
        h('button', {
          class: 'btn sm' + (waiting ? ' ghost' : ' danger'), style: { width: '100%' }, onclick: () => openNotify(d)
        }, ic(waiting ? 'check' : 'alert'), waiting ? ' Haber verilecek' : ' Haber ver'));
    } else if (!avail) {
      action = h('button', { class: 'btn sm ghost', disabled: true, style: { width: '100%' } }, d.active === false ? 'Şu an yok' : 'Kapalı');
    } else if (hasOpt) {
      action = h('button', { class: 'btn sm', style: { width: '100%', minHeight: '46px' }, onclick: () => openSheet(d) }, qty ? 'Seçenek / ekle' : 'Seç');
    } else if (qty === 0) {
      action = h('button', {
        class: 'btn sm', style: { width: '100%', minHeight: '46px' },
        onclick: () => { cart.add(d, '', 1); refresh(); }
      }, '+ Ekle');
    } else {
      const key = lineKey(d.id, '');
      action = h('div', { class: 'stepper' },
        h('button', { 'aria-label': 'Azalt', onclick: () => { cart.setQty(key, qty - 1); refresh(); } }, '−'),
        h('span', {}, qty),
        h('button', { 'aria-label': 'Arttır', onclick: () => { cart.setQty(key, qty + 1); refresh(); } }, '+'));
    }
    return h('div', { class: 'drink' + (avail ? '' : stockOut && d.active !== false ? ' stock' : ' off') },
      qty && hasOpt ? h('span', { class: 'badge' }, qty) : null,
      h('div', { class: 'pic' }, drinkArt(d, 84)),
      h('div', { class: 'info' },
        h('div', { class: 'name' }, d.name),
        d.description ? h('div', { class: 'desc' }, d.description) : null),
      h('div', { class: 'act' }, action));
  }

  function refresh() { renderGrid(); renderBar(); }

  // "Gelince haber ver": telefon numarası alınır; içecek tekrar stokta olunca yönetici arar/yazar.
  function openNotify(d) {
    const waiting = myAlerts.get(d.id);
    // Ortak kullanılan cihazlarda başkasının numarası görünmesin: eski kayıtlı numarayı sil, yenisini saklama
    try { localStorage.removeItem('cay.phone'); } catch { /* yoksay */ }
    const phone = h('input', {
      class: 'input', type: 'tel', inputmode: 'tel', autocomplete: 'off', maxlength: '20',
      placeholder: '05xx xxx xx xx', value: waiting?.phone ? prettyPhone(waiting.phone) : ''
    });
    const err = h('div');
    const send = h('button', { class: 'btn big ok', type: 'submit' }, waiting ? 'Numarayı güncelle' : 'Haber ver');
    const form = h('form', {
      class: 'stack',
      onsubmit: async (e) => {
        e.preventDefault();
        if (!validPhone(phone.value)) { err.replaceChildren(h('div', { class: 'alert err' }, 'Lütfen geçerli bir telefon numarası girin (örn: 0532 123 45 67).')); return; }
        send.disabled = true; send.textContent = 'Kaydediliyor…';
        try {
          await requestStockAlert({ drink: d, identity: id, phone: phone.value });
          close();
          toast('Tamam, ' + d.name + ' gelince haber verilecek', 'ok', 4500);
        } catch (e2) {
          console.error(e2);
          send.disabled = false; send.textContent = waiting ? 'Numarayı güncelle' : 'Haber ver';
          err.replaceChildren(h('div', { class: 'alert err' }, 'Kaydedilemedi: ' + (e2.code || e2.message)));
        }
      }
    },
      h('div', { class: 'muted' }, h('b', {}, d.name), ' şu an stokta yok. Telefon numaranızı bırakın, gelince size haber verilsin.'),
      h('label', { class: 'field' }, 'Telefon numaranız', phone),
      err, send);
    const close = modal(h('span', {}, ic('alert'), ' Gelince haber ver'), form);
    setTimeout(() => phone.focus(), 50);
  }

  // Sepet sayfasına gitmeden menüde açılan onay penceresi: düzenle (adet/sil), başka içecek ekle, not, gönder
  let closeConfirm = null;
  function openConfirm() {
    if (!cart.count() || !isOpen()) return;
    const note = h('textarea', { class: 'input', maxlength: '300', placeholder: 'Not (isteğe bağlı): Örn: Sıcak olsun, odaya getirin…' });
    const alertBox = h('div');
    const linesBox = h('div');
    const send = h('button', { class: 'btn big ok', type: 'button' });
    const addMore = h('button', { class: 'btn big ghost', type: 'button', onclick: () => { if (closeConfirm) closeConfirm(); } }, '+ Başka içecek ekle');

    function renderLines() {
      if (cart.count() === 0) { if (closeConfirm) closeConfirm(); refresh(); return; }
      linesBox.replaceChildren(...cart.all().map((l) => h('div', { class: 'line' },
        h('div', { class: 'ico' }, drinkArt({ name: l.name, icon: l.icon, category: l.category }, 40)),
        h('div', { class: 'txt' }, h('b', {}, l.name), l.option ? h('span', {}, `${l.optionLabel ? l.optionLabel + ': ' : ''}${l.option}`) : null),
        h('div', { class: 'stepper' },
          h('button', { type: 'button', 'aria-label': l.qty === 1 ? 'Kaldır' : 'Azalt', onclick: () => { cart.setQty(l.key, l.qty - 1); renderLines(); refresh(); } }, l.qty === 1 ? ic('trash') : '−'),
          h('span', {}, l.qty),
          h('button', { type: 'button', 'aria-label': 'Arttır', onclick: () => { cart.setQty(l.key, l.qty + 1); renderLines(); refresh(); } }, '+')))));
      if (!send.disabled) send.replaceChildren(ic('check'), ` Siparişi onayla · ${cart.count()} adet`);
    }

    send.onclick = async () => {
      send.disabled = true; send.textContent = 'Gönderiliyor…';
      try {
        const close = closeConfirm; closeConfirm = null;
        try { await sendCart(id, note.value.trim()); } catch (err) { closeConfirm = close; throw err; }
        if (close) close();
      } catch (e) {
        console.error(e);
        send.disabled = false; renderLines();
        alertBox.replaceChildren(h('div', { class: 'alert err' }, sendErrText(e)));
      }
    };
    closeConfirm = modal('Siparişi onayla', h('div', { class: 'stack' },
      h('div', { class: 'muted' }, 'Sipariş sahibi: ', h('b', {}, id.name)),
      linesBox, addMore, note, alertBox, send), { onClose: () => { closeConfirm = null; } });
    renderLines();
  }

  function openSheet(d) {
    let opt = d.optionChoices[0];
    let q = 1;
    const optsBox = h('div', { class: 'opts' });
    const qtyEl = h('span', {}, q);
    const addBtn = h('button', { class: 'btn big' });
    const upd = () => {
      optsBox.replaceChildren(...d.optionChoices.map((c) => h('button', {
        class: 'opt' + (c === opt ? ' on' : ''), type: 'button', onclick: () => { opt = c; upd(); }
      }, c)));
      qtyEl.textContent = q;
      addBtn.textContent = `Sepete ekle · ${q} adet`;
    };
    addBtn.onclick = () => { cart.add(d, opt, q); close(); refresh(); toast(`${q} × ${d.name} sepete eklendi`, 'ok', 1500); };
    const body = h('div', { class: 'stack' },
      d.description ? h('div', { class: 'muted' }, d.description) : null,
      h('div', {}, h('div', { class: 'muted small', style: { marginBottom: '6px', fontWeight: 700 } }, d.optionLabel || 'Seçenek'), optsBox),
      h('div', { class: 'row between' },
        h('b', {}, 'Adet'),
        h('div', { class: 'stepper' },
          h('button', { onclick: () => { q = Math.max(1, q - 1); upd(); } }, '−'), qtyEl,
          h('button', { onclick: () => { q = Math.min(store.MAX_QTY, q + 1); upd(); } }, '+'))),
      addBtn);
    const close = modal(d.name, body);
    upd();
  }

  const unsubDrinks = onSnapshot(collection(db, 'drinks'), (snap) => {
    const every = snap.docs.map(dataOf);
    drinks = every.filter(canSee);
    // Sepette kalmış, artık bu kişiye gösterilmeyen içecekler çıkarılır
    const hidden = new Set(every.filter((d) => !canSee(d)).map((d) => d.id));
    cart.all().filter((l) => hidden.has(l.drinkId)).forEach((l) => cart.setQty(l.key, 0));
    loaded = true;
    renderChips(); refresh();
  }, errToast);
  const unsubSettings = onSnapshot(doc(db, 'settings', 'app'), (s) => {
    settings = s.data() || {};
    renderBanner(); refresh();
  }, () => {});
  const uid = session.user && session.user.uid;
  const unsubAlerts = uid
    ? onSnapshot(query(collection(db, 'stockAlerts'), where('ownerUid', '==', uid)), (snap) => {
        myAlerts = new Map(snap.docs.map(dataOf).filter((a) => a.status === 'waiting').map((a) => [a.drinkId, a]));
        refresh();
      }, () => {})
    : () => {};
  const unsubLast = uid
    ? onSnapshot(query(collection(db, 'orders'), where('ownerUid', '==', uid)), (snap) => {
        const mine = snap.docs.map(dataOf).filter((o) => o.status !== 'cancelled'
          && o.userId === id.userId);
        mine.sort((a, b) => (b.createdAt?.toMillis?.() ?? Date.now()) - (a.createdAt?.toMillis?.() ?? Date.now()));
        renderStrips(mine.filter((o) => ['new', 'preparing', 'ready'].includes(o.status)).reverse());
      }, () => {})
    : () => {};

  // Sepet doluyken menüden başka sayfaya geçilirse sor (sipariş unutulmasın)
  const onLeaveClick = (e) => {
    const n = cart.count();
    if (!n) return;
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    const href = a ? a.getAttribute('href') || '' : '';
    if (!href.startsWith('#/') || href === '#/cart' || href === '#/order') return;
    if (!confirm(`Sepetinizde ${n} ürün var, sipariş henüz verilmedi.\n\nYine de çıkılsın mı? (Sepetiniz 2 saat saklanır.)`)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  document.addEventListener('click', onLeaveClick, true);

  renderChips(); renderBanner(); refresh();
  return () => { if (closeConfirm) closeConfirm(); document.removeEventListener('click', onLeaveClick, true); unsubDrinks(); unsubSettings(); unsubPhoto(); unsubLast(); unsubAlerts(); status.stop(); bar.remove(); window.removeEventListener('resize', fit); document.body.classList.remove('fit-menu'); };
}

// ============================================================
//  SEPET + ONAY
// ============================================================
export function cartView(main, _args, ctx) {
  const id = store.getIdentity();
  if (!id) { location.replace('#/'); return; }
  if (cart.count() === 0) { location.replace('#/order'); return; }
  ctx.setTitle('Sepetim', '#/order');

  let open = true;
  const linesBox = h('div', { class: 'card' });
  const note = h('textarea', { class: 'input', maxlength: '300', placeholder: 'Örn: Sıcak olsun, odaya getirin… (isteğe bağlı)' });
  const alertBox = h('div');
  const confirmBtn = h('button', { class: 'btn big ok' }, ic('check'), ' Siparişi onayla');

  function renderLines() {
    if (cart.count() === 0) { location.replace('#/order'); return; }
    linesBox.replaceChildren(...cart.all().map((l) => h('div', { class: 'line' },
      h('div', { class: 'ico' }, drinkArt({ name: l.name, icon: l.icon, category: l.category }, 44)),
      h('div', { class: 'txt' }, h('b', {}, l.name), l.option ? h('span', {}, `${l.optionLabel ? l.optionLabel + ': ' : ''}${l.option}`) : null),
      h('div', { class: 'stepper' },
        h('button', { 'aria-label': 'Azalt', onclick: () => { cart.setQty(l.key, l.qty - 1); renderLines(); } }, l.qty === 1 ? ic('trash') : '−'),
        h('span', {}, l.qty),
        h('button', { 'aria-label': 'Arttır', onclick: () => { cart.setQty(l.key, l.qty + 1); renderLines(); } }, '+')))));
  }

  confirmBtn.onclick = async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Gönderiliyor…';
    try {
      await sendCart(id, note.value.trim());
    } catch (e) {
      console.error(e);
      confirmBtn.disabled = false;
      confirmBtn.replaceChildren(ic('check'), ' Siparişi onayla');
      alertBox.replaceChildren(h('div', { class: 'alert err' }, sendErrText(e)));
    }
  };

  main.append(
    h('div', { class: 'muted', style: { marginBottom: '8px' } }, 'Sipariş sahibi: ', h('b', {}, id.name)),
    linesBox,
    h('label', { class: 'field', style: { margin: '14px 0' } }, 'Not', note),
    alertBox,
    confirmBtn,
    h('a', { class: 'btn big ghost', style: { marginTop: '10px' }, href: '#/order' }, '+ Başka içecek ekle')
  );
  renderLines();
  return () => { open = false; };
}

// ============================================================
//  SİPARİŞ ALINDI
// ============================================================
export function doneView(main, [orderId], ctx) {
  ctx.setTitle('Sipariş alındı', null);
  const box = h('div', { class: 'success' }, h('div', { class: 'spinner' }, 'Yükleniyor…'));
  const wa = h('div');
  let waNo = '';
  let lastO = null;
  const paintWa = () => {
    if (!waNo || !lastO) { wa.replaceChildren(); return; }
    const o = lastO;
    const txt = `Merhaba, siparişim (${o.name}): ` +
      (o.voice ? 'sesli sipariş (uygulamadan dinleyebilirsiniz)' : o.items.map((i) => `${i.qty} ${i.name}${i.option ? ' (' + i.option + ')' : ''}`).join(', ')) +
      (o.note ? `. Not: ${o.note}` : '');
    const a = h('a', { class: 'btn big wa', target: '_blank', rel: 'noopener',
      href: `https://wa.me/${waNo}?text=${encodeURIComponent(txt)}` });
    a.innerHTML = '<svg class="wa-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M12 3C6.9 3 2.8 6.6 2.8 11c0 2.2 1 4.2 2.7 5.7L4.8 21l4.6-1.7c.8.2 1.7.3 2.6.3 5.1 0 9.2-3.6 9.2-8S17.1 3 12 3z"/><path fill="#16a34a" d="M7.5 8.2l9.2 3.8-9.2 3.8 1.2-3.8z"/></svg>' +
      '<span class="wa-txt"><b>WhatsApp ile gönder</b><small>Çay ocağına siparişini haber ver</small></span>';
    wa.replaceChildren(a);
  };
  const unsubSet = onSnapshot(doc(db, 'settings', 'app'), (s) => {
    waNo = String((s.data() || {}).whatsapp || '').replace(/\D/g, ''); paintWa();
  }, () => {});
  main.append(box,
    h('div', { class: 'stack' },
      h('a', { class: 'btn big', href: '#/my' }, ic('list'), ' Siparişimi takip et'),
      h('a', { class: 'btn big alt', href: '#/order' }, ic('cup'), ' Yeni sipariş ver'),
      h('a', { class: 'btn big ghost', href: '#/' }, 'Ana ekran'),
      wa));
  const unsubOrder = onSnapshot(doc(db, 'orders', orderId), (s) => {
    if (!s.exists()) { box.replaceChildren(h('div', { class: 'alert err' }, 'Sipariş bulunamadı.')); return; }
    const o = dataOf(s);
    lastO = o; paintWa();
    // replaceChildren boş (null) değeri "null" yazısı olarak basar; bu yüzden elenir
    box.replaceChildren(...[
      h('div', { class: 'check' }, ic('okCircle', 80)),
      h('h2', {}, 'Siparişiniz alındı!'),
      // Sipariş numarası sipariş verene gösterilmez (görevli ve yönetici ekranında durur)
      h('div', { class: 'guest-name' }, o.name),
      h('div', {}, h('span', { class: `status s-${o.status}` }, CUSTOMER_LABEL[o.status])),
      o.voice ? h('div', { style: { marginTop: '12px' } }, itemsText(o)) : null,
      noteThread(o),
      h('ul', { class: 'items', style: { textAlign: 'left', maxWidth: '320px', margin: '16px auto 0' } },
        o.items.map((i) => h('li', {}, h('b', {}, `${i.qty}×`), ' ', i.name, i.option ? h('span', { class: 'opt-txt' }, ` (${i.option})`) : null)))].filter(Boolean));
  }, errToast);
  return () => { unsubOrder(); unsubSet(); };
}

// Görevli notu, kişinin yanıtı ve (sipariş açıkken) "Yanıtla" düğmesi
function noteThread(o) {
  if (!o.staffNote) return null;
  const open = ['new', 'preparing', 'ready'].includes(o.status);
  return h('div', {},
    h('div', { class: 'staff-note' }, `Görevli: ${o.staffNote}`),
    o.customerReply ? h('div', { class: 'note' }, `Yanıtınız: ${o.customerReply}`) : null,
    open ? h('button', { class: 'btn sm', type: 'button', style: { marginTop: '6px' }, onclick: () => customerReplyModal(o) },
      ic('chat'), o.customerReply ? ' Yanıtı değiştir' : ' Yanıtla') : null);
}

function customerReplyModal(o) {
  const input = h('input', { class: 'input', maxlength: '200', placeholder: 'Yanıtınız…', value: o.customerReply || '' });
  const save = async (text) => {
    if (!text.trim()) { toast('Önce yanıtı yazın', 'err'); return; }
    try { await setCustomerReply(o.id, text); close(); toast('Yanıt gönderildi', 'ok'); } catch (e) {
      console.error(e); toast('Yanıt gönderilemedi. Sipariş kapanmış olabilir.', 'err', 5000);
    }
  };
  const close = modal('Görevliye yanıt', h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save(input.value); } },
    h('div', { class: 'staff-note' }, `Görevli: ${o.staffNote}`),
    h('div', { class: 'chips', style: { flexWrap: 'wrap' } }, ['Tamam', 'Teşekkürler', 'Olur', 'Vazgeçtim'].map((t) => h('button', { class: 'chip', type: 'button', onclick: () => save(t) }, t))),
    input,
    h('button', { class: 'btn big', type: 'submit' }, 'Gönder')));
}

// ============================================================
//  SİPARİŞLERİM
// ============================================================
export function myOrdersView(main, _args, ctx) {
  ctx.setTitle('Siparişlerim', '#/');
  const list = h('div', { class: 'stack' }, h('div', { class: 'spinner' }, 'Yükleniyor…'));
  main.append(list, h('a', { class: 'btn big', style: { marginTop: '16px' }, href: '#/order' }, ic('cup'), ' Yeni sipariş ver'));
  const uid = session.user && session.user.uid;
  if (!uid) { list.replaceChildren(h('div', { class: 'empty' }, 'Oturum açılamadı.')); return; }

  // Önceki (teslim edilmiş / iptal edilmiş) siparişler varsayılan olarak gizli; "göster" ile açılır.
  let showPast = false;
  const isPast = (o) => o.status === 'delivered' || o.status === 'cancelled';
  const card = (o) => h('article', { class: `order s-${o.status}` },
    h('div', { class: 'order-top' },
      h('span', { class: `status s-${o.status}` }, CUSTOMER_LABEL[o.status]),
      h('span', { class: 'order-time' }, `${o.dayKey.split('-').reverse().join('.')} ${fmtTime(o.createdAt)}`)),
    h('ul', { class: 'items' }, o.items.map((i) => h('li', {}, h('b', {}, `${i.qty}×`), ' ', i.name,
      i.option ? h('span', { class: 'opt-txt' }, ` (${i.option})`) : null))),
    o.voice ? h('div', {}, itemsText(o)) : null,
    o.note ? h('div', { class: 'note' }, ic('note'), ' ' + o.note) : null,
    noteThread(o),
    closedText(o) ? h('div', { class: 'muted small' }, closedText(o)) : null,
    o.status === 'new'
      ? h('div', { class: 'actions' }, h('button', {
          class: 'btn sm danger',
          onclick: async () => {
            if (!confirm('Siparişi iptal etmek istiyor musunuz?')) return;
            try { await cancelOwnOrder(o.id); toast('Sipariş iptal edildi', 'ok'); } catch (e) {
              toast('İptal edilemedi. Sipariş hazırlanmaya başlamış olabilir.', 'err', 5000);
            }
          }
        }, 'Siparişi iptal et'))
      : null);

  let lastOrders = [];
  function render() {
    if (!lastOrders.length) { list.replaceChildren(h('div', { class: 'empty' }, 'Henüz siparişiniz yok.')); return; }
    const active = lastOrders.filter((o) => !isPast(o));
    const past = lastOrders.filter(isPast);
    const nodes = active.map(card);
    if (!active.length) nodes.push(h('div', { class: 'empty' }, 'Devam eden siparişiniz yok.'));
    if (past.length) {
      nodes.push(h('button', {
        class: 'btn ghost past-toggle', type: 'button', 'aria-expanded': String(showPast),
        onclick: () => { showPast = !showPast; render(); }
      }, showPast ? 'Önceki siparişleri gizle ▲' : `Önceki siparişleri göster (${past.length}) ▼`));
      if (showPast) nodes.push(...past.map(card));
    }
    list.replaceChildren(...nodes);
  }

  return onSnapshot(query(collection(db, 'orders'), where('ownerUid', '==', uid)), (snap) => {
    lastOrders = snap.docs.map(dataOf)
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? Date.now()) - (a.createdAt?.toMillis?.() ?? Date.now()))
      .slice(0, 30);
    render();
  }, errToast);
}

// ============================================================
//  "Siparişiniz hazır" uyarısı (her müşteri sayfasında, uygulama açıkken)
// ============================================================
export function startReadyWatcher() {
  const uid = session.user && session.user.uid;
  if (!uid) return () => {};
  let prev = null;
  let prevNotes = {};
  const stopOrders = onSnapshot(query(collection(db, 'orders'), where('ownerUid', '==', uid)), (snap) => {
    const cur = {};
    const notes = {};
    snap.docs.forEach((d) => { cur[d.id] = d.data().status; notes[d.id] = d.data().staffNote || ''; });
    if (prev) {
      for (const d of snap.docs) {
        if (notes[d.id] && d.id in prev && notes[d.id] !== prevNotes[d.id]) {
          toast(h('span', {}, ic('note'), ` Görevli: ${notes[d.id]}`), 'ok', 12000);
          beep();
        }
        if (cur[d.id] === 'ready' && prev[d.id] && prev[d.id] !== 'ready') {
          toast(h('span', {}, ic('glass'), ' Siparişiniz servis ediliyor!'), 'ok', 9000);
          beep();
        }
      }
    }
    prev = cur;
    prevNotes = notes;
  }, () => {});

  // Personel çağrısı yanıtlanınca (açık → ilgilenildi) haber ver
  let prevCall = null;
  let prevReply = null;
  const stopCall = onSnapshot(doc(db, 'calls', uid), (s) => {
    const st = s.exists() ? s.data().status : null;
    if (prevCall === 'open' && st === 'done') {
      toast(h('span', {}, ic('bell', 22), ' Personel ilgileniyor'), 'ok', 7000);
      beep();
    }
    const reply = (s.exists() && s.data().reply) || '';
    // İlk okumada yalnızca hâlâ açık çağrının yanıtı gösterilir
    if (reply && reply !== prevReply && (prevReply !== null || st === 'open')) {
      toast(h('span', {}, ic('bell', 22), ` Personel: ${reply}`), 'ok', 10000);
      beep();
    }
    prevReply = reply;
    prevCall = st;
  }, () => {});

  // Öneri / sorun bildirimine yanıt gelince haber ver
  let replies = null;
  const stopReports = onSnapshot(query(collection(db, 'feedback'), where('ownerUid', '==', uid)), (snap) => {
    const cur = Object.fromEntries(snap.docs.map((d) => [d.id, d.data().reply || '']));
    if (replies && Object.keys(cur).some((k) => cur[k] && cur[k] !== (replies[k] || ''))) {
      toast(h('span', {}, ic('note'), ' Bildiriminize yanıt geldi (Ayarlar → Öneri / sorun bildir)'), 'ok', 9000);
      beep();
    }
    replies = cur;
  }, () => {});

  return () => { stopOrders(); stopCall(); stopReports(); };
}
