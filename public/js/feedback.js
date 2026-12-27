// Öneri / sorun bildirimi: kişi yazar, yönetici okur ve yanıtlar.
import { db, session, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp } from './firebase.js';
import { h, toast, modal, fmtDateTime, toDate } from './util.js';
import { ic } from './icons.js';

const TOPICS = ['Genel', 'Çay ocağı', 'Basın', 'Uygulama'];
const errToast = (e) => { console.error(e); toast('Hata: ' + (e.code || e.message), 'err', 5000); };
const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))
  .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));

const card = (f, who, actions) => h('div', { class: 'press-card ' + (f.reply ? 'st-done' : 'st-open') },
  h('div', { class: 'row between' }, h('b', {}, who), h('span', { class: 'press-state' }, f.reply ? 'Yanıtlandı' : 'Bekliyor')),
  h('div', { class: 'muted small' }, `${f.topic} · ${fmtDateTime(toDate(f.createdAt) || new Date())}`),
  h('div', { class: 'fb-text' }, f.text),
  f.reply ? h('div', { class: 'press-reply fb-text' }, ic('note'), ` Yanıt: ${f.reply}`) : null,
  actions || null);

// ---------- Kişi ekranı (#/feedback) ----------
export function feedbackView(main, _args, ctx) {
  ctx.setTitle('Öneri / sorun bildir', '#/');
  const id = session.member;
  const uid = session.user.uid;
  let topic = TOPICS[0];

  const topicRow = h('div', { class: 'fb-topics' });
  const paint = () => topicRow.replaceChildren(...TOPICS.map((t) => h('button', { type: 'button', class: 'chip' + (t === topic ? ' on' : ''), onclick: () => { topic = t; paint(); } }, t)));
  paint();

  const text = h('textarea', { class: 'input', maxlength: '500', rows: '4', placeholder: 'Öneriniz ya da yaşadığınız sorun', 'aria-label': 'Mesajınız' });
  const send = h('button', { class: 'btn big', type: 'submit' }, 'Gönder');
  const form = h('form', { class: 'card stack', onsubmit: async (e) => {
    e.preventDefault();
    if (!text.value.trim()) { toast('Lütfen mesajınızı yazın', 'err'); return; }
    send.disabled = true;
    try {
      await addDoc(collection(db, 'feedback'), { ownerUid: uid, userId: id.userId, name: id.name, topic, text: text.value.trim(), createdAt: serverTimestamp() });
      text.value = '';
      toast('Bildiriminiz iletildi', 'ok', 4000);
    } catch (err) { errToast(err); }
    send.disabled = false;
  } }, h('b', {}, 'Konu'), topicRow, text, send,
  h('p', { class: 'muted small', style: { margin: 0 } }, 'Adınızla gönderilir, yalnızca yönetici görür. Yanıtı bu ekranda görürsünüz.'));

  const pastTitle = h('summary');
  const pastList = h('div', { class: 'stack' });
  const past = h('details', { class: 'past-box', hidden: true }, pastTitle, pastList);
  main.append(form, past);

  return onSnapshot(query(collection(db, 'feedback'), where('ownerUid', '==', uid)), (s) => {
    const list = rows(s);
    past.hidden = !list.length;
    const replied = list.filter((f) => f.reply).length;
    pastTitle.textContent = `Önceki bildirimlerim (${list.length})` + (replied ? ` · ${replied} yanıt` : '');
    pastList.replaceChildren(...list.slice(0, 10).map((f) => card(f, 'Siz')));
  }, (e) => console.warn(e));
}

// ---------- Yönetici sekmesi ----------
export function feedbackTab(box) {
  const list = h('div', { class: 'stack' }, h('div', { class: 'spinner' }, 'Yükleniyor…'));
  box.append(list);

  function reply(f) {
    const field = h('textarea', { class: 'input', maxlength: '500', rows: '4', 'aria-label': 'Yanıt' });
    field.value = f.reply || '';
    const close = modal(`${f.name} için yanıt`, h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (!field.value.trim()) return;
      close();
      updateDoc(doc(db, 'feedback', f.id), { reply: field.value.trim(), repliedAt: serverTimestamp() }).catch(errToast);
    } }, field, h('button', { class: 'btn big', type: 'submit' }, 'Gönder')));
    setTimeout(() => field.focus(), 50);
  }

  return onSnapshot(query(collection(db, 'feedback'), orderBy('createdAt', 'desc'), limit(100)), (s) => {
    const all = rows(s);
    const open = all.filter((f) => !f.reply);
    const done = all.filter((f) => f.reply);
    const item = (f) => card(f, f.name, h('div', { class: 'press-actions' },
      h('button', { class: 'btn sm', type: 'button', onclick: () => reply(f) }, ic('note'), f.reply ? ' Yanıtı düzenle' : ' Yanıt yaz'),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { if (confirm('Bu bildirim silinsin mi?')) deleteDoc(doc(db, 'feedback', f.id)).catch(errToast); } }, ic('trash', 16), ' Sil')));
    list.replaceChildren(
      ...(open.length ? open.map(item) : [h('div', { class: 'empty' }, 'Yanıt bekleyen bildirim yok.')]),
      ...(done.length ? [h('details', { class: 'past-box' }, h('summary', {}, `Yanıtlananlar (${done.length})`), h('div', { class: 'stack' }, done.map(item)))] : []));
  }, errToast);
}
