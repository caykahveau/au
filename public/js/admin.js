// Yönetim paneli: siparişler, menü, kişiler, raporlar, ayarlar.
import {
  auth, db, session, createStaffAccount, setUserPassword, staffEmail, normalizeUsername, updatePassword,
  collection, doc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where,
  serverTimestamp, writeBatch, signOut, deleteField, getDoc, orderBy, limit
} from './firebase.js';
import {
  h, toast, modal, copyText, downloadBlob, loadScript, dayKey, addDays, fmtTime, fmtDay, fmtDayShort,
  minutesBetween, durText, toDate, callAlarm, orderAlarm, speak, speechOn, soundSettingsModal, soundOn, setSound, unlockAudio, resizeImage, avatar
} from './util.js';
import { drinkArt } from './drink-art.js';
import {
  STATUS, FLOW, OPEN_STATUSES, dataOf, sortUsers, sortDrinks, categoryRank, DEFAULT_DRINKS, setOrderStatus, setStaffNote, setReplySeen, unseenReply, closedText, DEFAULT_CALL_PHRASES, answerCall, replyCall, prettyPhone, normalizePhone
} from './data.js';
import { computeStats, itemsText, orderDrinkCount, weekdayIndex } from './stats.js';
import { pushSupport, pushPermission, hasToken, enablePush, refreshPush, releasePush } from './push.js';
import { ic } from './icons.js';
import { watchUnread } from './chat.js';
import { pressTab } from './press.js';
import { loadCallStats } from './call-stats.js';
import { detailModal } from './report-detail.js';
import { section, kpiRow, barList, card } from './report-view.js';
import { activeUsersButton } from './active-users.js';
import { feedbackTab } from './feedback.js';
import { newsTab, newsBar } from './news.js';
import { releaseList } from './release-notes.js';
import { lunchTab, lunchView } from './lunch.js';
import { calendarBox } from './calendar.js';
import { voicePlayer, removeAudio, removeOldAudio } from './voice-msg.js';

const errToast = (e) => { console.error(e); toast('Hata: ' + (e.code || e.message), 'err', 5000); };
const baseUrl = () => location.href.split('#')[0];
// Görevli profil görseli: cinsiyete göre avatar (belirtilmemişse nötr)
// Görevli varlığı: ekran açıkken 60 sn'de bir kalp atışı yazılır; 150 sn içinde ise "açık" sayılır.
const PRESENCE_FRESH_MS = 150000;
const presenceOpen = (p) => !!p && p.visible === true && Date.now() - (toDate(p.lastSeen)?.getTime() ?? 0) < PRESENCE_FRESH_MS;
const presenceText = (p) => {
  if (!p) return 'Henüz açmadı';
  if (presenceOpen(p)) return 'Açık';
  const d = toDate(p.lastSeen);
  if (!d) return 'Son görülme: …';
  const today = d.toDateString() === new Date().toDateString();
  return 'Son görülme: ' + (today ? fmtTime(d) : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) + ' ' + fmtTime(d));
};
async function dropPresence() {
  try { if (session.user) await deleteDoc(doc(db, 'presence', session.user.uid)); } catch { /* yoksay */ }
  // Kullanıcılar "son görülme"yi görebilsin diye silinmez, kapalı işaretlenir
  try { if (session.user && session.isStaff) await updateDoc(doc(db, 'stationStatus', session.user.uid), { visible: false, lastSeen: serverTimestamp() }); } catch { /* yoksay */ }
}
const staffIcon = (g) => ic(g === 'female' ? 'staffF' : 'staff', 26);

export function adminView(main, [tab], ctx) {
  ctx.setTitle('Yönetim', '#/');
  ctx.wide(true);
  if (!session.isAdmin && !session.isStaff) { location.replace('#/'); return; }
  return panel(main, tab || 'orders');
}

// ============================================================
//  PANEL
// ============================================================
const TABS = [
  ['orders', 'Siparişler', 'list'], ['menu', 'Menü', 'cup'], ['users', 'Kişiler', 'users'],
  ['calls', 'Çağrılar', 'bell'], ['alerts', 'Haber Ver', 'alert'], ['lunch', 'Yemek Listesi', 'lunch'], ['calendar', 'Takvim', 'calendar'], ['reports', 'Raporlar', 'chart'], ['staff', 'Görevliler', 'staff'], ['press', 'Basın', 'camera'], ['news', 'Duyuru', 'alert'], ['feedback', 'Sorunlar', 'note'], ['settings', 'Ayarlar', 'gear']
];
// Görevli yalnızca Siparişler sekmesini görür (asıl engel firestore.rules'taki isStaff kuralıdır).
const STAFF_TABS = TABS.filter(([k]) => k === 'orders' || k === 'lunch' || k === 'calendar');
const calendarTab = (box) => { const c = calendarBox(); box.append(c.el); return c.stop; };
const staffLunchTab = (box) => lunchView(box, [], { setTitle: () => {} });

function panel(main, startTab) {
  const tabs = session.isAdmin ? TABS : STAFF_TABS;
  let current = tabs.some(([k]) => k === startTab) ? startTab : 'orders';
  let tabCleanup = null;
  let today = dayKey();
  let todayOrders = [];
  let unsubToday = null;
  let firstSnap = true;
  const subs = new Set();

  const tabsBar = h('div', { class: 'tabs' });
  const chatTab = h('button', { class: 'tab chat-tab', onclick: () => { location.hash = '#/chat'; } }, ic('chat'), ' Sohbet');
  const unsubUnread = watchUnread(chatTab);
  const banner = h('button', { class: 'new-banner hidden', type: 'button', onclick: () => { switchTab('orders'); window.scrollTo(0, 0); } });
  const body = h('div');
  const callBox = h('div', { class: 'call-box' });
  const pushBox = h('div');
  const presBox = h('div');
  const activeUsers = session.isAdmin ? activeUsersButton() : null;
  main.append(h('div', { class: 'sticky-head' }, callBox, banner, pushBox, session.isAdmin ? presBox : null, activeUsers ? activeUsers.el : null, tabsBar), body);

  // Bilgisayar: sekmeler solda dikey menü olur (style.css); ← → tuşlarıyla da sekme değiştirilir
  main.classList.add('panel-main');
  const onKey = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.closest?.('input, textarea, select, audio') || document.querySelector('.overlay')) return;
    const i = tabs.findIndex(([k]) => k === current) + (e.key === 'ArrowRight' ? 1 : -1);
    switchTab(tabs[(i + tabs.length) % tabs.length][0]);
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  // ---- Çay ocağı ayrımı: görevli yalnızca kendi ocağının sipariş ve çağrılarını görür ----
  // Ocağı seçilmemiş kişi ya da görevli herkesi kapsar (sunucudaki bildirim kuralıyla aynı). Yönetici hepsini görür.
  let dead = false;
  let myStation = '';
  let stationNames = DEFAULT_STATIONS;
  let userStation = {}; // userId -> ocak
  const memberUser = {}; // oturum uid -> userId (çağrıyı yapan kişi)
  const visibleUser = (userId, stored) => {
    if (!session.isStaff || !stationNames.includes(myStation)) return true;
    const theirs = stored ?? userStation[userId]; // eski kayıtlarda ocak yazılı değil
    return !stationNames.includes(theirs) || theirs === myStation;
  };
  const mineOrder = (o) => visibleUser(o.userId, o.station);
  const mineCall = (c) => visibleUser(memberUser[c.ownerUid || c.id], c.station);
  const resolveCallers = async (list) => {
    if (!session.isStaff) return;
    const uids = [...new Set(list.map((c) => c.ownerUid || c.id))].filter((u) => !(u in memberUser));
    await Promise.all(uids.map(async (u) => {
      try { memberUser[u] = (await getDoc(doc(db, 'members', u))).data()?.userId || ''; } catch (e) { console.warn(e); }
    }));
  };

  let stationSig = '';
  let stationReady = false;
  const stationUnsubs = [];
  const stationChanged = () => {
    const sig = JSON.stringify([myStation, stationNames, userStation]);
    if (sig === stationSig) return;
    stationSig = sig;
    if (!stationReady) return;
    beat();
    todayOrders = rawToday.filter(mineOrder);
    openCalls = rawCalls.filter(mineCall);
    renderTabs();
    renderCalls();
    mountTab();
  };
  const watchFirst = (ref, apply) => new Promise((resolve) => {
    stationUnsubs.push(onSnapshot(ref, (s) => { apply(s); stationChanged(); resolve(); }, (e) => { console.warn(e); resolve(); }));
  });
  const stationLoaded = session.isStaff ? Promise.all([
    watchFirst(doc(db, 'staff', session.user.uid), (s) => { myStation = s.data()?.station || ''; }),
    watchFirst(doc(db, 'settings', 'app'), (s) => { const l = s.data()?.stations; stationNames = Array.isArray(l) ? l : DEFAULT_STATIONS; }),
    watchFirst(collection(db, 'users'), (snap) => { userStation = Object.fromEntries(snap.docs.map((d) => [d.id, d.data().station || ''])); })
  ]) : Promise.resolve();

  // ---- Görevli varlığı ----
  let presence = [];
  let staffAll = null; // yönetici: görevli kayıtları (ocak bilgisi için)
  let people = null; // yönetici: kişiler
  let presLoaded = false;
  const renderPresence = () => {
    if (!presLoaded || !staffAll || !people) return; // veriler gelmeden yanlış uyarı gösterme
    const openRows = presence.filter(presenceOpen);
    const names = (list) => list.map((p) => p.name).sort((a, b) => String(a).localeCompare(String(b), 'tr')).join(', ');
    const row = (ok, text) => h('div', { class: 'presence' + (ok ? '' : ' none') }, text);
    const ocakOf = (p) => { const o = staffAll.find((x) => x.id === p.id)?.station; return stationNames.includes(o) ? o : ''; };
    // Her ocak kendi satırında; ocağı seçilmemiş görevli bütün ocaklara bakar
    const used = stationNames.filter((n) => people.some((u) => u.station === n) || staffAll.some((x) => x.active !== false && x.station === n));
    if (!used.length) {
      presBox.replaceChildren(row(openRows.length, openRows.length ? `Uygulamayı açık tutan görevli: ${names(openRows)}` : 'Şu an uygulaması açık görevli yok'));
      return;
    }
    presBox.replaceChildren(...used.map((n) => {
      const here = openRows.filter((p) => { const o = ocakOf(p); return !o || o === n; });
      return row(here.length, here.length ? `${n}: açık (${names(here)})` : `${n}: açık görevli yok`);
    }));
  };
  if (session.isAdmin) {
    stationUnsubs.push(
      onSnapshot(collection(db, 'staff'), (snap) => { staffAll = snap.docs.map(dataOf); renderPresence(); }, () => {}),
      onSnapshot(collection(db, 'users'), (snap) => { people = snap.docs.map(dataOf); renderPresence(); }, () => {}),
      onSnapshot(doc(db, 'settings', 'app'), (s) => { const l = s.data()?.stations; stationNames = Array.isArray(l) ? l : DEFAULT_STATIONS; renderPresence(); }, () => {}));
  }
  const beat = () => {
    if (!session.isStaff || !session.user) return;
    setDoc(doc(db, 'presence', session.user.uid), {
      name: session.staffName || 'Görevli', visible: document.visibilityState === 'visible', lastSeen: serverTimestamp()
    }).catch(() => {});
    if (!stationReady) return; // ocak bilgisi gelmeden yanlış ocak yazılmasın
    setDoc(doc(db, 'stationStatus', session.user.uid), {
      station: myStation, visible: document.visibilityState === 'visible', lastSeen: serverTimestamp()
    }).catch(() => {});
  };
  const unsubPresence = session.isAdmin
    ? onSnapshot(collection(db, 'presence'), (snap) => { presence = snap.docs.map(dataOf); presLoaded = true; renderPresence(); }, () => {})
    : () => {};
  const presTimer = setInterval(() => { if (session.isStaff) beat(); else if (session.isAdmin) renderPresence(); }, session.isAdmin ? 30000 : 60000);

  // ---- Arka plan bildirimi (ekran kapalıyken de sipariş/çağrı uyarısı) ----
  function renderPush() {
    const sup = pushSupport();
    if (sup === 'not-configured' || sup === 'unsupported') { pushBox.replaceChildren(); return; }
    if (sup === 'need-install') {
      pushBox.replaceChildren(h('div', { class: 'alert warn' }, 'iPhone\'da ekran kapalıyken bildirim için: Safari\'de Paylaş → "Ana Ekrana Ekle", sonra uygulamayı ana ekrandan açıp giriş yapın.'));
      return;
    }
    if (pushPermission() === 'granted' && hasToken()) { pushBox.replaceChildren(); return; }
    if (pushPermission() === 'denied') {
      pushBox.replaceChildren(h('div', { class: 'alert warn' }, 'Bildirim izni engelli. Tarayıcı/telefon ayarlarından bu site için bildirime izin verin, sonra sayfayı yenileyin.'));
      return;
    }
    const btn = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      btn.disabled = true;
      try { await enablePush(); toast('Bildirimler açıldı: ekran kapalıyken de uyarılacaksınız', 'ok', 4000); } catch (e) {
        if (e.code !== 'push/denied') errToast(e);
      }
      renderPush();
    } }, 'Bildirimleri aç');
    pushBox.replaceChildren(h('div', { class: 'alert warn', style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
      h('span', { style: { flex: '1 1 220px' } }, 'Telefon ekranı kapalıyken de yeni sipariş bildirimi almak için bildirimleri açın.'), btn));
  }
  renderPush();
  refreshPush().then(renderPush).catch((e) => console.warn('Bildirim jetonu yenilenemedi', e));

  // ---- Personel çağrıları (müşteri "Personel çağır" dediğinde zil + kısa mesaj) ----
  const CALL_STALE = 3 * 60 * 60 * 1000; // 3 saatten eski cevapsız çağrılar ne çalar ne gösterilir
  let openCalls = [];
  let rawCalls = [];
  let callChain = Promise.resolve();
  let firstCalls = true;
  let unsubCalls = null;
  const callSubs = new Set();

  // Siparişler sekmesinde çağrılar kart olarak görünür; üstteki kırmızı şerit yalnızca diğer sekmelerde
  const paintCallBox = () => { callBox.style.display = current === 'orders' ? 'none' : ''; };

  function renderCalls() {
    paintCallBox();
    callSubs.forEach((cb) => cb());
    callBox.replaceChildren(...openCalls.map((c) => h('div', { class: 'call-row' },
      h('div', { class: 'call-txt' },
        h('b', {}, h('span', { class: 'bell' }, ic('bell', 26)), ` ${c.name}${c.qrName ? ' · ' + c.qrName : ''}`),
        c.message ? h('div', { class: 'call-msg' }, c.message) : null,
        h('small', {}, `${fmtTime(c.createdAt)} · ${durText(minutesBetween(c.createdAt, new Date()))} önce`)),
      h('button', { class: 'btn sm', type: 'button', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await answerCall(c.id, session.isAdmin ? 'Yönetici' : session.staffName, c.logId); } catch (err) { errToast(err); e.currentTarget.disabled = false; }
      } }, ic('check'), ' İlgilendim'))));
  }

  function startCalls() {
    unsubCalls = onSnapshot(query(collection(db, 'calls'), where('status', '==', 'open')), (snap) => {
      const all = snap.docs.map(dataOf);
      const changed = snap.docChanges()
        .filter((ch) => (ch.type === 'added' || ch.type === 'modified') && !ch.doc.metadata.hasPendingWrites)
        .map((ch) => dataOf(ch.doc));
      callChain = callChain.then(async () => {
        await resolveCallers(all);
        if (dead) return;
        const now = Date.now();
        const fresh = (c) => now - (toDate(c.createdAt)?.getTime() ?? now) < CALL_STALE;
        rawCalls = all.filter(fresh)
          .sort((a, b) => (toDate(a.createdAt)?.getTime() ?? 0) - (toDate(b.createdAt)?.getTime() ?? 0));
        openCalls = rawCalls.filter(mineCall);
        let ring = firstCalls && openCalls.length > 0;
        if (!firstCalls) {
          for (const c of changed.filter(mineCall)) {
            toast(h('span', {}, ic('bell', 22), ` Personel çağrısı: ${c.name}${c.message ? ' — ' + c.message : ''}`), 'new', 8000);
            ring = true;
          }
        }
        firstCalls = false;
        if (ring && soundOn()) callAlarm();
        renderCalls();
      }).catch((e) => console.warn(e));
    }, errToast);
  }

  const P = {
    today: () => today,
    getToday: () => todayOrders,
    watchToday(cb) { subs.add(cb); return () => subs.delete(cb); },
    openCalls: () => openCalls,
    watchCalls(cb) { callSubs.add(cb); return () => callSubs.delete(cb); },
    paintCallBox: () => paintCallBox(),
    mineOrder,
    mineCall,
    resolveCallers
  };

  function newCount() { return todayOrders.filter((o) => o.status === 'new').length; }

  function renderBanner() {
    const n = newCount();
    banner.classList.toggle('hidden', n === 0);
    banner.replaceChildren(ic('alert'), ` ${n} yeni sipariş bekliyor`);
  }

  // Yanıt bekleyen öneri/sorun sayısı (yalnızca yönetici)
  let openReports = 0;
  const unsubReports = session.isAdmin
    ? onSnapshot(query(collection(db, 'feedback'), orderBy('createdAt', 'desc'), limit(100)), (s) => { openReports = s.docs.filter((d) => !d.data().reply).length; renderTabs(); }, (e) => console.warn(e))
    : () => {};
  // Görevli de duyuruları görsün
  const news = session.isAdmin ? null : newsBar();

  if (news) body.before(news.el);

  function renderTabs() {
    const n = newCount();
    renderBanner();
    const buttons = tabs.map(([k, label, icn]) => h('button', {
      class: 'tab' + (k === 'alerts' ? ' tab-red' : '') + (k === current ? ' on' : ''),
      onclick: () => switchTab(k)
    }, ic(icn), ' ' + label, k === 'orders' && n > 0 ? h('span', { class: 'cnt' }, n) : null,
      k === 'feedback' && openReports > 0 ? h('span', { class: 'cnt' }, openReports) : null));
    buttons.splice(1, 0, chatTab); // Sohbet, balonu görünsün diye Siparişler'in yanında
    tabsBar.replaceChildren(...buttons,
      ...(session.isAdmin ? [] : [
        h('span', { class: 'muted', style: { alignSelf: 'center', padding: '0 10px', whiteSpace: 'nowrap' } },
          staffIcon(session.staffGender), ` ${session.staffName}`),
        h('button', { class: 'tab', onclick: async () => {
          const np = prompt('Yeni şifreniz (en az 6 karakter):');
          if (np == null) return;
          if (np.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
          try { await updatePassword(auth.currentUser, np); toast('Şifre değiştirildi', 'ok'); } catch (e) {
            if (e.code === 'auth/requires-recent-login') toast('Çıkış yapıp tekrar girin, sonra yeniden deneyin', 'err', 5000);
            else errToast(e);
          }
        } }, ic('key'), ' Şifremi değiştir'),
        h('button', { class: 'tab', onclick: async () => {
          try { await dropPresence(); await releasePush(); await signOut(auth); } catch (e) { errToast(e); }
        } }, ic('out'), ' Çıkış')]));
  }

  function switchTab(k) {
    current = k;
    history.replaceState(null, '', '#/admin/' + k);
    renderTabs();
    mountTab();
  }

  function mountTab() {
    if (tabCleanup) { try { tabCleanup(); } catch (e) { console.error(e); } tabCleanup = null; }
    body.replaceChildren();
    const fn = { orders: ordersTab, menu: menuTab, users: usersTab, reports: reportsTab, staff: staffTab, press: pressTab, calendar: calendarTab, news: newsTab, feedback: feedbackTab, settings: settingsTab, calls: callsTab, alerts: alertsTab, lunch: session.isAdmin ? lunchTab : staffLunchTab }[current];
    tabCleanup = fn(body, P) || null;
  }

  // Bugünün siparişlerini her zaman dinle (yeni sipariş sesi için)
  let rawToday = [];
  function startToday() {
    if (unsubToday) unsubToday();
    firstSnap = true;
    unsubToday = onSnapshot(query(collection(db, 'orders'), where('dayKey', '==', today)), (snap) => {
      const oldReplies = new Map(rawToday.map((o) => [o.id, o.customerReply || '']));
      rawToday = snap.docs.map(dataOf);
      // Görevli notuna yanıt gelince haber ver
      if (!firstSnap) {
        for (const o of rawToday.filter(mineOrder)) {
          if (o.customerReply && oldReplies.has(o.id) && oldReplies.get(o.id) !== o.customerReply) {
            toast(h('span', {}, ic('chat'), ` #${o.number} ${o.name}: ${o.customerReply}`), 'new', 8000);
            if (soundOn()) orderAlarm();
          }
        }
      }
      todayOrders = rawToday.filter(mineOrder);
      if (!firstSnap) {
        for (const ch of snap.docChanges()) {
          if (ch.type === 'added' && !ch.doc.metadata.hasPendingWrites) {
            const o = dataOf(ch.doc);
            if (o.status === 'new' && mineOrder(o)) {
              toast(h('span', {}, ic('alert'), ` Yeni sipariş #${o.number} — ${o.name}`), 'new', 6000);
              if (soundOn()) orderAlarm();
            }
          }
        }
      }
      firstSnap = false;
      renderTabs();
      subs.forEach((f) => f(todayOrders));
    }, errToast);
  }

  // Gece yarısı geçişi
  const dayTimer = setInterval(() => {
    const k = dayKey();
    if (k !== today) { today = k; rawToday = []; todayOrders = []; if (stationReady) startToday(); subs.forEach((f) => f([])); }
  }, 60000);

  // Tekrarlayan alarm: "Yeni" durumda bekleyen sipariş varken her 30 saniyede bir ses çalar.
  // Sekme başlığı: bekleyen yeni sipariş varken "🔔 (2) Yeni sipariş" ile asıl başlık arasında gidip gelir.
  const baseTitle = document.title;
  let flip = false;
  const titleTimer = setInterval(() => {
    const n = newCount();
    const calls = openCalls.length;
    const replies = todayOrders.filter(unseenReply).length;
    if (calls > 0 || n > 0 || replies > 0) {
      flip = !flip;
      const alert = calls > 0 ? `Personel çağrısı${calls > 1 ? ` (${calls})` : ''}` : n > 0 ? `(${n}) Yeni sipariş` : `(${replies}) Yeni yanıt`;
      document.title = flip ? alert : baseTitle;
    } else { document.title = baseTitle; }
  }, 1000);

  // 10 dakikayı geçen (henüz hazır olmayan) siparişler; kart üzerindeki "Gecikti" ile aynı ölçü
  const isLate = (o) => (o.status === 'new' || o.status === 'preparing') && minutesBetween(o.createdAt, new Date()) >= 10;
  const alarmTimer = setInterval(() => {
    // Sesli okuma açıksa geciken siparişler için zil çalmaz; aşağıda konuşmayla bildirilir
    const ring = todayOrders.some((o) => o.status === 'new' && !(speechOn() && isLate(o)));
    if (soundOn() && (ring || todayOrders.some(unseenReply))) orderAlarm();
  }, 30000);
  // Yeni geciken sipariş hemen, süren gecikmeler 2 dakikada bir okunur
  let announced = new Set(), spokenAt = 0;
  const speechTimer = setInterval(() => {
    if (!soundOn() || !speechOn()) return;
    const late = todayOrders.filter(isLate).sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
    if (!late.length || (late.every((o) => announced.has(o.id)) && Date.now() - spokenAt < 120000)) return;
    announced = new Set(late.map((o) => o.id));
    spokenAt = Date.now();
    const o = late[0];
    const min = Math.floor(minutesBetween(o.createdAt, new Date()));
    const drinks = (o.items || []).map((i) => `${i.qty} ${i.name}`).join(', ');
    speak(late.length === 1
      ? `Dikkat. ${o.name} için verilen sipariş ${min} dakikadır bekliyor. ${drinks}`
      : `Dikkat. ${late.length} sipariş gecikti. En uzun bekleyen ${o.name}, ${min} dakika.`);
  }, 15000);
  // Cevaplanmayan personel çağrısı varken zil her 20 saniyede bir tekrar çalar.
  const callTimer = setInterval(() => { renderCalls(); if (soundOn() && openCalls.length > 0) callAlarm(); }, 20000);

  // Panel açıkken ekran kararmasın (sipariş kaçmasın). Destek yoksa sessizce atlanır.
  let wake = null;
  const lockScreen = async () => {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wake) {
        wake = await navigator.wakeLock.request('screen');
        wake.addEventListener('release', () => { wake = null; });
      }
    } catch { /* yoksay */ }
  };
  const onVisible = () => { beat(); if (document.visibilityState === 'visible') lockScreen(); };
  document.addEventListener('visibilitychange', onVisible);
  lockScreen();

  removeOldAudio(); // önceki günlerin ses kayıtları
  beat();
  renderTabs();
  mountTab();
  // Siparişleri, ocak bilgisi geldikten sonra dinle (başka ocağın siparişi bir an bile görünmesin / çalmasın)
  stationLoaded.then(() => {
    if (dead) return;
    stationReady = true;
    beat();
    startToday();
    startCalls();
  });

  return () => {
    dead = true;
    main.classList.remove('panel-main');
    document.removeEventListener('keydown', onKey);
    unsubUnread();
    unsubReports();
    if (news) news.stop();
    stationUnsubs.forEach((u) => u());
    clearInterval(dayTimer);
    clearInterval(alarmTimer);
    clearInterval(speechTimer);
    clearInterval(callTimer);
    if (unsubCalls) unsubCalls();
    clearInterval(titleTimer);
    clearInterval(presTimer);
    if (activeUsers) activeUsers.stop();
    unsubPresence();
    document.title = baseTitle;
    document.removeEventListener('visibilitychange', onVisible);
    if (wake) { wake.release().catch(() => {}); wake = null; }
    if (unsubToday) unsubToday();
    if (tabCleanup) tabCleanup();
  };
}

// ============================================================
//  SİPARİŞLER
// ============================================================
const wideScreen = window.matchMedia('(min-width: 1000px)');

function ordersTab(box, P) {
  let date = P.today();
  let filter = 'active';
  let orders = P.getToday();
  let unsub = null;
  let fresh = new Set();
  let seen = new Set(orders.map((o) => o.id));
  let photos = {}; // userId -> fotoğraf (kişiler koleksiyonundan canlı)
  let calls = []; // seçili günün personel çağrıları (callLog)
  let unsubLog = null;
  setTimeout(() => P.paintCallBox(), 0);

  const dateInput = h('input', { class: 'input', type: 'date', value: date, max: P.today(),
    onchange: () => { date = dateInput.value || P.today(); subscribe(); } });
  const soundBtn = h('button', { class: 'btn sm ghost', onclick: () => {
    unlockAudio(); setSound(!soundOn()); paintSound();
    if (soundOn()) orderAlarm();
  } });
  const paintSound = () => { soundBtn.replaceChildren(ic(soundOn() ? 'alert' : 'mute'), soundOn() ? ' Ses açık' : ' Ses kapalı'); };
  paintSound();
  const dayNote = h('div', { class: 'daynote' });
  const paintDay = () => {
    const isToday = date === P.today();
    dayNote.className = 'daynote' + (isToday ? '' : ' past');
    dayNote.replaceChildren(...(isToday ? [`Bugün · ${fmtDay(date)}`] : [ic('warn'), ` Geçmiş gün: ${fmtDay(date)}`]));
  };
  const filters = h('div', { class: 'chips' });
  const summary = h('div');
  const list = h('div', { class: 'board' });
  // Görülmemiş yanıt varsa listenin üstünde yanıp sönen şerit; dokununca o siparişe gider
  const replyBanner = h('button', { type: 'button', class: 'reply-banner', hidden: true, onclick: () => {
    filter = 'active'; render();
    list.querySelector('.reply-alert')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } });

  box.append(
    h('div', { class: 'toolbar' },
      h('button', { class: 'btn sm ghost', onclick: () => { date = P.today(); dateInput.value = date; subscribe(); } }, 'Bugün'),
      dateInput, soundBtn,
      document.fullscreenEnabled ? h('button', { class: 'btn sm ghost desk-only', type: 'button', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()) }, ' ⛶ Tam ekran') : null,
      h('button', { class: 'btn sm ghost', type: 'button', onclick: soundSettingsModal }, ic('gear'), ' Ses ayarı'),
      session.isAdmin ? h('button', { class: 'btn sm ghost', style: { color: 'var(--err)' }, onclick: clearDay }, ic('trash'), ' Günü temizle') : null),
    dayNote, replyBanner, filters, summary, list);
  paintDay();

  // Deneme kayıtları için: seçili günün tüm siparişlerini siler (yalnızca yönetici).
  async function clearDay() {
    const n = orders.length;
    if (!n) { toast('Bu günde silinecek sipariş yok', 'ok'); return; }
    if (!confirm(`${fmtDay(date)} gününün ${n} siparişi KALICI olarak silinecek.\nBu işlem geri alınamaz. Devam edilsin mi?`)) return;
    const typed = prompt('Onaylamak için SİL yazın:');
    if (!typed || typed.trim().toLocaleUpperCase('tr') !== 'SİL') { toast('Vazgeçildi'); return; }
    try {
      for (let i = 0; i < orders.length; i += 400) {
        const batch = writeBatch(db);
        orders.slice(i, i + 400).forEach((o) => batch.delete(doc(db, 'orders', o.id)));
        await batch.commit();
      }
      orders.filter((o) => o.voice).forEach((o) => removeAudio(o.id));
      // Sipariş numarası yeniden 1'den başlasın
      try { await deleteDoc(doc(db, 'counters', date)); } catch (e) { console.warn(e); }
      toast(`${n} sipariş silindi`, 'ok');
    } catch (e) { errToast(e); }
  }

  const FILTERS = [['active', 'Aktif'], ['new', 'Yeni'], ['preparing', 'Hazırlanıyor'], ['ready', 'Hazır'], ['delivered', 'Teslim'], ['cancelled', 'İptal'], ['all', 'Tümü']];

  function matches(o) {
    if (filter === 'all') return true;
    if (filter === 'active') return OPEN_STATUSES.includes(o.status);
    return o.status === filter;
  }

  // Yanıt bekleyen çağrı: /calls belgesi hâlâ açık ve bu kayda bağlı olan
  const liveCall = (c) => P.openCalls().find((x) => x.logId === c.id);
  function callMatches(c, k) {
    if (k === 'all') return true;
    if (k === 'active' || k === 'new') return !!liveCall(c);
    if (k === 'delivered') return c.status === 'done';
    return k === 'cancelled' && c.status === 'cancelled';
  }

  function replyModal(c, callId) {
    const input = h('input', { class: 'input', maxlength: '100', placeholder: 'Yanıtınız…', value: c.reply || '' });
    const save = async (text) => {
      if (!text.trim()) return;
      try {
        await replyCall(callId, text, session.isAdmin ? 'Yönetici' : session.staffName, c.id);
        close(); toast('Yanıt gönderildi', 'ok');
      } catch (e) { errToast(e); }
    };
    const close = modal(`${c.name} · yanıt yaz`, h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save(input.value); } },
      h('div', { class: 'chips' }, ['Geliyorum', '5 dakikaya oradayım', 'Biraz gecikeceğim'].map((t) => h('button', { class: 'chip', type: 'button', onclick: () => save(t) }, t))),
      input,
      h('button', { class: 'btn big', type: 'submit' }, 'Yanıtı gönder')));
  }

  function callCard(c) {
    const live = liveCall(c);
    const state = live ? 'Bekliyor' : c.status === 'done' ? 'İlgilenildi' : c.status === 'cancelled' ? 'İptal' : 'Cevapsız';
    return h('article', { class: 'order call' + (live ? ' s-new alert-new' : c.status === 'done' ? ' s-delivered' : ' s-cancelled') },
      h('div', { class: 'order-top' },
        ic('bell', 36),
        h('span', { class: 'order-no' }, 'Çağrı'),
        h('strong', {}, c.name),
        h('span', { class: 'order-time' }, fmtTime(c.createdAt))),
      h('ul', { class: 'items' }, h('li', {}, c.message || 'Personel çağırıyor')),
      c.reply ? h('div', { class: 'note' }, ic('note'), ` ${c.repliedBy ? c.repliedBy + ': ' : ''}${c.reply}`) : null,
      h('div', { class: 'meta' },
        h('span', { class: 'status' }, state),
        live ? h('span', { class: 'wait' }, ic('clock'), ` ${durText(minutesBetween(c.createdAt, new Date()))} önce`) : null,
        c.status === 'done' && c.handledBy ? h('span', {}, `${c.handledBy} · ${fmtTime(c.handledAt)}`) : null),
      live ? h('div', { class: 'actions' },
        h('button', { class: 'btn next ok', type: 'button', onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { await answerCall(live.id, session.isAdmin ? 'Yönetici' : session.staffName, c.id); } catch (err) { errToast(err); render(); }
        } }, ic('check'), ' İlgilendim'),
        h('button', { class: 'btn', type: 'button', style: { flex: '1 1 100%' }, onclick: () => replyModal(c, live.id) }, ic('note'), ' Yanıt yaz')) : null);
  }

  function paintReplyBanner() {
    const waiting = date === P.today() ? orders.filter(unseenReply) : [];
    replyBanner.hidden = !waiting.length;
    if (waiting.length) replyBanner.replaceChildren(ic('chat', 24), ` ${waiting.length} yeni yanıt: ${waiting.map((o) => o.name).join(', ')}`);
  }

  function render() {
    paintReplyBanner();
    // Geniş ekranda Yeni / Hazırlanıyor / Hazır zaten sütun olduğu için düğmeleri gösterilmez
    const wide = wideScreen.matches;
    if (wide && ['new', 'preparing', 'ready'].includes(filter)) filter = 'active';
    const shownFilters = wide ? [['active', 'Pano'], ['delivered', 'Teslim edilen'], ['cancelled', 'İptal'], ['all', 'Tümü']] : FILTERS;
    filters.replaceChildren(...shownFilters.map(([k, label]) => {
      const n = orders.filter((o) => (k === 'all' ? true : k === 'active' ? OPEN_STATUSES.includes(o.status) : o.status === k)).length
        + calls.filter((c) => callMatches(c, k)).length;
      return h('button', { class: `chip f-${k}` + (k === filter ? ' on' : ''), onclick: () => { filter = k; render(); } }, label, h('span', { class: 'n' }, n));
    }));
    const isNew = (x) => (x.items ? x.status === 'new' : !!liveCall(x));
    const shown = [...orders.filter(matches), ...calls.filter((c) => callMatches(c, filter))].sort((a, b) => {
      const na = isNew(a) ? 0 : 1, nb = isNew(b) ? 0 : 1;
      if (na !== nb) return na - nb; // yeni siparişler her zaman en üstte
      const ta = a.createdAt?.toMillis?.() ?? 0, tb = b.createdAt?.toMillis?.() ?? 0;
      return filter === 'active' || na === 0 ? ta - tb : tb - ta;
    });
    const card = (x) => (x.items ? orderCard(x) : callCard(x));
    // Geniş ekranda "Aktif" görünümü üç sütun: Yeni (çağrılar dahil), Hazırlanıyor, Hazır
    const columns = wideScreen.matches && filter === 'active';
    list.classList.toggle('kanban', columns);
    if (columns) {
      list.replaceChildren(...[['new', 'Yeni'], ['preparing', 'Hazırlanıyor'], ['ready', 'Hazır']].map(([st, title]) => {
        const items = shown.filter((x) => (x.items ? x.status === st : st === 'new'));
        return h('section', { class: `col col-${st}` }, h('h3', {}, ic(st === 'new' ? 'alert' : st === 'preparing' ? 'clock' : 'check'), ` ${title} (${items.length})`),
          ...(items.length ? items.map(card) : [h('div', { class: 'empty' }, 'Boş')]));
      }));
    } else {
      list.replaceChildren(...(shown.length ? shown.map(card) : [h('div', { class: 'empty' }, 'Bu görünümde sipariş ya da çağrı yok.')]));
    }
    renderSummary();
  }

  // Hazırlanacak (yeni + hazırlanıyor) siparişlerin içecek bazında toplamı: ocakta tek seferde hazırlamak için.
  function renderSummary() {
    const m = new Map();
    let total = 0;
    for (const o of orders) {
      if (o.status !== 'new' && o.status !== 'preparing') continue;
      for (const it of o.items || []) {
        const q = Number(it.qty) || 0;
        const r = m.get(it.name) || { qty: 0, opts: new Map() };
        r.qty += q; total += q;
        if (it.option) r.opts.set(it.option, (r.opts.get(it.option) || 0) + q);
        m.set(it.name, r);
      }
    }
    if (!m.size) { summary.replaceChildren(); return; }
    const rows = [...m.entries()].sort((a, b) => b[1].qty - a[1].qty);
    summary.replaceChildren(h('div', { class: 'sum-card' },
      h('div', { class: 'sum-title' }, ic('calc'), ` Hazırlanacak toplam: ${total} içecek`),
      h('div', { class: 'sum-list' }, rows.map(([name, r]) => h('div', { class: 'sum-item' },
        h('b', {}, `${r.qty} × ${name}`),
        r.opts.size ? h('span', { class: 'sum-opts' }, [...r.opts].map(([k, v]) => `${k} ×${v}`).join(' · ')) : null)))));
  }

  // Görevliden kişiye yazılı geri bildirim
  function noteModal(o) {
    const input = h('textarea', { class: 'input', rows: '3', maxlength: '200', placeholder: 'Örn: 5 dakikaya getiriyorum' });
    input.value = o.staffNote || '';
    const save = async (text) => {
      try {
        await setStaffNote(o.id, text);
        close();
        toast(text ? 'Not gönderildi' : 'Not silindi', 'ok');
      } catch (e) { errToast(e); }
    };
    const close = modal(`#${o.number} · ${o.name}`, h('div', { class: 'stack' },
      h('div', { class: 'muted' }, 'Not, siparişi veren kişinin ekranında görünür.'),
      input,
      h('button', { class: 'btn big ok', type: 'button', onclick: () => {
        const text = input.value.trim();
        if (!text) { toast('Önce notu yazın', 'err'); return; }
        save(text);
      } }, ic('check'), ' Gönder'),
      o.staffNote ? h('button', { class: 'btn ghost', type: 'button', onclick: () => save('') }, 'Notu sil') : null));
    input.focus();
  }

  function orderCard(o) {
    const idx = FLOW.indexOf(o.status);
    const next = idx >= 0 ? FLOW[idx + 1] : null;
    const prep = minutesBetween(o.createdAt, o.times?.ready);
    const waiting = OPEN_STATUSES.includes(o.status) ? minutesBetween(o.createdAt, new Date()) : null;
    const go = (st) => async () => {
      try { await setOrderStatus(o.id, st, session.isAdmin ? 'Yönetici' : session.staffName || 'Görevli'); } catch (e) { errToast(e); }
    };
    const late = (o.status === 'new' || o.status === 'preparing') && waiting != null && waiting >= 10;
    return h('article', { class: `order s-${o.status}` + (fresh.has(o.id) ? ' fresh' : '') + (late ? ' late' : '') + (o.status === 'new' ? ' alert-new' : '') + (unseenReply(o) ? ' reply-alert' : '') },
      h('div', { class: 'order-top' },
        o.status === 'new' ? h('span', { class: 'new-badge' }, 'YENİ') : null,
        avatar(o.name, o.customerType === 'user' ? photos[o.userId] : '', 40),
        h('span', { class: 'order-no' }, '#' + o.number),
        h('strong', {}, o.name),
        h('span', { class: 'order-time' }, fmtTime(o.createdAt))),
      h('ul', { class: 'items' }, (o.items || []).map((i) => h('li', {}, h('b', {}, `${i.qty} ×`), ' ', i.name,
        i.option ? h('span', { class: 'opt-txt' }, ` (${i.option})`) : null))),
      o.voice ? voicePlayer(o) : null,
      o.note ? h('div', { class: 'note' }, ic('note'), ' ' + o.note) : null,
      o.staffNote ? h('div', { class: 'staff-note' }, `Görevli notu: ${o.staffNote}`) : null,
      unseenReply(o) ? h('div', { class: 'reply-new' },
        h('div', {}, h('b', {}, 'YENİ YANIT'), h('div', {}, o.customerReply)),
        h('button', { type: 'button', class: 'btn sm', onclick: async (e) => {
          e.currentTarget.disabled = true;
          try { await setReplySeen(o.id, o.customerReply); } catch (err) { errToast(err); render(); }
        } }, ic('check'), ' Gördüm'))
        : o.customerReply ? h('div', { class: 'note' }, ic('chat'), ` Kişinin yanıtı: ${o.customerReply}`) : null,
      closedText(o) ? h('div', { class: 'muted small' }, closedText(o)) : null,
      h('div', { class: 'meta' },
        h('span', { class: `status s-${o.status}` }, STATUS[o.status].label),
        late ? h('span', { class: 'late-tag' }, ic('warn'), ' Gecikti') : null,
        waiting != null ? h('span', {
          class: 'wait' + ((o.status === 'new' || o.status === 'preparing')
            ? (waiting >= 10 ? ' wait-late' : waiting >= 5 ? ' wait-warn' : ' wait-ok') : '')
        }, ic('clock'), ` ${durText(waiting)} önce`) : null,
        prep != null && o.status !== 'cancelled' ? h('span', {}, `Hazırlık süresi: ${durText(prep)}`) : null),
      h('div', { class: 'actions' },
        next ? h('button', { class: 'btn next' + (next === 'ready' || next === 'delivered' ? ' ok' : ''), onclick: go(next) },
          ic(next === 'preparing' ? 'play' : next === 'ready' ? 'check' : 'box'), next === 'preparing' ? ' Hazırlamaya başla' : next === 'ready' ? ' Hazır' : ' Teslim edildi') : null,
        ...Object.keys(STATUS).filter((s) => s !== o.status && s !== next).map((s) => h('button', {
          class: 'mini' + (s === 'cancelled' ? ' danger' : ''),
          onclick: s === 'cancelled'
            ? () => { if (confirm(`#${o.number} numaralı siparişi iptal etmek istiyor musunuz?`)) go('cancelled')(); }
            : go(s)
        }, STATUS[s].short)),
        h('button', { class: 'mini', onclick: () => noteModal(o) }, ic('edit'), o.staffNote ? ' Notu değiştir' : ' Not yaz'),
        session.isAdmin ? h('button', {
          class: 'mini danger', title: 'Kalıcı olarak sil',
          onclick: async () => {
            if (!confirm(`#${o.number} numaralı sipariş (${o.name}) KALICI olarak silinsin mi?\nBu işlem geri alınamaz.`)) return;
            try { await deleteDoc(doc(db, 'orders', o.id)); if (o.voice) removeAudio(o.id); toast('Sipariş silindi', 'ok'); } catch (e) { errToast(e); }
          }
        }, ic('trash'), ' Sil') : null));
  }

  function setOrders(list) {
    // Yeni gelenleri kısa süre vurgula
    fresh = new Set(list.filter((o) => !seen.has(o.id) && seen.size > 0).map((o) => o.id));
    list.forEach((o) => seen.add(o.id));
    orders = list;
    render();
    if (fresh.size) setTimeout(() => { fresh = new Set(); }, 4000);
  }

  function subscribe() {
    paintDay();
    if (unsub) { unsub(); unsub = null; }
    seen = new Set();
    if (unsubLog) unsubLog();
    calls = [];
    unsubLog = onSnapshot(query(collection(db, 'callLog'), where('dayKey', '==', date)), (snap) => {
      const all = snap.docs.map(dataOf);
      const day = date;
      P.resolveCallers(all).then(() => { if (day === date) { calls = all.filter(P.mineCall); render(); } });
    }, errToast);
    if (date === P.today()) {
      orders = P.getToday(); seen = new Set(orders.map((o) => o.id)); render();
      unsub = P.watchToday(setOrders);
    } else {
      orders = []; render();
      unsub = onSnapshot(query(collection(db, 'orders'), where('dayKey', '==', date)), (snap) => {
        orders = snap.docs.map(dataOf).filter(P.mineOrder); render();
      }, errToast);
    }
  }

  const unsubOpen = P.watchCalls(render);
  wideScreen.addEventListener('change', render);
  subscribe();
  const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
    const next = {};
    snap.docs.forEach((d) => { next[d.id] = d.data().photo || ''; });
    // Yalnızca fotoğraf gerçekten değiştiyse yeniden çiz (büyük görseller her seferinde çözülmesin)
    const sig = (m) => Object.keys(m).sort().map((k) => `${k}:${m[k].length}:${m[k].slice(-24)}`).join('|');
    const changed = sig(next) !== sig(photos);
    photos = next;
    if (changed) render();
  }, () => {});
  // Geçen süreleri güncel tut: yalnızca açık (bekleyen) sipariş varken yeniden çiz
  const tick = setInterval(() => { if (P.openCalls().length || orders.some((o) => OPEN_STATUSES.includes(o.status))) render(); }, 30000);
  return () => { clearInterval(tick); wideScreen.removeEventListener('change', render); if (unsub) unsub(); if (unsubLog) unsubLog(); unsubOpen(); unsubUsers(); setTimeout(() => P.paintCallBox(), 0); };
}

// ============================================================
//  MENÜ
// ============================================================
function menuTab(box) {
  const list = h('div');
  let drinks = [];
  let waitingBy = {}; // içecekId -> bekleyen kişi sayısı
  let people = [];
  const head = h('div', { class: 'toolbar' },
    h('button', { class: 'btn', onclick: () => drinkForm(null, drinks) }, '+ Yeni içecek'));
  box.append(head, list);

  function render() {
    if (!drinks.length) {
      list.replaceChildren(h('div', { class: 'card stack' },
        h('p', { style: { margin: 0 } }, 'Menü boş. Başlangıç menüsünü (çay, kahve ve diğer içecekler) tek dokunuşla yükleyebilirsiniz.'),
        h('button', { class: 'btn', onclick: seed }, ic('download'), ' Başlangıç menüsünü yükle')));
      return;
    }
    const cats = [...new Set(drinks.map((d) => d.category || 'Diğer'))].sort((a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b, 'tr'));
    list.replaceChildren(...cats.flatMap((c) => [
      h('div', { class: 'group-title' }, c),
      h('div', { class: 'list' }, sortDrinks(drinks.filter((d) => (d.category || 'Diğer') === c)).map(row))
    ]));
  }

  function row(d) {
    const out = d.outOfStock === true;
    const waiting = waitingBy[d.id] || 0;
    return h('div', { class: 'item-row menu-row' + (d.active === false ? ' off' : '') },
      h('div', { class: 'ico' }, drinkArt(d, 44)),
      h('div', { class: 'txt' }, h('b', {}, d.name, out ? h('span', { class: 'stock-badge' }, 'Stokta yok') : null),
        h('span', { class: 'muted small' }, (d.optionChoices?.length ? `${d.optionLabel || 'Seçenek'}: ${d.optionChoices.join(', ')}` : 'Seçenek yok')),
        waiting ? h('span', { class: 'muted small' }, ic('alert'), ` ${waiting} kişi haber bekliyor`) : null,
        h('button', {
          class: 'who-sees' + (Array.isArray(d.visibleTo) ? ' some' : ''), type: 'button', title: 'Kimlerin menüsünde görünsün?',
          onclick: () => visibilityForm(d, people)
        }, ic('users'), Array.isArray(d.visibleTo) ? ` Görenler: ${d.visibleTo.filter((u) => people.some((p) => p.id === u)).length} kişi` : ' Görenler: Herkes')),
      h('button', {
        class: 'btn sm' + (out ? '' : ' ghost'), type: 'button', title: out ? 'Tekrar stokta' : 'Stokta yok olarak işaretle',
        onclick: async () => {
          try {
            await updateDoc(doc(db, 'drinks', d.id), { outOfStock: !out });
            if (out && waiting) toast(`Stokta olarak işaretlendi. ${waiting} kişi haber bekliyor: "Haber Ver" sekmesinden bildirin.`, 'ok', 6000);
          } catch (err) { errToast(err); }
        }
      }, out ? [ic('check'), ' Geldi'] : 'Stok yok'),
      h('label', { class: 'switch', title: 'Aktif / Pasif' },
        h('input', { type: 'checkbox', checked: d.active !== false, onchange: async (e) => {
          try { await updateDoc(doc(db, 'drinks', d.id), { active: e.target.checked }); } catch (err) { errToast(err); }
        } }), h('span', { class: 'slider' })),
      h('button', { class: 'icon-btn', 'aria-label': 'Düzenle', onclick: () => drinkForm(d, drinks) }, ic('edit', 20)),
      h('button', { class: 'icon-btn', 'aria-label': 'Sil', onclick: async () => {
        if (!confirm(`"${d.name}" menüden silinsin mi?\n(Geçici olarak kaldırmak için sağdaki anahtarla pasife alabilirsiniz.)`)) return;
        try { await deleteDoc(doc(db, 'drinks', d.id)); toast('Silindi', 'ok'); } catch (err) { errToast(err); }
      } }, ic('trash', 20)));
  }

  async function seed() {
    try {
      const batch = writeBatch(db);
      DEFAULT_DRINKS.forEach((d, i) => {
        batch.set(doc(collection(db, 'drinks')), {
          name: d.name, category: d.category, icon: d.icon || '', imageUrl: '', description: '',
          optionLabel: d.optionLabel || '', optionChoices: d.optionChoices || [], active: true, order: i + 1
        });
      });
      await batch.commit();
      toast('Başlangıç menüsü yüklendi', 'ok');
    } catch (e) { errToast(e); }
  }

  const unsub = onSnapshot(collection(db, 'drinks'), (snap) => { drinks = snap.docs.map(dataOf); render(); }, errToast);
  const unsubWait = onSnapshot(query(collection(db, 'stockAlerts'), where('status', '==', 'waiting')), (snap) => {
    waitingBy = {};
    snap.docs.forEach((x) => { const k = x.data().drinkId; waitingBy[k] = (waitingBy[k] || 0) + 1; });
    render();
  }, () => {});
  const unsubPeople = onSnapshot(collection(db, 'users'), (snap) => { people = snap.docs.map(dataOf).filter((p) => !p.id.startsWith('yonetici-')); render(); }, errToast);
  return () => { unsub(); unsubWait(); unsubPeople(); };
}

// İçeceğin hangi kişilerin menüsünde görüneceği (visibleTo yoksa herkes görür)
function visibilityForm(d, people) {
  if (!people.length) { toast('Kayıtlı kişi yok', 'err'); return; }
  const sorted = [...people].sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
  const boxes = sorted.map((p) => h('input', { type: 'checkbox', value: p.id, checked: !Array.isArray(d.visibleTo) || d.visibleTo.includes(p.id) }));
  const count = h('b');
  const upd = () => { count.textContent = `${boxes.filter((b) => b.checked).length} / ${boxes.length} kişi görecek`; };
  const all = (on) => { boxes.forEach((b) => { b.checked = on; }); upd(); };
  const save = h('button', { class: 'btn big', type: 'submit' }, 'Kaydet');
  const close = modal(`${d.name}: kimler görsün?`, h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    const chosen = boxes.filter((b) => b.checked).map((b) => b.value);
    save.disabled = true;
    try {
      // Herkes işaretliyse kısıtlama kaldırılır; sonradan eklenen kişiler de görür
      await updateDoc(doc(db, 'drinks', d.id), { visibleTo: chosen.length === boxes.length ? deleteField() : chosen });
      close(); toast('Kaydedildi', 'ok');
    } catch (err) { save.disabled = false; errToast(err); }
  } },
    h('div', { class: 'row', style: { gap: '8px' } },
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => all(true) }, 'Tümünü seç'),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => all(false) }, 'Tümünü kaldır')),
    h('div', { class: 'pick-list', onchange: upd }, sorted.map((p, i) => h('label', { class: 'pick' }, boxes[i], h('span', {}, p.name)))),
    count,
    h('p', { class: 'muted small', style: { margin: 0 } }, 'Kısıtlı bir içeceği sonradan eklenen kişiler görmez; buradan ayrıca işaretleyin.'),
    save));
  upd();
}

function drinkForm(d, all) {
  const isNew = !d;
  d = d || { active: true, category: 'Çay', icon: '', optionLabel: '', optionChoices: [] };
  const f = {
    name: h('input', { class: 'input', value: d.name || '', placeholder: 'Örn: Latte', required: true }),
    category: h('input', { class: 'input', value: d.category || '', list: 'cats', placeholder: 'Çay, Kahve, Diğer…' }),
    imageUrl: h('input', { class: 'input', value: d.imageUrl && !d.imageUrl.startsWith('data:') ? d.imageUrl : '', placeholder: 'https://… (isteğe bağlı)' }),
    description: h('input', { class: 'input', value: d.description || '', placeholder: 'İsteğe bağlı açıklama' }),
    optionLabel: h('input', { class: 'input', value: d.optionLabel || '', placeholder: 'Örn: Şeker' }),
    optionChoices: h('input', { class: 'input', value: (d.optionChoices || []).join(', '), placeholder: 'Virgülle ayırın: Şekersiz, 1 şeker, 2 şeker' }),
    order: h('input', { class: 'input', type: 'number', value: d.order ?? (all.length + 1) }),
    active: h('input', { type: 'checkbox', checked: d.active !== false }),
    outOfStock: h('input', { type: 'checkbox', checked: d.outOfStock === true })
  };
  const cats = h('datalist', { id: 'cats' }, ['Çay', 'Kahve', 'Diğer', ...new Set(all.map((x) => x.category).filter(Boolean))].map((c) => h('option', { value: c })));
  // Yüklenen fotoğraf (küçültülmüş JPEG) imageUrl alanına veri adresi olarak yazılır.
  let photo = d.imageUrl && d.imageUrl.startsWith('data:') ? d.imageUrl : '';
  const preview = h('span', { style: { display: 'inline-flex' } });
  const renderPreview = () => preview.replaceChildren(drinkArt({
    name: f.name.value || d.name, category: f.category.value || d.category, icon: d.icon, imageUrl: photo || f.imageUrl.value.trim()
  }, 72));
  const photoInput = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files && photoInput.files[0];
    if (!file) return;
    try { photo = await resizeImage(file, 280, 0.85); renderPreview(); } catch (err) { errToast(err); }
    photoInput.value = '';
  });
  const photoBtn = h('button', { class: 'btn sm ghost', type: 'button', onclick: () => photoInput.click() }, ic('camera'), ' Fotoğraf yükle');
  const clearBtn = h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { photo = ''; f.imageUrl.value = ''; renderPreview(); } }, 'Çizime dön');
  f.name.addEventListener('input', renderPreview);
  f.category.addEventListener('input', renderPreview);
  f.imageUrl.addEventListener('input', renderPreview);
  renderPreview();

  const save = h('button', { class: 'btn big', type: 'submit' }, 'Kaydet');
  const form = h('form', {
    class: 'stack',
    onsubmit: async (e) => {
      e.preventDefault();
      const name = f.name.value.trim();
      if (!name) { toast('İçecek adı gerekli', 'err'); return; }
      const data = {
        name, category: f.category.value.trim() || 'Diğer', icon: d.icon || '', imageUrl: photo || f.imageUrl.value.trim(),
        description: f.description.value.trim(), optionLabel: f.optionLabel.value.trim(),
        optionChoices: f.optionChoices.value.split(',').map((s) => s.trim()).filter(Boolean),
        order: Number(f.order.value) || 0, active: f.active.checked, outOfStock: f.outOfStock.checked
      };
      if (data.optionChoices.length && !data.optionLabel) data.optionLabel = 'Seçenek';
      save.disabled = true;
      try {
        if (isNew) await addDoc(collection(db, 'drinks'), data); else await updateDoc(doc(db, 'drinks', d.id), data);
        close(); toast('Kaydedildi', 'ok');
      } catch (err) { save.disabled = false; errToast(err); }
    }
  },
    h('label', { class: 'field' }, 'İçecek adı', f.name),
    h('label', { class: 'field' }, 'Kategori', f.category, cats),
    h('div', { class: 'row' },
      h('label', { class: 'field grow' }, 'Sıra', f.order)),
    h('div', { class: 'field' }, h('span', {}, 'Görünüm'),
      h('div', { class: 'row', style: { alignItems: 'center', gap: '12px', flexWrap: 'wrap' } }, preview, photoBtn, photoInput, clearBtn),
      h('span', { class: 'muted small' }, 'Fotoğraf yüklemezseniz içecek adına uygun hazır çizim otomatik gösterilir.')),
    h('label', { class: 'field' }, 'Ya da görsel adresi (isteğe bağlı)', f.imageUrl),
    h('label', { class: 'field' }, 'Açıklama', f.description),
    h('label', { class: 'field' }, 'Seçenek başlığı (örn: Şeker)', f.optionLabel),
    h('label', { class: 'field' }, 'Seçenekler', f.optionChoices),
    h('label', { class: 'row' }, h('span', { class: 'switch' }, f.active, h('span', { class: 'slider' })), h('b', {}, 'Aktif (siparişe açık)')),
    h('label', { class: 'row' }, h('span', { class: 'switch' }, f.outOfStock, h('span', { class: 'slider' })), h('b', {}, 'Stokta yok ("Gelince haber ver" gösterilir)')),
    save);
  const close = modal(isNew ? 'Yeni içecek' : 'İçeceği düzenle', form);
}

// ============================================================
//  HABER VER (stokta olmayan içecek için bırakılan telefonlar)
// ============================================================
function waLink(phone, text) {
  let n = normalizePhone(phone);
  if (n.startsWith('00')) n = n.slice(2);
  else if (n.startsWith('0')) n = '90' + n.slice(1);
  else if (n.length === 10) n = '90' + n;
  return 'https://wa.me/' + n + (text ? '?text=' + encodeURIComponent(text) : '');
}
const waText = (a) => `Merhaba ${a.name}, istediğiniz ${a.drinkName || 'içecek'} tekrar stokta. Çay ocağından sipariş verebilirsiniz.`;

function alertsTab(box) {
  let alerts = [];
  let drinks = [];
  const list = h('div', { class: 'stack' });
  box.append(h('p', { class: 'muted small', style: { margin: '0 0 8px' } },
    'Stokta olmayan içecek için "Gelince haber ver"e basan kişilerin telefonları. İçecek gelince "WhatsApp ile haber ver"e basın: hazır mesajla WhatsApp açılır, göndermeniz yeter.'), list);

  const date = (a) => toDate(a.createdAt)?.getTime() ?? Date.now();
  function render() {
    const waiting = alerts.filter((a) => a.status === 'waiting').sort((a, b) => date(a) - date(b));
    const done = alerts.filter((a) => a.status === 'notified').sort((a, b) => date(b) - date(a)).slice(0, 20);
    if (!waiting.length && !done.length) { list.replaceChildren(h('div', { class: 'empty' }, 'Haber bekleyen kimse yok.')); return; }
    const byDrink = new Map();
    waiting.forEach((a) => { if (!byDrink.has(a.drinkId)) byDrink.set(a.drinkId, []); byDrink.get(a.drinkId).push(a); });
    const nodes = [];
    byDrink.forEach((rows, drinkId) => {
      const d = drinks.find((x) => x.id === drinkId);
      const out = d ? d.outOfStock === true : false;
      nodes.push(h('div', { class: 'group-title' }, rows[0].drinkName || d?.name || 'İçecek', ` · ${rows.length} kişi`,
        out ? h('span', { class: 'stock-badge' }, 'Hâlâ stokta yok') : h('span', { class: 'stock-badge', style: { color: '#14532d', background: '#e6f6ec' } }, 'Stokta')));
      nodes.push(h('div', { class: 'stack' }, rows.map((a) => alertRow(a))));
    });
    if (done.length) {
      nodes.push(h('div', { class: 'group-title' }, 'Haber verilenler (son 20)'));
      nodes.push(h('div', { class: 'stack' }, done.map((a) => alertRow(a))));
    }
    list.replaceChildren(...nodes);
  }
  function alertRow(a) {
    const isDone = a.status === 'notified';
    return h('div', { class: 'alert-row' + (isDone ? ' done' : '') },
      h('div', { class: 'txt' }, h('b', {}, a.name),
        h('div', {}, h('a', { href: 'tel:+' + (normalizePhone(a.phone).startsWith('0') ? '90' + normalizePhone(a.phone).slice(1) : normalizePhone(a.phone)) }, ic('phone'), ' ' + prettyPhone(a.phone))),
        h('span', { class: 'muted small' }, `${isDone ? a.drinkName + ' · ' : ''}${fmtDayShort(dayKey(toDate(a.createdAt) || new Date()))} ${fmtTime(a.createdAt)}`)),
      h('a', {
        class: 'btn sm ghost', href: waLink(a.phone, waText(a)), target: '_blank', rel: 'noopener',
        onclick: () => {
          // WhatsApp açılınca kayıt "haber verildi" olur (tekrar yazılmasın)
          if (!isDone) updateDoc(doc(db, 'stockAlerts', a.id), { status: 'notified', notifiedAt: serverTimestamp() }).catch(errToast);
        }
      }, isDone ? 'Tekrar yaz' : [ic('note'), ' WhatsApp ile haber ver']),
      isDone ? null : h('button', { class: 'btn sm ok', type: 'button', onclick: async () => {
        try { await updateDoc(doc(db, 'stockAlerts', a.id), { status: 'notified', notifiedAt: serverTimestamp() }); } catch (e) { errToast(e); }
      } }, ic('check'), ' Haber verildi'),
      h('button', { class: 'icon-btn', 'aria-label': 'Sil', onclick: async () => {
        if (!confirm(`${a.name} kaydı silinsin mi?`)) return;
        try { await deleteDoc(doc(db, 'stockAlerts', a.id)); } catch (e) { errToast(e); }
      } }, ic('trash', 20)));
  }
  const u1 = onSnapshot(collection(db, 'stockAlerts'), (snap) => { alerts = snap.docs.map(dataOf); render(); }, errToast);
  const u2 = onSnapshot(collection(db, 'drinks'), (snap) => { drinks = snap.docs.map(dataOf); render(); }, () => {});
  render();
  return () => { u1(); u2(); };
}

// ============================================================
//  ÇAĞRILAR (personel çağrı geçmişi)
// ============================================================
const CALL_LABEL = { open: 'Açık', done: 'İlgilenildi', cancelled: 'İptal' };
const CALL_STALE_MIN = 5; // bu süreyi aşan açık çağrı "cevapsız" sayılır

function callsTab(box, P) {
  let date = P.today();
  let rows = [];
  const dateInput = h('input', { class: 'input', type: 'date', value: date, max: P.today(),
    onchange: () => { date = dateInput.value || P.today(); subscribe(); } });
  const summary = h('div', { class: 'muted', style: { margin: '8px 0' } });
  const list = h('div', { class: 'list' });
  let unsub = null;

  const stateOf = (c) => {
    if (c.status === 'open') return minutesBetween(c.createdAt, new Date()) >= CALL_STALE_MIN ? 'stale' : 'open';
    return c.status;
  };

  function render() {
    const sorted = [...rows].sort((a, b) => (toDate(b.createdAt)?.getTime() ?? Date.now()) - (toDate(a.createdAt)?.getTime() ?? Date.now()));
    const count = (k) => sorted.filter((c) => stateOf(c) === k || (k === 'open' && stateOf(c) === 'stale')).length;
    summary.textContent = sorted.length
      ? `Toplam ${sorted.length} çağrı · ${count('done')} ilgilenildi · ${count('cancelled')} iptal · ${count('open')} açık`
      : '';
    list.replaceChildren(...(sorted.length ? sorted.map((c) => {
      const st = stateOf(c);
      const wait = c.status === 'done' ? minutesBetween(c.createdAt, c.handledAt) : null;
      const detail = [
        c.qrName || null,
        c.message || null,
        c.reply ? h('div', { class: 'muted small' }, ic('note'), ` ${c.reply}`) : null,
        c.status === 'done' ? `${c.handledBy || 'Görevli'} ilgilendi${wait != null ? ' · ' + durText(wait) + ' içinde' : ''}` : null,
        st === 'stale' ? `${durText(minutesBetween(c.createdAt, new Date()))} bekliyor, cevapsız` : null
      ].filter(Boolean).join(' · ');
      return h('div', { class: 'item-row call-log' + (st === 'stale' ? ' stale' : '') },
        h('div', { class: 'call-time' }, fmtTime(c.createdAt)),
        h('div', { class: 'txt' }, h('b', {}, c.name), h('span', { class: 'muted small' }, detail)),
        h('span', { class: `call-state s-${st}` }, st === 'stale' ? 'Cevapsız' : CALL_LABEL[c.status] || c.status));
    }) : [h('div', { class: 'empty' }, 'Bu tarihte çağrı yok.')]));
  }

  function subscribe() {
    if (unsub) unsub();
    unsub = onSnapshot(query(collection(db, 'callLog'), where('dayKey', '==', date)), (snap) => {
      rows = snap.docs.map(dataOf); render();
    }, errToast);
  }

  box.append(
    h('p', { class: 'muted' }, 'Personel çağrıları gün gün kaydedilir. Bu özelliğin açıldığı andan önceki çağrılar listelenmez.'),
    h('div', { class: 'toolbar' },
      h('button', { class: 'btn sm ghost', onclick: () => { date = P.today(); dateInput.value = date; subscribe(); } }, 'Bugün'),
      dateInput),
    summary, list);
  subscribe();
  const tick = setInterval(render, 30000); // açık çağrıların bekleme süresi güncellensin
  return () => { if (unsub) unsub(); clearInterval(tick); };
}

// ============================================================
//  KİŞİLER
// ============================================================
// Kişi / görevli için çay ocağı seçimi (bildirim yalnızca aynı ocağın görevlisine gider)
const DEFAULT_STATIONS = ['Makam Çay Ocağı', 'Yemekhane Çay Ocağı'];
function watchStations(cb) {
  return onSnapshot(doc(db, 'settings', 'app'), (s) => {
    const list = s.data()?.stations;
    cb(Array.isArray(list) ? list : DEFAULT_STATIONS);
  }, () => {});
}
const stationSelect = (stations, value, emptyText, label, save) => h('select', {
  class: 'input', 'aria-label': label, style: { marginTop: '6px', maxWidth: '260px' },
  onchange: async (e) => {
    try { await save(e.target.value || deleteField()); toast('Çay ocağı kaydedildi', 'ok'); } catch (err) { errToast(err); }
  }
}, h('option', { value: '' }, emptyText), stations.map((n) => h('option', { value: n, selected: n === value }, n)));

function usersTab(box) {
  let stations = DEFAULT_STATIONS;
  const nameInput = h('input', { class: 'input', placeholder: 'Yeni kişi adı', maxlength: '40' });
  const list = h('div', { class: 'list' });
  let current = []; // ekrandaki sırayla kişiler
  let newPhoto = '';
  const newPhotoInput = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  const newPhotoBtn = h('button', { class: 'btn ghost', type: 'button', onclick: () => newPhotoInput.click() }, ic('camera'), ' Fotoğraf');
  newPhotoInput.addEventListener('change', async () => {
    const f = newPhotoInput.files && newPhotoInput.files[0];
    if (!f) return;
    try { newPhoto = await resizeImage(f); newPhotoBtn.replaceChildren(ic('check'), ' Fotoğraf seçildi'); } catch (e) { newPhoto = ''; errToast(e); }
    newPhotoInput.value = '';
  });
  const add = async () => {
    const name = nameInput.value.trim();
    if (!name) return;
    try {
      const data = { name, createdAt: serverTimestamp() };
      if (newPhoto) data.photo = newPhoto;
      // Elle sıralama yapıldıysa yeni kişi listenin sonuna eklenir
      if (current.some((u) => u.order != null)) data.order = Math.max(...current.map((u) => u.order ?? 0)) + 1;
      await addDoc(collection(db, 'users'), data);
      nameInput.value = ''; newPhoto = ''; newPhotoBtn.replaceChildren(ic('camera'), ' Fotoğraf');
      toast('Kişi eklendi', 'ok');
    } catch (e) { errToast(e); }
  };
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });

  // Mevcut kişinin fotoğrafını seç / değiştir
  const pickPhoto = (u) => {
    const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      try {
        const photo = await resizeImage(f);
        await updateDoc(doc(db, 'users', u.id), { photo });
        toast('Fotoğraf kaydedildi', 'ok');
      } catch (e) { errToast(e); }
    });
    input.click();
  };

  // Kişiyi bir yukarı (-1) veya aşağı (+1) taşır; tüm sıra numaraları tek seferde kaydedilir
  const move = async (id, step) => {
    const next = [...current];
    const i = next.findIndex((u) => u.id === id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    try {
      const batch = writeBatch(db);
      next.forEach((u, k) => { if (u.order !== k + 1) batch.update(doc(db, 'users', u.id), { order: k + 1 }); });
      await batch.commit();
    } catch (e) { errToast(e); }
  };

  box.append(
    h('p', { class: 'muted' }, 'Sırayı ▲ ▼ düğmeleriyle değiştirin; liste bu sırayla görünür.'),
    h('p', { class: 'muted' }, 'Her kişiye “Hesap” düğmesinden kullanıcı adı ve şifre tanımlayın; hesabı olmayan giriş yapamaz. Fotoğraf eklemek için kişinin simgesine dokunun.'),
    h('div', { class: 'toolbar' }, nameInput, newPhotoBtn, newPhotoInput, h('button', { class: 'btn', onclick: add }, '+ Ekle')),
    list);

  let accounts = new Map(); // userId -> giriş hesabı
  const render = () => {
    const users = current;
    list.replaceChildren(...(users.length ? users.map((u, i) => h('div', { class: 'item-row user-row' },
      h('div', { class: 'move-btns' },
        h('button', { class: 'move-btn', type: 'button', disabled: i === 0, title: 'Yukarı taşı', 'aria-label': `${u.name} yukarı taşı`, onclick: () => move(u.id, -1) }, '▲'),
        h('button', { class: 'move-btn', type: 'button', disabled: i === users.length - 1, title: 'Aşağı taşı', 'aria-label': `${u.name} aşağı taşı`, onclick: () => move(u.id, 1) }, '▼')),
      h('div', { class: 'ico' },
        h('button', { class: 'avatar-btn', type: 'button', title: 'Fotoğraf ekle / değiştir', 'aria-label': 'Fotoğraf ekle veya değiştir', onclick: () => pickPhoto(u) }, avatar(u.name, u.photo, 40))),
      h('div', { class: 'txt' }, h('b', {}, u.name), h('span', { class: 'muted small' }, accounts.has(u.id) ? [' ', ic('key'), ` ${accounts.get(u.id).username}`] : ' Hesap yok'),
        stationSelect(stations, u.station, 'Ocak seçilmedi', `${u.name} çay ocağı`, (v) => updateDoc(doc(db, 'users', u.id), { station: v }))),
      h('div', { class: 'user-actions' },
      u.photo ? h('button', { class: 'icon-btn', 'aria-label': 'Fotoğrafı kaldır', title: 'Fotoğrafı kaldır', onclick: async () => {
        try { await updateDoc(doc(db, 'users', u.id), { photo: deleteField() }); toast('Fotoğraf kaldırıldı', 'ok'); } catch (e) { errToast(e); }
      } }, ic('noImage', 20)) : null,
      h('button', { class: 'btn sm ghost', onclick: () => accountModal(u, accounts.get(u.id)) }, ic('key'), ' Hesap'),
      h('button', { class: 'icon-btn', 'aria-label': 'Adı düzenle', onclick: () => renameUser(u) }, ic('edit', 20)),
      h('button', { class: 'icon-btn', 'aria-label': 'Sil', onclick: async () => {
        if (!confirm(`"${u.name}" silinsin mi? Geçmiş siparişleri raporlarda kalır.`)) return;
        try {
          if (accounts.has(u.id)) await deleteDoc(doc(db, 'members', accounts.get(u.id).id));
          await deleteDoc(doc(db, 'users', u.id)); toast('Silindi', 'ok'); } catch (e) { errToast(e); }
      } }, ic('trash', 20))))) : [h('div', { class: 'empty' }, 'Henüz kişi yok. Yukarıdan ekleyin (4-5 kişi).')]));
  };
  const unsubAccounts = onSnapshot(collection(db, 'members'), (snap) => {
    accounts = new Map(snap.docs.map(dataOf).map((m) => [m.userId, m]));
    render();
  }, errToast);
  const unsubList = onSnapshot(collection(db, 'users'), (snap) => {
    current = sortUsers(snap.docs.map(dataOf));
    render();
  }, errToast);
  const unsubStations = watchStations((list) => { stations = list; render(); });
  return () => { unsubAccounts(); unsubList(); unsubStations(); };
}

// Kişiye giriş hesabı tanımlar, yeniler veya kaldırır.
function accountModal(u, account) {
  const user = h('input', { class: 'input', placeholder: 'Kullanıcı adı', maxlength: '30', autocomplete: 'off', autocapitalize: 'none' });
  const pass = h('input', { class: 'input', type: 'text', placeholder: 'Geçici şifre (en az 6 karakter)', autocomplete: 'off' });
  const btn = h('button', { class: 'btn big', type: 'submit' }, account ? 'Hesabı değiştir' : 'Hesap oluştur');
  const form = h('form', {
    class: 'stack',
    onsubmit: async (e) => {
      e.preventDefault();
      const username = normalizeUsername(user.value);
      if (!/^[a-z0-9._-]{3,30}$/.test(username)) { toast('Kullanıcı adı 3-30 karakter olmalı (harf, rakam, nokta, tire)', 'err', 5000); return; }
      if (pass.value.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
      btn.disabled = true;
      try {
        const uid = await createStaffAccount(staffEmail(username), pass.value);
        const other = await getDoc(doc(db, 'members', uid));
        if ((await getDoc(doc(db, 'staff', uid))).exists() || (other.exists() && other.data().userId !== u.id)) {
          toast('Bu kullanıcı adı başka birine ait.', 'err', 5000);
        } else {
          await setDoc(doc(db, 'members', uid), { userId: u.id, username, createdAt: serverTimestamp() });
          if (account && account.id !== uid) await deleteDoc(doc(db, 'members', account.id));
          close(); toast('Hesap kaydedildi', 'ok');
        }
      } catch (err) {
        if (err.code === 'staff/old-account-password') toast('Bu kullanıcı adı daha önce kullanılmış. Farklı bir ad seçin.', 'err', 6000);
        else errToast(err);
      }
      btn.disabled = false;
    }
  },
    account ? h('p', { class: 'muted', style: { margin: 0 } }, `Mevcut kullanıcı adı: ${account.username}. Aşağıdaki alanlar kullanıcı adını değiştirmek içindir.`) : null,
    account ? h('button', { class: 'btn', type: 'button', onclick: () => { close(); passwordModal(account.id, u.name); } }, ic('key'), ' Şifreyi değiştir') : null,
    user, pass, btn,
    account ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
      try { await deleteDoc(doc(db, 'members', account.id)); close(); toast('Giriş yetkisi kaldırıldı', 'ok'); } catch (e) { errToast(e); }
    } }, 'Giriş yetkisini kaldır') : null);
  const close = modal(`${u.name} · giriş hesabı`, form);
}

// Yönetici, kişi ya da görevli için yeni şifre belirler.
function passwordModal(uid, name) {
  const pass = h('input', { class: 'input', type: 'text', placeholder: 'Yeni şifre (en az 6 karakter)', autocomplete: 'off' });
  const btn = h('button', { class: 'btn big', type: 'submit' }, 'Şifreyi kaydet');
  const form = h('form', {
    class: 'stack',
    onsubmit: async (e) => {
      e.preventDefault();
      if (pass.value.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
      btn.disabled = true;
      try { await setUserPassword(uid, pass.value); close(); toast('Şifre değiştirildi', 'ok'); } catch (err) { errToast(err); btn.disabled = false; }
    }
  }, pass, btn);
  const close = modal(`${name} · yeni şifre`, form);
}

function renameUser(u) {
  const input = h('input', { class: 'input', value: u.name, maxlength: '40' });
  const form = h('form', {
    class: 'stack',
    onsubmit: async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      try { await updateDoc(doc(db, 'users', u.id), { name }); close(); toast('Güncellendi', 'ok'); } catch (err) { errToast(err); }
    }
  }, input, h('button', { class: 'btn big', type: 'submit' }, 'Kaydet'));
  const close = modal('Kişi adını düzenle', form);
  setTimeout(() => input.select(), 50);
}

// ============================================================
//  GÖREVLİLER (yalnızca yönetici)
// ============================================================
function staffTab(box) {
  const nameInput = h('input', { class: 'input', placeholder: 'Görevli adı', maxlength: '40' });
  const userInput = h('input', { class: 'input', placeholder: 'Kullanıcı adı (örn: mehmet)', maxlength: '30', autocomplete: 'off', autocapitalize: 'none' });
  const passInput = h('input', { class: 'input', type: 'text', placeholder: 'Geçici şifre (en az 6 karakter)', autocomplete: 'off' });
  const genderSel = h('select', { class: 'input' }, h('option', { value: 'male' }, 'Erkek'), h('option', { value: 'female' }, 'Kadın'));
  const addBtn = h('button', { class: 'btn', type: 'submit' }, '+ Görevli ekle');
  const list = h('div', { class: 'list' });

  const add = async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    const username = normalizeUsername(userInput.value);
    const pass = passInput.value;
    if (!name || !username) { toast('Ad ve kullanıcı adı gerekli', 'err'); return; }
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      toast('Kullanıcı adı 3-30 karakter olmalı; harf, rakam, nokta, tire ve alt çizgi kullanılabilir', 'err', 5000); return;
    }
    if (pass.length < 6) { toast('Şifre en az 6 karakter olmalı', 'err'); return; }
    addBtn.disabled = true;
    try {
      const uid = await createStaffAccount(staffEmail(username), pass);
      if ((await getDoc(doc(db, 'staff', uid))).exists()) {
        toast('Bu kullanıcı adı zaten görevli listesinde.', 'err', 5000);
      } else {
        await setDoc(doc(db, 'staff', uid), { name, username, gender: genderSel.value, active: true, createdAt: serverTimestamp() });
        nameInput.value = ''; userInput.value = ''; passInput.value = '';
        toast('Görevli eklendi', 'ok');
      }
    } catch (err) {
      if (err.code === 'staff/old-account-password') toast('"' + username + '" adıyla daha önce açılmış bir hesap var ve şifresi girdiğinizden farklı. Eski şifreyi yazın ya da farklı bir ad seçin (örn: ' + username + '2).', 'err', 8000);
      else if (err.code === 'auth/email-already-in-use') toast('Bu kullanıcı adı daha önce kullanılmış. Farklı bir ad seçin (örn: ' + username + '2).', 'err', 6000);
      else errToast(err);
    }
    addBtn.disabled = false;
  };

  box.append(
    h('p', { class: 'muted' }, 'Görevliler kullanıcı adı ve şifreyle girer; yalnızca Siparişler sekmesini görür ve sipariş durumunu değiştirir. Şifreyi kendileri panelden değiştirebilir. Pasife alınan görevli yetkisiz kalır.'),
    h('form', { class: 'stack', style: { maxWidth: '520px' }, onsubmit: add }, nameInput, userInput, h('label', { class: 'field' }, 'Profil görseli', genderSel), passInput, addBtn),
    list);

  let staffRows = [];
  let pres = {};
  let stations = DEFAULT_STATIONS;
  const unsubPres = onSnapshot(collection(db, 'presence'), (snap) => {
    pres = Object.fromEntries(snap.docs.map((d) => [d.id, dataOf(d)]));
    renderStaff();
  }, () => {});
  const presTick = setInterval(() => renderStaff(), 30000);
  const unsubStaff = onSnapshot(collection(db, 'staff'), (snap) => {
    staffRows = snap.docs.map(dataOf).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
    renderStaff();
  }, errToast);
  function renderStaff() {
    if (list.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    const rows = staffRows;
    list.replaceChildren(...(rows.length ? rows.map((s) => h('div', { class: 'item-row menu-row' + (s.active === false ? ' off' : '') },
      h('div', {
        class: 'ico', title: 'Profil görselini değiştir', style: { cursor: 'pointer' },
        onclick: async () => {
          try { await updateDoc(doc(db, 'staff', s.id), { gender: s.gender === 'female' ? 'male' : 'female' }); } catch (err) { errToast(err); }
        }
      }, staffIcon(s.gender)),
      h('div', { class: 'txt' }, h('b', {}, s.name), h('span', { class: 'muted small' }, s.username || s.email || ''),
        h('span', { class: 'small presence-state' + (presenceOpen(pres[s.id]) ? ' on' : '') }, presenceText(pres[s.id])),
        stationSelect(stations, s.station, 'Ocak seçilmedi', `${s.name} çay ocağı`, (v) => updateDoc(doc(db, 'staff', s.id), { station: v }))),
      h('label', { class: 'switch', title: 'Aktif / Pasif' },
        h('input', { type: 'checkbox', checked: s.active !== false, onchange: async (e) => {
          try { await updateDoc(doc(db, 'staff', s.id), { active: e.target.checked }); } catch (err) { errToast(err); e.target.checked = !e.target.checked; }
        } }), h('span', { class: 'slider' })),
      h('button', { class: 'icon-btn', 'aria-label': 'Şifre değiştir', title: 'Şifre değiştir', onclick: () => passwordModal(s.id, s.name) }, ic('key', 20)),
      h('button', { class: 'icon-btn', 'aria-label': 'Sil', onclick: async () => {
        if (!confirm(`"${s.name}" görevli listesinden silinsin mi? Hesabın hiçbir yetkisi kalmaz.\n\nNot: Kullanıcı adı rezerve kalır. Aynı adı sonradan yeniden eklemek için hesabın şifresini girmeniz gerekir.`)) return;
        try { await deleteDoc(doc(db, 'staff', s.id)); toast('Silindi', 'ok'); } catch (err) { errToast(err); }
      } }, ic('trash', 20)))) : [h('div', { class: 'empty' }, 'Henüz görevli yok. Yukarıdan ekleyin.')]));
  }
  const unsubStations = watchStations((list) => { stations = list; renderStaff(); });
  return () => { unsubPres(); unsubStaff(); unsubStations(); clearInterval(presTick); };
}

// ============================================================
//  RAPORLAR
// ============================================================
// Raporlar: tek tarih süzgeci + dört bölüm (Özet, Siparişler, Personel çağrıları, Basın çağrıları)
const REPORT_PARTS = [['summary', 'Özet'], ['orders', 'Siparişler'], ['staff', 'Personel çağrıları'], ['press', 'Basın çağrıları']];
function reportsTab(box, P) {
  let from = P.today(); // rapor varsayılan olarak bugünü gösterir
  let to = P.today();
  let orders = [];
  let stats = null;
  let calls = null; // { staff, press, sheets }
  let callError = '';
  const state = { part: 'summary', group: {} };

  const fromEl = h('input', { class: 'input', type: 'date', value: from, 'aria-label': 'Başlangıç tarihi' });
  const toEl = h('input', { class: 'input', type: 'date', value: to, 'aria-label': 'Bitiş tarihi' });
  const out = h('div');
  const parts = h('div', { class: 'rep-parts' });
  const exportBtn = h('button', { class: 'btn sm rep-export', disabled: true, onclick: () => exportExcel(orders, stats, from, to, calls?.sheets || {}) }, ic('download'), ' Excel\'e aktar');
  const PRESETS = [
    ['Bugün', () => [P.today(), P.today()]],
    ['Dün', () => [addDays(P.today(), -1), addDays(P.today(), -1)]],
    ['Son 7 gün', () => [addDays(P.today(), -6), P.today()]],
    ['Son 30 gün', () => [addDays(P.today(), -29), P.today()]],
    ['Bu ay', () => [`${P.today().slice(0, 8)}01`, P.today()]]
  ];
  const presetBtns = PRESETS.map(([label, range]) => h('button', { type: 'button', class: 'rep-chip', onclick: () => { [fromEl.value, toEl.value] = range(); load(); } }, label));

  box.append(h('div', { class: 'reports-view' },
    h('div', { class: 'rep-filter' },
      h('div', { class: 'rep-chips' }, presetBtns),
      h('div', { class: 'rep-dates' }, fromEl, h('span', {}, '–'), toEl, h('button', { class: 'btn sm', type: 'button', onclick: () => load() }, 'Göster')),
      exportBtn),
    parts, out));

  function paintParts() {
    presetBtns.forEach((b, i) => { const [f, t] = PRESETS[i][1](); b.classList.toggle('on', f === from && t === to); });
    parts.replaceChildren(...REPORT_PARTS.map(([id, label]) => h('button', { type: 'button', class: 'rep-part' + (state.part === id ? ' on' : ''), 'aria-pressed': String(state.part === id),
      onclick: () => { state.part = id; paintParts(); render(); } }, label)));
  }

  async function loadCalls(a, b) {
    calls = null; callError = '';
    try {
      const res = await loadCallStats(a, b);
      if (a !== from || b !== to) return; // bu arada tarih değiştiyse eski sonuç yazılmaz
      calls = res;
    } catch (e) { console.error(e); callError = 'Çağrı istatistikleri yüklenemedi: ' + (e.code || e.message); }
    render();
  }

  async function load() {
    from = fromEl.value || from; to = toEl.value || to;
    if (from > to) [from, to] = [to, from];
    stats = null; exportBtn.disabled = true;
    paintParts(); render();
    loadCalls(from, to);
    try {
      const a = from, b = to;
      const snap = await getDocs(query(collection(db, 'orders'), where('dayKey', '>=', a), where('dayKey', '<=', b)));
      if (a !== from || b !== to) return;
      orders = snap.docs.map(dataOf);
      stats = computeStats(orders);
      exportBtn.disabled = false;
      render();
    } catch (e) { errToast(e); out.replaceChildren(h('div', { class: 'alert err' }, 'Rapor yüklenemedi.')); }
  }

  // Sayıya dokununca ilgili siparişler listelenir
  function showOrders(title, list, extra) {
    detailModal(title, `${list.length} sipariş · ${list.reduce((a, o) => a + orderDrinkCount(o), 0)} içecek`,
      list.map((o) => ({
        day: o.dayKey, at: o.createdAt, title: `#${o.number} ${o.name}`, body: itemsText(o),
        extra: [o.note && `Not: ${o.note}`, o.staffNote && `Görevli notu: ${o.staffNote}`, o.customerReply && `Yanıt: ${o.customerReply}`, extra && extra(o)],
        state: STATUS[o.status].label
      })));
  }
  const valid = () => orders.filter((o) => o.status !== 'cancelled');
  const personOrders = (p) => valid().filter((o) => (o.customerType === 'guest' ? '__guest__' : (o.userId || o.name)) === p.key);
  const prepMin = (o) => minutesBetween(o.createdAt, o.times?.ready);

  function orderModel() {
    const s = stats;
    const drinks = s.byDrink.map((d) => ({ name: d.name, n: d.qty, open: () => showOrders(`${d.name} · ${d.qty} adet`, valid().filter((o) => (o.items || []).some((i) => i.name === d.name))) }));
    const people = s.byPerson.map((p) => ({ name: p.name, n: p.orders, open: () => showOrders(p.name, personOrders(p)) }));
    const weekdays = s.weekday.map((w) => ({ name: w.name, n: w.orders, open: () => showOrders(w.name, valid().filter((o) => s.weekday[weekdayIndex(o.dayKey)].name === w.name)) }));
    // Çay ocağı: siparişe kaydedilen ocak (ocak seçilmeden verilenler "Belirtilmemiş")
    const stationOf = (o) => o.station || 'Belirtilmemiş';
    const stations = byStation(valid()).map((r) => ({ name: r.name, n: r.orders, open: () => showOrders(r.name, valid().filter((o) => stationOf(o) === r.name)) }));
    const days = s.byDay.map((d) => ({ name: fmtDayShort(d.day), n: d.orders, open: () => showOrders(fmtDayShort(d.day), valid().filter((o) => o.dayKey === d.day)) }));
    return {
      kpis: [
        [s.totalOrders, 'Toplam sipariş', () => showOrders('Toplam sipariş', valid())],
        [s.totalDrinks, 'Toplam içecek', () => showOrders('Toplam içecek', valid())],
        [s.avgPrepMin == null ? '—' : durText(s.avgPrepMin), 'Ort. hazırlık süresi',
          () => showOrders('Hazırlık süreleri', valid().filter((o) => prepMin(o) != null), (o) => `Hazırlık: ${durText(prepMin(o))}`)],
        [s.cancelled, 'İptal edilen', () => showOrders('İptal edilen', orders.filter((o) => o.status === 'cancelled'), (o) => closedText(o))]],
      groups: [
        { id: 'drink', label: 'İçecek', unit: 'adet', rows: drinks },
        { id: 'station', label: 'Çay ocağı', unit: 'sipariş', rows: stations },
        { id: 'person', label: 'Kişi', unit: 'sipariş', rows: people },
        { id: 'weekday', label: 'Haftanın günü', unit: 'sipariş', rows: weekdays },
        { id: 'day', label: 'Tarih', unit: 'sipariş', rows: days }],
      table: {
        title: 'Sipariş geçmişi',
        head: [{ text: 'Gün / Saat' }, { text: 'Kişi' }, { text: 'İçecekler', wide: true }, { text: 'Çay ocağı', wide: true }, { text: 'Hazırlık', wide: true }, { text: 'Durum' }],
        rows: [...orders].sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)).map((o) => ({
          cells: [`${fmtDayShort(o.dayKey)} ${fmtTime(o.createdAt)}`, `#${o.number} ${o.name}`, itemsText(o), o.station || '', prepMin(o) == null ? '' : durText(prepMin(o)), STATUS[o.status].short],
          open: () => showOrders(`Sipariş #${o.number}`, [o], closedText)
        }))
      }
    };
  }

  // Özet: en önemli sayılar tek satırda, altında kısa listeler
  function summary() {
    const o = orderModel();
    const callKpi = (part, label) => (calls ? [calls[part].kpis[0][0], label, calls[part].kpis[0][2]] : ['…', label, () => {}]);
    return h('div', {},
      kpiRow([...o.kpis, callKpi('staff', 'Personel çağrısı'), callKpi('press', 'Basın çağrısı')]),
      h('div', { class: 'rep-three' },
        card('Çay ocaklarına göre', barList(o.groups.find((g) => g.id === 'station').rows, 'sipariş')),
        card('En çok içilenler', barList(o.groups[0].rows, 'adet', 5)),
        card('En çok sipariş verenler', barList(o.groups.find((g) => g.id === 'person').rows, 'sipariş', 5)),
        card('Günlere göre sipariş', barList(o.groups.find((g) => g.id === 'day').rows, 'sipariş', 7))));
  }

  function render() {
    const needsCalls = state.part === 'staff' || state.part === 'press';
    if (needsCalls && callError) { out.replaceChildren(h('div', { class: 'alert err' }, callError)); return; }
    if (needsCalls ? !calls : !stats) { out.replaceChildren(h('div', { class: 'spinner' }, 'Hesaplanıyor…')); return; }
    out.replaceChildren(
      h('div', { class: 'muted small' }, `${fmtDayShort(from)} – ${fmtDayShort(to)} · Detay için sayıya ya da satıra dokunun.`),
      state.part === 'summary' ? summary() : section(state.part === 'orders' ? orderModel() : calls[state.part], state.part, state),
      state.part === 'summary' && callError ? h('div', { class: 'alert err' }, callError) : '');
  }

  load();
}

// Sipariş ve içecek adedi, çay ocağı bazında
function byStation(list) {
  const m = new Map();
  list.forEach((o) => {
    const name = o.station || 'Belirtilmemiş';
    const r = m.get(name) || { name, orders: 0, drinks: 0 };
    r.orders += 1; r.drinks += orderDrinkCount(o); m.set(name, r);
  });
  return [...m.values()].sort((a, b) => b.orders - a.orders);
}

async function exportExcel(orders, stats, from, to, callSheets) {
  const detail = [...orders].sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0)).map((o) => ({
    'Tarih': o.dayKey, 'Saat': fmtTime(o.createdAt), 'Sipariş No': o.number, 'Kişi': o.name, 'Çay ocağı': o.station || '',
        'İçecekler': itemsText(o), 'Toplam adet': orderDrinkCount(o), 'Not': o.note || '', 'Görevli notu': o.staffNote || '', 'Durum': STATUS[o.status].label,
    'Hazırlık süresi (dk)': minutesBetween(o.createdAt, o.times?.ready) ?? ''
  }));
  const sheets = {
    'Siparişler': detail,
    'Çay ocağı bazında': byStation(orders.filter((o) => o.status !== 'cancelled')).map((r) => ({ 'Çay ocağı': r.name, 'Sipariş': r.orders, 'İçecek adedi': r.drinks })),
    'Kişi bazında': stats.byPerson.map((p) => ({ 'Kişi': p.name, 'Sipariş': p.orders, 'İçecek adedi': p.drinks })),
    'İçecekler': stats.byDrink.map((d) => ({ 'İçecek': d.name, 'Adet': d.qty })),
    'Günlük': stats.byDay.map((d) => ({ 'Gün': d.day, 'Sipariş': d.orders, 'İçecek adedi': d.drinks })),
    'Haftalık dağılım': stats.weekday.map((w) => ({ 'Gün': w.name, 'Sipariş': w.orders, 'İçecek adedi': w.drinks })),
    ...callSheets
  };
  const fname = `siparis-raporu_${from}_${to}`;
  try {
    if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
    const wb = window.XLSX.utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) {
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Veri': 'yok' }]), name);
    }
    window.XLSX.writeFile(wb, `${fname}.xlsx`);
  } catch (e) {
    // Yedek: Excel'in açabildiği CSV (UTF-8 BOM, noktalı virgül)
    console.warn(e);
    const cols = Object.keys(detail[0] || { Veri: '' });
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '﻿' + [cols.map(esc).join(';'), ...detail.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${fname}.csv`);
    toast('Excel kütüphanesi yüklenemedi; CSV olarak indirildi.', '', 4500);
  }
}

// ============================================================
//  AYARLAR
// ============================================================
function settingsTab(box, P) {
  let settings = {};
  const openSwitch = h('input', { type: 'checkbox', onchange: async (e) => {
    try { await setDoc(doc(db, 'settings', 'app'), { orderingOpen: e.target.checked }, { merge: true }); } catch (err) { errToast(err); e.target.checked = !e.target.checked; }
  } });
  const soundSwitch = h('input', { type: 'checkbox', checked: soundOn(), onchange: (e) => {
    unlockAudio(); setSound(e.target.checked); if (e.target.checked) orderAlarm();
  } });

  const waInput = h('input', { class: 'input', type: 'tel', inputmode: 'tel', placeholder: '905321234567' });
  const waSave = async () => {
    const v = waInput.value.replace(/\D/g, '');
    try { await setDoc(doc(db, 'settings', 'app'), { whatsapp: v }, { merge: true }); toast(v ? 'WhatsApp numarası kaydedildi' : 'WhatsApp düğmesi kapatıldı', 'ok'); } catch (e) { errToast(e); }
  };

  const phraseInput = h('textarea', { class: 'input', rows: '6', placeholder: 'Her satıra bir cümle' });
  const phraseSave = async () => {
    const list = [...new Set(phraseInput.value.split('\n').map((t) => t.trim().slice(0, 100)).filter(Boolean))].slice(0, 12);
    try {
      await setDoc(doc(db, 'settings', 'app'), { callPhrases: list }, { merge: true });
      phraseInput.value = list.join('\n');
      toast(list.length ? `${list.length} çağrı cümlesi kaydedildi` : 'Hazır cümleler kaldırıldı', 'ok');
    } catch (e) { errToast(e); }
  };
  const stationInput = h('textarea', { class: 'input', rows: '3', placeholder: 'Her satıra bir çay ocağı' });
  const stationSave = async () => {
    const list = [...new Set(stationInput.value.split('\n').map((t) => t.trim().slice(0, 40)).filter(Boolean))].slice(0, 10);
    try { await setDoc(doc(db, 'settings', 'app'), { stations: list }, { merge: true }); stationInput.value = list.join('\n'); toast('Çay ocakları kaydedildi', 'ok'); } catch (e) { errToast(e); }
  };

  const rowSwitch = (input, title, sub) => h('div', { class: 'item-row' },
    h('div', { class: 'txt' }, h('b', {}, title), h('span', { class: 'muted small' }, sub)),
    h('label', { class: 'switch' }, input, h('span', { class: 'slider' })));

  box.append(h('div', { class: 'stack', style: { maxWidth: '640px' } },
    rowSwitch(openSwitch, 'Sipariş alımı açık', 'Kapalıyken kimse sipariş veremez (ör. mesai dışı).'),
    rowSwitch(soundSwitch, 'Yeni sipariş sesli uyarısı', 'Bu cihazda geçerlidir. Sayfayı yeniledikten sonra sesin çalması için ekrana bir kez dokunun.'),
    h('div', { class: 'card stack' },
      h('b', {}, ic('note'), ' Çay ocağı WhatsApp numarası'),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'Ülke koduyla, boşluksuz yazın (ör. 905321234567). Sipariş sonrası müşteriye "WhatsApp ile haber ver" düğmesi çıkar; mesajı müşteri gönderir. Boş bırakırsanız düğme görünmez.'),
      waInput, h('button', { class: 'btn alt', onclick: waSave }, 'Kaydet')),
    h('div', { class: 'card stack' },
      h('b', {}, ic('glass'), ' Çay ocakları'),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'Her satıra bir ocak. Bir ocağın adını değiştirirseniz o ocaktaki kişi ve görevlileri yeniden seçin.'),
      stationInput, h('button', { class: 'btn alt', onclick: stationSave }, 'Ocakları kaydet')),
    h('div', { class: 'card stack' },
      h('b', {}, ic('bell'), ' Çağrı cümleleri'),
      h('p', { class: 'muted small', style: { margin: 0 } }, '"Personel çağır" ekranındaki hazır cümleler. Her satıra bir tane yazın (en fazla 12 cümle, her biri 100 karakter).'),
      phraseInput, h('button', { class: 'btn alt', onclick: phraseSave }, 'Cümleleri kaydet')),
    h('div', { class: 'card stack' },
      h('b', {}, ic('moon'), ' Gün sonu'),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'Siparişler gün bazında otomatik arşivlenir ve Siparişler / Raporlar sekmesinden tarihe göre incelenir. İsterseniz bugünden kalan açık (yeni, hazırlanıyor, hazır) siparişleri tek seferde "Teslim edildi" yapabilirsiniz.'),
      h('button', { class: 'btn alt', onclick: async () => {
        const open = P.getToday().filter((o) => OPEN_STATUSES.includes(o.status));
        if (!open.length) { toast('Açık sipariş yok', 'ok'); return; }
        if (!confirm(`${open.length} açık sipariş "Teslim edildi" olarak kapatılsın mı?`)) return;
        try {
          const batch = writeBatch(db);
          open.forEach((o) => batch.update(doc(db, 'orders', o.id), { status: 'delivered', statusBy: 'Gün sonu (yönetici)', 'times.delivered': serverTimestamp() }));
          await batch.commit();
          toast('Gün sonu tamamlandı', 'ok');
        } catch (e) { errToast(e); }
      } }, 'Açık siparişleri kapat')),
    h('div', { class: 'card stack' },
      h('b', {}, ic('list'), ' Sürüm notları'),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'Bu bölümü yalnızca yönetici görür.'),
      releaseList()),
    h('div', { class: 'card stack' },
      h('b', {}, ic('user'), ' Oturum'),
      h('div', { class: 'muted small' }, session.user && session.user.email ? session.user.email : ''),
      h('button', { class: 'btn danger', onclick: async () => { try { await releasePush(); await signOut(auth); } catch (e) { errToast(e); } } }, 'Çıkış yap'))));

  return onSnapshot(doc(db, 'settings', 'app'), (s) => {
    settings = s.data() || {};
    openSwitch.checked = settings.orderingOpen !== false;
    if (document.activeElement !== waInput) waInput.value = settings.whatsapp || '';
    if (document.activeElement !== stationInput) stationInput.value = (Array.isArray(settings.stations) ? settings.stations : DEFAULT_STATIONS).join('\n');
    if (document.activeElement !== phraseInput) phraseInput.value = (Array.isArray(settings.callPhrases) ? settings.callPhrases : DEFAULT_CALL_PHRASES).join('\n');
  }, errToast);
}
