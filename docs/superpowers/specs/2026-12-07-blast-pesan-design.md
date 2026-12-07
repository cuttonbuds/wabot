# Desain: Blast Pesan (Bulk Message ke Kontak)

Tanggal: 2026-12-07
Status: draf (pertanyaan builder check sudah dijawab), menunggu persetujuan

## Maksud & alasan

User (tenant) ingin mengirim promo massal ke nomor WhatsApp pribadi, baik ke
**leads lama** yang sudah ada di Leads CRM maupun ke **nomor baru**. Semua nomor
yang diblast harus ada di CRM, sehingga saat penerima membalas, bot AI yang ada
langsung melayaninya sebagai lead. Karena nomor WhatsApp adalah aset utama tenant,
**anti-banned harus ketat**: jeda antar pesan bisa 1–30 menit, dan pengiriman
berjalan pelan selama berhari-hari bila perlu.

Fitur "Broadcast Grup" yang ada sekarang hanya untuk grup dan mengirim di dalam
satu request HTTP (loop + `setTimeout`). Pola itu tidak bisa dipakai untuk jeda
menit-an: request akan timeout dan kampanye hilang bila tab ditutup atau server
restart.

## Tujuan

1. Menu baru **"Blast Pesan"** (`/blast`) di dashboard user, terpisah dari
   Broadcast Grup.
2. Penerima dari tiga sumber, digabung dan dideduplikasi per nomor:
   - pilih dari Leads CRM dengan filter `leadStage` / `leadTemperature`;
   - import Excel (`.xlsx`) atau CSV;
   - input manual (satu nomor per baris, opsional `nama, nomor`).
   Nomor baru dibuat di tabel `contacts` (`Cold` / `NEW_LEAD`, `AI_HANDLED`).
   Kontak yang **sudah ada** tidak diubah, kecuali `customerName` diisi dari
   Excel/manual **hanya bila masih kosong**. `handlingStatus` tidak pernah diubah;
   chat yang dipegang staf (`MANUAL_TAKEOVER`) tetap dipegang staf.
   Di pemilih CRM, kontak `LOST` dan `MANUAL_TAKEOVER` **tidak dicentang default**
   (tetap bisa dipilih manual, diberi label); `PAID` ikut dicentang (upsell).
3. Pesan teks dengan **spin text** `{a|b|c}` (bisa bersarang) dan variabel
   `{{nama}}` (fallback "Kak"). Opsional **satu gambar** (JPG/PNG/WEBP, maks 5 MB)
   yang dikirim dengan pesan sebagai caption. Opsi gambar hanya aktif bila WAHA
   terdeteksi edisi **Plus** (lihat Gateway); di edisi Core opsi disembunyikan
   dengan keterangan "Kirim gambar butuh WAHA Plus".
4. **Generate copywriting via AI**: user mengisi produk/promo, tujuan, gaya bahasa;
   AI menghasilkan pesan yang sudah memakai spin text, berpijak pada Knowledge
   Base user.
5. Tombol **Preview** menampilkan 3 hasil acak pesan (spin + variabel diisi).
6. Pengiriman di latar belakang oleh worker di dalam server, dengan pengaman
   anti-banned (lihat bagian khusus).
7. **Laporan**: progress bar, angka Terkirim / Gagal / Menunggu, perkiraan selesai,
   tabel per nomor dengan alasan gagal, export CSV, tombol Jeda / Lanjutkan /
   Batalkan. Nomor yang gagal tidak menghentikan kampanye.
8. Pesan blast tercatat di riwayat chat kontak (tabel `messages`,
   `senderType: "ai"`, sama seperti pesan Auto Follow-Up), sehingga saat penerima
   membalas, AI tahu promo apa yang baru dikirim.
9. Blast dan Auto Follow-Up tidak bertabrakan (lihat bagian khusus).

## Bukan tujuan (kali ini)

- Video, dokumen, voice note, atau lebih dari satu gambar per pesan.
- Menjadwalkan kampanye untuk mulai di tanggal tertentu (kampanye langsung
  mulai, tapi tetap tunduk pada jam kirim).
- Kirim ulang otomatis untuk nomor yang gagal, atau tombol "blast ulang yang gagal".
- Penanganan opt-out ("STOP") otomatis.
- A/B testing pesan, statistik dibaca/dibalas.
- Mengubah atau menggabungkan fitur Broadcast Grup.

## Anti-tujuan (gagal walau "jalan")

- Satu nomor menerima pesan yang sama dua kali dalam satu kampanye (termasuk
  setelah server restart atau bila ada dua replika).
- Pesan terkirim di luar jam kirim, atau melebihi batas harian akun.
- Blast tetap jalan setelah akun dinonaktifkan admin atau WhatsApp terputus.
- Data/kampanye satu tenant terlihat atau terkirim lewat sesi tenant lain.
- Worker yang error menjatuhkan server web, atau satu nomor bermasalah
  menghentikan seluruh kampanye.
- Pesan blast keluar (`fromMe`) memicu bot AI membalas dirinya sendiri, atau
  memicu Auto Follow-Up tambahan ke nomor yang baru diblast (dobel pesan = risiko banned).

## Batasan

- Next.js 16.3 (baca `node_modules/next/dist/docs/` sebelum menulis kode).
  Worker dijalankan dari `src/instrumentation.ts` → `register()`, hanya bila
  `process.env.NEXT_RUNTIME === "nodejs"`, dengan dynamic import.
- Deploy: satu container Docker (`output: "standalone"`) di Easypanel; server Node
  hidup terus. WAHA diakses lewat host internal.
- Skema DB diubah lewat script SQL mentah (`scripts/migrate-*.ts`) yang dijalankan
  dari mesin developer **sebelum** deploy (pola README), plus model Prisma.
- Semua query difilter `userId`; sesi WA selalu sesi milik user (lihat
  `resolveUserGatewayConfig`).
- AI memakai pengaturan global admin (`getPlatformSettings()`: base URL
  OpenAI-compatible, API key, model).

## Pendekatan yang dipertimbangkan

| | Pendekatan | Trade-off |
|---|---|---|
| **A (dipilih)** | Worker di dalam proses server Next.js, start dari `instrumentation.ts`, polling DB tiap ~20 detik; semua antrean & jadwal di DB | Tanpa setup tambahan, jalan setelah deploy, lanjut otomatis setelah restart. Perlu penguncian baris (`FOR UPDATE SKIP LOCKED`) agar aman bila nanti >1 replika. |
| B | Cron eksternal memanggil endpoint ber-secret tiap menit (pola Auto Follow-Up) | Logika sederhana & konsisten dengan yang ada, tapi ada konfigurasi tambahan; bila cron mati, blast diam-diam berhenti. |
| C | Container worker terpisah | Paling tangguh, tapi menambah service untuk skala yang belum perlu. |

User memilih **A**.

## Model data (baru)

Script `scripts/migrate-blast.ts` (idempoten, `CREATE TABLE IF NOT EXISTS`) +
model Prisma `BlastCampaign`, `BlastRecipient`.

**`blast_campaigns`**

| Kolom | Keterangan |
|---|---|
| `id` serial PK, `user_id` text, index | pemilik |
| `title` | nama kampanye |
| `message` text | template (spin + variabel) |
| `image_data` bytea null, `image_mime`, `image_name` | gambar opsional |
| `status` | `RUNNING`, `PAUSED`, `AUTO_PAUSED`, `COMPLETED`, `CANCELLED` |
| `pause_reason` text null | alasan auto-pause, ditampilkan ke user |
| `delay_min_sec`, `delay_max_sec` int | 60–1800, min ≤ max |
| `window_start`, `window_end` text `"HH:MM"` | jam kirim, zona `Asia/Jakarta`, default 08:00–20:00 |
| `daily_limit` int | default 50, 1–500 |
| `total_count`, `sent_count`, `failed_count` int | ringkasan |
| `consecutive_failures` int | untuk auto-pause |
| `next_send_at` timestamptz | kapan worker boleh memproses kampanye ini |
| `created_at`, `started_at`, `finished_at` | |

**`blast_recipients`**

| Kolom | Keterangan |
|---|---|
| `id` serial PK, `campaign_id` FK cascade, index | |
| `contact_id` int null (FK contacts, set null on delete) | kontak CRM terkait |
| `phone` text, `name` text null | snapshot saat dibuat |
| `position` int | urutan kirim |
| `status` | `PENDING`, `SENDING`, `SENT`, `FAILED` |
| `rendered_message` text null | hasil spin yang benar-benar dikirim |
| `error` text null | alasan gagal (bahasa Indonesia) |
| `sent_at` timestamptz null | waktu terkirim/gagal |

Unik `(campaign_id, phone)`. Index `(campaign_id, status, position)`.
Index untuk hitung kuota harian: `(status, sent_at)` dengan join ke kampanye milik user.

## Alur pembuatan kampanye

1. UI wizard `/blast/new`, 3 langkah: **Penerima → Pesan → Pengaturan & Mulai**.
2. Import Excel diparse di browser (library baca `.xlsx` yang ringan, mis.
   `read-excel-file`; CSV memakai parser yang sudah ada di halaman kontak).
   Kolom dikenali dari header (`nama/name`, `nomor/no_hp/nomor_hp/phone/whatsapp`).
   Template CSV bisa diunduh.
3. `normalizePhoneNumber` dipindah dari `api/contacts/import/route.ts` ke
   `src/lib/phone.ts` dan dipakai bersama. Nomor tidak valid ditampilkan di
   pratinjau dan tidak ikut dikirim.
4. `POST /api/blast/campaigns` (multipart: JSON + file gambar opsional). Server:
   validasi (maks **1.000 penerima**, gambar ≤ 5 MB & MIME diizinkan, delay & jam
   valid, template tidak kosong & kurung kurawal seimbang), tolak bila user
   sudah punya kampanye `RUNNING`/`PAUSED`/`AUTO_PAUSED` (**satu kampanye aktif
   per akun**), tolak bila sesi WA belum ada. Lalu dalam satu transaksi: upsert
   kontak, buat kampanye `RUNNING` dengan `next_send_at = now()`, buat recipients
   `PENDING`.

## Worker (inti)

`src/lib/blast/worker.ts`, dipanggil dari `instrumentation.ts`. Bisa dimatikan
dengan env `BLAST_WORKER_ENABLED=false`. Penjaga `globalThis` agar tidak start
dua kali (HMR dev). Setiap error per tick ditangkap & di-log; loop tidak pernah mati.

**Saat start:** recipient berstatus `SENDING` yang lebih tua dari 5 menit
ditandai `FAILED` dengan alasan "Status tidak pasti karena server restart".
Pesan itu tidak dikirim ulang, karena kirim ganda lebih buruk daripada satu
pesan yang hilang.

**Tiap tick (~20 detik):**

1. Klaim kampanye: dalam transaksi, `SELECT ... WHERE status='RUNNING' AND
   next_send_at <= now() FOR UPDATE SKIP LOCKED LIMIT 5`, lalu set
   `next_send_at = now() + 10 menit` sebagai *lease*. Kampanye antar-tenant
   diproses berurutan dalam satu tick.
2. Untuk tiap kampanye yang diklaim:
   - Akun nonaktif (`user_profiles.is_active = false` / tanpa profil) atau sesi WA
     tidak `CONNECTED` → `AUTO_PAUSED`, reason "Akun nonaktif" / "WhatsApp terputus".
   - Di luar jam kirim (WIB) → `next_send_at` = awal jam kirim berikutnya; selesai.
   - Kuota harian akun habis (jumlah recipient `SENT` milik semua kampanye user
     dengan `sent_at` di tanggal WIB hari ini ≥ `daily_limit` kampanye) →
     `next_send_at` = awal jam kirim besok; selesai.
   - Ambil recipient `PENDING` dengan `position` terkecil. Tidak ada →
     `COMPLETED`, `finished_at = now()`.
   - Set recipient `SENDING`.
   - **Cek nomor terdaftar** via WAHA `GET /api/contacts/check-exists?phone=..&session=..`.
     Tidak terdaftar → `FAILED` "Nomor tidak terdaftar di WhatsApp", tidak
     menambah `consecutive_failures`, `next_send_at = now() + acak(30–90 dtk)`.
     Bila endpoint cek gagal (error jaringan), lanjut kirim apa adanya.
   - Render pesan: variabel dulu, lalu spin. Simpan di `rendered_message`.
   - Simulasi mengetik: `startTyping`, tunggu 3–8 detik (sebanding panjang teks),
     `stopTyping`.
   - Kirim: teks via `sendText`, atau gambar + caption via adapter baru `sendImage`.
   - Sukses → `SENT`, `sent_count++`, `consecutive_failures = 0`, simpan baris
     `messages` (`senderType: "ai"`, isi = rendered_message, `wahaMessageId`
     dari hasil kirim bila ada). Gagal → `FAILED` + alasan,
     `failed_count++`, `consecutive_failures++`.
     `contacts.last_interaction_at` **tidak** diubah oleh blast (aturan
     follow-up ditangani terpisah, lihat bawah).
   - `consecutive_failures >= 5` → `AUTO_PAUSED`, reason "5 pesan berturut-turut
     gagal — cek koneksi WhatsApp".
   - Jika tidak, `next_send_at = now() + acak(delay_min_sec, delay_max_sec)`.
3. User **Jeda** → `PAUSED`. **Lanjutkan** (dari `PAUSED`/`AUTO_PAUSED`) →
   `RUNNING`, `consecutive_failures = 0`, `pause_reason = null`,
   `next_send_at = now()`. **Batalkan** → `CANCELLED`; recipient `PENDING` tetap
   tercatat sebagai "tidak dikirim".

Fungsi murni yang bisa diuji terpisah: render spin/variabel, hitung awal jam
kirim berikutnya (WIB), acak delay, keputusan status akhir. Satu tick ditulis
dengan dependensi yang bisa di-inject (prisma/gateway/clock) agar bisa dites.

## Blast vs Auto Follow-Up

Scanner follow-up (`src/app/api/followup/trigger/route.ts`) memilih kontak
`AI_HANDLED` dengan status cocok dan `lastInteractionAt` lebih tua dari jendela
aturan. Tambahan aturan pengecualian (keputusan user):

- Kontak yang punya recipient `PENDING`/`SENDING` di kampanye `RUNNING`/`PAUSED`/
  `AUTO_PAUSED` **dilewati** (promo belum sampai).
- Kontak yang menerima blast (`SENT`) dalam **3 hari terakhir** dilewati,
  **kecuali** dia sudah membalas setelah blast itu
  (`lastCustomerMessageAt > blast sent_at`); setelah membalas, alur follow-up
  kembali normal.

Diimplementasikan sebagai filter `NOT EXISTS` pada query scanner + tes.

## Gateway

Tambahan pada `IGatewayAdapter` + `WahaGatewayAdapter`:

- `sendImage(to, file: { mimetype, filename, data /* base64 */ }, caption, config)`
  → `POST /api/sendImage` `{ session, chatId, file, caption }`.
- `checkNumberExists(phone, config)` → `{ exists: boolean, chatId?: string }`.
  Kirim memakai `chatId` yang dikembalikan bila ada. Catatan: `sendText` yang ada
  mencoba ulang sekali ke `@lid` bila kirim ke `@c.us` gagal; builder memastikan
  ini tidak bisa menghasilkan dua pesan terkirim.
- `getServerInfo()` → `GET /api/server/version` → `{ tier: "CORE" | "PLUS", engine }`,
  di-cache di memori (~10 menit). Endpoint `GET /api/blast/capabilities` mengembalikan
  `{ imageSupported }` untuk UI. Bila deteksi gagal, anggap Core (gambar
  disembunyikan) dan tampilkan alasannya. Server juga menolak kampanye bergambar
  bila tier bukan Plus.
- Bila `check-exists` atau typing tidak didukung engine, langkah itu dilewati
  diam-diam (bukan dianggap gagal kirim).

## AI copywriting

`POST /api/blast/generate` `{ product, goal, tone, includeSpin }`. Server memanggil
endpoint chat completions OpenAI-compatible dari `getPlatformSettings()` (pola
yang sama dengan `ai-agent.ts`), dengan konteks Knowledge Base user (dipotong
mis. 6.000 karakter). Prompt meminta pesan WhatsApp singkat (≤ 600 karakter),
ada ajakan bertindak, memakai `{{nama}}`, dan, bila `includeSpin`, varian spin
di sapaan & beberapa frasa. Hasil divalidasi (kurung seimbang) sebelum
dikembalikan. Tanpa API key → error "AI belum dikonfigurasi admin". Hasil masuk
ke editor dan masih bisa diubah.

## API

| Method & path | Fungsi |
|---|---|
| `GET /api/blast/campaigns` | daftar kampanye user (ringkasan) |
| `POST /api/blast/campaigns` | buat & mulai kampanye |
| `GET /api/blast/campaigns/[id]` | detail + progres + recipients (paginasi, filter status) |
| `PATCH /api/blast/campaigns/[id]` | `{ action: "pause" \| "resume" \| "cancel" }` |
| `DELETE /api/blast/campaigns/[id]` | hapus, hanya bila `COMPLETED`/`CANCELLED` |
| `GET /api/blast/campaigns/[id]/export` | CSV hasil per nomor |
| `POST /api/blast/generate` | AI copywriting |
| `GET /api/blast/capabilities` | `{ imageSupported }` dari deteksi edisi WAHA |
| `GET /api/contacts?...` (yang ada) | sumber pilihan dari CRM; ditambah filter `leadStage` & `leadTemperature` |

Semua memakai `requireAuthUser()` dan memfilter `user_id`.

## UI

- Sidebar: item **"Blast Pesan"** di bawah "Broadcast Grup".
- `/blast`: kartu kampanye aktif (bila ada) + riwayat kampanye; tombol
  "Kampanye Baru" (nonaktif bila ada kampanye aktif).
- `/blast/new`: wizard 3 langkah. Langkah Pesan memiliki editor, tombol
  *Generate AI* (dialog), *Preview 3 variasi*, unggah gambar dengan pratinjau,
  penghitung karakter. Langkah Pengaturan: delay min/max (menit), jam kirim,
  batas harian, ringkasan + estimasi durasi, tombol Mulai.
- `/blast/[id]`: progres (polling 10 detik via `usePolling`), angka
  Terkirim/Gagal/Menunggu, "pesan berikutnya dalam …", estimasi selesai,
  `pause_reason`, tombol Jeda/Lanjutkan/Batalkan, tabel recipients dengan filter
  status, export CSV.
- Gaya visual mengikuti halaman Broadcast Grup yang ada.

## Pengujian

Vitest untuk: spin/variabel, normalisasi nomor, hitung jam kirim berikutnya
(termasuk lintas tengah malam WIB), keputusan satu tick (sukses, gagal, nomor
tidak terdaftar, auto-pause, kuota habis, di luar jam, kampanye selesai),
validasi pembuatan kampanye, aturan upsert kontak, pengecualian Auto Follow-Up. Verifikasi manual di browser: wizard, preview,
generate AI, halaman progres.

## Deploy

1. Jalankan `npx tsx scripts/migrate-blast.ts` dengan `DATABASE_URL` produksi
   sebelum deploy.
2. Deploy. Worker aktif otomatis; `BLAST_WORKER_ENABLED=false` untuk mematikan.
3. README diperbarui (bagian Blast Pesan + langkah migrasi).

## Diserahkan ke builder

- Pilihan library Excel (ringan, hanya baca `.xlsx` di browser).
- Detail tata letak komponen, teks UI, paginasi tabel.
- Bentuk persis respons WAHA `check-exists` dan `sendImage` (verifikasi ke
  dokumentasi WAHA).
