# CARTEL WAR — Prototype Multiplayer Web 👑

Multiplayer **nyata** (bukan bot): server WebSocket otoritatif, semua pemain di room yang sama
bergerak, menembak, dan chat secara real-time. Client top-down kota San Valleria
(Bank, Bar Senja, Hotel Mahkota, Markas Kartel, dll) dengan kamera mengikuti pemain + minimap.

## Jalankan lokal
```bash
cd ~/workspace/cartel-war-multiplayer
node server.js          # http://localhost:8790
```
Tidak perlu `npm install` — server murni Node.js tanpa dependency.

## Test dua tab
1. Buka `http://localhost:8790` di tab pertama → isi nama `Ardian`, room `san-valleria` → MAIN.
2. Buka alamat yang sama di **tab kedua** (atau browser/HP lain di jaringan sama) →
   nama `Rival`, room **sama** `san-valleria` → MAIN.
3. Gerakkan pemain di satu tab (WASD), tab lain melihatnya bergerak real-time.
   Klik mouse / Spasi untuk menembak, chat di kotak kiri bawah.

Kontrol: WASD/panah gerak · mouse bidik · klik/spasi tembak · HP: joystick sentuh kiri + tombol TEMBAK.

## Test otomatis
```bash
node test.js   # 2 client WebSocket: join, gerak, tembak, chat, keluar
```

## Deploy publik (gratis)
Server ini siap deploy apa adanya (start command `node server.js`, port dari env `PORT`):
- **Render.com** → New Web Service → repo/folder ini → Start: `node server.js`
- **Railway / Fly.io** → sama, deteksi Node otomatis.
Setelah deploy, URL publiknya langsung bisa dibuka siapa saja; client otomatis memakai
`wss://` bila halaman dibuka lewat HTTPS.

## Arsitektur
- `server.js` — HTTP static + WebSocket RFC 6455 (implementasi langsung, tanpa library),
  simulasi 20 Hz: gerak, tabrakan bangunan, peluru, HP/respawn, skor, chat, room terpisah.
- `public/index.html` — client canvas, interpolasi posisi, HUD, chat, minimap, joystick mobile.

## Batasan prototype (jujur)
- Ini arena top-down web untuk membuktikan multiplayer-nya jalan; belum terhubung ke game
  Godot Android (itu langkah berikutnya: Godot WebSocketPeer ke server yang sama).
- Belum ada akun/login, anti-cheat, atau simpan progres; server restart = room kosong lagi.
- Maks. praktis puluhan pemain per room untuk prototype ini.

## Skin karakter

Sebelum main, pemain memilih 1 dari 8 skin: Adrian Jas Hitam, Don Rafael, El Toro, Viktor Black, Carlos Veyra, Don Santiago, Polisi San Valleria, dan Emas Mahkota. Pilihan tersimpan di browser, dikirim ke server saat join, divalidasi server (skin tidak valid menjadi Adrian), dan terlihat oleh pemain lain di arena, HUD, minimap, dan pengumuman masuk.
