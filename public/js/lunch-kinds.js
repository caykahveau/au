// Öğle yemeği: yemek adından tatlı çeşidini tahmin eder (saf fonksiyonlar).
const SWEET = [
  ['Sütlü', /SÜTLAÇ|MUHALLEBİ|KAZANDİBİ|PUDİNG|SUPANGLE|KEŞKÜL|TRİLEÇE|PROFİTEROL|GÜLLAÇ|SÜTLÜ TATLI/],
  ['Şerbetli', /BAKLAVA|KADAYIF|REVANİ|ŞEKERPARE|TULUMBA|KEMALPAŞA|LOKMA|KALBURABASTI|ŞÖBİYET/],
  ['Meyve', /(^| )MEYVE( |$)|^(ELMA|PORTAKAL|MANDALİNA|MUZ|KARPUZ|KAVUN|ÜZÜM|ARMUT|ŞEFTALİ)$/],
  ['Diğer tatlı', /TATLI|HELVA|AŞURE|(^| )KEK( |$)|BROWNIE|PASTA$|DONDURMA/]
];
export const GROUPS = { sweet: { label: 'Tatlı', kinds: SWEET.map((k) => k[0]) } };

// Yemek adının girdiği tatlı çeşitleri
export function kindsOf(group, dish) {
  const name = String(dish).toLocaleUpperCase('tr').replace(/\s*\(?\s*\d+\s*(KKAL|KCAL)\s*\)?\.?$/, '').replace(/\s+/g, ' ').trim();
  if (/ÇORBA|^TOPLAM:/.test(name)) return [];
  const found = SWEET.filter(([, re]) => re.test(name)).map(([k]) => k);
  return found.length > 1 ? found.filter((k) => k !== 'Diğer tatlı') : found;
}
