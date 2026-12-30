# ALL TOKEN FISH IT & REBAY

Dashboard lelang token dengan timer host dan overlay OBS/TikTok Live Studio.

## Jalankan lokal
1. Install Node.js 18+
2. Jalankan `npm install`
3. Jalankan `npm start`
4. Buka `http://localhost:3000`
5. Overlay: `http://localhost:3000/overlay`

## Uji bid (demo)
Mulai lelang dari dashboard, lalu kirim contoh:
```bash
curl -X POST http://localhost:3000/api/bid \
  -H "Content-Type: application/json" \
  -d '{"username":"contoh_user","amount":6}'
```
Nilai bid harus lebih tinggi dari harga tertinggi dan merupakan kelipatan KB. Timer tidak di-reset oleh bid.

## Catatan integrasi TikTok
Versi ini belum terhubung ke komentar TikTok LIVE. Endpoint `/api/bid` adalah jalur demo/server-side untuk menerima bid yang sudah divalidasi. Integrasi TikTok LIVE yang sesungguhnya perlu connector/bridge yang sah dan berjalan di server; jangan masukkan cookie atau password TikTok ke halaman publik. Foto profil juga baru muncul jika bridge mengirim URL avatar.
