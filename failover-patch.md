# Integrasi failover lapis ketiga (usulan, belum aktif)

Relay live TIDAK diubah oleh paket ini. edge-relay.js existing sudah
failover berurutan dan mendukung override `RELAY_URLS`, jadi aktivasi
tidak perlu edit kode: cukup restart edge-relay dengan daftar 3 relay.

Syarat aktifkan (semua harus terbukti dulu):
1. `curl https://relay-hp.rzgans.xyz/health` dari VM = ok.
2. `/test?host=region1.v2.argotunnel.com&port=7844` dari VM = ok
   (bukti HP bisa TCP keluar 7844).
3. Tes paralel end-to-end seperti OneBit 16 Des: salinan edge-relay
   port lain hanya relay HP, cloudflared tes register + situs 200.

Aktivasi (di VM, setelah 1-3 lolos; token jangan ditulis ke file
yang ikut backup — taruh di env proses / file 0600 di luar workspace):

```bash
RELAY_URLS="wss://app-6b13c8e9.deploy.meerasolution.com/relay,wss://crimsonsea-0b019.app.onebit.ng/relay,wss://relay-hp.rzgans.xyz/relay/<token>" \
  setsid nohup node ~/workspace/tunnel-relay/edge-relay.js \
  >> ~/workspace/tunnel-relay/edge-relay.log 2>&1 & disown
```

Catatan: token di path karena edge-relay menambahkan
`?host=...&port=7844` di belakang URL. Urutan jangan digeser:
MS HOST utama, OneBit kedua, HP ketiga. Rollback: restart edge-relay
tanpa env RELAY_URLS (balik default 2 relay).

Tes lokal mock failover: jalankan server.js ini port 10001 token
dummy + edge-relay salinan `RELAY_URLS=ws://127.0.0.1:9/relay,ws://127.0.0.1:10001/relay/<dummy>`
— relay pertama mati harus failover ke relay HP lokal. (Node WebSocket
client menerima ws:// untuk tes lokal; produksi tetap wss://.)
