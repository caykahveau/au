// Giriş ekranı: kişi, görevli ve yönetici için ortak (kullanıcı adı + şifre).
import { h, unlockAudio } from './util.js';
import { auth, session, staffEmail, signInWithEmailAndPassword } from './firebase.js';

let seenDenied = 0;

export function loginView(main, ctx) {
  ctx.setTitle(null, null);
  const user = h('input', { class: 'input', type: 'text', autocomplete: 'username', autocapitalize: 'none', required: true });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const msg = h('div');
  const btn = h('button', { class: 'btn big', type: 'submit' }, 'Giriş yap');
  const fail = (text) => { msg.replaceChildren(h('div', { class: 'alert err' }, text)); btn.disabled = false; btn.textContent = 'Giriş yap'; };

  main.append(h('form', {
    class: 'stack', style: { maxWidth: '420px', margin: '20px auto' },
    onsubmit: async (e) => {
      e.preventDefault();
      unlockAudio();
      btn.disabled = true; btn.textContent = 'Giriş yapılıyor…';
      msg.replaceChildren();
      try {
        // Yönetici e-posta adresini, diğerleri kullanıcı adını yazar.
        const id = user.value.trim();
        await signInWithEmailAndPassword(auth, id.includes('@') ? id : staffEmail(id), pass.value);
      } catch (err) {
        console.error(err);
        const bad = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email'].includes(err.code);
        fail(bad ? 'Kullanıcı adı veya şifre hatalı.' :
          err.code === 'auth/too-many-requests' ? 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar deneyin.' :
          'Giriş yapılamadı: ' + (err.code || err.message));
      }
    }
  },
    h('img', { class: 'home-logo', src: 'icons/logo.png', alt: 'Ankara Üniversitesi logosu' }),
    h('h2', { style: { textAlign: 'center' } }, 'Çay-Kahve Sipariş'),
    h('label', { class: 'field' }, 'Kullanıcı adı', user),
    h('label', { class: 'field' }, 'Şifre', pass),
    msg, btn));

  if (session.denied > seenDenied) {
    seenDenied = session.denied;
    fail('Bu hesabın uygulamayı kullanma yetkisi yok. Yöneticiyle görüşün.');
  }
}
