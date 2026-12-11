This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Pemisahan Dashboard Admin dan User

Aplikasi kini punya dashboard admin (`/admin`) dan dashboard user. Pengaturan WAHA, AI, dan webhook dikelola
admin di `/admin`; nilai di environment (`WAHA_BASE_URL`, `WAHA_API_KEY`, dst.) hanya menjadi cadangan bila
pengaturan di database kosong.

### Environment baru

- `SUPABASE_SERVICE_ROLE_KEY` (hanya server): dipakai untuk mengelola akun pengguna. Jangan pernah diberi
  awalan `NEXT_PUBLIC_` dan jangan diimpor dari komponen client.

### Langkah manual di Supabase

Supabase, Authentication, Sign In / Providers: matikan opsi *Allow new users to sign up*. Akun hanya dibuat
oleh admin. Sebagai pengaman, akun non-admin yang login tanpa profil di `user_profiles` diperlakukan sebagai
nonaktif (tidak dibuatkan sesi WA / konfigurasi AI), jadi pendaftaran liar tidak menjadi tenant.

### Urutan deploy

Migrasi dijalankan **sebelum** kode baru di-deploy. Kode lama mengabaikan tabel baru, jadi bot tetap jalan
selama langkah 1-3. Script migrasi **tidak bisa** dijalankan dari dalam container produksi (image runner
tidak berisi folder `scripts/` maupun `tsx`); jalankan dari checkout repo di mesin Anda.

1. **Dry-run dengan nilai PRODUKSI.** Di mesin yang menjalankan script, set secara eksplisit (di shell atau
   `.env` khusus produksi) semua variabel berikut ke nilai produksi:
   `DATABASE_URL` dan `DIRECT_URL`, `SUPABASE_URL` + `SUPABASE_ANON_KEY` (atau `NEXT_PUBLIC_SUPABASE_URL` +
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`; bila keduanya ada, `NEXT_PUBLIC_*` yang dipakai),
   `SUPABASE_SERVICE_ROLE_KEY`, `WAHA_BASE_URL`, `WAHA_API_KEY`, `WEBHOOK_BASE_URL`, `WAHA_WEBHOOK_HMAC_KEY`.
   **Perhatian:** `.env` lokal biasanya berisi nilai development (mis. `WEBHOOK_BASE_URL` lain atau host
   WAHA publik, bukan host internal). Nilai yang tersalin ke `platform_settings` **mengalahkan** env di
   produksi, jadi nilai yang salah akan dipakai bot.
   Lalu jalankan `npm run db:migrate-admin` (dry-run, tidak menulis apa pun). Periksa:
   - bagian *PERIKSA*: baris `wahaBaseUrl` dan `webhookBaseUrl` (juga `aiProviderBaseUrl`, `aiModelName`)
     harus berisi nilai produksi;
   - daftar akun yang akan dinonaktifkan;
   - sesi dengan `api_url` berbeda (perlu scan QR ulang bila diaktifkan nanti).
2. `npm run db:migrate-admin -- --apply` dengan env yang sama. Script aman dijalankan ulang: hanya kolom
   `platform_settings` yang masih kosong yang diisi, dan profil yang sudah ada tidak diubah.
   Menghentikan sesi WAHA milik akun yang dinonaktifkan bisa gagal bila WAHA hanya bisa diakses dari
   jaringan internal. Setelah kode baru di-deploy (langkah 4) ini tidak berbahaya: bot mengabaikan pesan untuk tenant nonaktif. Di antara langkah 2 dan 4 kode lama belum membaca status itu, jadi sesi yang gagal dihentikan masih bisa membalas sebentar; jarakkan langkah 2 dan 4 sesingkat mungkin. Sesi tersebut bisa
   dihentikan nanti langsung dari WAHA.
3. `npm run admin:create -- --email <email> --password <password>` (env yang sama) untuk membuat admin
   pertama (atau menaikkan akun yang sudah ada; akun Lampung Cerdas ditolak).
4. Baru deploy kode baru.

Nilai yang ter-seed bisa dikoreksi kapan saja oleh admin di `/admin` (Server, AI, Webhook). Sebagai jaring
pengaman, bila kode baru ter-deploy sebelum migrasi, aplikasi memakai env/default untuk pengaturan platform
dan bot tetap memproses pesan; namun dashboard user baru bisa dipakai setelah migrasi membuat profil.

## Blast Pesan (bulk message ke kontak)

Menu **Blast Pesan** (`/blast`) mengirim promo ke banyak kontak (dari Leads CRM, import Excel/CSV, atau input
manual) dengan spin text `{a|b|c}`, variabel `{{nama}}`, generate copywriting via AI, dan gambar opsional.
Nomor baru otomatis masuk Leads CRM, jadi balasan penerima langsung dilayani bot AI.

Pengiriman dijalankan worker di dalam server Next.js (`src/instrumentation.ts` → `src/lib/blast/worker.ts`),
bukan oleh browser: kampanye tetap jalan walau halaman ditutup dan otomatis lanjut setelah restart/deploy.
Pengaman anti-banned: jeda acak 1–30 menit, jam kirim (WIB), batas pesan per hari per akun, simulasi mengetik,
cek nomor terdaftar, satu kampanye aktif per akun, dan berhenti otomatis setelah 5 kegagalan berturut-turut.
Kontak yang sedang menunggu giliran blast, atau baru diblast dalam 3 hari dan belum membalas, dilewati oleh
Auto Follow-Up.

### Deploy

1. Jalankan migrasi **sebelum** deploy (aman diulang, hanya membuat tabel baru):
   `npm run db:migrate-blast` dengan `DATABASE_URL` produksi.
2. Deploy. Di production worker aktif otomatis.

### Environment

- `BLAST_WORKER_ENABLED`: `false` mematikan worker. Di luar production (mis. `npm run dev`) worker **mati
  secara default** supaya mesin developer yang memakai database bersama tidak ikut mengirim kampanye; set
  `true` untuk mengujinya secara lokal.

### Catatan

- Kirim gambar butuh **WAHA Plus**. Edisi WAHA dideteksi otomatis; di edisi Core opsi gambar disembunyikan.
- Aman dijalankan dengan lebih dari satu replika (kampanye dikunci dengan `FOR UPDATE SKIP LOCKED`), tapi satu
  replika sudah cukup.

## Sinkronisasi sesi WAHA (engine NOWEB)

Engine NOWEB secara default tidak menyimpan kontak, chat, maupun riwayat pesan, jadi endpoint
`/api/contacts/all`, `/api/{session}/chats` dan `/api/{session}/chats/{chatId}/messages` kosong. Setiap sesi
**baru** yang dibuat aplikasi ini (`createWahaSession` di `src/lib/waha.ts`) langsung memakai
`config.noweb.store = { enabled: true, fullSync: true }`: setelah scan QR, WAHA menyinkronkan kontak, chat, dan
riwayat sekitar 1 tahun (maks. 100 ribu pesan per chat).

- `WAHA_NOWEB_FULL_SYNC`: `false` tetap menyalakan store tetapi hanya menyinkronkan sekitar 3 bulan riwayat.
  Hanya berlaku untuk sesi yang dibuat sesudahnya.
- Sinkronisasi webhook (PUT `/api/sessions/{session}`) mengirim ulang config sesi apa adanya dan hanya mengganti
  `webhooks`, karena WAHA menganggap body PUT sebagai config lengkap.
- Sesi yang **sudah ada** tidak diubah. WAHA memperingatkan agar nilai store tidak diganti setelah QR discan
  (riwayat chat bisa hilang). Untuk menyalakan store di sesi lama: logout sesi, PUT config dengan
  `noweb.store`, lalu scan QR ulang, atau hapus sesi di WAHA dan biarkan aplikasi membuatnya lagi.

### Import kontak dari WhatsApp

Tombol **Import dari WhatsApp** di Leads CRM (`POST /api/contacts/import-whatsapp`,
`src/lib/whatsapp-import.ts`) membaca chat pribadi sesi user dari store NOWEB (maks. 2.000 chat terbaru; grup,
channel, dan status dilewati) lalu membuat kontak baru berstatus Cold / NEW_LEAD. Chat `@lid` dipetakan ke nomor
HP lewat `GET /api/{session}/lids`; yang belum terpetakan disimpan sebagai LID dan bisa dirapikan dengan Sync LID.
Kontak yang sudah ada hanya diisi nama asli (bila masih placeholder) dan LID-nya; data lead tidak diubah.

Auto Follow-Up hanya mengirim ke kontak yang pernah membalas bot minimal sekali, jadi kontak hasil import
WhatsApp maupun Excel tidak di-follow-up sampai mereka membalas.

## Notifikasi handoff ke manusia

Saat AI menyerahkan chat ke manusia (`human_handoff`), bot mengirim pesan WhatsApp ke nomor notifikasi milik
user (diatur di AI Settings, kartu **Notifikasi Handoff**; kosong = mati). Pesan dikirim lewat sesi WA user itu
sendiri, sekali per peralihan ke takeover, dan berisi link `/inbox?contact=<id>`. Link memakai `APP_URL`, lalu
`NEXT_PUBLIC_APP_URL`, lalu Webhook Base URL; tanpa ketiganya baris link dihilangkan.

**Migrasi:** jalankan `npm run db:migrate-handoff-notify` dari checkout repo di mesin Anda (menambah kolom
`user_profiles.handoff_notify_phone`, aman dijalankan ulang), sebaiknya sebelum deploy. Bila kode naik lebih dulu,
login dan bot tetap jalan; hanya fitur ini yang mati (kartu pengaturan gagal menyimpan, notifikasi tidak terkirim)
sampai kolomnya ada.

Pesan dari nomor notifikasi ke nomor bot (mis. owner membalas notifikasi) diabaikan, tidak dijadikan lead. Bila
user belum login saat membuka link, halaman login membawa `?next=` dan mengarahkan kembali ke percakapan itu.
