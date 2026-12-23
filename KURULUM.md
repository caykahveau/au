# Ankara Üniversitesi Çay-Kahve Sipariş - Kurulum (kurum sunucusu)

Node.js + PostgreSQL. Firebase veya başka bir bulut veritabanı gerekmez; tüm veriler kurum sunucusunda kalır.

## Gerekenler
- Docker ve Docker Compose kurulu bir sunucu
- Bir alan adı ve HTTPS sertifikası (bildirim ve ana ekrana ekleme için zorunlu)

## Kurulum
1. `cp .env.example .env` komutuyla dosyayı kopyalayıp üç değeri doldurun.
2. `docker compose up -d --build`
3. Ters vekil sunucuda HTTPS adresini `http://127.0.0.1:8080` adresine yönlendirin. nginx örneği:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
location /api/events {
    proxy_pass http://127.0.0.1:8080;
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```
Alt klasörde yayınlanacaksa (ör. `/cay/`): `location /cay/ { proxy_pass http://127.0.0.1:8080/; }` (olay akışı için de aynı şekilde).

4. Yönetici girişi yapın, **Menü > Başlangıç menüsünü yükle**, sonra kişileri ve görevlileri ekleyin.
5. QR kodlarını uygulamayı kurum adresinden açarak üretin.

## Bildirimler
Anahtarlar ilk açılışta otomatik üretilir. Ekran kapalıyken bildirim, telefonun Google/Apple/Mozilla
bildirim servisinden geçer (içerik şifrelidir); sunucunun bu servislere HTTPS ile çıkabilmesi gerekir.
Yalnızca kurum içi ağ kullanılacaksa telefonların da bu servislere erişebilmesi gerekir.

## Yedekleme
`docker compose exec db pg_dump -U caykahve caykahve > yedek.sql`

## Güncelleme
Yeni dosyaları alın, `public/sw.js` içindeki `CACHE` sürümünün arttığından emin olun, `docker compose up -d --build`.

## Bilinen sınırlar
- Tek uygulama örneği olarak çalışır (birden fazla kopya desteklenmez).
- Kurum tek girişi (LDAP/SSO) yoktur.
