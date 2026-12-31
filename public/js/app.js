// Uygulama kabuğu ve yönlendirici (hash tabanlı).
import { h, unlockAudio, toast, modal } from './util.js';
import { configured, whenReady, onSession, session, auth, signOut } from './firebase.js';
import { loginView } from './login.js';
import { lockView, needsUnlock } from './lock.js';
import { APP_VERSION, APP_DATE, APP_TIME, APP_CREDIT } from './version.js';
import { ic } from './icons.js';
import { watchUnread } from './chat.js';
import { startUpdateCheck } from './update-check.js';
import { setActivityUser } from './activity.js';

const app = document.getElementById('app');
const back = h('a', { class: 'back hidden', href: '#/', 'aria-label': 'Geri' }, '‹');
const title = h('div', { class: 'title' });
// Üst çubuktaki sohbet düğmesi: kişi hangi ekranda olursa olsun yeni mesaj sayısını görür
const chatBtn = h('a', { class: 'top-chat hidden', href: '#/chat', 'aria-label': 'Sohbet' }, ic('chat', 24));
const topbar = h('header', { class: 'topbar' }, back, title, chatBtn);
const main = h('main', {});
const offlineBar = h('div', { class: 'offline hidden', role: 'status' }, ic('warn'), ' Bağlantı yok, siparişler gecikebilir');
const footer = h('footer', { class: 'app-footer' },
  h('button', { class: 'app-version', type: 'button', onclick: async () => {
    if (!session.isAdmin) return; // sürüm notlarını yalnızca yönetici açar
    try {
      const { releaseList } = await import('./release-notes.js');
      modal('Sürüm notları', h('div', {}, releaseList()));
    } catch (e) { console.error(e); toast('Sürüm notları açılamadı', 'err'); }
  } }, `Sürüm ${APP_VERSION} · ${APP_DATE} ${APP_TIME}`),
  h('div', { class: 'credit' }, APP_CREDIT));
app.append(topbar, offlineBar, main, footer);

// Bağlantı yok uyarısı (tüm ekranlarda, üst çubuğun altında)
const paintOffline = () => {
  offlineBar.classList.toggle('hidden', navigator.onLine);
  document.body.classList.toggle('is-offline', !navigator.onLine);
};
window.addEventListener('offline', paintOffline);
window.addEventListener('online', () => { paintOffline(); toast('Bağlantı geri geldi', 'ok', 2500); });
paintOffline();

const ctx = {
  setTitle(t, backHref) {
    title.textContent = t || 'Çay-Kahve Sipariş';
    title.className = 'title' + (t ? '' : ' brand');
    if (backHref) { back.href = backHref; back.classList.remove('hidden'); } else { back.classList.add('hidden'); }
  },
  wide(on) { main.classList.toggle('wide', !!on); }
};

// Ses için ilk dokunuşta ses motorunu aç
['click', 'touchstart', 'keydown'].forEach((ev) => document.addEventListener(ev, unlockAudio, { once: false, passive: true }));

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

function setupScreen() {
  ctx.setTitle('Kurulum gerekli', null);
  main.replaceChildren(
    h('div', { class: 'alert warn' }, 'Firebase ayarları henüz yapılmamış.'),
    h('div', { class: 'card stack' },
      h('p', { style: { margin: 0 } }, '1) Firebase Console\'da proje oluşturun.'),
      h('p', { style: { margin: 0 } }, '2) public/js/firebase-config.js dosyasındaki YOUR_… değerlerini kendi proje bilgilerinizle değiştirin.'),
      h('p', { style: { margin: 0 } }, '3) README.md içindeki adımları izleyin.')));
}

function errorScreen(e) {
  ctx.setTitle('Bağlantı sorunu', null);
  const code = e && e.code;
  main.replaceChildren(
    h('div', { class: 'alert err' },
      'Sunucuya bağlanılamadı: ' + ((e && (e.code || e.message)) || 'bilinmeyen hata')),
    h('button', { class: 'btn', onclick: () => location.reload() }, 'Yeniden dene'));
}

// ---------- Rotalar (görünümler gerektiğinde yüklenir) ----------
const routes = [
  [/^#?\/?$/, () => import('./customer.js').then((m) => m.homeView)],
  [/^#\/chat$/, () => import('./chat.js').then((m) => m.chatView)],
  [/^#\/press$/, () => import('./press.js').then((m) => m.pressView)],
  [/^#\/press-call$/, () => import('./press.js').then((m) => m.pressCallView)],
  [/^#\/help$/, () => import('./help.js').then((m) => m.helpView)],
  [/^#\/feedback$/, () => import('./feedback.js').then((m) => m.feedbackView)],
  [/^#\/calendar$/, () => import('./calendar.js').then((m) => m.calendarView)],
  [/^#\/lunch$/, () => import('./lunch.js').then((m) => m.lunchView)],
  [/^#\/order$/, () => import('./customer.js').then((m) => m.orderView)],
  [/^#\/cart$/, () => import('./customer.js').then((m) => m.cartView)],
  [/^#\/done\/([^/]+)$/, () => import('./customer.js').then((m) => m.doneView)],
  [/^#\/my$/, () => import('./customer.js').then((m) => m.myOrdersView)],
  [/^#\/admin(?:\/([a-z]+))?$/, () => import('./admin.js').then((m) => m.adminView)]
];

let cleanup = null;
let renderId = 0;

async function render() {
  const my = ++renderId;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  main.replaceChildren(h('div', { class: 'spinner' }, 'Yükleniyor…'));
  ctx.wide(false);
  chatBtn.classList.add('hidden');
  window.scrollTo(0, 0);

  if (!configured) { setupScreen(); return; }
  await whenReady();
  if (my !== renderId) return;
  if (session.error) { errorScreen(session.error); return; }

  const hash = location.hash || '#/';
  if (!session.member && !session.isAdmin && !session.isStaff && !session.isPress) {
    main.replaceChildren();
    loginView(main, ctx);
    return;
  }
  if (session.member && needsUnlock(session.user.uid)) {
    main.replaceChildren();
    lockView(main, ctx, session.user.uid, { onUnlock: render, onPassword: () => signOut(auth).catch(console.error) });
    return;
  }
  // Basın görevlisi yalnızca kendi çağrı ekranını görür
  if (session.isPress && hash !== '#/press' && hash !== '#/calendar') { location.replace('#/press'); return; }
  if (!session.isPress && hash === '#/press') { location.replace('#/'); return; }
  // Yönetici ve görevli doğrudan panele gider
  if (!session.member && !session.isPress && !hash.startsWith('#/admin') && hash !== '#/chat') { location.replace('#/admin'); return; }
  let loader = null, args = [];
  for (const [re, load] of routes) {
    const m = hash.match(re);
    if (m) { loader = load; args = m.slice(1); break; }
  }
  if (!loader) { location.replace('#/'); return; }

  // Ana ekranda alt menüde zaten var; sohbet ekranında gerek yok
  chatBtn.classList.toggle('hidden', session.isPress || (!!session.member && (hash === '#/' || hash === '#')) || hash === '#/chat');

  main.replaceChildren();
  try {
    const view = await loader();
    const result = await view(main, args, ctx);
    if (my !== renderId) { if (typeof result === 'function') result(); return; }
    cleanup = typeof result === 'function' ? result : null;
  } catch (e) {
    console.error(e);
    main.replaceChildren(h('div', { class: 'alert err' }, 'Sayfa yüklenemedi: ' + (e.message || e)));
  }
}

window.addEventListener('hashchange', render);
// Giriş / çıkış olduğunda sayfayı yeniden çiz
let lastSig = '';
let stopReady = null;
let stopUnread = null;
function restartReadyWatcher() {
  if (stopReady) { stopReady(); stopReady = null; }
  if (stopUnread) { stopUnread(); stopUnread = null; delete chatBtn.dataset.unread; }
  if (session.member || session.isStaff || session.isAdmin) stopUnread = watchUnread(chatBtn);
  // Yalnızca kişi oturumlarında: kendi siparişi "Hazır" olunca uyar
  if (session.member) {
    import('./customer.js').then((m) => { if (!stopReady) stopReady = m.startReadyWatcher(); }).catch(() => {});
    // Bildirim izni daha önce verildiyse bu cihazı hesaba bağla
    if (!session.isAdmin) import('./push.js').then((m) => m.refreshPush()).catch((e) => console.warn('Bildirim jetonu yenilenemedi', e));
  }
}
startUpdateCheck();
onSession((s) => {
  footer.classList.toggle('admin', !!s.isAdmin);
  const sig = `${s.user ? s.user.uid : ''}|${s.isAdmin}|${s.isStaff}|${s.isPress}|${s.denied}`;
  if (sig !== lastSig) {
    const first = lastSig === '';
    lastSig = sig;
    setActivityUser(s.member || s.isAdmin || s.isStaff || s.isPress ? s.user.uid : null, s.isPress);
    restartReadyWatcher();
    if (!first) render();
  }
});
render();
