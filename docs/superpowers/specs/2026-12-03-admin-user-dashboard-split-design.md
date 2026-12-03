# Desain: Pemisahan Dashboard Admin & User (SaaS)

Tanggal: 2026-12-03
Status: draf, menunggu persetujuan

## Maksud & alasan

Aplikasi WA AI Sales Agent akan dijual sebagai **SaaS**: tiap user adalah bisnis
berbeda dengan data terpisah. Pemilik platform (admin) menyediakan infrastruktur
bersama — satu server WAHA, satu provider AI (dan tagihannya), serta webhook.
User cukup menghubungkan nomor WA lewat QR, mengisi pengetahuan bisnisnya, dan
menjalankan penjualan. Sekarang semua akun melihat 8 menu yang sama, siapa pun
bisa daftar sendiri, dan setiap user mengisi API key AI serta URL WAHA sendiri.

## Tujuan

1. Dua dashboard terpisah dengan layout & sidebar masing-masing.
   - **Admin** (`/admin/...`): Kelola User, Kelola Server, Kelola AI, Kelola Webhook.
   - **User** (rute yang ada sekarang): Overview, Live Chat, Leads CRM, Broadcast
     Grup, Auto Follow-up, AI Knowledge, WhatsApp Gateway, Simulator.
2. Akun hanya dibuat oleh admin. Pendaftaran mandiri ditutup.
3. Admin dapat menonaktifkan akun: login diblokir **dan** bot berhenti bekerja
   untuk akun itu.
4. Konfigurasi server WAHA, AI, dan webhook bersifat global, disimpan di DB,
   dan bisa diubah dari UI tanpa redeploy (env tetap jadi cadangan).

## Bukan tujuan (kali ini)

- Kuota / batas pemakaian per user (AI, broadcast) dan billing.
- Menghapus konten khusus bimbel dari `src/lib/ai-agent.ts` (~24 referensi:
  SNBP, persona `PEMBURU_AKSES_BIAYA`, link lampungcerdas.com) dan field CRM
  khusus pendidikan (`schoolOrigin`, `targetCampusMajor`). Ini proyek terpisah
  berikutnya.
- Admin melihat/masuk ke data bisnis user (impersonate).
- Lebih dari satu nomor WA per user.

## Anti-tujuan (gagal walau "jalan")

- User biasa bisa membuka halaman atau memanggil API admin (`/admin/*`,
  `/api/admin/*`), atau melihat API key AI / WAHA / HMAC global.
- Data satu bisnis terlihat oleh bisnis lain.
- Akun nonaktif tetap dibalas bot, tetap kena follow-up, atau tetap bisa
  broadcast.
- Akun Lampung Cerdas yang sudah berjalan berhenti membalas setelah migrasi.

## Batasan

- Next.js 16.3: `middleware.ts` sudah berganti nama jadi `proxy.ts` (fungsi
  `proxy`). Baca `node_modules/next/dist/docs/` sebelum menulis kode. Proxy hanya
  untuk *optimistic check*; otorisasi sesungguhnya tetap di server (layout/API).
- Auth memakai Supabase (`@supabase/ssr`); DB memakai Prisma + PostgreSQL.
- Deploy via Docker di Easypanel; WAHA diakses lewat host internal.
- Semua query data bisnis tetap difilter `userId` seperti sekarang.

## Pendekatan yang dipertimbangkan

| | Pendekatan | Trade-off |
|---|---|---|
| **A (dipilih)** | Role `admin` di Supabase `app_metadata` + tabel `user_profiles` (nama bisnis, aktif) + Supabase Admin API untuk buat/reset/blokir akun | Role ikut di token → proxy bisa cek tanpa query DB; `app_metadata` tidak bisa diubah user. Role ada di dua tempat; admin pertama dibuat lewat script. |
| B | Role, status aktif, nama bisnis semua di `user_profiles` | Satu sumber data, tapi proxy harus query DB tiap request (atau cek hanya di layout); tetap butuh Admin API untuk blokir login. |
| C | Aplikasi admin terpisah | Pemisahan paling bersih, tapi dua codebase & dua deploy — terlalu berat. Dicoret. |

Dipilih **A** oleh pemilik proyek, sesuai rekomendasi.

## Keputusan pemilik proyek

- Model bisnis: SaaS, tiap user bisnis berbeda, data terpisah.
- Akun dibuat admin; halaman daftar ditutup.
- Tanpa kuota; cukup nonaktifkan akun.
- Pendekatan A.
- Pembagian menu admin/user seperti di Tujuan #1. AI Knowledge user **tidak**
  memuat API key; WhatsApp Gateway user **tidak** memuat setting server.
- Admin pertama adalah **akun baru** khusus admin. Akun Lampung Cerdas
  (`2dddb6d7-…`, sesi WA `bot`) tetap akun user biasa dengan login yang sama.
- Saat migrasi, **hanya Lampung Cerdas yang aktif**; semua akun lain yang sudah
  ada diimpor sebagai **nonaktif** (admin mengaktifkan yang memang pelanggan).

## Desain

### Role & akses

- `app_metadata.role = "admin"` menandai admin. Tidak ada nilai = user biasa.
- Akun admin **hanya** memakai dashboard admin. Membuka `/` atau rute user lain
  → diarahkan ke `/admin`. User biasa membuka `/admin/*` → diarahkan ke `/`.
- Lapisan pengecekan:
  1. `proxy.ts` (ganti dari `middleware.ts`): redirect optimistis berdasarkan
     role di token dan status login.
  2. Layout server `(admin)` memanggil `requireAdmin()`; layout `(user)` memastikan
     bukan admin dan akun aktif.
  3. Setiap route `/api/admin/*` memanggil `requireAdmin()` (401/403 JSON).
  4. `requireAuthUser()` menolak akun nonaktif (403) sehingga semua API user ikut
     terkunci.
- Helper baru di `src/lib/auth-server.ts`: `requireAdmin()`, `isAdmin(user)`.
- Akun admin **tidak punya** `WaSession`, `AiConfiguration`, atau `UserProfile`.
  `requireAuthUser()` (API user) menolak admin dengan 403 *sebelum*
  `ensureUserInitialized()` dipanggil, supaya tidak tercipta sesi WA hantu yang
  ikut muncul di daftar Kelola Server / sinkron webhook. *(keputusan builder)*
- Non-admin **tanpa** `UserProfile` bukan tenant (mis. pendaftaran liar bila
  sign-up Supabase lupa dimatikan): `checkUserAccess` mengembalikan `inactive`
  untuk jalur login (layout user, `requireAuthUser()`, follow-up mode login),
  tanpa `ensureUserInitialized()`. Tenant hanya dibuat admin (`createTenantUser`)
  atau migrasi. Jalur bot / cron / sinkron webhook tetap memperlakukan profil
  kosong sebagai "tidak dinonaktifkan secara eksplisit". *(perbaikan review akhir)*

### Struktur rute

```
src/app/
  (user)/layout.tsx        ← AppLayoutWrapper + Sidebar user
  (user)/page.tsx          ← Overview (pindahan dari app/page.tsx)
  (user)/inbox, contacts, broadcast, automation, simulator, gateway
  (user)/ai-settings → AI Knowledge
  (admin)/admin/layout.tsx ← layout + AdminSidebar
  (admin)/admin/page.tsx   ← redirect ke /admin/users
  (admin)/admin/users, server, ai, webhook
  login/                   ← hanya form masuk
```

URL user tidak berubah. `layout.tsx` root tetap minimal (font, html/body).

### Data (Prisma)

- **`UserProfile`** (`user_profiles`): `userId` (PK, = Supabase user id),
  `businessName`, `isActive` (default true), `createdAt`, `updatedAt`.
  Dibuat saat admin membuat akun; `ensureUserInitialized()` membuatkan bila belum
  ada (untuk akun lama).
- **`PlatformSetting`** (`platform_settings`), satu baris (`id = "global"`):
  - Server: `wahaBaseUrl`, `wahaApiKey`
  - Webhook: `webhookBaseUrl`, `webhookHmacKey`
  - AI: `aiProviderBaseUrl`, `aiApiKey`, `aiModelName`, `aiTemperature`,
    `aiMaxTokens`, `defaultSystemPrompt`
  Setiap nilai kosong jatuh ke env yang ada sekarang (`WAHA_BASE_URL`,
  `WAHA_API_KEY`, `WEBHOOK_BASE_URL`/`APP_URL`, `WAHA_WEBHOOK_HMAC_KEY`), lalu ke
  default kode.
- **`AiConfiguration`** tetap per user, tetapi hanya `systemPrompt` yang dipakai.
  Kolom `providerBaseUrl`, `apiKey`, `modelName`, `temperature`, `maxTokens`
  tidak lagi dibaca bot dan tidak tampil di UI (kolom dibiarkan di DB).
- **`WaSession.apiUrl` / `apiKey`** tidak lagi dipakai; semua panggilan WAHA
  memakai server global.

Modul baru `src/lib/platform-settings.ts`: `getPlatformSettings()` (baca DB +
fallback env, cache singkat di memori), `updatePlatformSettings()`. Semua kode
yang kini membaca `process.env.WAHA_*`, `WEBHOOK_BASE_URL`, atau
`aiConfig.apiKey/modelName/...` beralih ke modul ini. Catatan: `src/lib/waha.ts`
saat ini membaca env di level modul (`DEFAULT_WAHA_URL`); ini harus jadi
pembacaan async per panggilan.

### Dashboard admin

**Kelola User** (`/admin/users`)
- Tabel: nama bisnis, email, status akun (aktif/nonaktif), status WA, tanggal dibuat.
- Buat akun: email, password awal, nama bisnis → `auth.admin.createUser`
  (email langsung terkonfirmasi) + `UserProfile` + inisialisasi sesi WA & prompt
  default.
- Reset password: admin mengetik password baru → `auth.admin.updateUserById`.
- Nonaktifkan / aktifkan: `isActive` + ban Supabase (`ban_duration`) / un-ban.
  Saat dinonaktifkan, sesi WAHA user juga dihentikan.
- Hapus: konfirmasi ketik ulang email; hapus sesi WAHA, data DB milik `userId`,
  lalu `auth.admin.deleteUser`.
- Akun admin tidak tampil / tidak bisa dinonaktifkan dari tabel ini.

**Kelola Server** (`/admin/server`)
- Form URL & API key WAHA (API key ditampilkan tersamar, kosong = tidak diubah).
- Tes koneksi; daftar sesi yang berjalan di WAHA beserta pemiliknya (nama bisnis).

**Kelola AI** (`/admin/ai`)
- Form provider base URL, API key (tersamar), model, temperature, max tokens.
- Tes koneksi; textarea prompt default untuk bisnis baru.

**Kelola Webhook** (`/admin/webhook`)
- Form base URL webhook & HMAC key (tersamar; tombol buat key acak).
- Tombol "Sinkronkan ke semua sesi" → panggil `syncWahaWebhookConfig` untuk tiap
  `WaSession`; tampilkan hasil per sesi (terpasang / gagal).
- `/api/waha/webhook` membaca HMAC key dari `getPlatformSettings()`.

### Dashboard user

- Sidebar user: menu seperti Tujuan #1, label "AI Knowledge" dan "WhatsApp Gateway".
  Footer menampilkan nama bisnis.
- **AI Knowledge** (`/ai-settings`): hapus panel Provider LLM & tes koneksi;
  sisakan persona/system prompt, Uji Respon AI, Tambah Materi, Knowledge Base.
  `/api/ai/config` hanya menerima `systemPrompt`; `/api/ai/test-connection`
  pindah ke `/api/admin/ai/test`.
- **WhatsApp Gateway** (`/gateway`): hapus form URL/API key server;
  `action: "update_gateway_config"` hanya boleh mengubah `sessionName`.
- Fitur lain tidak berubah.

### Akun nonaktif di jalur bot

- `executeBotPipeline`: setelah `sessionRecord` ditemukan, bila profil pemilik
  `isActive = false` → abaikan pesan (`IGNORED_INACTIVE_USER`).
- `/api/followup/trigger` (mode cron): lewati rule milik user nonaktif.
- Broadcast & simulator otomatis terkunci lewat `requireAuthUser()`.

### Login & admin pertama

- Hapus mode daftar dan pemanggilan `signUp` dari `src/app/login/page.tsx`. Pesan
  "Akun dibuat oleh admin, hubungi admin".
- Matikan "Allow new users to sign up" di dashboard Supabase (langkah manual,
  dicatat di README) agar `signUp` lewat API juga tertutup.
- Script `scripts/create-admin.ts` (via `tsx`): buat/naikkan user jadi admin
  dengan `app_metadata.role = "admin"`.
- Env baru: `SUPABASE_SERVICE_ROLE_KEY` (server saja, tidak pernah `NEXT_PUBLIC_`).
  Client admin Supabase di `src/lib/supabase/admin.ts`.

### Migrasi data

- Buat tabel `user_profiles` & `platform_settings`; isi `user_profiles` untuk
  semua user Supabase yang ada (`businessName` dari email). `isActive = true`
  **hanya** untuk Lampung Cerdas (`2dddb6d7-…`); akun lain `isActive = false`
  dan di-ban di Supabase, serta sesi WAHA-nya dihentikan.
- Isi baris `platform_settings` dari nilai yang sekarang dipakai akun Lampung
  Cerdas supaya bot yang berjalan tidak berhenti:
  - AI: `ai_configurations` milik `2dddb6d7-…` (base URL, api key, model,
    temperature, max tokens; system prompt-nya juga jadi `defaultSystemPrompt`).
  - WAHA: `wa_sessions.api_url` / `api_key` sesi Lampung Cerdas bila terisi
    (saat ini kolom ini mengalahkan `WAHA_BASE_URL`), selain itu dari env.
    *(keputusan builder)*
  - Webhook: dari env saat ini.
- Script migrasi mencetak ringkasan sebelum menulis: akun yang dinonaktifkan dan
  sesi yang memakai `api_url` berbeda dari server global (nomor ini harus scan
  QR ulang bila diaktifkan nanti).
- Ikuti pola migrasi yang ada (`scripts/migrate.ts`, `prisma/supabase_schema.sql`).

## Diserahkan ke builder

- Tampilan visual admin: ikuti gaya komponen yang ada (warna `#0066ff`, radius
  10px, Tailwind 4, ikon lucide).
- Mekanisme cache `getPlatformSettings()` dan invalidasinya setelah disimpan.
- Detail urutan hapus data user dan penanganan error parsial.
- Apakah API key di DB dienkripsi (saat ini `ai_configurations` menyimpannya
  polos); minimal tidak pernah dikirim balik ke browser utuh.
- Cara menguji (proyek belum punya test runner).
