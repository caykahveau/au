// Söylenen cümleyi sipariş satırlarına çevirir: "iki çay bir sade kahve" -> 2 Normal çay, 1 Sade Türk kahvesi.
const NUMBERS = { bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, yirmi: 20 };
const FILLER = new Set(['tane', 'adet', 've', 'de', 'da', 'daha', 'bana', 'bize', 'lutfen', 'istiyorum', 'istiyoruz', 'alabilir', 'miyim', 'miyiz', 'olsun', 'olarak', 'rica', 'ederim', 'alayim', 'alalim', 'getirin', 'bardak', 'fincan', 'getir', 'getirir', 'misin', 'misiniz', 'verir', 'alabilirim']);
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
  add('acik', find('acik cay'));
  add('demli', find('demli cay'));
  add('buyuk cay', find('buyuk bardak cay'));
  add('kahve', find('turk kahve'));
  add('sekersiz kahve', find('sade turk kahve'));
  return [...list].map(([phrase, drink]) => ({ words: phrase.split(' '), drink })).sort((a, b) => b.words.length - a.words.length);
}

export function parseOrder(text, drinks) {
  // "iki şekerli" -> "2 seker" (ardından "kahve" geliyorsa içeceğin adıdır, dokunulmaz)
  const words = fold(text)
    .replace(/\b(bir|tek|iki|cift|uc|[123]) seker(?:li)?\b(?! (?:turk )?kahve)/g, (_m, n) => `${{ bir: 1, tek: 1, iki: 2, cift: 2, uc: 3 }[n] || n}#seker`)
    .split(' ').filter(Boolean);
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
  let counted = false; // son satırın adedi açıkça söylendi mi
  const hasDrink = (i) => names.some((n) => at(i, n.words));

  for (let i = 0; i < words.length;) {
    const w = words[i];
    const sugar = /^([123])#seker$/.exec(w);
    if (sugar) {
      const label = `${sugar[1]} seker`;
      const last = lines[lines.length - 1];
      const nextIsDrink = hasDrink(i + 1);
      // "iki şekerli çay": 2 çay mı, 2 şekerli 1 çay mı? Tahmin edilmez.
      if (nextIsDrink && !qty && sugar[1] !== '1') return { lines: [], unknown: [], negative: false, ambiguous: sugar[1] };
      if (!nextIsDrink && !qty && last && !last.option && optionOf(last.drink, label)) last.option = optionOf(last.drink, label);
      else pending = label;
      i += 1; continue;
    }
    let num = /^\d+$/.test(w) ? Number(w) : NUMBERS[w];
    if (w === 'on' && NUMBERS[words[i + 1]] < 10) { num = 10 + NUMBERS[words[i + 1]]; i += 1; }
    if (num) { qty = w === 'bir' && qty ? qty : Math.min(20, num); i += 1; continue; }
    const hit = names.find((n) => at(i, n.words));
    if (hit) {
      let option = '';
      if (pending) { option = optionOf(hit.drink, pending) || ''; if (!option) unknown.push(pending); }
      // Stokta olmayan içecek benzeriyle değiştirilmez, ayrıca bildirilir
      if (hit.drink.active === false || hit.drink.outOfStock === true) {
        unknown.push(`${hit.drink.name} (stokta yok)`);
        qty = null; pending = null; i += hit.words.length; continue;
      }
      counted = !!qty;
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
  // Sondaki sayı: "çay iki tane"
  if (qty) {
    const last = lines[lines.length - 1];
    if (last && !counted) last.qty = qty;
    else unknown.push(String(qty));
  }
  if (pending) unknown.push(pending);
  return { lines, unknown, negative: false };
}
