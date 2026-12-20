# Relay cadangan HP AndroidVPS

HP jadi relay lapis ketiga di belakang MS HOST (utama) dan OneBit
(cadangan terbukti). Protokol sama persis relay existing: WSS
`/relay/<token>?host=region1.v2.argotunnel.com&port=7844`, allowlist
region1/region2 saja, port 7844. Nol dependency, Node bawaan Debian.

```
cloudflared VM --edge 127.0.0.1:17844
  -> edge-relay.js (VM, failover MS HOST -> OneBit -> HP)
  -> wss://relay-hp.rzgans.xyz/relay/<token>?host=region1...&port=7844
  -> cloudflared di HP (connector tunnel HP)
  -> server.js ini (127.0.0.1:10001)
  -> region1/region2.v2.argotunnel.com:7844
```

## Langkah di HP

1. Salin folder ini ke Debian HP (git clone repo panel terpisah /
   upload lewat File manager panel), mis. `~/androidvps-relay`.
2. Buat project di panel/APK: Name `relay`, Runtime Node.js,
   Port `10001`, Start command `node server.js`, folder project
   diarahkan ke folder ini (atau jalan langsung dari terminal:
   `cd ~/androidvps-relay && RELAY_TOKEN=<token buatanmu> PORT=10001 node server.js`).
   Token: buat sendiri string acak panjang, simpan di env project
   (panel: tab Env project), JANGAN tempel token ke chat.
3. Di Cloudflare Zero Trust -> tunnel HP -> Public Hostnames tambah
   `relay-hp.rzgans.xyz` -> `http://localhost:10001`
   (hostname bebas, contoh saja; ini hostname relay, bukan panel).
4. Wajib biar tidak mati pas lock: battery exemption AndroidVPS,
   keepalive panel ON, colok charger. HP force-close 2 aplikasi =
   relay ikut mati; karena itu relay HP cadangan terakhir, bukan utama.

## Tes dari VM (setelah hostname + token siap)

```bash
curl -s https://relay-hp.rzgans.xyz/health
curl -s "https://relay-hp.rzgans.xyz/test?host=region1.v2.argotunnel.com&port=7844"
```

Health `ok:true` + test `ok:true` = HP bisa TCP keluar 7844 dan relay
siap. Lanjut tes WSS end-to-end pakai edge-relay salinan (lihat
`failover-patch.md`), jangan langsung utak-atik relay live.

## Keamanan

- `RELAY_TOKEN` wajib diisi untuk pemakaian publik: tanpa token path
  `/relay` terbuka untuk siapa pun yang tahu hostname (allowlist host
  tetap ketat, tapi token tetap wajib).
- Allowlist hanya region1/region2.v2.argotunnel.com; host lain ditolak.
- Maks 32 koneksi relay bersamaan (`RELAY_MAX_CONN`), rate limit
  60 upgrade/menit/IP, log ringkas per koneksi.
- Kuota data HP kepakai traffic 6 situs kalau failover beneran jalan
  sampai lapis HP; sebagai lapis ketiga mestinya jarang.

## File

- `server.js` — relay WS->TCP nol dependency, `/health`, `/test`.
- `package.json` — start script.
- `failover-patch.md` — cara aktifkan sebagai lapis ketiga di VM.
- `test-local.js` — tes lokal health/auth/echo.
