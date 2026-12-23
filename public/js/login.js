// Açılış giriş ekranı: kullanıcı, görevli ve yönetici aynı formu kullanır.
import { h, unlockAudio } from './util.js';
import { auth, session, signInWithEmailAndPassword, staffEmail } from './firebase.js';

export function loginView(main, _args, ctx) {
  ctx.setTitle(null, null);
  const name = h('input', { class: 'input', type: 'text', autocomplete: 'username', autocapitalize: 'none', required: true });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const msg = h('div', {}, session.denied ? h('div', { class: 'alert err' }, session.denied) : '');
  const btn = h('button', { class: 'btn big', type: 'submit' }, 'Giriş yap');
  main.append(h('form', {
    class: 'stack', style: { maxWidth: '420px', margin: '20px auto' },
    onsubmit: async (e) => {
      e.preventDefault();
      unlockAudio();
      btn.disabled = true;
      const id = name.value.trim();
      try {
        await signInWithEmailAndPassword(auth, id.includes('@') ? id : staffEmail(id), pass.value);
      } catch (err) {
        msg.replaceChildren(h('div', { class: 'alert err' }, err.code === 'auth/too-many-requests'
          ? 'Çok fazla deneme yapıldı. Biraz bekleyin.' : 'Giriş yapılamadı. Kullanıcı adı ve şifreyi kontrol edin.'));
        btn.disabled = false;
      }
    }
  },
    h('img', { class: 'home-logo', src: 'icons/logo.png', alt: 'Ankara Üniversitesi logosu' }),
    h('h2', { style: { textAlign: 'center' } }, 'Giriş yapın'),
    h('label', { class: 'field' }, 'Kullanıcı adı', name),
    h('label', { class: 'field' }, 'Şifre', pass),
    msg, btn));
}
