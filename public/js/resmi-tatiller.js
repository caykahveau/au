// Resmî tatil ve bayramlar (Sağlık Takvimi'ndeki kırmızı günler) ve arifeler, yıl yıl.
// Satır biçimi: [başlangıçAy, başlangıçGün, bitişAy, bitişGün, 'Ad', arife?]
// Dini bayram tarihleri her yıl değişir: yeni yıl için Diyanet takvimine bakarak ekleyin.
export const HOLIDAYS = {
  2026: [
    [1, 1, 1, 1, 'Yılbaşı'],
    [3, 19, 3, 19, 'Ramazan Bayramı Arifesi', 1],
    [3, 20, 3, 22, 'Ramazan Bayramı'],
    [4, 23, 4, 23, 'Ulusal Egemenlik ve Çocuk Bayramı'],
    [5, 1, 5, 1, 'Emek ve Dayanışma Günü'],
    [5, 19, 5, 19, 'Atatürk\'ü Anma, Gençlik ve Spor Bayramı'],
    [5, 26, 5, 26, 'Kurban Bayramı Arifesi', 1],
    [5, 27, 5, 30, 'Kurban Bayramı'],
    [7, 15, 7, 15, 'Demokrasi ve Birlik Günü'],
    [8, 30, 8, 30, 'Zafer Bayramı'],
    [10, 28, 10, 28, 'Cumhuriyet Bayramı Arifesi', 1],
    [10, 29, 10, 29, 'Cumhuriyet Bayramı']
  ],
  2027: [
    [1, 1, 1, 1, 'Yılbaşı'],
    [3, 8, 3, 8, 'Ramazan Bayramı Arifesi', 1],
    [3, 9, 3, 11, 'Ramazan Bayramı'],
    [4, 23, 4, 23, 'Ulusal Egemenlik ve Çocuk Bayramı'],
    [5, 1, 5, 1, 'Emek ve Dayanışma Günü'],
    [5, 15, 5, 15, 'Kurban Bayramı Arifesi', 1],
    [5, 16, 5, 19, 'Kurban Bayramı'],
    [5, 19, 5, 19, 'Atatürk\'ü Anma, Gençlik ve Spor Bayramı'],
    [7, 15, 7, 15, 'Demokrasi ve Birlik Günü'],
    [8, 30, 8, 30, 'Zafer Bayramı'],
    [10, 28, 10, 28, 'Cumhuriyet Bayramı Arifesi', 1],
    [10, 29, 10, 29, 'Cumhuriyet Bayramı']
  ]
};

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const key = (y, m, d) => y * 10000 + m * 100 + d;
const dayOf = (date) => key(date.getFullYear(), date.getMonth() + 1, date.getDate());

const ITEMS = Object.entries(HOLIDAYS).flatMap(([y, list]) => list.map(([m1, d1, m2, d2, name, arife]) => ({
  name, arife: !!arife, start: key(+y, m1, d1), end: key(+y, m2, d2),
  label: m1 === m2 && d1 === d2 ? `${d1} ${MONTHS[m1 - 1]}` : `${d1}-${d2} ${MONTHS[m1 - 1]}`
})));

// Verilen tarihte süren tatil/arife
export function today(date = new Date()) {
  const k = dayOf(date);
  return ITEMS.filter((i) => i.start <= k && k <= i.end);
}

// Önümüzdeki `days` gün içinde başlayacak tatiller (en fazla `max` adet); yıl sonunda ertesi yıla geçer
export function upcoming(date = new Date(), days = 14, max = 2) {
  const k0 = dayOf(date);
  const last = dayOf(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
  return ITEMS.filter((i) => i.start > k0 && i.start <= last).slice(0, max);
}
