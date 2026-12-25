// Uygulama kilidi: telefonun kendi doğrulaması (parmak izi / yüz / ekran kilidi) ile açılır (WebAuthn).
// Cihazdaki bir ekran kilididir; asıl kimlik doğrulama yine Firebase şifre girişidir.
import { h } from './util.js';
import { ic } from './icons.js';

const KEY = 'cay.lock';
const AWAY_MS = 5 * 60 * 1000; // bu kadar arka planda kalınca yeniden kilitlenir
let unlocked = false;

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const write = (v) => localStorage.setItem(KEY, JSON.stringify(v));
const random = () => crypto.getRandomValues(new Uint8Array(32));
const toText = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function lockSupported() {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}
export const lockEnabled = (uid) => !!read()[uid];
export const needsUnlock = (uid) => !unlocked && lockEnabled(uid);
export const markUnlocked = () => { unlocked = true; };

export async function enableLock(uid, name) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: random(),
    rp: { name: 'Çay-Kahve Sipariş' },
    user: { id: new TextEncoder().encode(uid).slice(0, 64), name, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
    timeout: 60000
  } });
  write({ ...read(), [uid]: toText(cred.rawId) });
  unlocked = true;
}
export function disableLock(uid) { const all = read(); delete all[uid]; write(all); }

async function verify(uid) {
  await navigator.credentials.get({ publicKey: {
    challenge: random(), userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: toBytes(read()[uid]) }]
  } });
  unlocked = true;
}

export function lockView(main, ctx, uid, { onUnlock, onPassword }) {
  ctx.setTitle(null, null);
  const msg = h('div');
  const open = async () => {
    msg.replaceChildren();
    try { await verify(uid); onUnlock(); } catch (e) {
      console.warn(e);
      msg.replaceChildren(h('div', { class: 'alert warn' }, 'Doğrulanamadı. Tekrar deneyin ya da şifreyle girin.'));
    }
  };
  main.append(h('div', { class: 'stack', style: { maxWidth: '420px', margin: '20px auto', textAlign: 'center' } },
    h('img', { class: 'home-logo', src: 'icons/logo.png', alt: 'Ankara Üniversitesi logosu' }),
    h('h2', {}, ic('lock'), ' Uygulama kilitli'),
    h('button', { class: 'btn big', type: 'button', onclick: open }, 'Parmak iziyle aç'),
    msg,
    h('button', { class: 'btn big ghost', type: 'button', onclick: onPassword }, 'Şifreyle giriş yap')));
}

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (unlocked && Object.keys(read()).length && hiddenAt && Date.now() - hiddenAt > AWAY_MS) location.reload();
});
