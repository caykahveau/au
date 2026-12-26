// Yeni sürüm yayınlandığında açık olan uygulamada uyarı gösterir.
import { h } from './util.js';
import { APP_VERSION, APP_TIME } from './version.js';

let bar = null;

async function check() {
  if (bar || !navigator.onLine || document.visibilityState !== 'visible') return;
  try {
    const res = await fetch('js/version.js', { cache: 'no-store' });
    if (!res.ok) return;
    const text = await res.text();
    const version = text.match(/APP_VERSION = '([^']+)'/)?.[1];
    const time = text.match(/APP_TIME = '([^']+)'/)?.[1];
    const date = text.match(/APP_DATE = '([^']+)'/)?.[1];
    if (!version || bar || (version === APP_VERSION && time === APP_TIME)) return;
    bar = h('div', { class: 'update-bar', role: 'alert' },
      h('div', { class: 'txt' }, 'Yeni sürüm hazır', h('small', {}, `Sürüm ${version} · ${date} ${time}`)),
      h('button', { class: 'btn sm', type: 'button', onclick: () => location.reload() }, 'Güncelle'));
    document.body.append(bar);
  } catch { /* bağlantı yoksa sonra yeniden denenir */ }
}

export function startUpdateCheck() {
  setTimeout(check, 5000);
  setInterval(check, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
}
