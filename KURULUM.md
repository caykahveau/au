# Ankara Üniversitesi Çay-Kahve Sipariş - Kurulum

Arayüz kurumun web sunucusunda çalışır (derleme gerekmez). Giriş, veritabanı ve bildirim
için Google Firebase kullanılır; veriler Firebase'de tutulur.

## 1) Firebase (kurumun hesabıyla, boş yeni proje)
1. console.firebase.google.com > Proje ekle.
2. Authentication > Sign-in method: Email/Password'u açın. Anonymous kapalı kalsın.
3. Firestore Database > Create database (production mode).
4. Web uygulaması ekleyin; `firebaseConfig` değerlerini `public/js/firebase-config.js` dosyasına yazın.
   `ADMIN_EMAIL` alanı isteğe bağlıdır.
5. Authentication > Settings > Authorized domains: kurum alan adını ekleyin.
6. Authentication > Users > Add user ile yönetici hesabı açın. Firestore'da `admins`
   koleksiyonuna, belge kimliği bu kullanıcının UID'si olan bir kayıt ekleyin (ör. role: "admin").
7. `.firebaserc` içindeki YOUR_PROJECT_ID'yi değiştirin ve kuralları yayınlayın:
   `npx firebase-tools login` ve `npx firebase-tools deploy --only firestore`

## 2) Web sunucusu
- `public` klasörünün içeriğini sitenin kök veya alt klasörüne kopyalayın.
- HTTPS zorunludur (bildirim ve ana ekrana ekleme için).
- `sw.js`, `.js` ve `.css` dosyaları `Cache-Control: no-cache` ile sunulmalıdır.
- `.webmanifest` türü `application/manifest+json` olmalıdır (IIS'te MIME türü eklenmelidir).
- Kullanıcıların ağı gstatic.com, googleapis.com ve jsdelivr.net adreslerine erişebilmelidir.

## 3) Arka plan bildirimi (isteğe bağlı)
- Firebase Blaze planı gerekir.
- Cloud Messaging > Web Push sertifikaları > anahtar çifti oluşturun; genel anahtarı
  `firebase-config.js` içindeki `VAPID_KEY` alanına yazın.
- `npm install --prefix functions` ve `npx firebase-tools deploy --only functions`
- Firestore bölgesi europe-west1 değilse `PUSH_REGION` ortam değişkenini ayarlayın.

## 4) İlk kullanım
1. Yönetici girişi > Menü > "Başlangıç menüsünü yükle".
2. Kişiler ve Görevliler'i ekleyin.
3. Yönetim panelinde Kişiler sekmesinden her kullanıcıya 🔑 Hesap ile kullanıcı adı ve şifre tanımlayın.

Dosyaları güncellerken `public/sw.js` içindeki `CACHE` sürümünü artırın.

## 5) Güvenlik ayarları (Firebase Console, yayından önce)
- Authentication > Settings > User actions: "Email enumeration protection" açık olsun.
- Authentication > Settings > Password policy: en az 8 karakter zorunlu olsun.
- Google Cloud Console > APIs & Services > Credentials: web API anahtarını yalnızca uygulamanın alan adlarıyla sınırlayın.
- Yönetici hesabına uzun ve başka yerde kullanılmayan bir şifre verin.
- Kendi web sunucunuzda barındırırsanız `firebase.json` içindeki güvenlik başlıklarını sunucuya da ekleyin.
- İsteğe bağlı: App Check (ek kod gerektirir).
