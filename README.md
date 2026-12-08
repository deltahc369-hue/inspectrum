# Inspectrum — DevTools Mobile

Ekstensi Chrome (Manifest V3) untuk menginspeksi **Chrome di Android** dan **tab desktop** dengan pengalaman yang mirip Chrome DevTools: DOM, console, network, debugger, storage, screencast interaktif, dan emulasi perangkat.

Semua berjalan lokal di komputer Anda. Tidak ada server cloud, tidak ada data yang dikirim ke internet.

---

## Daftar isi

- [Fitur](#fitur)
- [Persyaratan](#persyaratan)
- [Instalasi ekstensi](#instalasi-ekstensi)
- [Aplikasi Android (APK)](#aplikasi-android-apk)
- [Inspeksi tab desktop](#inspeksi-tab-desktop)
- [Inspeksi Chrome Android](#inspeksi-chrome-android)
  - [Persiapan perangkat](#1-persiapan-perangkat-android)
  - [Persiapan komputer](#2-persiapan-komputer)
  - [Jalankan bridge](#3-jalankan-bridge)
  - [Sambungkan ekstensi](#4-sambungkan-ekstensi)
  - [Wireless debugging](#wireless-debugging)
- [Panduan panel](#panduan-panel)
- [Pintasan keyboard](#pintasan-keyboard)
- [Pengaturan](#pengaturan)
- [Troubleshooting](#troubleshooting)
- [Batasan](#batasan)
- [Keamanan dan privasi](#keamanan-dan-privasi)
- [Struktur proyek](#struktur-proyek)
- [Pengembangan dan pengujian](#pengembangan-dan-pengujian)

---

## Fitur

| Panel | Kemampuan |
| --- | --- |
| **Elements** | Pohon DOM live, pilih elemen (picker), breadcrumb, edit/hapus HTML, edit teks, tambah/hapus atribut, panel Styles, Computed, Layout, DOM properties, pencarian DOM/CSS, paksa pseudo-state (`:hover`, `:focus`, dll.), salin selector/XPath, scroll into view. |
| **Console** | Evaluasi ekspresi di konteks halaman/frame, riwayat perintah, object inspector yang bisa diperluas, filter level log, pencarian, timestamp, preserve log, konteks eksekusi, clear. |
| **Network** | Rekaman request (XHR/Fetch, dokumen, script, CSS, gambar, font, media, WebSocket), filter teks/tipe, waterfall, status, ukuran, waktu, throttle (Fast 3G, Slow 3G, offline), nonaktifkan cache, preserve log, detail Headers/Payload/Preview/Response/Timing, export HAR. |
| **Sources** | Daftar script, lihat source, breakpoint per baris (Alt+klik untuk kondisi), pause/resume, step over/into/out, call stack, scope chain, evaluasi ekspresi pada call frame, pause on exceptions. |
| **Application** | Local & Session Storage (CRUD), Cookies (CRUD, filter host, flag), IndexedDB (database, object store, pagination, lihat/hapus/clear), Cache Storage (daftar & hapus), Service Worker (daftar & hentikan), pemakaian storage per origin dan hapus data situs. |
| **Device** | Screencast layar Android langsung di canvas, interaksi tap/gesture/mouse, scroll, keyboard, navigasi URL/back/forward, kirim teks, screenshot viewport & full page, preset emulasi (Pixel, Galaxy, iPhone, iPad, desktop), override DPR/mobile/User-Agent, CPU throttling, metrik runtime (JS heap, DOM nodes, layout, style recalc, script/task time). |

Fitur umum:

- Satu halaman inspector untuk banyak target: tab lokal, perangkat USB, perangkat Wi-Fi, atau endpoint DevTools langsung.
- Tema gelap/terang/mengikuti sistem.
- Dialog JavaScript halaman (`alert`, `confirm`, `prompt`) muncul sebagai modal yang bisa dijawab dari inspector.
- Status koneksi, error yang bisa ditindaklanjuti, dan toast notification.
- Download HAR, screenshot, dan source/response.
- Popup ekstensi untuk akses cepat ke tab aktif dan status Android.

---

## Persyaratan

- **Google Chrome / Chromium 114+** (desktop). Ekstensi memakai Manifest V3 dan `chrome.debugger`.
- **Python 3.9+** untuk bridge Android (tanpa library eksternal; cukup standard library).
- **Android Platform Tools (`adb`)** untuk inspeksi Android. Pastikan perintah `adb` ada di `PATH`.
- **Chrome di Android** dengan halaman yang ingin diinspeksi.
- Kabel USB (disarankan) atau jaringan Wi-Fi yang sama untuk wireless ADB.

> Catatan: ekstensi tetap bisa menginspeksi tab desktop tanpa Python/adb. Bridge hanya dibutuhkan untuk Android.

---

## Instalasi ekstensi

1. Buka `chrome://extensions`.
2. Aktifkan **Developer mode** (kanan atas).
3. Klik **Load unpacked**, pilih folder proyek ini (folder yang berisi `manifest.json`).
4. Ekstensi **Inspectrum** muncul di toolbar. Pin jika perlu.

Untuk memuat ulang setelah mengubah kode: klik ikon refresh pada kartu ekstensi di `chrome://extensions`.

---

## Aplikasi Android (APK)

Untuk inspeksi **langsung dari HP tanpa PC**, tersedia aplikasi Android ringan bernama **Inspectrum**.

- Berkas APK: `dist/inspectrum-1.0.0.apk`
- Sumber: folder `android/`
- Ukuran: sekitar 49 KB
- Minimum Android: 7.0 (API 24)
- Target SDK: 34

Fitur:

- Peramban WebView dengan kolom URL, back/forward, reload, mode desktop.
- Panel **DOM** untuk melihat struktur halaman.
- **Pencarian elemen/tag** di panel DOM: cari berdasarkan nama tag (`div`, `button`), selector (`#login`, `.card`, `nav a`), atau teks halaman. Hasil bisa dipilih untuk di-highlight dan dibuka detailnya; tombol **Lanjut** memindahkan highlight ke hasil berikutnya.
- **Element picker**: ketuk elemen untuk melihat selector, atribut, ukuran, gaya, teks, dan HTML.
- **Console**: log halaman, error, dan evaluasi JavaScript.
- **Network**: daftar request yang dimuat WebView.
- **Storage**: localStorage, sessionStorage, dan cookie.
- **Layar penuh panel inspeksi**: tombol ⛶ menyembunyikan toolbar, halaman, dan bilah sistem, sehingga panel memakai seluruh layar. Tekan tombol yang sama atau tombol Back untuk kembali.
- Hapus data situs dari menu.
- Tombol **INSPECT** membuka panel inspeksi; tekan sekali lagi untuk memilih elemen.
- WebView debugging diaktifkan, sehingga tetap bisa dibuka dengan DevTools lengkap via `chrome://inspect` di PC.

Batasan: aplikasi ini adalah inspector ringan di perangkat. Panel Network hanya menampilkan URL/method, bukan status atau body respons. Untuk DevTools lengkap (breakpoint, payload, timing, screencast), gunakan ekstensi desktop + bridge, atau hubungkan HP ke PC dan buka `chrome://inspect`.

### Memasang APK

1. Salin `inspectrum-1.0.0.apk` ke HP.
2. Buka berkas APK dari file manager.
3. Izinkan **Install unknown apps** untuk aplikasi file manager bila diminta.
4. Pasang, lalu buka **Inspectrum**.

APK ditandatangani dengan sertifikat debug. Saat sideload, Play Protect atau sistem mungkin menampilkan peringatan; pilih tetap pasang. Untuk distribusi Play Store, buat keystore rilis dan tanda tangani ulang.

### Build ulang APK

Prasyarat: JDK, `aapt2`, `dx` (paket `dalvik-exchange`), `zipalign`, `apksigner`, dan `android.jar`.

```bash
cd android
ANDROID_JAR=/path/ke/android-12/android.jar ./build.sh
```

Hasil build disalin ke `dist/inspectrum-1.0.0.apk`. Sertifikat debug dibuat otomatis di `android/.keys/` bila belum ada.

---

## Inspeksi tab desktop

1. Buka halaman `http`/`https`/`file` di Chrome desktop.
2. Klik ikon **Inspectrum** di toolbar.
3. Klik **Inspeksi tab aktif** atau pilih salah satu tab pada daftar.
4. Inspector terbuka di tab baru. Pilih panel lewat tab bar.

Tab internal seperti `chrome://...`, Chrome Web Store, dan halaman ekstensi lain tidak dapat diinspeksi karena dibatasi Chrome.

Jika muncul pesan **“Another debugger is already attached”**, tutup DevTools atau jendela inspector lain untuk tab tersebut, lalu coba lagi.

---

## Inspeksi Chrome Android

Alurnya: `Chrome Android` ⇄ `adb` ⇄ `bridge.py` ⇄ `ekstensi`.

Bridge diperlukan karena:

1. Chrome Android mengekspos DevTools melalui socket abstrak `chrome_devtools_remote` yang hanya dapat diakses lewat `adb forward`.
2. Server DevTools menolak koneksi WebSocket dengan origin `chrome-extension://...`. Bridge menghapus header `Origin` sebelum meneruskan handshake ke perangkat, sehingga ekstensi bisa terhubung.

### 1. Persiapan perangkat Android

1. Buka **Pengaturan → Tentang ponsel**.
2. Ketuk **Build number** 7 kali sampai muncul “Anda sekarang seorang pengembang”.
3. Buka **Pengaturan → Opsi pengembang**.
4. Aktifkan **USB debugging**.
5. Sambungkan ponsel ke komputer dengan kabel USB.
6. Saat dialog **“Allow USB debugging?”** muncul di ponsel, pilih **Allow** (centang “Always allow” agar tidak berulang).
7. Buka **Chrome** dan buka halaman yang ingin diinspeksi. Biarkan layar menyala.

### 2. Persiapan komputer

Pastikan `adb` tersedia:

```bash
adb version
adb devices
```

Contoh output yang benar:

```text
List of devices attached
R58M1234567    device
```

Jika status `unauthorized`, buka layar ponsel dan setujui dialog USB debugging. Jika `offline`, cabut dan sambungkan ulang kabel, atau jalankan `adb kill-server && adb start-server`.

Cara memasang Platform Tools:

- **Ubuntu/Debian:** `sudo apt install adb android-sdk-platform-tools-common`
- **macOS:** `brew install android-platform-tools`
- **Windows:** unduh *SDK Platform-Tools* dari situs Android Developers, ekstrak, lalu tambahkan foldernya ke `PATH`.
- **Semua platform:** Android Studio → SDK Manager → SDK Tools → Android SDK Platform-Tools.

### 3. Jalankan bridge

Dari folder proyek ini:

```bash
python3 bridge/bridge.py
```

Atau gunakan launcher yang disediakan:

```bash
# Linux / macOS
./bridge/start-bridge.sh
```

```bat
rem Windows
bridge\start-bridge.bat
```

Dengan opsi tambahan:

```bash
python3 bridge/bridge.py --port 9333 --verbose
python3 bridge/bridge.py --adb /path/ke/adb
```

Biarkan terminal tetap terbuka. Bridge hanya mendengarkan di `127.0.0.1:9333` secara default. Uji cepat:

```bash
curl http://127.0.0.1:9333/health
curl http://127.0.0.1:9333/devices
```

Detail endpoint dan arsitektur bridge ada di [`bridge/README.md`](bridge/README.md).

### 4. Sambungkan ekstensi

1. Klik ikon **Inspectrum**.
2. Pada kartu **Chrome di Android**, status akan menjadi **N perangkat** jika bridge dan adb berjalan.
3. Buka halaman inspector (tombol **Buka Inspectrum** / **Pilih halaman**) jika perlu.
4. Klik kartu perangkat untuk memperluas, lalu klik **Inspeksi** pada halaman yang diinginkan.
5. Panel inspector terbuka. Gunakan seperti DevTools desktop.

Jika perangkat tidak muncul:

- Pastikan terminal bridge masih berjalan.
- Klik **Refresh** pada kartu Android.
- Buka Chrome di ponsel (Chrome harus berjalan agar target muncul).
- Periksa `adb devices` dan `curl http://127.0.0.1:9333/devices`.
- Jika bridge berjalan di port lain, ubah **URL bridge** di Pengaturan.

### Wireless debugging

**Opsi A — Android 11+ (Wireless debugging, direkomendasikan):**

1. Di ponsel: **Opsi pengembang → Wireless debugging → aktifkan**.
2. Ketuk **Pair device with pairing code**; catat IP, port pairing, dan kode 6 digit.
3. Di komputer:

   ```bash
   adb pair 192.168.1.5:37123
   # masukkan kode pairing saat diminta
   adb connect 192.168.1.5:5555
   ```

   Port koneksi terlihat pada layar **Wireless debugging** (bukan port pairing).

4. Di ekstensi, refresh kartu Android.

**Opsi B — lewat USB lalu pindah ke Wi-Fi:**

```bash
adb tcpip 5555
adb connect 192.168.1.5:5555
# kabel bisa dilepas setelah koneksi Wi-Fi berhasil
```

Di popup/inspector, kolom Wi-Fi dapat menjalankan `adb connect ip:port` (pairing tetap dilakukan di terminal). Tombol refresh di samping kolom Wi-Fi menjalankan restart ADB.

Jika `adb connect` gagal, pastikan ponsel dan komputer di jaringan yang sama, firewall mengizinkan port ADB, dan wireless debugging masih aktif.

---

## Panduan panel

### Elements

- **Picker** (ikon panah / `Ctrl+Shift+C`): klik elemen di halaman untuk memilihnya. Tekan `Esc` untuk berhenti memilih.
- **Pohon DOM**: klik segitiga untuk membuka anak; elemen yang dipilih ditandai.
- **Breadcrumb** di atas panel memudahkan naik ke ancestor.
- **Edit HTML**: klik kanan elemen atau tombol edit; bisa juga hapus elemen.
- **Styles**: lihat aturan CSS yang berlaku, edit nilai properti, aktif/nonaktifkan deklarasi.
- **Computed**: nilai akhir setelah cascade.
- **Layout**: box model (margin/border/padding/content).
- **DOM**: properti dan atribut elemen.
- **Pseudo state**: paksa `:hover`, `:active`, `:focus`, `:focus-within`, `:visited`, dll. untuk menguji CSS.
- **Pencarian**: cari berdasarkan teks, selector, atau XPath.

### Console

- Ketik ekspresi JavaScript lalu `Enter` untuk evaluasi.
- Gunakan `Shift+Enter` untuk baris baru (jika didukung prompt multiline).
- Pilih konteks (top frame/iframe) di dropdown.
- Klik objek untuk melihat properti; tombol copy menyalin nilai.
- Filter level: log, info, warning, error, debug.
- **Preserve log** mempertahankan log saat navigasi (bisa diatur di Pengaturan).

### Network

- Klik **rekam** untuk menjeda/melanjutkan perekaman.
- Filter berdasarkan URL, tipe resource, atau status.
- **Throttle**: Fast 3G, Slow 3G, offline.
- **No cache** mengirim `Network.setCacheDisabled`.
- **Preserve** mempertahankan daftar saat navigasi.
- Klik request untuk membuka detail:
  - **Headers**: general, response, request, redirect.
  - **Payload**: query string, form data, JSON/body.
  - **Preview**: JSON dirapikan; gambar ditampilkan.
  - **Response**: body mentah.
  - **Timing**: blocked, DNS, connect, SSL, send, wait, receive.
- **Export HAR**: unduh semua request dalam format HAR 1.2.
- Klik dua kali request untuk membuka URL di tab baru.

Catatan: body yang sudah dibuang browser (misalnya karena cache atau buffer penuh) tidak dapat ditampilkan.

### Sources

- Saat panel dibuka, debugger diaktifkan dan daftar script dimuat.
- Klik nama script untuk melihat source.
- Klik nomor baris untuk memasang breakpoint. **Alt+klik** untuk breakpoint kondisional.
- Saat halaman dijeda:
  - **Call Stack** menampilkan frame; klik frame untuk pindah.
  - **Scope** menampilkan `this`, local, closure, global, dll.
  - **Eval di call frame** menjalankan ekspresi pada frame terpilih.
  - Tombol **Resume** (`F8`), **Step over** (`F10`), **Step into** (`F11`), **Step out** (`Shift+F11`).
- **Pause on exceptions**: none, uncaught, all.
- Breakpoint berbasis URL dipertahankan saat navigasi; breakpoint inline dibersihkan ketika dokumen berganti.

### Application

- Pilih bagian di sidebar kiri.
- **Local/Session Storage**: tambah, edit, hapus, kosongkan. Perubahan langsung dikirim ke halaman.
- **Cookies**: filter host aktif, tambah/edit/hapus, lihat HttpOnly/Secure/SameSite/expiry.
- **IndexedDB**: pilih database dan object store, lihat key/primary key/value (JSON), muat 50 entri berikutnya, hapus database, kosongkan store.
- **Cache Storage**: pilih cache, lihat request/response, buka URL, hapus cache.
- **Service Workers**: lihat registrasi dan versi, hentikan worker yang berjalan.
- **Penyimpanan Situs**: lihat usage/quota dan breakdown, hapus seluruh data origin.

Beberapa fitur storage dibatasi oleh dukungan CDP pada versi Chrome Android tertentu. Jika tidak tersedia, panel menampilkan pesan yang menjelaskan.

### Device

- **Screencast**: klik tombol play. Layar perangkat tampil di canvas. Jika tidak muncul, klik play ulang atau reload.
- **Interaksi**:
  - Mode **Sentuh** mengirim `Input.dispatchTouchEvent`; mode mouse mengirim event mouse.
  - Klik/tap, drag untuk gesture, scroll dengan roda mouse.
  - Fokuskan canvas lalu ketik untuk keyboard; tombol/gerakan khusus didukung (Enter, Backspace, Tab, Escape, panah, Delete, Home/End, PageUp/PageDown).
  - Kolom teks + **Kirim** memakai `Input.insertText` (berguna untuk teks panjang/Unicode).
- **Navigasi**: URL bar + **Buka**; tombol back/forward; reload; history halaman.
- **Screenshot**: viewport atau full page (maksimum 8000 px per sisi; gambar diperkecil proporsional jika lebih besar).
- **Emulasi**: preset perangkat, lebar/tinggi/DPR/mobile, terapkan/reset. Override User-Agent juga tersedia.
- **CPU throttling**: 1×–6×.
- **Metrik**: JS heap, DOM nodes, documents, frames, layout count, style recalc, script/task duration. Diperbarui berkala saat panel aktif.
- **Screencast otomatis** dapat dimatikan di Pengaturan; kualitas JPEG dapat diatur 30–90%.

---

## Pintasan keyboard

| Aksi | Pintasan |
| --- | --- |
| Buka inspector untuk tab aktif (global) | `Alt+Shift+A` |
| Panel Elements / Console / Network / Sources / Application / Device | `Ctrl+1` … `Ctrl+6` |
| Pilih elemen (picker) | `Ctrl+Shift+C` |
| Buka Console dan fokus prompt | `Ctrl+K` |
| Resume debugger | `F8` |
| Step over | `F10` |
| Step into | `F11` |
| Step out | `Shift+F11` |
| Tutup detail/modal/picker | `Esc` |

Di macOS, gunakan `Cmd` sebagai pengganti `Ctrl` untuk pintasan panel/picker/console. Pintasan global dapat diubah di `chrome://extensions/shortcuts`.

---

## Pengaturan

Klik ikon gerigi di inspector atau popup. Pengaturan disimpan di `chrome.storage.local`.

- **Tema**: dark, light, system.
- **URL bridge**: default `http://127.0.0.1:9333`.
- **Screencast otomatis** dan **kualitas screencast**.
- **Mode input**: otomatis (Android = sentuh, desktop = mouse), selalu sentuh, selalu mouse.
- **Preserve log Network**.
- **Timestamp Console**.
- **Tampilkan target tersembunyi** (untuk target non-page, jika didukung).
- **Reset pengaturan**.

Pengaturan theme juga diterapkan ke popup.

---

## Troubleshooting

### “Bridge tidak berjalan” / “Tidak dapat menghubungi bridge”

- Pastikan `python3 bridge/bridge.py` masih berjalan di terminal.
- Uji `curl http://127.0.0.1:9333/health`.
- Jika port dipakai proses lain, jalankan bridge dengan `--port 9334` lalu ubah URL bridge di Pengaturan.
- Jangan mengakses bridge dari perangkat lain; bind default hanya loopback.

### ADB tidak ditemukan

- Pasang Platform Tools dan pastikan `adb` ada di `PATH` (`adb version`).
- Atau jalankan bridge dengan `--adb /path/lengkap/ke/adb`.
- Restart bridge setelah mengubah `PATH`.

### Perangkat muncul sebagai `unauthorized`

- Buka layar ponsel dan setujui dialog **Allow USB debugging**.
- Jika dialog tidak muncul: cabut kabel, aktifkan ulang USB debugging, sambungkan lagi.
- Di Windows, pasang driver USB OEM jika perlu.

### Perangkat `offline`

```bash
adb kill-server
adb start-server
adb devices
```

Cabut-sambungkan kabel, atau restart ponsel jika tetap offline.

### Chrome Android tidak muncul / “Chrome tidak aktif”

- Pastikan Chrome benar-benar berjalan (bukan hanya tab di recent apps) dan ada halaman terbuka.
- Bridge membuat port forward ke `localabstract:chrome_devtools_remote`; socket ini hanya ada saat Chrome berjalan dengan remote debugging aktif.
- Coba buka halaman baru di Chrome, lalu refresh kartu perangkat.
- Restart Chrome Android jika perlu; jangan menutup paksa Chrome saat inspeksi.

### “Another debugger is already attached”

Tab lokal sedang di-debug oleh DevTools desktop atau jendela inspector lain. Tutup DevTools/jendela tersebut, lalu sambungkan ulang. Satu target hanya boleh memiliki satu sesi debugger pada satu waktu.

### WebSocket gagal / 403 pada mode endpoint langsung

Chrome modern menolak origin ekstensi pada endpoint langsung. Gunakan bridge (disarankan), atau jalankan Chrome desktop dengan:

```bash
google-chrome --remote-debugging-port=9222 --remote-allow-origins=*
```

Mode endpoint langsung tidak menghapus `Origin`, jadi hanya cocok untuk pengujian dengan flag tersebut.

### Screencast hitam / tidak bergerak

- Beberapa perangkat membatasi screencast saat layar mati atau Chrome di background. Nyalakan layar dan biarkan Chrome di foreground.
- Klik play ulang, atau pindahkan panel Device lalu kembali.
- Turunkan kualitas screencast jika jaringan/port lambat.
- Konten DRM (mis. video berproteksi) tidak dapat ditangkap.

### Network kosong

- Pastikan tombol rekam aktif.
- Interaksikan halaman setelah panel dibuka.
- Jika navigasi menghapus daftar, aktifkan **Preserve**.
- Untuk melihat body, nonaktifkan cache atau ulangi request.

### Breakpoint tidak berhenti

- Pastikan debugger aktif (panel Sources dibuka).
- Breakpoint pada baris kosong/komentar tidak valid; pasang pada statement.
- Script yang di-minify tetap bisa di-breakpoint, tetapi nomor baris mengikuti source asli.
- Service worker/worker target tidak termasuk daftar target halaman; gunakan endpoint langsung/CDP lain jika perlu.

### Full page screenshot gagal pada halaman sangat panjang

Ada batas 8000 px; gambar diperkecil. Halaman dengan `position: fixed` atau lazy-loading bisa menghasilkan hasil tidak sempurna.

### Ekstensi tidak bisa menginspeksi halaman tertentu

Chrome memblokir `chrome://`, Chrome Web Store, halaman ekstensi, dan beberapa halaman internal. Halaman dengan kebijakan khusus (mis. PDF viewer internal) juga terbatas.

---

## Batasan

- **Bukan pengganti penuh Chrome DevTools.** Panel Performance/Timeline, Memory heap snapshot, Coverage, Rendering, Layers, Animations, Changes, Lighthouse, CSS Overview, Media, dan WebAudio belum tersedia.
- Breakpoint: baris dan kondisional; belum ada breakpoint DOM/XHR/event listener, column breakpoint, atau logpoint.
- Network: belum ada replay request, block request patterns, atau cookie import; HAR hanya export.
- IndexedDB/Cache/Service Worker bergantung pada dukungan domain CDP di versi Chrome Android. Beberapa operasi mungkin ditolak pada target tertentu.
- Emulasi perangkat pada target Android dapat diabaikan atau dibatasi oleh Chrome Android; hasil terbaik untuk tab desktop.
- Screencast memakai JPEG dengan ukuran maksimum 1000 px dan acknowledgment per frame; kualitas bergantung perangkat/jaringan.
- Target worker/service worker tidak ditampilkan di daftar halaman (disaring), meskipun protokolnya mendukung.
- Satu target hanya bisa di-debug oleh satu klien; konflik dengan DevTools lain harus diselesaikan manual.
- Belum ada sinkronisasi pengaturan antar perangkat dan belum ada i18n selain Bahasa Indonesia.

---

## Keamanan dan privasi

- Bridge hanya mendengarkan di `127.0.0.1` secara default. **Jangan** memakai `--bind 0.0.0.0` di jaringan yang tidak tepercaya; siapa pun yang bisa mengakses bridge dapat mengendalikan Chrome perangkat.
- Bridge tidak memiliki autentikasi. Ini dirancang untuk penggunaan lokal di komputer pengembang.
- Tidak ada data yang dikirim ke server pihak ketiga. Ekstensi berkomunikasi dengan bridge lokal dan target DevTools.
- Ekstensi meminta permission `debugger`, `tabs`, dan host `<all_urls>` agar dapat menginspeksi halaman apa pun. Hanya muat ekstensi dari sumber yang Anda percaya.
- ADB memberi akses sangat luas ke perangkat. Matikan **USB debugging** setelah selesai, terutama di perangkat bersama.
- Bridge menghapus header `Origin` hanya pada tunnel WebSocket lokal ke perangkat Anda. Ini tidak membuka akses dari jaringan luar karena bind loopback.
- Body response, cookie, dan storage dapat berisi data sensitif. HAR/screenshot yang diunduh juga. Simpan dan bagikan dengan hati-hati.

---

## Struktur proyek

```text
.
├── manifest.json              # Manifest V3, permission, CSP, commands
├── background.js              # Service worker: context menu, shortcut, buka inspector
├── inspector.html             # Halaman utama inspector
├── inspector.css              # Tema & layout DevTools
├── popup.html / popup.css / popup.js
├── icons/                     # PNG ikon ekstensi (16–256)
├── src/
│   ├── app.js                 # Shell aplikasi, koneksi, target, dialog, settings
│   ├── cdp.js                 # Klien CDP lokal (chrome.debugger) & WebSocket remote
│   ├── connections.js         # Penemuan tab lokal, bridge, endpoint langsung
│   ├── dom.js                 # Helper DOM, format, modal, toast, download
│   ├── icons.js               # Ikon SVG
│   ├── settings.js            # Pengaturan & tema (chrome.storage.local)
│   ├── bus.js                 # Event bus
│   └── panels/
│       ├── elements.js
│       ├── console.js
│       ├── network.js
│       ├── sources.js
│       ├── application.js
│       └── device.js
├── bridge/
│   ├── bridge.py              # Bridge HTTP/WS + adb forward
│   └── README.md              # Detail endpoint, arsitektur, keamanan
├── tools/
│   ├── make_icons.py          # Generator ikon PNG
│   └── icon-master.png
└── tests/
    ├── test_bridge.py         # Uji integrasi bridge tanpa perangkat
    ├── mock_adb.py
    ├── mock_devtools.py
    └── mock_forwarder.py
```

---

## Pengembangan dan pengujian

### Membuat paket rilis

```bash
python3 tools/package.py
```

Perintah ini membuat dua arsip di folder `dist/`:

- `inspectrum-<versi>-extension.zip` — hanya berkas ekstensi. Ekstrak, lalu muat foldernya lewat **Load unpacked**.
- `inspectrum-<versi>-lengkap.zip` — seluruh proyek, termasuk bridge, tes, dan alat bantu.

### Cek sintaks JavaScript

Ekstensi memakai ES module native. Node.js dapat dipakai untuk memvalidasi sintaks:

```bash
mkdir -p /tmp/check
for f in background.js popup.js src/*.js src/panels/*.js; do
  cp "$f" "/tmp/check/$(basename "$f" .js).mjs"
  node --check "/tmp/check/$(basename "$f" .js).mjs"
done
```

### Uji bridge dengan mock

Tidak perlu perangkat Android atau Chrome:

```bash
python3 tests/test_bridge.py
```

Tes menjalankan mock DevTools HTTP/WebSocket, mock `adb`, dan mock port forwarder. Yang diuji: health, daftar perangkat, rewrite URL target, endpoint connect/restart, CORS, dan tunnel WebSocket (termasuk penghapusan `Origin`).

### Uji manual dengan perangkat

1. Jalankan bridge dengan `--verbose`.
2. Buka `chrome://extensions`, reload ekstensi setelah perubahan.
3. Buka halaman inspector, pilih perangkat dan halaman.
4. Uji tiap panel; perhatikan terminal bridge dan Console DevTools untuk error.

### Regenerasi ikon

```bash
python3 tools/make_icons.py
```

Membutuhkan Pillow (`python3 -m pip install pillow`). Master disimpan di `tools/icon-master.png`.

### Menambah panel

1. Buat modul di `src/panels/<nama>.js` yang mengekspor `create<Name>Panel(ctx)`.
2. Objek panel harus menyediakan `id`, `title`, `icon`, `el`, `onConnect(cdp, target)`, `onDisconnect()`, `onActivate()`, `onDeactivate()`, dan opsional `cancel()`.
3. Daftarkan factory di `src/app.js` (`buildPanels`) dan `panelOrder`.
4. Tambahkan gaya di `inspector.css` bila perlu.

Panel menerima `ctx` berisi `bus`, getter `cdp`/`target`, `openSettings`, `showConnections`, dan `setStatus`.

---

## Lisensi

Belum ditentukan. Tambahkan file `LICENSE` sesuai kebutuhan sebelum distribusi.
