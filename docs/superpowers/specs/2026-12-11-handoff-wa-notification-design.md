# Notifikasi WhatsApp saat Handoff ke Manusia — Design (short)

## Kenapa
Bot sudah bisa menyerahkan chat ke manusia: kalau customer minta bicara dengan CS / komplain, AI menandai
`human_handoff`, kontak jadi `MANUAL_TAKEOVER`, dan bot berhenti membalas (`src/lib/bot-pipeline.ts`).
Masalahnya user (tenant) tidak tahu kecuali sedang membuka Inbox, jadi customer bisa menunggu lama tanpa jawaban.
Tujuan: user langsung dapat kabar di WhatsApp pribadinya.

## Approaches
1. **Notifikasi WA ke nomor pribadi user** — dipilih. Tanpa install, pasti berbunyi, cepat dibuat.
2. PWA + web push — ditunda; bisa ditambah nanti di atas opsi 1 bila user ingin membalas dari HP.
3. Aplikasi native + FCM — ditunda; biaya besar (codebase baru, auth token, rilis store).

## Goals
- User bisa mengisi, mengubah, dan mengosongkan **satu nomor notifikasi** dari dashboard.
- Saat AI melakukan handoff, nomor itu menerima pesan WA berisi nama + nomor customer, alasan, pesan terakhir,
  dan link ke percakapannya di Inbox.

## Non-goals / anti-goals
- Bukan aplikasi mobile atau push notification.
- Tidak mengirim notifikasi untuk setiap pesan masuk selama status takeover — hanya sekali saat beralih ke takeover
  (kalau tidak, nomor user dibanjiri pesan).
- Gagal kirim notifikasi **tidak boleh** mengganggu balasan bot ke customer.
- Takeover manual oleh staff dari dashboard tidak memicu notifikasi (staff sudah tahu).

## Desain
- **Data:** kolom baru `handoff_notify_phone` (nullable) di `user_profiles` (`UserProfile.handoffNotifyPhone`).
  Kosong = notifikasi mati. Migrasi kolom mengikuti pola script migrasi yang sudah ada.
- **API:** `GET`/`PUT /api/settings/notifications` (pakai `requireAuthUser`). Nomor dinormalisasi dengan
  `normalizePhoneNumber`; nomor tidak valid ditolak dengan pesan jelas. `POST` ke route yang sama dengan
  `{ test: true }` mengirim pesan tes ke nomor tersimpan.
- **UI:** kartu baru "Notifikasi Handoff" di halaman AI Settings: input nomor, tombol Simpan, tombol Kirim Tes,
  dan catatan bahwa nomor harus berbeda dari nomor bot (kalau sama, masuk sebagai pesan ke diri sendiri dan tidak berbunyi).
- **Pemicu:** di `bot-pipeline.ts`, setelah balasan AI terkirim ke customer, jika `s.human_handoff` true dan status
  kontak **sebelumnya** bukan `MANUAL_TAKEOVER`, kirim notifikasi via `gatewaySendText` memakai sesi WA milik user
  itu sendiri. Dibungkus try/catch dan hanya dicatat di log bila gagal.
- **Isi pesan** (contoh):
  > 🔔 *Customer minta bicara dengan CS*
  > Nama: Budi (0812…)
  > Alasan: Permintaan bicara dengan admin manusia / komplain
  > Pesan terakhir: "…" (dipotong ±200 karakter)
  > Balas di: {APP_URL}/inbox?contact={id}
- **Deep link Inbox:** halaman Inbox membaca `?contact=<id>` dan langsung membuka percakapan itu.

## Diserahkan ke builder
- Fallback URL bila `APP_URL` tidak diset (pakai resolusi yang sama dengan `webhookBaseUrl` di platform-settings).
- Format nomor customer yang hanya punya LID (tampilkan nama saja).
- Tes unit untuk logika "hanya saat transisi" dan penyusunan teks pesan.
