// Nasıl kullanılır: uygulamanın tanıtımı ve kullanım rehberi (#/help).
// Uygulamada bir özellik değişirse buradaki anlatımı da güncelleyin.
import { h } from './util.js';
import { ic } from './icons.js';

const SECTIONS = [
  ['cup', 'İçecek siparişi', [
    'Ana ekranda "İçecek siparişi ver"e dokunun.',
    'İçeceğin yanındaki "+ Ekle" ya da "Seç" düğmesiyle sepete ekleyin.',
    'Alttaki "Siparişi gönder"e dokunun, isterseniz not yazıp "Siparişi onayla" deyin.',
    'Stokta olmayan içecek için "Haber ver" ile telefon numaranızı bırakabilirsiniz.'
  ]],
  ['mic', 'Sesli sipariş', [
    '"Sesli sipariş"e dokunup "Kayda başla" deyin.',
    'İsteğinizi söyleyin (en fazla 15 saniye), dinleyip "Gönder"e dokunun.',
    'İlk kullanımda mikrofon izni vermeniz gerekir.'
  ]],
  ['list', 'Siparişlerim', [
    'Alt menüdeki "Siparişlerim"den siparişinizin durumunu izleyin: Alındı, Hazırlanıyor, Servis ediliyor, Teslim edildi.',
    'Sipariş yalnızca "Alındı" durumundayken iptal edilebilir.',
    'Görevli siparişinize not yazarsa "Yanıtla" düğmesiyle cevap verebilirsiniz.'
  ]],
  ['bell', 'Personel çağırma', [
    '"Personel çağır"a dokunun, hazır bir cümle seçin ya da kısa mesaj yazın (isteğe bağlı).',
    '"Çağır"a dokunduğunuzda personelin ekranında zil çalar.',
    'Yanıt gelmezse 5 dakika sonra tekrar çağırabilirsiniz.'
  ]],
  ['camera', 'Basın görevlisi çağırma', [
    'Bu bölüm yalnızca yetki verilen kişilerde görünür.',
    'Fotoğraf ya da video seçin, görevliyi seçip "Görevliyi çağır"a dokunun. İsterseniz telefonla ya da WhatsApp ile de ulaşabilirsiniz.',
    'Görevli çağrıyı reddederse gerekçesi görünür ve size bildirim gelir; başka bir görevli çağırabilirsiniz.'
  ]],
  ['lunch', 'Öğle yemeği ve duyurular', [
    'Alt menüdeki "Öğle yemeği"nden yemek listesini görün.',
    'Arama kutusuna yemek adı yazarak o yemeğin hangi günlerde olduğunu görün.',
    'Duyuru olduğunda ana ekranın üstünde bir şerit çıkar; dokunarak tamamını okuyun.'
  ]],
  ['chat', 'Sohbet', [
    'Herkesin yazıştığı ortak bir odadır.',
    'Fotoğraf ve dosya (en fazla 650 KB) gönderebilir, mesajlara tepki verebilirsiniz.',
    'Bir mesajın altındaki "Cevapla" ile o mesajı alıntılayarak yanıt yazabilirsiniz.',
    'Mesaj kutusundaki 😊 düğmesiyle emoji ekleyebilirsiniz.',
    'Mesajın altındaki emojiye dokunarak kimlerin tepki verdiğini görebilirsiniz.',
    'Kendi mesajınızı düzenleyebilir, görünen adınızı değiştirebilirsiniz.'
  ]],
  ['gear', 'Ayarlar', [
    'İsminizin yanındaki dişli düğmesinden açılır.',
    'Çay ocağınızı seçin; sipariş ve çağrılarınız o ocağa gider.',
    'Şifrenizi değiştirebilir, bildirimleri açabilir, destekleyen telefonlarda parmak izi kilidi kullanabilirsiniz.'
  ]],
  ['edit', 'Öneri / sorun bildirme', [
    'Alt menüdeki "Öneri"ye dokunun, konu seçip mesajınızı yazın.',
    'Mesaj adınızla gider, yalnızca yönetici görür. Yanıtı aynı ekranda görürsünüz.'
  ]],
  ['phone', 'Telefonun ana ekranına ekleme', [
    'iPhone: Safari\'de Paylaş → "Ana Ekrana Ekle".',
    'Android: Chrome menüsünden "Ana ekrana ekle" ya da "Uygulamayı yükle".',
    'iPhone\'da bildirim alabilmek için uygulamayı ana ekrandan açmanız gerekir.'
  ]]
];

export function helpView(main, _args, ctx) {
  ctx.setTitle('Nasıl kullanılır?', '#/');
  main.append(h('div', { class: 'stack', style: { maxWidth: '640px', margin: '0 auto' } },
    h('p', { style: { margin: 0 } }, 'Bu uygulamayla çay, kahve ve diğer içecekleri sipariş edebilir, personel çağırabilirsiniz. Ayrıntı için bir başlığa dokunun.'),
    ...SECTIONS.map(([icon, title, items]) => h('details', { class: 'card past-box' },
      h('summary', {}, ic(icon), ' ' + title),
      h('ul', { style: { margin: '8px 0 0', paddingLeft: '20px' } }, items.map((t) => h('li', {}, t)))))));
}
