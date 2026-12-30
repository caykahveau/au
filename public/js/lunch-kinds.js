// Öğle yemeği: yemek adından ana yemek / tatlı çeşidini tahmin eder (saf fonksiyonlar).
const NOT_MAIN = /ÇORBA|TATLI|CACIK|KOMPOSTO|HOŞAF|TURŞU|PİLAV(?!.*(TAVUK|ET))|^TOPLAM:/;
const MAIN = [
  ['Tavuk', /TAVUK|PİLİÇ|HİNDİ|ŞİNİTZEL/],
  ['Et', /(^| )(ET|ETLİ)( |$)|DANA|KUZU|KAVURMA|ROSTO|HAŞLAMA/],
  ['Köfte ve kebap', /^(?!.*MERCİMEK KÖFTE).*(KÖFTE|KEBA[PB]|DÖNER)/],
  ['Balık', /BALI[KĞ]|HAMSİ|SOMON|LEVREK|ÇİPURA|MEZGİT|PALAMUT|USKUMRU/],
  ['Kuru baklagil', /KURU FASULYE|NOHUT|BARBUNYA|MERCİMEK (YEMEĞİ|MUSAKKA)/],
  ['Sebze', /^(?!.*(SALATA|BÖREK)).*(DOLMA|SARMA|MUSAKKA|KARNIYARIK|TÜRLÜ|PATLICAN|KABAK|ISPANAK|PIRASA|KARNABAHAR|BEZELYE|BAMYA|KAPUSKA|TAZE FASULYE|BİBER)/]
];
const SWEET = [
  ['Sütlü', /SÜTLAÇ|MUHALLEBİ|KAZANDİBİ|PUDİNG|SUPANGLE|KEŞKÜL|TRİLEÇE|PROFİTEROL|GÜLLAÇ|SÜTLÜ TATLI/],
  ['Şerbetli', /BAKLAVA|KADAYIF|REVANİ|ŞEKERPARE|TULUMBA|KEMALPAŞA|LOKMA|KALBURABASTI|ŞÖBİYET/],
  ['Meyve', /(^| )MEYVE( |$)|^(ELMA|PORTAKAL|MANDALİNA|MUZ|KARPUZ|KAVUN|ÜZÜM|ARMUT|ŞEFTALİ)$/],
  ['Diğer tatlı', /TATLI|HELVA|AŞURE|(^| )KEK( |$)|BROWNIE|PASTA$|DONDURMA/]
];
export const GROUPS = { main: { label: 'Ana yemek', kinds: MAIN.map((k) => k[0]) }, sweet: { label: 'Tatlı', kinds: SWEET.map((k) => k[0]) } };

// Yemek adının girdiği çeşitler (birden fazla olabilir: "Etli nohut" hem Et hem Kuru baklagil)
export function kindsOf(group, dish) {
  const name = String(dish).toLocaleUpperCase('tr').replace(/\s*\(?\s*\d+\s*(KKAL|KCAL)\s*\)?\.?$/, '').replace(/\s+/g, ' ').trim();
  if (group === 'main') return NOT_MAIN.test(name) ? [] : MAIN.filter(([, re]) => re.test(name)).map(([k]) => k);
  if (/ÇORBA|^TOPLAM:/.test(name)) return [];
  const found = SWEET.filter(([, re]) => re.test(name)).map(([k]) => k);
  return found.length > 1 ? found.filter((k) => k !== 'Diğer tatlı') : found;
}
