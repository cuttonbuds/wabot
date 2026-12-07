# Blast Pesan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menu "Blast Pesan" di dashboard user untuk mengirim promo massal (teks + gambar opsional, spin text, AI copywriting) ke kontak, dikirim pelan oleh worker latar belakang dengan pengaman anti-banned dan laporan progres.

**Architecture:** Kampanye & antrean penerima disimpan di dua tabel baru. Worker in-process (start dari `src/instrumentation.ts`) mengklaim kampanye yang jatuh tempo tiap 20 detik dengan `FOR UPDATE SKIP LOCKED`, mengirim satu pesan per kampanye per giliran, lalu menjadwalkan giliran berikutnya secara acak. UI hanya membuat kampanye dan mem-polling progres.

**Tech Stack:** Next.js 16.3 (App Router, route handlers), Prisma 6 + PostgreSQL (Supabase), WAHA HTTP API, Vitest, Tailwind 4, lucide-react, `read-excel-file` (baru).

**Spec:** `docs/superpowers/specs/2026-12-07-blast-pesan-design.md`

## Global Constraints

- Baca `node_modules/next/dist/docs/` sebelum menulis kode Next (AGENTS.md). `instrumentation.ts` berada di `src/`, `register()` hanya jalan bila `process.env.NEXT_RUNTIME === "nodejs"`, worker di-`import()` dinamis.
- Setiap query difilter `user_id`; setiap API memakai `requireAuthUser()`.
- Teks UI & pesan error dalam Bahasa Indonesia.
- Delay: `delay_min_sec`/`delay_max_sec` 60–1800, min ≤ max. Jam kirim `"HH:MM"` zona Asia/Jakarta (UTC+7, tanpa DST), default 08:00–20:00, `window_start < window_end`. `daily_limit` default 50, rentang 1–500.
- Maks 1.000 penerima per kampanye. Gambar ≤ 5 MB, MIME `image/jpeg`, `image/png`, `image/webp`.
- Satu kampanye aktif (`RUNNING`/`PAUSED`/`AUTO_PAUSED`) per user.
- Auto-pause setelah 5 kegagalan kirim berturut-turut. "Nomor tidak terdaftar" tidak dihitung.
- Recipient `SENDING` > 5 menit saat worker start → `FAILED` "Status tidak pasti karena server restart" (tidak dikirim ulang).
- Pesan blast disimpan di `messages` dengan `senderType: "ai"`. Blast tidak mengubah `contacts.last_interaction_at`.
- Upsert kontak: kontak baru `Cold`/`NEW_LEAD`/`COLD`/`AI_HANDLED`; kontak lama hanya `customerName` diisi bila kosong; `handlingStatus` tidak pernah diubah.
- Variabel template satu-satunya `{{nama}}`, fallback `"Kak"`. Spin `{a|b|c}`, bisa bersarang.
- Env `BLAST_WORKER_ENABLED=false` mematikan worker.

## Review Focus

1. **User menjeda/membatalkan saat worker sedang di tengah mengirim** → setelah kirim selesai, status `PAUSED`/`CANCELLED` tidak boleh tertimpa kembali jadi `RUNNING` (Task 5: test "pause during send keeps PAUSED").
2. **Kampanye dibuat/dilanjutkan di luar jam kirim (mis. 22:00 WIB)** → tidak ada pesan terkirim sampai 08:00 WIB besok (Task 1 test `nextWindowStart` lintas tengah malam + Task 5 test "outside window defers").
3. **Cek koneksi WAHA error sesaat (timeout)** → kampanye ditunda 5 menit, tidak di-auto-pause dan recipient tidak ditandai gagal (Task 5: test "status check error defers").
4. **Excel dengan nomor duplikat / format campur (`0812-…`, `+62 812…`, `812…`) dan baris kosong** → satu penerima per nomor ternormalisasi, baris tidak valid ditampilkan terpisah (Task 7: tests `parseRecipientRows`/`mergeRecipients`).
5. **Nama kontak mengandung `{`, `}` atau `|`** → tidak merusak spin; nama tampil apa adanya tanpa kurung (Task 1: test "name with braces").

---

### Task 1: Pure helpers — phone, spintax, schedule

**Files:**
- Create: `src/lib/phone.ts`, `src/lib/phone.test.ts`
- Create: `src/lib/blast/spintax.ts`, `src/lib/blast/spintax.test.ts`
- Create: `src/lib/blast/schedule.ts`, `src/lib/blast/schedule.test.ts`
- Modify: `src/app/api/contacts/import/route.ts` (hapus `normalizePhoneNumber` lokal, import dari `@/lib/phone`)

**Interfaces:**
- Produces:
  - `normalizePhoneNumber(raw: string | number | null | undefined): string | null` (perilaku sama persis dengan versi di import route).
  - `validateTemplate(tpl: string): { ok: true } | { ok: false; error: string }`
  - `renderTemplate(tpl: string, vars: { nama?: string | null }, random?: () => number): string`
  - `previewVariants(tpl: string, count: number, random?: () => number): string[]` (pakai `nama: "Budi"`)
  - `parseHHMM(s: string): number | null` (menit sejak 00:00)
  - `isWithinWindow(now: Date, start: string, end: string): boolean`
  - `nextWindowStart(now: Date, start: string, end: string): Date` (= `now` bila sedang di dalam jendela)
  - `startOfWibDay(now: Date): Date`
  - `randomDelaySec(min: number, max: number, random?: () => number): number` (integer, inklusif)
  - `estimateFinish(p: { remaining: number; delayMinSec: number; delayMaxSec: number; windowStart: string; windowEnd: string; dailyLimit: number; sentToday: number; now: Date }): Date | null` (null bila `remaining === 0`)

- [ ] **Step 1: Write failing tests**

```ts
// phone.test.ts
expect(normalizePhoneNumber("0812-3456-7890")).toBe("6281234567890");
expect(normalizePhoneNumber("+62 812 3456 7890")).toBe("6281234567890");
expect(normalizePhoneNumber("81234567890")).toBe("6281234567890");
expect(normalizePhoneNumber("123")).toBeNull();
expect(normalizePhoneNumber("")).toBeNull();

// spintax.test.ts
const first = () => 0; // selalu pilih opsi pertama
expect(renderTemplate("{Halo|Hai} {{nama}}!", { nama: "Budi" }, first)).toBe("Halo Budi!");
expect(renderTemplate("{Halo|Hai} {{nama}}", { nama: null }, first)).toBe("Halo Kak");
expect(renderTemplate("{a {x|y}|b}", {}, first)).toBe("a x");                 // bersarang
expect(renderTemplate("Hi {{nama}}", { nama: "A{b|c}" }, first)).toBe("Hi Abc"); // name with braces: kurung & | dibuang dari nilai
expect(renderTemplate("{Promo|}", {}, () => 0.99)).toBe("");                   // opsi kosong boleh
expect(validateTemplate("{Halo|Hai")).toEqual({ ok: false, error: expect.stringContaining("kurung") });
expect(validateTemplate("Halo }")).toMatchObject({ ok: false });
expect(validateTemplate("Halo {{alamat}}")).toEqual({ ok: false, error: expect.stringContaining("{{alamat}}") });
expect(validateTemplate("   ")).toMatchObject({ ok: false });
expect(validateTemplate("{Halo|Hai} {{nama}}")).toEqual({ ok: true });
expect(previewVariants("{a|b}", 3, first)).toEqual(["a", "a", "a"]);

// schedule.test.ts  (WIB = UTC+7)
const at = (iso: string) => new Date(iso);
expect(isWithinWindow(at("2026-12-07T02:00:00Z"), "08:00", "20:00")).toBe(true);   // 09:00 WIB
expect(isWithinWindow(at("2026-12-07T13:30:00Z"), "08:00", "20:00")).toBe(false);  // 20:30 WIB
expect(nextWindowStart(at("2026-12-07T15:00:00Z"), "08:00", "20:00").toISOString()).toBe("2026-12-08T01:00:00.000Z"); // 22:00 WIB → besok 08:00
expect(nextWindowStart(at("2026-12-07T18:00:00Z"), "08:00", "20:00").toISOString()).toBe("2026-12-08T01:00:00.000Z"); // 01:00 WIB tgl 8 → 08:00 tgl 8
expect(nextWindowStart(at("2026-12-06T23:00:00Z"), "08:00", "20:00").toISOString()).toBe("2026-12-07T01:00:00.000Z"); // 06:00 WIB → 08:00 hari sama
expect(startOfWibDay(at("2026-12-07T18:00:00Z")).toISOString()).toBe("2026-12-07T17:00:00.000Z");
expect(randomDelaySec(60, 120, () => 0)).toBe(60);
expect(randomDelaySec(60, 120, () => 0.9999)).toBe(120);
expect(estimateFinish({ remaining: 0, delayMinSec: 60, delayMaxSec: 60, windowStart: "08:00", windowEnd: "20:00", dailyLimit: 50, sentToday: 0, now: at("2026-12-07T02:00:00Z") })).toBeNull();
// 100 sisa, limit 50/hari, sudah 50 hari ini → selesai tidak lebih awal dari 2 hari ke depan
expect(estimateFinish({ remaining: 100, delayMinSec: 60, delayMaxSec: 60, windowStart: "08:00", windowEnd: "20:00", dailyLimit: 50, sentToday: 50, now: at("2026-12-07T02:00:00Z") })!.getTime())
  .toBeGreaterThan(at("2026-12-09T01:00:00Z").getTime());
```

- [ ] **Step 2: Run** `npx vitest run src/lib/phone.test.ts src/lib/blast` → FAIL (module not found).

- [ ] **Step 3: Implement.**
  - `phone.ts`: pindahkan fungsi dari import route apa adanya; route meng-import-nya.
  - `spintax.ts`: urutan render = ganti `{{nama}}` dulu (nilai disanitasi: buang `{`, `}`, `|`, trim; kosong → `"Kak"`), lalu ganti grup terdalam `/\{([^{}]*)\}/` berulang dengan opsi acak dari `split("|")`. `validateTemplate`: kosong/whitespace → error; cari `{{(\w+)}}`, nama selain `nama` → error menyebut `{{nama_variabel}}`; setelah menghapus `{{nama}}`, kedalaman kurung tidak boleh negatif dan harus kembali 0 (pesan error mengandung kata "kurung").
  - `schedule.ts`: konversi pakai offset tetap +420 menit; `estimateFinish` mensimulasikan per hari WIB: kapasitas hari = `min(dailyLimit - sentHariItu, floor(menitJendelaTersisa*60 / rataDelay))`, rata delay = (min+max)/2.

- [ ] **Step 4: Run** `npx vitest run src/lib/phone.test.ts src/lib/blast` → PASS; `npx vitest run` seluruhnya tetap hijau.

- [ ] **Step 5: Commit** `feat(blast): phone, spintax and schedule helpers`

---

### Task 2: Database — tables, Prisma models, tenant cleanup

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `scripts/migrate-blast.ts`
- Modify: `package.json` (script `"db:migrate-blast": "tsx scripts/migrate-blast.ts"`)
- Modify: `src/lib/admin-users.ts:216-220`, `src/lib/admin-users.test.ts`

**Interfaces:**
- Produces Prisma models (dipakai semua task berikutnya):
  - `BlastCampaign` (`@@map("blast_campaigns")`): `id Int @id @default(autoincrement())`, `userId String @map("user_id")`, `title String`, `message String`, `imageData Bytes? @map("image_data")`, `imageMime String? @map("image_mime")`, `imageName String? @map("image_name")`, `status String @default("RUNNING")`, `pauseReason String? @map("pause_reason")`, `delayMinSec Int @map("delay_min_sec")`, `delayMaxSec Int @map("delay_max_sec")`, `windowStart String @default("08:00") @map("window_start")`, `windowEnd String @default("20:00") @map("window_end")`, `dailyLimit Int @default(50) @map("daily_limit")`, `totalCount Int @default(0) @map("total_count")`, `sentCount Int @default(0) @map("sent_count")`, `failedCount Int @default(0) @map("failed_count")`, `consecutiveFailures Int @default(0) @map("consecutive_failures")`, `nextSendAt DateTime @default(now()) @map("next_send_at")`, `createdAt`, `startedAt DateTime?`, `finishedAt DateTime?`, `recipients BlastRecipient[]`; `@@index([userId])`, `@@index([status, nextSendAt])`.
  - `BlastRecipient` (`@@map("blast_recipients")`): `id`, `campaignId Int` (relasi, `onDelete: Cascade`), `contactId Int?` (relasi ke `Contact`, `onDelete: SetNull`), `phone String`, `name String?`, `position Int`, `status String @default("PENDING")`, `renderedMessage String?`, `error String?`, `sentAt DateTime?`; `@@unique([campaignId, phone])`, `@@index([campaignId, status, position])`, `@@index([status, sentAt])`.
  - `Contact` mendapat `blastRecipients BlastRecipient[]`.
- Status string constants (di `src/lib/blast/types.ts`, buat di task ini): `CAMPAIGN_STATUS = { RUNNING, PAUSED, AUTO_PAUSED, COMPLETED, CANCELLED }`, `ACTIVE_CAMPAIGN_STATUSES = ["RUNNING","PAUSED","AUTO_PAUSED"]`, `RECIPIENT_STATUS = { PENDING, SENDING, SENT, FAILED }`.

- [ ] **Step 1: Failing test** — di `admin-users.test.ts`, tambah `blastCampaign: { deleteMany: vi.fn() }` ke mock dan assert penghapusan tenant memanggil `prismaMock.blastCampaign.deleteMany({ where: { userId } })`.
- [ ] **Step 2: Run** `npx vitest run src/lib/admin-users.test.ts` → FAIL.
- [ ] **Step 3: Implement** model Prisma, `types.ts`, tambah `prisma.blastCampaign.deleteMany({ where: { userId } })` di transaksi hapus tenant (recipients ikut terhapus via cascade). `scripts/migrate-blast.ts` mengikuti pola `scripts/migrate-broadcast.ts`: `CREATE TABLE IF NOT EXISTS` untuk dua tabel dengan kolom/tipe sesuai model (`bytea`, `timestamptz`, FK `ON DELETE CASCADE` ke kampanye, `ON DELETE SET NULL` ke `contacts(id)`), constraint unik dan index di atas.
- [ ] **Step 4: Verify** `npx prisma generate` sukses, `npx vitest run src/lib/admin-users.test.ts` PASS, `npx tsc --noEmit` bersih. Jalankan `npm run db:migrate-blast` ke DB dev (`.env`) dan pastikan kedua tabel ada (`npx prisma db pull --print | grep blast_` atau query `information_schema`). Jangan jalankan `prisma db push`/`migrate`; proyek ini memakai script SQL.
- [ ] **Step 5: Commit** `feat(blast): blast_campaigns and blast_recipients tables`

---

### Task 3: Gateway — check number, send image, WAHA edition

**Files:**
- Modify: `src/lib/waha.ts` (tiga fungsi baru), `src/lib/waha.test.ts`
- Modify: `src/lib/gateway/types.ts`, `src/lib/gateway/waha.adapter.ts`, `src/lib/gateway/index.ts`
- Create: `src/lib/blast/capabilities.ts`, `src/lib/blast/capabilities.test.ts`
- Create: `src/app/api/blast/capabilities/route.ts`

**Interfaces:**
- Produces:
  - `waha.checkNumberExists(phone: string, session: string): Promise<{ supported: boolean; exists: boolean; chatId?: string }>` — `GET /api/contacts/check-exists?phone=&session=` → `{ numberExists, chatId }`. HTTP 404/501/422 atau error jaringan → `{ supported: false, exists: true }` (lewati cek, jangan gagalkan).
  - `waha.sendImage(chatId: string, file: { mimetype: string; filename: string; data: string /*base64*/ }, caption: string, session: string): Promise<SendResult>` — `POST /api/sendImage` `{ session, chatId, file, caption }`; **tanpa** fallback `@lid` (hindari kirim ganda); error dari body `message`.
  - `waha.getServerVersion(): Promise<{ tier: "CORE" | "PLUS" | null; engine: string | null; version: string | null }>` — coba `GET /api/server/version`, lalu `GET /api/version`; `tier` di-uppercase; gagal total → semua null.
  - `IGatewayAdapter` opsional: `checkNumberExists?(phone, config)`, `sendImage?(to, file, caption, config)`. Helper di `gateway/index.ts`: `gatewayCheckNumber(phone, opts: { userId: string })`, `gatewaySendImage(to, file, caption, opts: { userId: string })`, `gatewayGetStatus(opts: { userId: string }): Promise<GatewayStatusResult>`.
  - `getWahaCapabilities(): Promise<{ imageSupported: boolean; tier: string | null; engine: string | null; reason: string | null }>` — cache modul 10 menit; `imageSupported = tier === "PLUS"`; `reason` = `"Kirim gambar butuh WAHA Plus"` (tier CORE) atau `"Edisi WAHA tidak terdeteksi"` (null).
  - `GET /api/blast/capabilities` → JSON hasil `getWahaCapabilities()` (butuh login).

- [ ] **Step 1: Failing tests** (mock `global.fetch`, ikuti gaya `waha.test.ts`):
  - `checkNumberExists` memetakan `{ numberExists: false }` → `{ supported: true, exists: false }`; respons 404 → `{ supported: false, exists: true }`; mengirim `phone` & `session` di query.
  - `sendImage` mengirim body berisi `file.data` & `caption`; respons non-OK dengan `{ message: "Plus only" }` → `{ success: false, error: "Plus only" }`; fetch hanya dipanggil **sekali**.
  - `getServerVersion` membaca `{ tier: "plus", engine: "WEBJS" }` → `tier: "PLUS"`; `/api/server/version` 404 lalu `/api/version` OK → dipakai.
  - `getWahaCapabilities`: CORE → `imageSupported: false, reason: "Kirim gambar butuh WAHA Plus"`; panggilan kedua dalam 10 menit tidak memanggil `getServerVersion` lagi (pakai `vi.useFakeTimers`/`vi.setSystemTime`; sediakan `__resetCapabilitiesCache()` untuk test).
- [ ] **Step 2: Run** `npx vitest run src/lib/waha.test.ts src/lib/blast/capabilities.test.ts` → FAIL.
- [ ] **Step 3: Implement** fungsi di atas; adapter meneruskan `config.sessionId` seperti `sendText`.
- [ ] **Step 4: Run** test yang sama → PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 5: Commit** `feat(gateway): WAHA check-exists, sendImage and edition detection`

---

### Task 4: Campaign service + API

**Files:**
- Create: `src/lib/blast/campaigns.ts`, `src/lib/blast/campaigns.test.ts`
- Create: `src/app/api/blast/campaigns/route.ts`, `src/app/api/blast/campaigns/[id]/route.ts`, `src/app/api/blast/campaigns/[id]/export/route.ts`
- Modify: `src/app/api/contacts/route.ts` (filter `leadStage`, `leadTemperature`, sama pola dengan `leadStatus`)

**Interfaces:**
- Consumes: `normalizePhoneNumber`, `validateTemplate` (Task 1); model & konstanta (Task 2); `getWahaCapabilities` (Task 3).
- Produces:
  - `type CampaignInput = { title: string; message: string; recipients: { phone: string; name?: string | null; contactId?: number | null }[]; delayMinSec: number; delayMaxSec: number; windowStart: string; windowEnd: string; dailyLimit: number; image?: { mimetype: string; filename: string; bytes: Buffer } | null }`
  - `validateCampaignInput(input: CampaignInput): { ok: true; recipients: { phone: string; name: string | null; contactId: number | null }[] } | { ok: false; error: string }` — normalisasi + dedupe nomor (urutan pertama menang), buang yang tidak valid; error bila 0 valid atau > 1.000, template tidak valid, rentang delay/jam/limit di luar Global Constraints, gambar terlalu besar/MIME salah.
  - `class BlastError extends Error { status: number }`
  - `createCampaign(userId: string, input: CampaignInput): Promise<{ id: number }>` — lempar `BlastError(409, "Masih ada kampanye aktif. Selesaikan atau batalkan dulu.")` bila ada kampanye aktif; `BlastError(400, "Sesi WhatsApp belum dibuat. Buka halaman WhatsApp Gateway.")` bila tidak ada `waSession`; `BlastError(400, "Kirim gambar butuh WAHA Plus")` bila ada gambar & `!imageSupported`. Dalam `prisma.$transaction`: upsert kontak sesuai aturan Global Constraints, buat kampanye `RUNNING` (`startedAt = nextSendAt = now`), `createMany` recipients dengan `position` 0..n-1 dan `contactId`.
  - `listCampaigns(userId)` → ringkasan tanpa `imageData` (tambahkan `hasImage: boolean`).
  - `getCampaignDetail(userId, id, opts: { status?: string; page?: number; pageSize?: number /*50*/ })` → `{ campaign, counts: { pending, sent, failed }, sentToday, estimatedFinish: string | null, recipients, totalRecipients }`; `null` bila bukan milik user.
  - `applyCampaignAction(userId, id, action: "pause" | "resume" | "cancel")` — pause: hanya dari `RUNNING`; resume: dari `PAUSED`/`AUTO_PAUSED` → `RUNNING`, `consecutiveFailures 0`, `pauseReason null`, `nextSendAt now`; cancel: dari status aktif → `CANCELLED`, `finishedAt now`. Transisi tidak valid → `BlastError(409, …)`. Pakai `updateMany` dengan `where: { id, userId, status: { in: [...] } }` dan cek `count`.
  - `deleteCampaign(userId, id)` — hanya `COMPLETED`/`CANCELLED`, selain itu `BlastError(409)`.
  - `buildCampaignCsv(recipients): string` — kolom `nomor,nama,status,alasan,waktu,pesan`, BOM UTF-8, escape `"` gaya halaman kontak.
  - Routes: `GET/POST /api/blast/campaigns` (POST = `multipart/form-data`: field `payload` JSON `CampaignInput` tanpa image, field `image` File opsional), `GET/PATCH/DELETE /api/blast/campaigns/[id]` (`GET ?status=&page=`; `PATCH { action }`), `GET /api/blast/campaigns/[id]/export` (`text/csv`, `Content-Disposition: attachment; filename="blast-<id>.csv"`). `BlastError` → `{ error }` dengan status-nya.

- [ ] **Step 1: Failing tests** (mock `@/lib/prisma`, `@/lib/blast/capabilities`):
  - `validateCampaignInput`: `["0812345678901","+62812345678901","abc"]` → 1 penerima; delay `30` → error; `delayMin 600 > delayMax 300` → error; `windowStart "20:00", windowEnd "08:00"` → error; 1.001 penerima → error berisi "1.000"; gambar 6 MB → error; MIME `image/gif` → error.
  - `createCampaign`: ada kampanye aktif → `BlastError` status 409 dan `$transaction` tidak dipanggil; gambar + tier CORE → 400.
  - Upsert kontak lama: kontak existing dengan `customerName: "Andi"` & Excel nama "Budi" → tidak di-update nama; existing dengan `customerName: null` → di-update jadi "Budi"; data update tidak pernah berisi `handlingStatus`.
  - `applyCampaignAction` resume dari `AUTO_PAUSED` memanggil `updateMany` dengan `data` berisi `status: "RUNNING", consecutiveFailures: 0, pauseReason: null`; `updateMany` count 0 → 409.
  - `buildCampaignCsv` meng-escape koma & kutip di pesan.
- [ ] **Step 2: Run** `npx vitest run src/lib/blast/campaigns.test.ts` → FAIL.
- [ ] **Step 3: Implement** service & routes (route tipis: auth → parse → service → JSON).
- [ ] **Step 4: Run** test → PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 5: Commit** `feat(blast): campaign service and API routes`

---

### Task 5: Worker

**Files:**
- Create: `src/lib/blast/worker.ts`, `src/lib/blast/worker.test.ts`
- Create: `src/instrumentation.ts`

**Interfaces:**
- Consumes: `renderTemplate`, `isWithinWindow`, `nextWindowStart`, `startOfWibDay`, `randomDelaySec` (Task 1); models (Task 2); `gatewayGetStatus`, `gatewayCheckNumber`, `gatewaySendText`, `gatewaySendImage`, `gatewayStartTyping`, `gatewayStopTyping` (Task 3 / existing).
- Produces:
  - `type WorkerDeps = { now: () => Date; random: () => number; sleep: (ms: number) => Promise<void> }` (default: real clock, `Math.random`, `setTimeout`).
  - `recoverStuckRecipients(deps?): Promise<number>`
  - `claimDueCampaigns(now: Date, limit?: number /*5*/): Promise<number[]>` — satu statement SQL:
    `UPDATE blast_campaigns SET next_send_at = $now + interval '10 minutes' WHERE id IN (SELECT id FROM blast_campaigns WHERE status = 'RUNNING' AND next_send_at <= $now ORDER BY next_send_at FOR UPDATE SKIP LOCKED LIMIT $limit) RETURNING id` (`prisma.$queryRaw`).
  - `type TickOutcome = "SKIPPED" | "PAUSED_INACTIVE" | "PAUSED_DISCONNECTED" | "DEFERRED_STATUS_UNKNOWN" | "DEFERRED_WINDOW" | "DEFERRED_QUOTA" | "COMPLETED" | "SENT" | "FAILED" | "NOT_REGISTERED" | "AUTO_PAUSED_FAILURES"`
  - `processCampaign(campaignId: number, deps?: Partial<WorkerDeps>): Promise<TickOutcome>`
  - `runBlastTick(deps?): Promise<void>` — claim lalu `processCampaign` berurutan; error per kampanye ditangkap & di-log (`[Blast Worker]`).
  - `startBlastWorker(): void` — penjaga `globalThis.__blastWorkerStarted`; `recoverStuckRecipients()` sekali; `setInterval(runBlastTick, 20_000)` dengan flag agar tick tidak tumpang tindih; tidak pernah melempar.
  - `src/instrumentation.ts`: `export async function register()` → bila `NEXT_RUNTIME === "nodejs"` dan `BLAST_WORKER_ENABLED !== "false"`, `(await import("@/lib/blast/worker")).startBlastWorker()`.

**Urutan `processCampaign`** (semua update kampanye yang mengubah `status` memakai `updateMany where { id, status: "RUNNING" }` supaya pause/cancel user tidak tertimpa; increment counter selalu dijalankan):
1. Muat kampanye; bukan `RUNNING` → `SKIPPED`.
2. `userProfile.isActive !== true` → `AUTO_PAUSED`, reason `"Akun nonaktif"` → `PAUSED_INACTIVE`.
3. `gatewayGetStatus` melempar → `nextSendAt = now + 5 menit` → `DEFERRED_STATUS_UNKNOWN`. `!isConnected` → `AUTO_PAUSED`, reason `"WhatsApp terputus. Hubungkan ulang di halaman WhatsApp Gateway lalu lanjutkan."` → `PAUSED_DISCONNECTED`.
4. Di luar jendela → `nextSendAt = nextWindowStart(...)` → `DEFERRED_WINDOW`.
5. Hitung `SENT` milik user sejak `startOfWibDay(now)` ≥ `dailyLimit` → `nextSendAt = nextWindowStart(startOfWibDay(now) + 24 jam, ...)` → `DEFERRED_QUOTA`.
6. Ambil `PENDING` dengan `position` terkecil; tidak ada → `COMPLETED`, `finishedAt` → `COMPLETED`.
7. Klaim recipient `updateMany { id, status: "PENDING" } → SENDING`; count 0 → `nextSendAt now`, `SKIPPED`.
8. `gatewayCheckNumber`: `supported && !exists` → recipient `FAILED` `"Nomor tidak terdaftar di WhatsApp"`, `failedCount++` (tanpa `consecutiveFailures`), `nextSendAt = now + randomDelaySec(30, 90)` → `NOT_REGISTERED`. Pakai `chatId` hasil cek bila ada, selain itu `phone`.
9. Render (`renderTemplate(message, { nama: recipient.name })`), typing: `startTyping`, `sleep(clamp(3000 + len*30, 3000, 8000))`, `stopTyping` (error typing diabaikan).
10. Kirim teks atau gambar (`imageData` → base64) + caption.
11. Sukses → recipient `SENT` (`renderedMessage`, `sentAt`), `sentCount++`, `consecutiveFailures = 0`, `message.create({ contactId, senderType: "ai", messageBody, wahaMessageId })` bila `contactId` ada (tangkap error unik `wahaMessageId` → simpan tanpa id). Gagal → recipient `FAILED` dengan `error`, `failedCount++`, `consecutiveFailures++`; bila hasilnya ≥ 5 → `AUTO_PAUSED`, reason `"5 pesan berturut-turut gagal — cek koneksi WhatsApp"` → `AUTO_PAUSED_FAILURES`.
12. Selain itu `nextSendAt = now + randomDelaySec(delayMinSec, delayMaxSec)` → `SENT`/`FAILED`.

- [ ] **Step 1: Failing tests** (mock `@/lib/prisma` dan `@/lib/gateway`; deps `now` tetap 09:00 WIB, `random: () => 0`, `sleep: async () => {}`):
  - "sends text and schedules next" → `SENT`; `gatewaySendText` dipanggil dengan teks hasil render; `message.create` dengan `senderType: "ai"`; `nextSendAt = now + delayMinSec*1000`; `contact.update` tidak dipanggil.
  - "image campaign uses sendImage with caption" → `gatewaySendImage` dipanggil, `gatewaySendText` tidak.
  - "number not registered" → `NOT_REGISTERED`, `consecutiveFailures` tidak bertambah, kirim tidak dipanggil.
  - "fifth consecutive failure auto-pauses" (kampanye `consecutiveFailures: 4`, kirim gagal) → `AUTO_PAUSED_FAILURES`, `updateMany` status `AUTO_PAUSED` dengan `where.status = "RUNNING"`.
  - "pause during send keeps PAUSED" — update status memakai `where: { id, status: "RUNNING" }` (assert argumen); tidak ada `update` yang menulis `status: "RUNNING"`.
  - "outside window defers" (now 21:00 WIB) → `DEFERRED_WINDOW`, `nextSendAt` = besok 08:00 WIB, tidak ada kirim.
  - "quota reached defers to tomorrow" (count = dailyLimit) → `DEFERRED_QUOTA`.
  - "status check error defers" (`gatewayGetStatus` reject) → `DEFERRED_STATUS_UNKNOWN`, `nextSendAt = now + 5 menit`, tidak ada recipient berubah.
  - "disconnected auto-pauses" → `PAUSED_DISCONNECTED`.
  - "inactive account auto-pauses" → `PAUSED_INACTIVE`.
  - "no pending completes" → `COMPLETED`.
  - `recoverStuckRecipients` memanggil `updateMany` `{ status: "SENDING", sentAt/updated sebelum now-5m }` → `FAILED` dengan alasan restart. (Tandai waktu klaim dengan mengisi `sentAt` saat set `SENDING`, sehingga kolom itu bisa dipakai untuk deteksi macet; ditimpa saat selesai.)
  - `runBlastTick` tetap memproses kampanye kedua bila kampanye pertama melempar.
- [ ] **Step 2: Run** `npx vitest run src/lib/blast/worker.test.ts` → FAIL.
- [ ] **Step 3: Implement** `worker.ts` dan `instrumentation.ts`.
- [ ] **Step 4: Run** test → PASS; `npx vitest run` seluruhnya hijau; `npm run build` sukses (memastikan instrumentation & dynamic import ter-bundle).
- [ ] **Step 5: Commit** `feat(blast): background worker with anti-ban scheduling`

---

### Task 6: Auto Follow-Up guard + AI copywriter

**Files:**
- Create: `src/lib/blast/followup-guard.ts`
- Modify: `src/app/api/followup/trigger/route.ts` (where `prisma.contact.findMany` target), `src/app/api/followup/trigger/route.test.ts`
- Create: `src/lib/blast/copywriter.ts`, `src/lib/blast/copywriter.test.ts`, `src/app/api/blast/generate/route.ts`

**Interfaces:**
- Produces:
  - `getBlastBlockedContactIds(userId: string, now: Date): Promise<number[]>` — `prisma.$queryRaw`, `DISTINCT r.contact_id` dari `blast_recipients r JOIN blast_campaigns c JOIN contacts ct` dengan `c.user_id = $userId AND r.contact_id IS NOT NULL AND ( (r.status IN ('PENDING','SENDING') AND c.status IN ('RUNNING','PAUSED','AUTO_PAUSED')) OR (r.status = 'SENT' AND r.sent_at >= $now - interval '3 days' AND (ct.last_customer_message_at IS NULL OR ct.last_customer_message_at <= r.sent_at)) )`.
  - Follow-up route: per rule, `id: { notIn: blockedIds }` ditambahkan ke `where` target (hanya bila array tidak kosong). Dilakukan di SQL (bukan filter JS setelah `take: 10`) supaya kontak yang diblokir tidak menyumbat antrean.
  - `type CopyRequest = { product: string; goal: string; tone: "santai" | "profesional" | "semangat"; includeSpin: boolean }`
  - `generateBlastCopy(userId: string, req: CopyRequest): Promise<{ message: string }>` — lempar `BlastError(400, "AI belum dikonfigurasi admin.")` bila `getPlatformSettings().aiApiKey` kosong; ambil Knowledge Base user (gabungan `### [kategori] judul\nisi`, dipotong 6.000 karakter); panggil `${aiProviderBaseUrl}/chat/completions` (pola `ai-agent.ts`, tanpa `response_format`, `max_tokens` 700); prompt sistem meminta: Bahasa Indonesia, ≤ 600 karakter, sapaan memakai `{{nama}}`, ada ajakan bertindak, hanya fakta dari Knowledge Base, format WhatsApp (`*tebal*`), output hanya isi pesan; bila `includeSpin`, variasi `{a|b|c}` pada sapaan dan 2–4 frasa. Hasil di-trim, dibuang pembungkus ``` bila ada, lalu `validateTemplate`; tidak valid → satu kali coba ulang, lalu `BlastError(502, "AI menghasilkan format spin yang tidak valid, coba lagi.")`. Respons non-OK → `BlastError(502, "Gagal menghubungi AI: <status>")`.
  - `POST /api/blast/generate` body `CopyRequest` (product wajib, ≤ 1.000 karakter) → `{ message }`.

- [ ] **Step 1: Failing tests**
  - Route follow-up: mock `@/lib/blast/followup-guard` mengembalikan `[7, 9]`; rule aktif + sesi ada; assert `prisma.contact.findMany` dipanggil dengan `where.id = { notIn: [7, 9] }`. Bila guard mengembalikan `[]`, `where.id` tidak ada.
  - `generateBlastCopy`: tanpa API key → `BlastError` 400; fetch mengembalikan `"```\n{Halo|Hai} {{nama}}, promo!\n```"` → `message === "{Halo|Hai} {{nama}}, promo!"`; dua kali hasil `"{Halo"` → `BlastError` 502 dan fetch dipanggil 2×; prompt yang dikirim memuat judul dokumen Knowledge Base.
- [ ] **Step 2: Run** `npx vitest run src/app/api/followup src/lib/blast/copywriter.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** test → PASS; `npx vitest run` seluruhnya hijau.
- [ ] **Step 5: Commit** `feat(blast): keep auto follow-up off blasted contacts; AI copywriter`

---

### Task 7: UI — Blast pages

**Files:**
- Modify: `package.json` (`npm install read-excel-file`)
- Create: `src/lib/blast/recipients-parse.ts`, `src/lib/blast/recipients-parse.test.ts` (murni, aman untuk client)
- Create: `src/app/(user)/blast/page.tsx`, `src/app/(user)/blast/new/page.tsx`, `src/app/(user)/blast/[id]/page.tsx`
- Create: `src/components/blast/RecipientStep.tsx`, `MessageStep.tsx`, `SettingsStep.tsx`, `AiCopyDialog.tsx`, `CampaignProgress.tsx`, `RecipientTable.tsx`
- Modify: `src/components/Sidebar.tsx` (item `{ href: "/blast", label: "Blast Pesan", icon: Send }` setelah Broadcast Grup)

**Interfaces:**
- Consumes: semua API Task 3–6; `previewVariants`, `validateTemplate`, `estimateFinish` (Task 1); `usePolling`.
- Produces:
  - `type DraftRecipient = { phone: string; name: string | null; contactId: number | null; source: "crm" | "file" | "manual" }`
  - `parseRecipientRows(rows: unknown[][]): { valid: DraftRecipient[]; invalid: { row: number; raw: string; reason: string }[] }` — baris pertama header; kolom nama = header cocok `/^(nama|name)$/i`, kolom nomor = `/^(nomor|no_?hp|nomor_?hp|phone|whatsapp|wa)$/i`; tanpa header yang dikenali → kolom 0 nama, kolom 1 nomor bila kolom 1 tampak nomor, selain itu kolom 0 nomor. Baris kosong diabaikan (tidak masuk `invalid`).
  - `parseManualInput(text: string): ParseResult` — per baris `nama, nomor` atau `nomor` saja (pemisah `,`/`;`/tab).
  - `mergeRecipients(...lists: DraftRecipient[][]): DraftRecipient[]` — dedupe per nomor ternormalisasi; data CRM (`contactId`) menang atas file/manual.
  - CSV: baca file sebagai teks lalu split jadi `unknown[][]` (dukung `,` dan `;`, kutip ganda); `.xlsx` pakai `read-excel-file` (cek README versi terpasang untuk entry browser yang benar). Template CSV unduhan: `nama,nomor_hp`.

**Perilaku UI (spec bagian UI):**
- `/blast`: kartu kampanye aktif (status, progress bar, tombol buka detail), riwayat (judul, tanggal, terkirim/gagal/total, status badge, hapus untuk selesai/batal). Tombol "Kampanye Baru" nonaktif + keterangan bila ada kampanye aktif.
- `/blast/new` wizard:
  1. Penerima — tab "Dari CRM" (fetch `/api/contacts?leadStage=&leadTemperature=&q=`, centang semua kecuali `leadStage === "LOST"` dan `handlingStatus === "MANUAL_TAKEOVER"` yang diberi label & tidak dicentang default), tab "Import Excel/CSV" (dropzone, tabel pratinjau valid/tidak valid, unduh template), tab "Manual" (textarea). Ringkasan "N penerima unik".
  2. Pesan — judul kampanye, textarea template + penghitung karakter + chip sisip `{{nama}}`, error `validateTemplate` langsung, tombol "Generate dengan AI" (`AiCopyDialog`: produk, tujuan, gaya, centang spin → mengisi editor), tombol "Preview 3 variasi", unggah gambar dengan pratinjau **hanya bila** `/api/blast/capabilities` → `imageSupported`; selain itu tampilkan `reason`.
  3. Pengaturan — delay min/max dalam **menit** (input 1–30, dikirim sebagai detik), jam mulai/selesai, batas harian, ringkasan + `estimateFinish`, tombol "Mulai Blast" → `POST` multipart → redirect ke `/blast/[id]`.
- `/blast/[id]`: `usePolling` 10 detik; `CampaignProgress` (progress bar, Terkirim/Gagal/Menunggu, "pesan berikutnya ~ <relatif>" dari `nextSendAt`, perkiraan selesai, banner `pauseReason` kuning, tombol Jeda/Lanjutkan/Batalkan sesuai status, konfirmasi untuk Batalkan); `RecipientTable` dengan filter status, paginasi 50, kolom nomor/nama/status/alasan/waktu, tombol Export CSV (link ke endpoint export).
- Gaya mengikuti `src/app/(user)/broadcast/page.tsx` (kelas warna, kartu, badge).

- [ ] **Step 1: Failing tests** untuk `recipients-parse.ts`:
  - `parseRecipientRows([["Nama","No HP"],["Budi","0812-3456-7890"],["", ""],["Siti","abc"]])` → `valid` 1 (`6281234567890`, "Budi"), `invalid` 1 (row 4), baris kosong tidak dihitung. *(Header "No HP" dinormalisasi: lowercase, spasi → `_`.)*
  - Tanpa header: `[["08123456789"],["628987654321"]]` → 2 valid tanpa nama.
  - `parseManualInput("Budi, 0812345678901\n0812345678901\n+62 856 1234 5678")` → setelah `mergeRecipients` jadi 2 unik.
  - `mergeRecipients` dengan nomor sama dari file dan CRM → hasil memakai `contactId` CRM.
- [ ] **Step 2: Run** `npx vitest run src/lib/blast/recipients-parse.test.ts` → FAIL.
- [ ] **Step 3: Implement** parser, lalu halaman & komponen.
- [ ] **Step 4: Verify** test PASS; `npm run lint` dan `npx tsc --noEmit` bersih; `preview_start` `wabot-dev`, login sebagai user tenant dev, lalu di browser: sidebar memuat "Blast Pesan"; import CSV contoh → pratinjau benar; Preview 3 variasi tampil; Generate AI mengisi editor (atau error jelas bila AI belum diset); buat kampanye 2 nomor uji milik developer dengan delay 1–1 menit → halaman detail menampilkan progres dan setelah ±1–2 menit angka Terkirim bertambah; Jeda/Lanjutkan berfungsi; Export CSV terunduh. Tidak ada error di console & `preview_logs`.
- [ ] **Step 5: Commit** `feat(blast): Blast Pesan pages and sidebar entry`

---

### Task 8: Docs & final check

**Files:**
- Modify: `README.md` (bagian "Blast Pesan": fungsi singkat, `npm run db:migrate-blast` sebelum deploy, `BLAST_WORKER_ENABLED`, catatan gambar butuh WAHA Plus, satu replika disarankan walau aman multi-replika)

- [ ] **Step 1:** Tulis bagian README.
- [ ] **Step 2: Verify** `npx vitest run` (semua hijau), `npm run lint`, `npm run build` sukses.
- [ ] **Step 3: Commit** `docs: Blast Pesan setup and deploy notes`
