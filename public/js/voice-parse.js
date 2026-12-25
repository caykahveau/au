// Söylenen cümleyi sipariş satırlarına çevirir: "iki çay bir sade kahve" -> 2 Normal çay, 1 Sade Türk kahvesi.
const NUMBERS = { bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, yirmi: 20 };
const FILLER = new Set(['tane', 'adet', 've', 'de', 'da', 'daha', 'bana', 'bize', 'lutfen', 'istiyorum', 'istiyoruz', 'alabilir', 'miyim', 'miyiz', 'olsun', 'olarak', 'rica', 'ederim', 'alayim', 'alalim', 'getirin', 'bardak', 'fincan']);
// Bu sözler geçerse tahmin yürütülmez, yeniden söylemesi istenir.
const NEGATIVE = new Set(['iptal', 'olmasin', 'degil', 'istemiyorum', 'istemiyoruz', 'vazgectim', 'yerine']);

export function fold(text) {
  const map = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  return String(text || '').toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => map[c])
    .replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/\bkahve(si|ler)\b/g, 'kahve').replace(/\bcay(i|lar)\b/g, 'cay').replace(/\bneskafe\b/g, 'nescafe');
}

function aliases(drinks) {
  const list = new Map();
  const add = (phrase, d) => { if (d && !list.has(phrase)) list.set(phrase, d); };
  drinks.forEach((d) => list.set(fold(d.name), d));
  const find = (name) => drinks.find((d) => fold(d.name) === name);
  drinks.forEach((d) => {
    const n = fold(d.name);
    if (n.endsWith(' turk kahve')) add(n.replace(' turk kahve', ' kahve'), d);
    if (n.endsWith(' sekerli turk kahve')) add(n.replace(' sekerli turk kahve', ' kahve'), d);
  });
  add('cay', find('normal cay'));
  add('buyuk cay', find('buyuk bardak cay'));
  add('kahve', find('turk kahve'));
  add('sekersiz kahve', find('sade turk kahve'));
  return [...list].map(([phrase, drink]) => ({ words: phrase.split(' '), drink })).sort((a, b) => b.words.length - a.words.length);
}

export function parseOrder(text, drinks) {
  const words = fold(text).split(' ').filter(Boolean);
  if (words.some((w) => NEGATIVE.has(w))) return { lines: [], unknown: [], negative: true };
  const names = aliases(drinks);
  const options = drinks.flatMap((d) => d.optionChoices || []).map((o) => ({ words: fold(o).split(' '), label: fold(o) }))
    .sort((a, b) => b.words.length - a.words.length);
  const at = (i, seq) => seq.every((w, k) => words[i + k] === w);
  const optionOf = (d, label) => (d.optionChoices || []).find((o) => fold(o) === label);
  const lines = [];
  const unknown = [];
  let qty = null;
  let pending = null; // içecek adından önce söylenen seçenek

  for (let i = 0; i < words.length;) {
    const w = words[i];
    let num = /^\d+$/.test(w) ? Number(w) : NUMBERS[w];
    if (w === 'on' && NUMBERS[words[i + 1]] < 10) { num = 10 + NUMBERS[words[i + 1]]; i += 1; }
    if (num) { qty = w === 'bir' && qty ? qty : Math.min(20, num); i += 1; continue; }
    const hit = names.find((n) => at(i, n.words));
    if (hit) {
      let option = '';
      if (pending) { option = optionOf(hit.drink, pending) || ''; if (!option) unknown.push(pending); }
      lines.push({ drink: hit.drink, option, qty: qty || 1 });
      qty = null; pending = null; i += hit.words.length; continue;
    }
    const opt = options.find((o) => at(i, o.words));
    if (opt) {
      const last = lines[lines.length - 1];
      // "çay şekersiz" -> önceki içeceğe; "şekersiz nescafe" -> sonraki içeceğe
      if (last && !last.option && !qty && optionOf(last.drink, opt.label)) last.option = optionOf(last.drink, opt.label);
      else pending = opt.label;
      i += opt.words.length; continue;
    }
    if (!FILLER.has(w)) unknown.push(w);
    i += 1;
  }
  if (pending) unknown.push(pending);
  return { lines, unknown, negative: false };
}
