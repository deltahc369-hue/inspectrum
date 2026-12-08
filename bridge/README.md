# Bridge Inspectrum

Bridge lokal Python 3 (standard library saja) yang menghubungkan ekstensi Chrome **Inspectrum** ke Chrome DevTools Protocol (CDP) di perangkat Android.

```
Ekstensi (chrome-extension://)
        │  HTTP / WebSocket
        ▼
bridge.py  (127.0.0.1:9333)
        │  adb forward tcp:93xx → localabstract:chrome_devtools_remote
        ▼
Chrome Android (CDP)
```

## Mengapa bridge diperlukan?

1. **Akses socket.** Chrome Android mengekspos endpoint DevTools pada socket abstrak `chrome_devtools_remote`, bukan port TCP di perangkat. `adb forward` membuat port lokal yang meneruskan ke socket tersebut.
2. **Origin WebSocket.** Server DevTools modern menolak handshake WebSocket yang membawa `Origin: chrome-extension://...`. Bridge melakukan handshake ke perangkat tanpa header `Origin`, lalu meneruskan frame WebSocket apa adanya.

Bridge bukan server aplikasi: tidak ada database, tidak ada penyimpanan, dan tidak ada koneksi keluar selain `adb` dan `127.0.0.1`.

## Menjalankan

```bash
python3 bridge/bridge.py
```

Opsi:

| Opsi | Default | Keterangan |
| --- | --- | --- |
| `--port` | `9333` | Port HTTP/WS bridge. |
| `--bind` | `127.0.0.1` | Alamat bind. Jangan pakai `0.0.0.0` kecuali benar-benar paham risikonya. |
| `--adb` | `adb` / env `ADB` | Path atau nama executable adb. |
| `--verbose`, `-v` | mati | Log rinci untuk debugging. |
| `--version` | — | Cetak versi. |

Contoh:

```bash
python3 bridge/bridge.py --port 9334 --adb /opt/android-platform-tools/adb --verbose
```

Jika port sudah dipakai, bridge akan memberi tahu. Hentikan proses lain atau gunakan port lain; jangan lupa menyesuaikan **URL bridge** di Pengaturan ekstensi.

## Endpoint

### `GET /health`

```json
{
  "ok": true,
  "name": "inspectrum-bridge",
  "version": "1.0.0",
  "time": 1765000000,
  "bind": "127.0.0.1:9333",
  "adb": {
    "available": true,
    "path": "/usr/bin/adb",
    "version": "Android Debug Bridge version 1.0.41"
  }
}
```

### `GET /devices`

Menjalankan `adb devices -l`, lalu untuk setiap perangkat yang online mencoba membaca `/json/version` melalui port forward.

```json
{
  "adb": { "available": true, "path": "/usr/bin/adb", "version": "..." },
  "devices": [
    {
      "serial": "R58M1234567",
      "state": "device",
      "model": "Pixel_7",
      "device": "panther",
      "product": "panther",
      "transport_id": "1",
      "chrome": true,
      "version": "Chrome/120.0.6099.230",
      "browser": "Chrome/120.0.6099.230",
      "protocol": "1.3"
    }
  ]
}
```

`state` berasal dari adb: `device`, `unauthorized`, `offline`, dll. `chrome` bernilai `true` jika socket DevTools dapat dihubungi dan Chrome berjalan.

### `POST /connect`

```json
{ "address": "192.168.1.5:5555" }
```

Menjalankan `adb connect <address>`. Respons:

```json
{ "ok": true, "address": "192.168.1.5:5555", "output": "connected to 192.168.1.5:5555" }
```

### `POST /restart-adb`

Menjalankan `adb kill-server`, `adb start-server`, dan membersihkan semua port forward yang dikelola bridge.

### `GET /<serial>/json/list`

Proxy ke `http://127.0.0.1:<forward>/json/list`. Semua `webSocketDebuggerUrl` ditulis ulang menjadi:

```
ws://<host-bridge>/<serial>/devtools/page/<targetId>
```

sehingga ekstensi tidak perlu mengetahui port forward internal.

### `GET /<serial>/json/version`

Proxy ke `/json/version`. `webSocketDebuggerUrl` browser ditulis ulang ke:

```
ws://<host-bridge>/<serial>/devtools/browser/<browserId>
```

### `WS /<serial>/devtools/page/<targetId>`

Tunnel WebSocket ke port forward perangkat. Hanya jalur `/devtools/...` yang diizinkan. Handshake yang dikirim ke perangkat:

```http
GET /devtools/page/<targetId> HTTP/1.1
Host: 127.0.0.1:<forward-port>
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Key: <dari klien>
Sec-WebSocket-Version: <dari klien>
```

Header `Origin` sengaja tidak diteruskan. Setelah respons `101`, bridge hanya meneruskan byte dua arah (termasuk frame WebSocket) tanpa memodifikasi payload CDP.

## Port forward

- Port dicari dari `9301` hingga `9399`.
- Format: `adb -s <serial> forward tcp:<port> localabstract:chrome_devtools_remote`.
- Satu port per serial, disimpan selama bridge berjalan.
- Jika koneksi HTTP/WS gagal, forward dihapus lalu dicoba sekali lagi (mis. setelah Chrome/ADB restart).
- Saat bridge berhenti (Ctrl+C), semua forward yang dibuat bridge dibersihkan.

Jika forward bermasalah, bersihkan manual:

```bash
adb forward --remove-all
```

## CORS

Bridge mengirim header CORS untuk semua respons HTTP:

```
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Headers: Content-Type
```

Ini diperlukan karena halaman ekstensi (`chrome-extension://...`) melakukan `fetch` ke `http://127.0.0.1:9333`. Karena bind default loopback, ini tidak membuka akses dari jaringan.

## Keamanan

- **Loopback saja.** Default `127.0.0.1`. Siapa pun yang dapat menjangkau port bridge dapat menjalankan CDP pada perangkat yang terhubung.
- **Tanpa autentikasi.** Bridge dirancang untuk komputer pengembang lokal. Jangan port-forward ke internet.
- **ADB sangat kuat.** Matikan USB debugging setelah selesai. Jangan menyetujui permintaan debugging dari komputer yang tidak dikenal.
- **Tidak ada cloud.** Bridge tidak mengirim data ke mana pun. Semua trafik tetap di komputer/perangkat Anda.
- **Origin dihapus hanya untuk tunnel lokal.** Ini tidak melemahkan keamanan jaringan karena bridge tidak mendengarkan di antarmuka publik secara default.

## Troubleshooting

| Gejala | Penyebab umum | Solusi |
| --- | --- | --- |
| `ADB tidak ditemukan` | `adb` tidak di PATH | Pasang Platform Tools, atau `--adb /path/ke/adb`. |
| `Tidak ada perangkat` | USB debugging mati / kabel data rusak | Aktifkan USB debugging, setujui dialog, coba kabel lain. |
| `unauthorized` | Dialog belum disetujui | Buka layar ponsel, pilih Allow. |
| `offline` | ADB server bermasalah | `adb kill-server && adb start-server`, cabut-sambung kabel. |
| `/json/version` gagal | Chrome tidak berjalan | Buka Chrome Android dan buka halaman; refresh. |
| WebSocket 502 | Chrome menutup socket / forward basi | Bridge otomatis retry; restart Chrome lalu refresh. |
| Port 9333 dipakai | Proses lain | `--port 9334`, sesuaikan URL bridge. |
| Forward menumpuk | Sisa proses sebelumnya | `adb forward --remove-all`, restart bridge. |

Debug dengan `--verbose` untuk melihat forward, handshake, dan error.

## Pengujian

Tes integrasi tanpa perangkat:

```bash
python3 tests/test_bridge.py
```

Tes menggunakan:

- `tests/mock_devtools.py` — server HTTP + WebSocket yang meniru Chrome DevTools.
- `tests/mock_adb.py` — executable adb palsu (`devices`, `forward`, `connect`, `restart`).
- `tests/mock_forwarder.py` — meneruskan port seperti `adb forward`.

Cakupan: health, devices, rewrite target/version, connect/restart, CORS, dan tunnel WebSocket termasuk verifikasi `Origin` dihapus.

## Catatan kompatibilitas

- Python 3.9+ (disarankan 3.10+). Hanya standard library.
- Windows, macOS, dan Linux.
- Chrome Android versi apa pun yang masih mengekspos `chrome_devtools_remote`; protokol CDP dapat berbeda antar versi. Panel yang tidak didukung akan menampilkan error dari CDP.
- Jika perangkat menggunakan ADB over network dengan autentikasi, `adb connect` memerlukan pairing terlebih dahulu (`adb pair`).
