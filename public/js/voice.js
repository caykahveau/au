// Sesle sipariş: düğmeye dokununca dinler, anladığını listeler; kullanıcı "Gönder"e basınca sipariş gider.
import { h, toast } from './util.js';
import { db, collection, onSnapshot, doc } from './firebase.js';
import { dataOf, sortDrinks, placeOrder } from './data.js';
import { getIdentity } from './store.js';
import { parseOrder } from './voice-parse.js';
import { ic } from './icons.js';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export function voiceView(main, _args, ctx) {
  ctx.setTitle('Sesli sipariş', '#/');
  let drinks = [];
  let open = true;
  let lines = [];
  let rec = null;
  let alive = true;
  let sending = false;
  let ready;
  const menuReady = new Promise((r) => { ready = r; });
  const available = () => drinks.filter((d) => d.active !== false && d.outOfStock !== true);
  const firstOption = (d) => (d.optionChoices || [])[0] || '';

  const box = h('div', { class: 'stack' });
  main.append(box);

  // ---------- 1. ekran: dinleme ----------
  const label = h('span', {}, 'Dokunun ve söyleyin');
  const said = h('p', { class: 'lead', style: { textAlign: 'center', minHeight: '1.5em' } });
  const info = h('div');
  const talk = h('button', { class: 'btn big', type: 'button', style: { minHeight: '160px', fontSize: '1.3rem', flexDirection: 'column' } }, ic('mic', 72), label);
  const typed = h('input', { class: 'input', placeholder: 'Ya da yazın: iki çay bir sade kahve', maxlength: '120' });
  typed.addEventListener('keydown', (e) => { if (e.key === 'Enter' && typed.value.trim()) understand(typed.value.trim()); });
  const warn = (t) => info.replaceChildren(t ? h('div', { class: 'alert warn' }, t) : '');

  function showListen(message) {
    said.textContent = '';
    warn(message);
    if (!Recognition) talk.style.display = 'none';
    box.replaceChildren(
      h('p', { class: 'muted', style: { margin: 0, textAlign: 'center' } }, Recognition ? 'Örnek: “iki çay bir sade kahve”' : 'Bu tarayıcı sesle siparişi desteklemiyor. Yazarak verebilirsiniz.'),
      talk, said, info, typed);
  }

  function listen() {
    if (!Recognition || rec || !alive) return;
    let heard = '';
    let failed = false;
    const r = new Recognition();
    r.lang = 'tr-TR';
    r.continuous = false; // konuşma bitince kendiliğinden durur
    r.interimResults = true;
    r.onresult = (ev) => { heard = Array.from(ev.results, (x) => x[0].transcript).join(' '); said.textContent = heard; };
    r.onerror = (ev) => {
      failed = true;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') warn('Dinleme başlatılamadı. Düğmeye dokunun; yine olmazsa mikrofon iznini açın.');
      else if (ev.error === 'no-speech') warn('Sizi duyamadım. Düğmeye dokunup tekrar söyleyin.');
      else if (ev.error !== 'aborted') warn('Ses tanınamadı (' + ev.error + '). Yazarak da verebilirsiniz.');
    };
    r.onend = () => {
      rec = null;
      if (!alive) return;
      label.textContent = 'Dokunun ve söyleyin';
      talk.classList.remove('danger');
      if (heard.trim()) understand(heard.trim());
      else if (!failed) warn('Sizi duyamadım. Düğmeye dokunup tekrar söyleyin.');
    };
    try { r.start(); } catch (e) { console.error(e); return; }
    rec = r;
    warn('');
    said.textContent = '';
    label.textContent = 'Dinliyorum…';
    talk.classList.add('danger');
  }
  talk.onclick = () => { if (rec) rec.stop(); else listen(); };

  async function understand(text) {
    await menuReady;
    if (!alive) return;
    const res = parseOrder(text, drinks);
    if (res.ambiguous) return showListen(`“${res.ambiguous} şekerli” iki anlama gelebilir. “${res.ambiguous} çay bir şekerli” ya da “bir çay ${res.ambiguous} şekerli” deyin.`);
    if (res.negative) return showListen('Yalnızca istediklerinizi söyleyin. Örnek: “iki çay bir sade kahve”.');
    if (!res.lines.length) return showListen(res.unknown.some((u) => u.includes('stokta yok')) ? `${res.unknown.join(', ')}.` : `“${text}” anlaşılamadı ya da menüde yok. Tekrar söyleyin.`);
    lines = res.lines.map((l) => ({ ...l, option: l.option || firstOption(l.drink) }));
    typed.value = '';
    showReview(text, res.unknown);
  }

  // ---------- 2. ekran: gönder ve düzelt ----------
  function showReview(text, unknown) {
    const list = h('div');
    const send = h('button', { class: 'btn big ok', type: 'button' });
    const add = h('select', { class: 'input', 'aria-label': 'İçecek ekle' },
      h('option', { value: '' }, '＋ İçecek ekle…'),
      sortDrinks(available()).map((d) => h('option', { value: d.id }, d.name)));
    add.onchange = () => {
      const d = available().find((x) => x.id === add.value);
      if (d) lines.push({ drink: d, option: firstOption(d), qty: 1 });
      add.value = '';
      paint();
    };
    function paint() {
      list.replaceChildren(...lines.map((l, i) => h('div', { class: 'line' },
        h('div', { class: 'txt' }, h('b', {}, l.drink.name),
          (l.drink.optionChoices || []).length ? h('select', { class: 'input', onchange: (e) => { l.option = e.target.value; } },
            l.drink.optionChoices.map((c) => h('option', { value: c, selected: c === l.option }, c))) : null),
        h('div', { class: 'stepper' },
          h('button', { type: 'button', 'aria-label': l.qty === 1 ? 'Kaldır' : 'Azalt', onclick: () => { l.qty -= 1; if (l.qty < 1) lines.splice(i, 1); paint(); } }, l.qty === 1 ? ic('trash') : '−'),
          h('span', {}, l.qty),
          h('button', { type: 'button', 'aria-label': 'Arttır', onclick: () => { l.qty = Math.min(20, l.qty + 1); paint(); } }, '+')))));
      send.disabled = sending || !open || !lines.length;
      send.replaceChildren(ic(open ? 'check' : 'block'), !open ? ' Sipariş alınmıyor' : ` Gönder · ${lines.reduce((a, l) => a + l.qty, 0)} adet`);
    }
    send.onclick = async () => {
      if (sending) return;
      sending = true; paint();
      try {
        const res = await placeOrder({
          identity: getIdentity(), note: '',
          items: lines.map((l) => ({ drinkId: l.drink.id, name: l.drink.name, option: l.option, optionLabel: l.drink.optionLabel || '', qty: l.qty }))
        });
        location.hash = `#/done/${res.id}`;
      } catch (e) {
        console.error(e);
        sending = false; paint();
        toast('Sipariş gönderilemedi. Sipariş alımı kapalı olabilir.', 'err', 5000);
      }
    };
    box.replaceChildren(
      h('p', { class: 'lead', style: { textAlign: 'center', margin: 0 } }, `“${text}”`),
      unknown.length ? h('div', { class: 'alert warn' }, `Şunlar anlaşılmadı veya stokta yok: ${unknown.join(', ')}.`) : '',
      h('h3', { style: { margin: 0 } }, 'Siparişinizi kontrol edin'),
      list, add, send,
      h('button', { class: 'btn big ghost', type: 'button', onclick: () => { showListen(''); listen(); } }, ic('refresh'), ' Yeniden söyle'));
    paint();
    repaint = paint;
  }
  let repaint = () => {};

  showListen('');
  listen(); // menüden dokununca hemen dinlemeye başlar

  const unsubD = onSnapshot(collection(db, 'drinks'), (s) => { drinks = s.docs.map(dataOf); ready(); }, () => warn('Menü yüklenemedi.'));
  const unsubS = onSnapshot(doc(db, 'settings', 'app'), (s) => {
    open = (s.data() || {}).orderingOpen !== false;
    repaint();
  }, () => {});
  return () => { alive = false; if (rec) rec.abort(); unsubD(); unsubS(); };
}
