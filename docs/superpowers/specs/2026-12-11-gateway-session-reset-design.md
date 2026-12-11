# Reset & Scan Ulang sesi WhatsApp (Gateway) — desain singkat

**Kenapa:** Restart memakai login WhatsApp yang sama, jadi sesi yang rusak tetap rusak.
Ada dua kejadian pada 2026-12-11: `usr_02ed24a84372` tetap FAILED setelah restart, dan
`usr_8132a4c90ed7` berstatus WORKING tapi tidak menerima pesan masuk. Keduanya baru
pulih setelah admin menghapus sesi di dashboard WAHA lalu scan QR ulang. User harus
bisa melakukannya sendiri, tanpa admin dan tanpa dashboard WAHA. Dashboard WAHA juga
pernah menimpa URL webhook.

**Pendekatan yang dipertimbangkan:**
- **Hapus lalu buat ulang sesi lewat API aplikasi (dipilih).** Cara ini sudah terbukti
  memulihkan kedua kasus, dan URL webhook dipasang oleh aplikasi.
- **Logout WAHA saja** (`POST /api/sessions/{s}/logout`). Tidak dipakai: konfigurasi
  lama, termasuk URL webhook yang mungkin salah, tetap tersimpan, dan cara ini belum
  terbukti pada kedua kasus.
- **Deteksi otomatis sesi yang tidak menerima pesan.** Ditunda sampai kasus ini sering
  terjadi.

**Desain:**
- `POST /api/waha/session` mendapat action baru `reset`. Urutannya:
  1. `deleteWahaSession` untuk sesi milik user itu sendiri.
  2. `ensureWahaSession` membuat ulang sesi dengan webhook aplikasi, lalu menjalankannya.
  3. Tunggu sampai status stabil, lalu kembalikan status live beserta QR.
- Kalau penghapusan gagal, kirim 502 dan jangan ubah apa pun. Kalau sesi tidak terbuat
  ulang (`created` false), kirim 502 dengan pesan yang jelas.
- Gateway mendapat tombol **Reset & Scan Ulang** yang tampil di semua status.
  Sebelum jalan, ada konfirmasi bahwa WhatsApp akan terputus dan harus di-scan ulang
  dari HP bot.
- Petunjuk di halaman:
  - Teks saat status FAILED mengarahkan ke Reset kalau Restart tidak membantu.
  - Satu baris tambahan: "Bot bisa kirim tapi chat tidak masuk? Pakai Reset & Scan Ulang."

**Bukan tujuan:** reset sesi milik user lain (admin), dan deteksi otomatis.
