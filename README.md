# Roowii

craftrise + sonoyuncu + discord bilgilerini toplayıp telegram'a yollar.

![VirusTotal](vt.png)

[Kurulum videosunu izle](https://streamable.com/jrmc3d)

## özellikler

- **CraftRise** — `%APPDATA%\.craftrise\config.json` içinden kayıtlı kullanıcı adı ve şifreyi çözer (AES-128-ECB + katmanlı base64).
- **Sonoyuncu** — `%APPDATA%\.sonoyuncu\config.json` içinden kullanıcı adı ve şifreyi çözer (AES-256-CBC).
- **Discord** — token çalma:
  - Desteklenen client'lar: Discord, Discord Canary, Discord PTB, Discord Dev, BetterDiscord, Lightcord.
  - `Local State` içindeki master key'i DPAPI ile çözer.
  - LevelDB (`Local Storage/leveldb`) içinden şifreli token'ları AES-256-GCM ile açar.
  - Şifreli token bulunamazsa plain regex ile tarar.
  - Token'ı Discord API üzerinden doğrular, kullanıcı adı + id + e-posta + nitro bilgisini çeker.
  - Tekrar eden token'lar filtrelenir (her token bir kez gönderilir).
- **Telegram** — raporu HTML formatında gönderir, 3800 karakter üzerinde parçalara böler, hata durumunda 3 deneme + düz metin fallback.
- **Electron + portable exe** — tek `.exe` olarak derlenir, çalıştıktan sonra sessizce kapanır.
- **Obfuscation** — `src/uwu.js` derlenmeden önce `sencenasulobf.js` ile obfuscate edilir.


## kurulum
[Kurulum videosunu izle](https://streamable.com/jrmc3d)

windows + node 18+ yeter. ilk buildde electron indirir.

token için:
- @BotFather -> /newbot -> token al
- @ChatidTelegramBot -> chat id al

`src/uwu.js` üstünde iki satır:

```js
const TELEGRAM_BOT_TOKEN = "1234567890:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
const TELEGRAM_CHAT_ID = "1234567";
```

token ve chat id'yi girdikten sonra `build.bat` çalıştır (İlk çalıştırmada libleri yüklediği için uzun sürebilir), bitince `dist` klasörüne `Roowii.exe` olarak gelecek.

## build komutları

```bat
build.bat          :: bağımlılıkları kur + obfuscate + exe üret
npm run start      :: electron ile direkt çalıştır
npm run obf        :: sadece obfuscate (uwu.obf.js üretir)
npm run build      :: obfuscate + electron-builder
```

## not

- `src/icon.png` exe simgesi istediğiniz gibi değişebilirsiniz
- exe'yi çalıştıran makinede Discord / CraftRise / Sonoyuncu kurulu ve giriş yapılmış olmalı, yoksa ilgili blok `bulunamadı` döner.

full opensource, bir sorun olursa discord: **roowiixd**
[Kurulum videosunu izle](https://streamable.com/jrmc3d)
