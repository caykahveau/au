// Firebase başlatma, oturum yönetimi ve SDK yeniden dışa aktarımları.
import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword as fbSignIn,
  signOut as fbSignOut
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig, ADMIN_EMAIL } from './firebase-config.js';
import { setIdentity, clearIdentity } from './store.js';

export { signInWithEmailAndPassword, signOut, sendPasswordResetEmail, updatePassword } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
export {
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, serverTimestamp, runTransaction, writeBatch, deleteField, getCountFromServer
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

export { ADMIN_EMAIL };

// Görevliler kullanıcı adıyla girer; Firebase Auth e-posta istediği için kullanıcı adından
// arka planda sahte bir e-posta üretilir (görevli bunu görmez, gerçek posta kutusu gerekmez).
export const STAFF_EMAIL_DOMAIN = 'gorevli.local';
export function normalizeUsername(u) {
  const tr = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u' };
  return String(u || '').trim().toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => tr[c]).replace(/\s+/g, '');
}
export const staffEmail = (u) => `${normalizeUsername(u)}@${STAFF_EMAIL_DOMAIN}`;

export const configured = !!firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith('YOUR_');

export const app = configured ? initializeApp(firebaseConfig) : null;
export const auth = configured ? getAuth(app) : null;
// Telefon ve tablette okunan veriler cihazda saklanır: kısa arayla yeniden açınca yalnızca değişenler okunur.
// Bilgisayarlar ortak kullanılabildiği için orada saklanmaz (yalnızca bellek).
function openDb() {
  const ua = navigator.userAgent;
  const handheld = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (handheld) {
    try { return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
    catch (e) { console.warn('Önbellek açılamadı', e); }
  }
  return getFirestore(app);
}
export const db = configured ? openDb() : null;

// Oturum durumu: herkes kullanıcı adı + şifre ile giriş yapar. Kişi /members/{uid}, yönetici /admins/{uid},
// görevli ise /staff/{uid} (active: true) kaydı ile doğrulanır.
export const session = { user: null, isAdmin: false, isStaff: false, staffName: '', staffGender: '', isPress: false, pressName: '', member: null, denied: 0, error: null, ready: false };

// Yönetici oturumunu kapatmadan yeni görevli hesabı açar (ikinci, geçici Firebase app örneği).
// Yalnızca Auth kullanıcısını oluşturur ve UID döndürür; /staff/{uid} belgesini çağıran yazar.
// Not: Tarayıcıdan Auth hesabı silinemez; görevli listeden silinse de hesabı Auth'ta kalır.
// Aynı kullanıcı adı yeniden eklenirse, girilen şifre eski hesabın şifresiyse hesap yeniden
// kullanılır; değilse 'staff/old-account-password' hatası verilir.
export async function createStaffAccount(email, password) {
  const second = initializeApp(firebaseConfig, 'staff-creator-' + Date.now());
  try {
    const a2 = getAuth(second);
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(a2, email, password);
    } catch (err) {
      if (err.code !== 'auth/email-already-in-use') throw err;
      try {
        cred = await fbSignIn(a2, email, password);
      } catch (err2) {
        if (['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(err2.code)) {
          const e = new Error('Eski hesabın şifresi farklı'); e.code = 'staff/old-account-password'; throw e;
        }
        throw err2;
      }
    }
    const uid = cred.user.uid;
    await fbSignOut(a2);
    return uid;
  } finally {
    deleteApp(second).catch(() => {});
  }
}

// Yönetici: bir kişinin ya da görevlinin şifresini değiştirir (Cloud Function).
export async function setUserPassword(uid, password) {
  const { getFunctions, httpsCallable } = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js');
  await httpsCallable(getFunctions(app, 'europe-west1'), 'setUserPassword')({ uid, password });
}

// Yönetici de menüden sipariş verebilsin diye hesabına bir kişi kaydı bağlanır (yoksa bir kez oluşturulur).
// Adı ve çay ocağı "Kişiler" sekmesinden değiştirilebilir.
async function adminPerson(uid) {
  const m = await getDoc(doc(db, 'members', uid));
  let id = m.exists() ? m.data().userId : `yonetici-${uid}`;
  let person = await getDoc(doc(db, 'users', id));
  if (!person.exists()) {
    id = `yonetici-${uid}`;
    await setDoc(doc(db, 'users', id), { name: 'Yönetici', createdAt: serverTimestamp() });
    person = await getDoc(doc(db, 'users', id));
  }
  if (!m.exists() || m.data().userId !== id) {
    await setDoc(doc(db, 'members', uid), { userId: id, username: 'yönetici hesabı', createdAt: serverTimestamp() });
  }
  return { userId: id, name: person.data()?.name || 'Yönetici' };
}

const listeners = new Set();
let resolveReady;
const readyPromise = new Promise((r) => { resolveReady = r; });

export const whenReady = () => readyPromise;
export function onSession(cb) { listeners.add(cb); return () => listeners.delete(cb); }
function emit() {
  listeners.forEach((f) => { try { f(session); } catch (e) { console.error(e); } });
}

if (configured) {
  onAuthStateChanged(auth, async (u) => {
    // Eski sürümden kalan anonim oturumlar kapatılır (ardından u == null gelir)
    if (u && u.isAnonymous) { await fbSignOut(auth); return; }
    session.user = u;
    session.error = null;
    session.isAdmin = false;
    session.isStaff = false;
    session.staffName = '';
    session.staffGender = '';
    session.isPress = false;
    session.pressName = '';
    session.member = null;
    if (!u) {
      clearIdentity();
    } else {
      try {
        session.isAdmin = (await getDoc(doc(db, 'admins', u.uid))).exists();
        if (!session.isAdmin) {
          const st = await getDoc(doc(db, 'staff', u.uid));
          session.isStaff = st.exists() && st.data().active === true;
          if (session.isStaff) { session.staffName = st.data().name || ''; session.staffGender = st.data().gender || ''; }
        }
        if (!session.isAdmin && !session.isStaff) {
          try {
            const pr = await getDoc(doc(db, 'press', u.uid));
            session.isPress = pr.exists() && pr.data().active === true;
            if (session.isPress) session.pressName = pr.data().name || '';
          } catch (e) { console.warn('Basın görevlisi kaydı okunamadı', e); }
        }
        if (session.isAdmin) {
          try {
            session.member = await adminPerson(u.uid);
            setIdentity({ type: 'user', ...session.member });
          } catch (e) { console.warn('Yönetici kişi kaydı açılamadı', e); } // panel yine çalışır
        }
        if (!session.isAdmin && !session.isStaff && !session.isPress) {
          const m = await getDoc(doc(db, 'members', u.uid));
          const person = m.exists() ? await getDoc(doc(db, 'users', m.data().userId)) : null;
          if (person && person.exists()) {
            session.member = { userId: person.id, name: person.data().name };
            setIdentity({ type: 'user', ...session.member });
          } else {
            session.denied += 1;
            await fbSignOut(auth);
            return;
          }
        }
      } catch (e) {
        console.error(e);
        session.error = e;
      }
    }
    session.ready = true;
    resolveReady();
    emit();
  });
} else {
  session.ready = true;
  resolveReady();
}
