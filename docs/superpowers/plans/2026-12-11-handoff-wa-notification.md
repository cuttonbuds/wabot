# Notifikasi WhatsApp saat Handoff Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Saat AI menyerahkan chat ke manusia, kirim pesan WA ke nomor notifikasi yang bisa diatur user sendiri.

**Architecture:** Satu kolom baru `user_profiles.handoff_notify_phone`. Logika murni (kapan kirim, teks pesan, validasi nomor) di
`src/lib/handoff-notify.ts`; pipeline bot memanggil `sendHandoffNotification` setelah membalas customer. User mengatur nomor
lewat route `/api/settings/notifications` dan kartu baru di AI Settings. Link di pesan membuka percakapan lewat `/inbox?contact=<id>`.

**Tech Stack:** Next.js 16 (App Router, route handlers), Prisma 6 + Postgres (Supabase), WAHA via `src/lib/gateway`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-handoff-wa-notification-design.md`

## Global Constraints

- Satu nomor per user; kosong (`null`) = notifikasi mati.
- Nomor disimpan dalam bentuk hasil `normalizePhoneNumber` (`src/lib/phone.ts`), mis. `081234567890` → `6281234567890`.
- Notifikasi dikirim hanya saat transisi ke takeover oleh AI, bukan untuk pesan berikutnya dan bukan untuk takeover manual staff.
- Gagal kirim notifikasi tidak boleh melempar error ke pipeline atau mengubah `actionTaken`; cukup `console.warn`.
- Notifikasi dikirim lewat sesi WA milik user itu sendiri (`gatewaySendText(to, text, { userId, sessionId })`).
- **Urutan deploy:** migrasi kolom dijalankan **sebelum** kode baru di-deploy. Prisma memilih semua kolom `user_profiles`
  di `getUserProfile`; tanpa kolom itu, login dan pipeline bot gagal (P2022).
- Teks UI dan pesan error dalam Bahasa Indonesia, sesuai gaya file yang ada.

## Review Focus

- Nomor kontak hanya LID (phoneNumber kosong atau sama dengan `whatsappLid`) → pesan tetap terkirim, hanya menampilkan nama, tanpa nomor LID.
- `APP_URL` / `NEXT_PUBLIC_APP_URL` / webhook base tidak ada → baris "Balas di:" dihilangkan, bukan `null/inbox?...`.
- Pesan customer panjang (ribuan karakter) atau multi-baris → dipotong ke 200 karakter + `…`.
- User menyimpan input berisi spasi/strip/`+62` → dinormalisasi; input huruf saja → 400 dengan pesan jelas; string kosong → mematikan notifikasi.
- `/inbox?contact=abc` atau id milik user lain → tidak crash; id tidak valid diabaikan, id user lain sudah ditolak 404 oleh `/api/contacts/[id]`.

---

### Task 1: Kolom database + script migrasi

**Files:**
- Modify: `prisma/schema.prisma` (model `UserProfile`)
- Modify: `prisma/supabase_schema.sql:202-208` (tambah kolom di `CREATE TABLE user_profiles`)
- Create: `scripts/migrate-handoff-notify.ts`
- Modify: `package.json` (script `db:migrate-handoff-notify`)
- Modify: `README.md` (bagian urutan deploy)

**Interfaces:**
- Produces: `UserProfile.handoffNotifyPhone: string | null` (kolom `handoff_notify_phone TEXT NULL`).

- [ ] **Step 1:** Tambah `handoffNotifyPhone String? @map("handoff_notify_phone")` ke `UserProfile`; tambah `handoff_notify_phone TEXT` ke `supabase_schema.sql`.
- [ ] **Step 2:** Tulis `scripts/migrate-handoff-notify.ts` mengikuti pola `scripts/migrate-blast.ts` (PrismaClient, `main()`, `$disconnect`), menjalankan satu statement idempoten:
  `ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS handoff_notify_phone TEXT;`
- [ ] **Step 3:** Tambah `"db:migrate-handoff-notify": "tsx scripts/migrate-handoff-notify.ts"` ke `package.json`; tambah satu paragraf di README: jalankan `npm run db:migrate-handoff-notify` dari mesin lokal sebelum deploy fitur ini.
- [ ] **Step 4:** Run `npx prisma validate` lalu `npx prisma generate`. Expected: valid, client ter-generate tanpa error.
- [ ] **Step 5:** Commit: `feat(handoff): add handoff_notify_phone column and migration`

---

### Task 2: Modul `handoff-notify` (logika murni + pengirim)

**Files:**
- Create: `src/lib/handoff-notify.ts`
- Test: `src/lib/handoff-notify.test.ts`

**Interfaces:**
- Consumes: `normalizePhoneNumber` (`@/lib/phone`), `gatewaySendText` (`@/lib/gateway`), `getPlatformSettings` (`@/lib/platform-settings`).
- Produces:
  - `shouldNotifyHandoff(prevHandlingStatus: string | null | undefined, humanHandoff: boolean | null | undefined): boolean`
  - `validateNotifyPhone(raw: unknown): { ok: true; phone: string | null } | { ok: false; error: string }`
  - `buildInboxUrl(baseUrl: string | null, contactId: number): string | null`
  - `buildHandoffMessage(input: HandoffMessageInput): string` dengan
    `type HandoffMessageInput = { customerName: string | null; phoneNumber: string | null; whatsappLid: string | null; reason: string | null; lastMessage: string; inboxUrl: string | null }`
  - `sendHandoffNotification(args: { userId: string; sessionId: string; notifyPhone: string; contactId: number; customerName: string | null; phoneNumber: string | null; whatsappLid: string | null; reason: string | null; lastMessage: string }): Promise<boolean>`
  - `HANDOFF_TEST_MESSAGE: string`

- [ ] **Step 1: Write the failing tests** (`src/lib/handoff-notify.test.ts`, mock `@/lib/gateway` dan `@/lib/platform-settings` dengan `vi.hoisted` seperti `bot-pipeline.test.ts`):

```ts
describe("shouldNotifyHandoff", () => {
  it("true hanya saat AI handoff dan status sebelumnya bukan takeover", () => {
    expect(shouldNotifyHandoff("AI_HANDLED", true)).toBe(true);
    expect(shouldNotifyHandoff("MANUAL_TAKEOVER", true)).toBe(false);
    expect(shouldNotifyHandoff("AI_HANDLED", false)).toBe(false);
    expect(shouldNotifyHandoff("AI_HANDLED", undefined)).toBe(false);
  });
});

describe("validateNotifyPhone", () => {
  it("menormalisasi nomor Indonesia", () => {
    expect(validateNotifyPhone("0812-3456-7890")).toEqual({ ok: true, phone: "6281234567890" });
    expect(validateNotifyPhone("+62 812 3456 7890")).toEqual({ ok: true, phone: "6281234567890" });
  });
  it("kosong / null mematikan notifikasi", () => {
    expect(validateNotifyPhone("")).toEqual({ ok: true, phone: null });
    expect(validateNotifyPhone("   ")).toEqual({ ok: true, phone: null });
    expect(validateNotifyPhone(null)).toEqual({ ok: true, phone: null });
  });
  it("input tidak valid ditolak", () => {
    expect(validateNotifyPhone("abc")).toEqual({ ok: false, error: "Nomor WhatsApp tidak valid. Contoh: 081234567890" });
    expect(validateNotifyPhone(12345)).toMatchObject({ ok: false });
  });
});

describe("buildInboxUrl", () => {
  it("menyusun link dan membuang slash akhir", () => {
    expect(buildInboxUrl("https://app.id/", 42)).toBe("https://app.id/inbox?contact=42");
    expect(buildInboxUrl(null, 42)).toBeNull();
  });
});

describe("buildHandoffMessage", () => {
  const base = { customerName: "Budi", phoneNumber: "6281234567890", whatsappLid: null,
    reason: "Komplain", lastMessage: "saya mau bicara dengan admin", inboxUrl: "https://app.id/inbox?contact=7" };
  it("format lengkap", () => {
    expect(buildHandoffMessage(base)).toBe(
      "🔔 *Customer minta bicara dengan CS*\n" +
      "Nama: Budi (+6281234567890)\n" +
      "Alasan: Komplain\n" +
      "Pesan terakhir: \"saya mau bicara dengan admin\"\n" +
      "Balas di: https://app.id/inbox?contact=7");
  });
  it("kontak LID: tanpa nomor; tanpa link: baris Balas dihapus; alasan kosong", () => {
    const msg = buildHandoffMessage({ ...base, customerName: null, phoneNumber: "1234", whatsappLid: "1234", reason: null, inboxUrl: null });
    expect(msg).toContain("Nama: Customer\n");
    expect(msg).toContain("Alasan: Tidak disebutkan");
    expect(msg).not.toContain("Balas di");
    expect(msg).not.toContain("1234");
  });
  it("pesan panjang dipotong 200 karakter + …", () => {
    const msg = buildHandoffMessage({ ...base, lastMessage: "a".repeat(500) });
    expect(msg).toContain(`"${"a".repeat(200)}…"`);
  });
});

describe("sendHandoffNotification", () => {
  it("mengirim via sesi user dengan link dari APP_URL", async () => { /* env APP_URL=https://app.id; expect gatewaySendText called with ("6281111", stringContaining("https://app.id/inbox?contact=7"), { userId: "u1", sessionId: "s1" }); result true */ });
  it("gateway melempar error -> false, tidak melempar", async () => { /* gatewaySendText rejects; await expect(...).resolves.toBe(false) */ });
  it("gateway mengembalikan success:false -> false", async () => { /* ... */ });
});
```

- [ ] **Step 2:** Run `npx vitest run src/lib/handoff-notify.test.ts`. Expected: FAIL (modul belum ada).
- [ ] **Step 3: Implement `src/lib/handoff-notify.ts`.**
  - `validateNotifyPhone`: non-string non-null → error; trim; kosong → `{ok:true, phone:null}`; selain itu `normalizePhoneNumber`, `null` → error dengan teks persis di tes.
  - Nomor tampil hanya jika `phoneNumber` ada dan `phoneNumber !== whatsappLid`, ditulis `+<digits>`. Nama fallback `"Customer"`.
  - Base URL untuk link: `APP_URL` → `NEXT_PUBLIC_APP_URL` → `(await getPlatformSettings()).webhookBaseUrl`, slash akhir dibuang. `APP_URL` didahulukan karena webhook base bisa berupa host internal.
  - `sendHandoffNotification` membungkus semuanya dalam try/catch, `console.warn` saat gagal, return `result?.success === true`.
  - `HANDOFF_TEST_MESSAGE = "✅ Tes notifikasi handoff berhasil. Nomor ini akan menerima kabar saat customer minta bicara dengan CS."`
- [ ] **Step 4:** Run `npx vitest run src/lib/handoff-notify.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(handoff): message builder and notification sender`

---

### Task 3: Pipeline memicu notifikasi

**Files:**
- Modify: `src/lib/bot-pipeline.ts` (setelah blok "11. PENGIRIMAN KE WHATSAPP", sebelum `return { ... actionTaken: "AI_REPLIED" }`)
- Test: `src/lib/bot-pipeline.test.ts`

**Interfaces:**
- Consumes: `shouldNotifyHandoff`, `sendHandoffNotification` (Task 2); `ownerProfile.handoffNotifyPhone` (Task 1, sudah dimuat di baris ~157).

- [ ] **Step 1: Write the failing tests** di `bot-pipeline.test.ts`. Mock `./ai-agent` (`processCustomerMessageWithAi` mengembalikan `{ replyMessage: "ok", structuredOutput: { human_handoff: true, handoff_reason: "Komplain" } }`), `@/lib/gateway` (semua fungsi resolve), dan `./handoff-notify` dengan `shouldNotifyHandoff` asli (`vi.importActual`) serta `sendHandoffNotification` berupa spy. Lengkapi mock prisma (`contact.update`, `message.create`, `message.findMany`) seperlunya agar alur sampai `AI_REPLIED`.
  - `"handoff AI + nomor notifikasi ada -> kirim sekali"`: profile `{ isActive: true, handoffNotifyPhone: "6281111" }`, kontak `handlingStatus: "AI_HANDLED"` → `sendHandoffNotification` dipanggil 1x dengan `expect.objectContaining({ userId: "u1", sessionId: "s1", notifyPhone: "6281111", reason: "Komplain", lastMessage: "halo" })`; `actionTaken === "AI_REPLIED"`.
  - `"nomor notifikasi kosong -> tidak kirim"`: `handoffNotifyPhone: null` → tidak dipanggil.
  - `"bukan handoff -> tidak kirim"`: `human_handoff: false` → tidak dipanggil.
  - `"notifikasi gagal -> pipeline tetap AI_REPLIED"`: spy resolve `false` → `actionTaken === "AI_REPLIED"`.
- [ ] **Step 2:** Run `npx vitest run src/lib/bot-pipeline.test.ts`. Expected: tes baru FAIL.
- [ ] **Step 3:** Tambah pemanggilan: jika `ownerProfile?.handoffNotifyPhone && shouldNotifyHandoff(contact.handlingStatus, s.human_handoff)` → `await sendHandoffNotification({ userId: resolvedUserId, sessionId: activeSessionId, notifyPhone, contactId: contact.id, customerName: updatedContact.customerName, phoneNumber: updatedContact.phoneNumber, whatsappLid: updatedContact.whatsappLid, reason: updatedContact.handoffReason, lastMessage: messageText })`. `contact` di sini masih status sebelum update.
- [ ] **Step 4:** Run `npx vitest run src/lib/bot-pipeline.test.ts`. Expected: PASS semua (lama + baru).
- [ ] **Step 5:** Commit: `feat(handoff): notify user when AI hands a chat to a human`

---

### Task 4: Route `/api/settings/notifications`

**Files:**
- Create: `src/app/api/settings/notifications/route.ts`
- Test: `src/app/api/settings/notifications/route.test.ts`

**Interfaces:**
- Consumes: `requireAuthUser` (`@/lib/auth-server`), `validateNotifyPhone`, `HANDOFF_TEST_MESSAGE` (Task 2), `gatewaySendText`.
- Produces (dipakai Task 5):
  - `GET` → `200 { handoffNotifyPhone: string | null }`
  - `PUT` body `{ handoffNotifyPhone: string | null }` → `200 { success: true, handoffNotifyPhone: string | null }` | `400 { error }`
  - `POST` (kirim tes, tanpa body) → `200 { success: true }` | `400 { error }` | `502 { error }`

- [ ] **Step 1: Write the failing tests** (pola mock seperti `src/app/api/contacts/import-whatsapp/route.test.ts`):
  - auth gagal → status diteruskan (401) untuk GET/PUT/POST.
  - GET → `{ handoffNotifyPhone: "6281111" }` dari `prisma.userProfile.findUnique({ where: { userId: "u1" } })`.
  - PUT `"0812-3456-7890"` → `prisma.userProfile.update` dipanggil dengan `{ where: { userId: "u1" }, data: { handoffNotifyPhone: "6281234567890" } }`, respons `{ success: true, handoffNotifyPhone: "6281234567890" }`.
  - PUT `""` → disimpan `null`.
  - PUT `"abc"` → 400 `{ error: "Nomor WhatsApp tidak valid. Contoh: 081234567890" }`, `update` tidak dipanggil.
  - POST tanpa nomor tersimpan → 400 `{ error: "Simpan nomor notifikasi dulu." }`.
  - POST tanpa sesi WA (`waSession.findUnique` → null) → 400 `{ error: "Hubungkan WhatsApp dulu di menu Gateway." }`.
  - POST sukses → `gatewaySendText("6281111", HANDOFF_TEST_MESSAGE, { userId: "u1", sessionId: "s1" })`, 200.
  - POST gateway `{ success: false, error: "x" }` → 502 `{ error: "Gagal mengirim pesan tes: x" }`.
- [ ] **Step 2:** Run `npx vitest run src/app/api/settings/notifications/route.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement route (`dynamic = "force-dynamic"`, `revalidate = 0`, try/catch → 500 seperti `api/ai/config/route.ts`). JSON body tidak valid pada PUT → 400.
- [ ] **Step 4:** Run tes yang sama. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(handoff): settings API for notification number`

---

### Task 5: Kartu "Notifikasi Handoff" di AI Settings

**Files:**
- Create: `src/components/HandoffNotifyCard.tsx` (client component)
- Modify: `src/app/(user)/ai-settings/page.tsx` (render kartu di kolom kiri, di bawah form "Persona Bot")

**Interfaces:**
- Consumes: route Task 4.

- [ ] **Step 1:** Buat komponen dengan gaya yang sama seperti kartu Persona Bot (`card-rounded`, judul `text-[15px] font-semibold`, `btn-primary`, ikon lucide). Isi:
  - Judul "Notifikasi Handoff", subjudul "Kabari nomor ini lewat WhatsApp saat customer minta bicara dengan CS".
  - Input nomor (placeholder `081234567890`), tombol **Simpan** (PUT) dan **Kirim Tes** (POST; nonaktif bila belum ada nomor tersimpan).
  - Catatan kuning: "Gunakan nomor yang berbeda dari nomor bot. Kalau sama, pesan masuk sebagai pesan ke diri sendiri dan HP tidak berbunyi."
  - Tampilkan pesan sukses/error dari respons; setelah simpan, input diganti dengan nomor hasil normalisasi; kosongkan + simpan = "Notifikasi dimatikan."
- [ ] **Step 2:** Run `npx tsc --noEmit` dan `npm run lint`. Expected: tanpa error baru.
- [ ] **Step 3:** Commit: `feat(handoff): notification number card in AI settings`

---

### Task 6: Deep link `/inbox?contact=<id>`

**Files:**
- Modify: `src/app/(user)/inbox/page.tsx`

- [ ] **Step 1:** Tambah `useEffect` sekali saat mount: baca `new URLSearchParams(window.location.search).get("contact")`; jika bilangan bulat positif → `setSelectedId(id)` dan `setMobileView("chat")`. Jangan pakai `useSearchParams` (butuh Suspense boundary). Auto-pilih kontak pertama di `fetchContacts` sudah hanya berlaku saat `curr === null`, jadi tidak menimpa.
- [ ] **Step 2:** Run `npx tsc --noEmit` dan `npm run lint`. Expected: tanpa error baru.
- [ ] **Step 3:** Commit: `feat(inbox): open a conversation from ?contact= link`

---

### Task 7: Verifikasi akhir

- [ ] Run `npm test`. Expected: semua tes PASS.
- [ ] Run `npx tsc --noEmit`, `npm run lint`, `npm run build`. Expected: sukses.
- [ ] Uji manual (butuh login tenant + sesi WA terhubung, dilakukan user): simpan nomor → Kirim Tes masuk; dari nomor lain kirim "saya mau bicara dengan manusia" ke bot → notifikasi masuk sekali, link membuka percakapan itu; pesan kedua dari customer tidak memicu notifikasi lagi.
