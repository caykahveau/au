// Sürüm notları: yalnızca yönetici panelinde (Ayarlar) gösterilir. Her yayında en üste yeni sürüm eklenir.
import { h } from './util.js';
export const RELEASE_NOTES = [
  ['2.33.0', '01.01.2027 12:04', [
    'Veritabanı yazmaları azaltıldı: kullanıcıların aktiflik bilgisi 2 dakikada bir gönderiliyor. Çay ocağı ve basın görevlilerinin durum bilgisi dakikada bir gönderilmeye devam ediyor.'
  ]],
  ['2.33.0', '31.12.2026 22:46', [
    'Takvime kişiye özel not ve hatırlatma eklendi; o günün notu ana ekrandaki kartta görünüyor.',
    'Not, "Telefona ekle" ile telefonun takvimine alarmlı olarak eklenebiliyor.'
  ]],
  ['2.33.0', '31.12.2026 16:51', [
    'Dijital takvim eklendi: 2027 Ankara Üniversitesi önemli günleri, kategori süzgeci ve arama.',
    'Ana ekrandaki tatil kartı üniversitenin önemli günlerini de gösteriyor; dokununca takvim açılıyor.',
    '28 Ekim Cumhuriyet Bayramı arifesi tatil listesine eklendi.'
  ]],
  ['2.33.0', '31.12.2026 12:50', [
    'Yönetici basın görevlisi çağrılarını düzenleyebiliyor (durum ve notlar) ve silebiliyor.'
  ]],
  ['2.33.0', '31.12.2026 12:26', [
    'Veritabanı okumaları azaltıldı: sohbet rozeti yalnızca yeni mesajları okuyor, telefon ve tablette veriler cihazda saklanıyor, kullanıcı sayısı en fazla 3 dakikada bir yenileniyor.'
  ]],
  ['2.33.0', '31.12.2026 12:06', [
    '2027 resmî tatil ve bayramları eklendi; yıl sonunda yaklaşan tatil ertesi yıldan da gösteriliyor.'
  ]],
  ['2.33.0', '31.12.2026 10:09', [
    'Raporlar yeniden düzenlendi: Özet, Siparişler, Personel çağrıları ve Basın çağrıları bölümleri; bilgisayarda yan yana görünüm.',
    'Raporlara çay ocaklarına göre sipariş istatistiği eklendi.'
  ]],
  ['2.32.0', '30.12.2026 15:51', [
    '10 dakikayı geçen siparişler görevli ekranında sesli (konuşma) olarak bildiriliyor; "Ses ayarı"ndan kapatılabilir.'
  ]],
  ['2.31.0', '30.12.2026 15:24', [
    'Basın görevlisi gelen çağrıyı gerekçe belirterek reddedebiliyor; çağıran kişiye bildirim gidiyor.'
  ]],
  ['2.30.0', '30.12.2026 14:37', [
    'Görevli notuna yanıt gelince sipariş kartı yanıp sönüyor ve "Gördüm" denene kadar ses tekrar ediyor.',
    'Yanıt geldiğinde görevliye arka planda bildirim gidiyor.'
  ]],
  ['2.29.0', '30.12.2026 14:19', [
    'Sohbette mesajın altındaki emojiye dokununca kimlerin tepki verdiği görülüyor.'
  ]],
  ['2.28.0', '30.12.2026 14:14', [
    'Sohbete emoji düğmesi eklendi.',
    'Sohbette bir mesaja "Cevapla" ile alıntılayarak yanıt yazılabiliyor.'
  ]],
  ['2.27.0', '30.12.2026 09:26', [
    'Öğle yemeğinde tatlı olan günün kartı kapalı geliyor; tatlının adı görünüyor, dokununca menünün tamamı açılıyor.'
  ]],
  ['2.26.0', '30.12.2026 09:22', [
    'Öğle yemeği listesinde tatlı olan günler pembe çerçeve ve etiketle gösteriliyor; arama kutusuna "tatlı" yazınca bu günler listeleniyor.',
    '"Ana yemek" arama düğmesi kaldırıldı.'
  ]],
  ['2.25.0', '30.12.2026 09:16', [
    'Öğle yemeği listesinde ana yemek ve tatlı çeşidine göre arama eklendi.'
  ]],
  ['2.24.0', '30.12.2026 09:11', [
    'Raporlarda sayıya dokununca ilgili siparişlerin ve çağrıların detayı açılıyor.'
  ]],
  ['2.23.0', '29.12.2026 19:10', [
    'Raporlar bölümü varsayılan olarak bugünü gösteriyor.'
  ]],
  ['2.22.1', '29.12.2026 18:36', [
    '"Siparişiniz alındı" ekranında görünen "null" yazısı düzeltildi.'
  ]],
  ['2.22.0', '29.12.2026 17:55', [
    'Basın görevlisi çağrıya bakmazsa bildirim 10 saniye arayla iki kez daha gönderiliyor.',
    'Sipariş numarası sipariş veren ekranlarından kaldırıldı; görevli ve yönetici ekranında duruyor.'
  ]],
  ['2.21.0', '29.12.2026 16:12', [
    'Basın görevlisi ekranına "Ses ayarı" eklendi: talep sesinin türü ve yüksekliği seçilebiliyor.'
  ]],
  ['2.20.0', '29.12.2026 15:58', [
    'Basın görevlisine gelen talebin sesi yükseltildi. Sesin gecikmeli çalması düzeltildi.'
  ]],
  ['2.19.0', '29.12.2026 12:35', [
    'Görevli siparişe not yazdığında "Yanıtla" ile cevap verilebiliyor; yanıt görevlinin sipariş kartında görünüyor.'
  ]],
  ['2.18.0', '29.12.2026 11:14', [
    'Bilgisayarda yönetim ve görevli ekranı geniş görünüme geçti: sekmeler solda, siparişler Yeni / Hazırlanıyor / Hazır sütunlarında. ← → tuşlarıyla sekme değiştirilebiliyor.',
    'Sipariş durumları renk ve simgeyle ayrıldı.',
    'Personel çağrısı için ayrı ses seçimi ve yükseklik ayarı eklendi ("Ses ayarı").'
  ]],
  ['2.17.0', '29.12.2026 08:00', [
    'Raporlar bölümüne personel çağrısı ve basın görevlisi çağrısı istatistikleri eklendi; Excel\'e de aktarılıyor.',
    'Yönetici, "Aktif kullanıcılar" düğmesiyle uygulamayı kullananların adını ve kullanıcı adını görebiliyor.'
  ]],
  ['2.16.0', '28.12.2026 19:36', [
    'Sipariş sesi seçeneklerine "Acil alarm (dat dat)" eklendi.'
  ]],
  ['2.15.0', '28.12.2026 18:27', [
    'Siparişler ekranına "Ses ayarı" eklendi: sipariş sesinin türü ve yüksekliği cihaz başına seçilebiliyor.'
  ]],
  ['2.14.0', '27.12.2026 23:16', [
    'Yemek listesine arama eklendi: yemek adı yazınca hangi günlerde olduğu görünüyor.'
  ]],
  ['2.13.1', '27.12.2026 21:32', [
    'Sohbetteki dosyaları indirme düzeltildi. iPhone\'da "Kaydet / Paylaş" düğmesi açılıyor.'
  ]],
  ['2.13.0', '27.12.2026 17:01', [
    'Yeni: "Nasıl kullanılır?" rehberi. Ana ekranda isim kartındaki "?" düğmesinden açılıyor.'
  ]],
  ['2.12.0', '27.12.2026 16:03', [
    'Duyurularda bitiş tarihiyle birlikte bitiş saati de seçiliyor.',
    '"Öneri / sorun bildir" alt menüye ve Ayarlar\'a logodaki altın sarısı düğme olarak eklendi.',
    'Yeni: Duyurular. Yönetici "Duyuru" sekmesinden yayınlıyor, süresi dolunca kalkıyor; istenirse telefonlara bildirim gidiyor.',
    'Yeni: Ayarlar\'da "Öneri / sorun bildir". Yönetici "Sorunlar" sekmesinden yanıt yazıyor.',
    'Personel çağrısına yanıt verildiğinde ya da ilgilenildiğinde çağırana telefon bildirimi gidiyor (bildirim izni verenlere).',
    'Çağrı kayıtlarında ve "son görülme" bilgisinde saatin yanında tarih de gösteriliyor.',
    'Basın görevlisi çağır ekranında görevlilerin açık/kapalı durumu ve son görülme zamanı gösteriliyor.',
    'Basın görevlisi çağır ve Personel çağır bölümlerinde önceki talepler kapalı bir başlık altında toplanıyor.',
    'Ana ekranda uygulamayı açık tutan kişi sayısı gösteriliyor ("… kişi uygulamada").',
    'Yeni: Sohbet bölümü. Herkes tek ortak odada yazışabiliyor; mesajlara emoji ile tepki verilebiliyor.',
    'Sohbete fotoğraf ve dosya (en fazla 650 KB) eklenebiliyor, sesle yazılabiliyor, görünen ad değiştirilebiliyor.',
    'Sipariş menüsü, kaydırmaya gerek kalmadan tek ekrana sığacak şekilde küçültüldü.',
    'Yeni sürüm yayınlandığında açık olan uygulamada "Güncelle" uyarısı çıkıyor.',
    'Sohbetteki hazır mesajlar kaldırıldı.',
    'Güncelleme uyarısında sürümün tarih ve saati de gösteriliyor.',
    'Tatil ve bayram kartı çıkan günlerde de ana ekran tek sayfaya sığıyor.',
    'Sohbette kişi kendi mesajını düzenleyebiliyor; düzenlenen mesajda "düzenlendi" yazıyor.',
    'Yönetici için sohbet mesajlarının altına görünür "Sil" düğmesi eklendi.',
    'Sohbet düğmesinde okunmamış mesaj sayısı balon içinde gösteriliyor.',
    'Okunmamış mesaj sayısı, sipariş gibi diğer ekranlarda da üst çubuktaki sohbet düğmesinde görünüyor.',
    'Yönetici her içeceğin hangi kişilerin menüsünde görüneceğini seçebiliyor.',
    'Sipariş ekranında ve Ayarlar bölümünde çay ocağı görevlisinin açık/kapalı durumu ve son görülme zamanı gösteriliyor.',
    'Görevli durumu renkleri: açık yeşil, kapalı kırmızı.',
    'Yeni: Basın görevlisi çağırma (fotoğraf / video). Arama ve WhatsApp bağlantısı, görevliden not.',
    'Basın görevlileri için ayrı giriş ekranı; yöneticide "Basın" sekmesinden ekleme ve bölümü kimlerin göreceği seçimi.'
  ]],
  ['2.11.0', '26.12.2026 11:51', [
    'Yönetici, sayfanın altındaki sürüm bilgisine dokunarak sürüm notlarını açabiliyor.',
    'Sürüm bilgisi ve notlarda saat de gösteriliyor.'
  ]],
  ['2.10.1', '26.12.2026 11:43', ['Sürüm bilgisi ana ekranda kaydırmadan görünüyor.']],
  ['2.10.0', '26.12.2026 11:36', [
    'Ana ekran tek sayfaya sığacak şekilde düzenlendi.',
    'Öğle yemeği, Siparişlerim ve Yönetici paneli alt menüye alındı.',
    'Ayarlar ve Çıkış düğmeleri ismin yanında ikon olarak gösteriliyor.',
    'Ayarlar ekranı: kişi kendi çay ocağını ve şifresini değiştirebiliyor; parmak izi kilidi de buraya taşındı.',
    'Sipariş ve çağrılar, verildiği andaki çay ocağında kalıyor.',
    'Yönetici paneline sürüm notları eklendi.'
  ]],
  ['2.9.1', '25.12.2026 23:05', ['Dar ekranda Menü ve Görevliler listelerindeki kesilme düzeltildi.']],
  ['2.9.0', '25.12.2026 22:50', [
    'Her çay ocağı için ayrı "açık görevli yok" uyarısı.',
    'Siparişi iptal eden ya da teslim eden kişi gösteriliyor.',
    'Çağrı cümleleri ve çay ocakları Ayarlar sekmesinden düzenlenebiliyor.',
    'Bilgisayarda çağrı cümleleri oklarla kaydırılıyor.'
  ]],
  ['2.8.6', '25.12.2026 22:47', ['Görevli, siparişe not yazarak geri bildirim verebiliyor.']],
  ['2.8.5', '25.12.2026 22:42', ['Sesli sipariş yeniden ses kaydı gönderme olarak çalışıyor.']],
  ['2.8.4', '25.12.2026 22:36', [
    'Emojiler yerine yeni çizgi ikonlar.',
    'Görevli yalnızca kendi çay ocağının sipariş ve çağrılarını görüyor.',
    'Öğle yemeği listesi geri eklendi; görevliler de görebiliyor.'
  ]],
  ['2.8.3', '25.12.2026 13:36', ['Yönetici, kullanıcı ekranlarını kullanıp sipariş verebiliyor.']],
  ['2.8.2', '25.12.2026 12:41', ['Kişi ve görevli için çay ocağı seçimi.']]
];

// Açılır kapanır sürüm listesi (Ayarlar sekmesi ve alt bilgi penceresi aynı görünümü kullanır)
export const releaseList = () => RELEASE_NOTES.map(([version, date, items], i) => h('details', { class: 'release', open: i === 0 },
  h('summary', {}, h('b', {}, `Sürüm ${version}`), ` · ${date}`),
  h('ul', {}, items.map((t) => h('li', {}, t)))));
