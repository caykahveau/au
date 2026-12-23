// Web Push: telefon ekranı kapalıyken / uygulama arka plandayken bile
// yeni sipariş ve personel çağrısı bildirimi. Bildirimi sunucu tarafı (server/server.js) gönderir.
import { config, db, session, doc, setDoc, deleteDoc, serverTimestamp } from './api.js';
const VAPID_KEY = config.vapidKey;

const TOKEN_KEY = 'cay.pushToken';

const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// 'ok' | 'need-install' (iPhone: önce Ana ekrana ekle) | 'unsupported' | 'not-configured'
export function pushSupport() {
  if (!VAPID_KEY) return 'not-configured';
  if (isIOS && !isStandalone) return 'need-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'ok';
}
export const pushPermission = () => ('Notification' in window ? Notification.permission : 'denied');
export const hasToken = () => { try { return !!localStorage.getItem(TOKEN_KEY); } catch { return false; } };

const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function registerToken() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID_KEY) });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint));
  const token = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('');
  await setDoc(doc(db, 'pushTokens', token), {
    uid: session.user.uid,
    role: session.isAdmin ? 'admin' : 'staff',
    name: session.isAdmin ? 'Yönetici' : (session.staffName || ''),
    ua: navigator.userAgent.slice(0, 120),
    updatedAt: serverTimestamp(),
    sub: JSON.stringify(sub)
  });
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* yoksay */ }
  return token;
}

// Kullanıcı dokunuşuyla çağrılır (izin penceresi ancak böyle açılır).
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { const e = new Error('Bildirim izni verilmedi'); e.code = 'push/denied'; throw e; }
  return registerToken();
}

// İzin zaten verilmişse (ör. oturum yeniden açıldı) jetonu bu hesaba bağlar/yeniler.
export async function refreshPush() {
  if (pushSupport() !== 'ok' || pushPermission() !== 'granted') return false;
  await registerToken();
  return true;
}

// Çıkışta: bu cihaz artık bu hesabın bildirimini almasın (oturum hâlâ açıkken çağrılmalı).
export async function releasePush() {
  let token = null;
  try { token = localStorage.getItem(TOKEN_KEY); } catch { /* yoksay */ }
  if (!token) return;
  try { await deleteDoc(doc(db, 'pushTokens', token)); } catch (e) { console.warn(e); }
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* yoksay */ }
}
