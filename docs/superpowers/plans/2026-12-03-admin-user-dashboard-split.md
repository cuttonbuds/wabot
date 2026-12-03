# Pemisahan Dashboard Admin & User — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Memecah aplikasi menjadi dashboard admin (Kelola User/Server/AI/Webhook) dan dashboard user (fitur operasional), dengan konfigurasi WAHA/AI/webhook global yang diatur admin dan akun yang hanya dibuat admin.

**Architecture:** Role `admin` disimpan di Supabase `app_metadata` dan dicek di `proxy.ts` + layout server + setiap `/api/admin/*`. Tabel baru `user_profiles` (nama bisnis, aktif) dan `platform_settings` (satu baris global, fallback ke env). Semua pemanggilan WAHA dan LLM membaca `getPlatformSettings()`; kolom per-user `wa_sessions.api_url/api_key` dan `ai_configurations.api_key/model/...` tidak dipakai lagi.

**Tech Stack:** Next.js 16.3 (App Router, `proxy.ts`), React 19, Supabase (`@supabase/ssr`, `@supabase/supabase-js` Admin API), Prisma 6 + PostgreSQL, Tailwind 4, lucide-react, Vitest (baru, untuk test unit).

**Spec:** `docs/superpowers/specs/2026-12-03-admin-user-dashboard-split-design.md`

## Global Constraints

- Baca panduan terkait di `node_modules/next/dist/docs/` sebelum menulis kode Next (AGENTS.md). `middleware.ts` → `proxy.ts`, fungsi bernama `proxy`.
- Proxy hanya *optimistic check*; otorisasi sesungguhnya di layout server dan route API.
- Semua query data bisnis tetap difilter `userId`. Tidak ada fallback lintas tenant.
- `SUPABASE_SERVICE_ROLE_KEY` hanya dibaca di server; jangan pernah `NEXT_PUBLIC_`, jangan diimpor dari file `"use client"`.
- Secret (API key WAHA, API key AI, HMAC key) tidak pernah dikirim utuh ke browser; selalu lewat `maskSecret()`.
- Prioritas nilai konfigurasi: nilai DB tidak kosong → env → default kode.
- Default kode: WAHA `http://localhost:3000`; AI base `https://api.openai.com/v1`, model `gpt-4o-mini`, temperature `0.6`, max tokens `600`.
- User Lampung Cerdas: `2dddb6d7-eb94-4056-9fe3-e13dca2f4e71` (konstanta `DEFAULT_FALLBACK_USER_ID` yang sudah ada).
- Ban Supabase: nonaktif = `ban_duration: "876000h"`, aktif kembali = `ban_duration: "none"`.
- Gaya UI mengikuti komponen yang ada (biru `#0066ff`, border `#e8e8eb`, teks `#1b1b20`, radius 10px, ikon lucide). Teks UI berbahasa Indonesia.
- Proyek memakai migrasi SQL via script `tsx` (pola `scripts/migrate.ts`), bukan `prisma migrate`.

## Review Focus

1. **Admin membuka API user langsung** (mis. `GET /api/contacts` dengan cookie admin) → harus 403 dan **tidak** membuat `wa_sessions`/`ai_configurations` untuk admin. Test di Task 2.
2. **Akun dinonaktifkan saat sedang login** (token masih berlaku) → halaman user menampilkan layar "Akun dinonaktifkan" (tanpa redirect loop ke `/login`), API user 403. Test di Task 2 (`checkUserAccess`) dan Task 6 (verifikasi browser).
3. **Admin menyimpan form dengan field API key kosong** → key lama tetap, bukan terhapus. Test di Task 1 (`applySecretUpdate`) dan Task 7.
4. **Webhook masuk untuk sesi milik user nonaktif** → diabaikan sebelum kontak dibuat/AI dipanggil. Test di Task 5.
5. **Admin menghapus/menonaktifkan dirinya sendiri atau admin lain** → ditolak 400. Test di Task 7.

---

## File Structure

| File | Tanggung jawab |
|---|---|
| `vitest.config.ts` (baru) | Runner test, alias `@` → `src` |
| `src/lib/platform-settings.ts` (baru) | Resolusi setting global (DB+env+default), cache, mask & update secret |
| `src/lib/supabase/admin.ts` (baru) | Client Supabase service-role (server saja) |
| `src/lib/auth-server.ts` | `isAdmin`, `checkUserAccess`, `requireAdmin`, `requireAuthUser` menolak admin/nonaktif, `ensureUserInitialized` |
| `src/lib/route-access.ts` (baru) | Keputusan redirect murni untuk proxy |
| `src/proxy.ts` (ganti `src/middleware.ts`) | Entry proxy Next 16 |
| `src/lib/supabase/middleware.ts` → `src/lib/supabase/proxy-session.ts` | Refresh sesi + pakai `getRouteRedirect` |
| `src/lib/waha.ts`, `src/lib/gateway/*` | Semua koneksi WAHA dari setting global |
| `src/lib/ai-agent.ts` | LLM dari setting global, prompt per user |
| `src/lib/bot-pipeline.ts`, `src/app/api/followup/trigger/route.ts` | Abaikan user nonaktif |
| `src/app/(user)/…` | Semua halaman user (dipindah), layout user |
| `src/app/admin/…` | Layout + 4 halaman admin |
| `src/app/api/admin/…` | API admin |
| `src/components/admin/AdminSidebar.tsx` (baru) | Sidebar admin |
| `scripts/migrate-admin-split.ts`, `scripts/create-admin.ts` (baru) | DDL, backfill, admin pertama |

---

### Task 1: Vitest + modul `platform-settings`

**Files:**
- Create: `vitest.config.ts`, `src/lib/platform-settings.ts`, `src/lib/platform-settings.test.ts`, `scripts/migrate-admin-split.ts` (bagian DDL saja)
- Modify: `package.json` (devDependency `vitest`, script `"test": "vitest run"`), `prisma/schema.prisma` (model `PlatformSetting`)

**Interfaces:**
- Produces:
  - `interface PlatformSettings { wahaBaseUrl: string; wahaApiKey: string | null; webhookBaseUrl: string | null; webhookHmacKey: string | null; aiProviderBaseUrl: string; aiApiKey: string | null; aiModelName: string; aiTemperature: number; aiMaxTokens: number; defaultSystemPrompt: string }`
  - `type PlatformSettingRow` = tipe Prisma `PlatformSetting` (semua kolom nullable kecuali `id`, `updatedAt`)
  - `resolvePlatformSettings(row: PlatformSettingRow | null, env: Record<string, string | undefined>): PlatformSettings` (murni)
  - `getPlatformSettings(): Promise<PlatformSettings>` (cache memori 30 detik)
  - `updatePlatformSettings(patch: PlatformSettingsPatch): Promise<PlatformSettings>` (upsert baris `id = "global"`, kosongkan cache)
  - `type PlatformSettingsPatch = Partial<Record<keyof PlatformSettings, string | number | null>>`
  - `maskSecret(value: string | null): string | null`
  - `applySecretUpdate(current: string | null, incoming: string | null | undefined): string | null`
  - `const DEFAULT_SYSTEM_PROMPT: string` (pindahkan teks prompt "Kak Cerdas" dari `ensureUserInitialized`)
  - `const SECRET_FIELDS = ["wahaApiKey", "webhookHmacKey", "aiApiKey"] as const`

- [ ] **Step 1: Pasang Vitest**

`npm i -D vitest`; buat `vitest.config.ts` dengan `test.environment = "node"` dan `resolve.alias = { "@": path.resolve(__dirname, "src") }`. Tambah script `"test": "vitest run"`.

- [ ] **Step 2: Tambah model Prisma**

```prisma
model PlatformSetting {
  id                  String   @id @default("global")
  wahaBaseUrl         String?  @map("waha_base_url")
  wahaApiKey          String?  @map("waha_api_key")
  webhookBaseUrl      String?  @map("webhook_base_url")
  webhookHmacKey      String?  @map("webhook_hmac_key")
  aiProviderBaseUrl   String?  @map("ai_provider_base_url")
  aiApiKey            String?  @map("ai_api_key")
  aiModelName         String?  @map("ai_model_name")
  aiTemperature       Float?   @map("ai_temperature")
  aiMaxTokens         Int?     @map("ai_max_tokens")
  defaultSystemPrompt String?  @map("default_system_prompt")
  updatedAt           DateTime @updatedAt @map("updated_at")

  @@map("platform_settings")
}
```

Buat `scripts/migrate-admin-split.ts` (pola `scripts/migrate.ts`) dengan fungsi `applyDdl(prisma)` berisi `CREATE TABLE IF NOT EXISTS platform_settings (...)` sesuai model di atas. Task 2 menambah DDL `user_profiles`, Task 10 menambah backfill. Jalankan `npx prisma generate`.

- [ ] **Step 3: Tulis test yang gagal** di `src/lib/platform-settings.test.ts`

```ts
describe("resolvePlatformSettings", () => {
  it("nilai DB mengalahkan env", () => {
    const s = resolvePlatformSettings({ ...emptyRow, wahaBaseUrl: "http://waha-db:3000" }, { WAHA_BASE_URL: "http://waha-env:3000" });
    expect(s.wahaBaseUrl).toBe("http://waha-db:3000");
  });
  it("string kosong di DB jatuh ke env", () => {
    const s = resolvePlatformSettings({ ...emptyRow, wahaApiKey: "" }, { WAHA_API_KEY: "envkey" });
    expect(s.wahaApiKey).toBe("envkey");
  });
  it("tanpa DB dan env memakai default", () => {
    const s = resolvePlatformSettings(null, {});
    expect(s).toMatchObject({ wahaBaseUrl: "http://localhost:3000", aiProviderBaseUrl: "https://api.openai.com/v1", aiModelName: "gpt-4o-mini", aiTemperature: 0.6, aiMaxTokens: 600, wahaApiKey: null, webhookHmacKey: null, aiApiKey: null });
    expect(s.defaultSystemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
  });
  it("webhookBaseUrl fallback WEBHOOK_BASE_URL → APP_URL → NEXT_PUBLIC_APP_URL", () => {
    expect(resolvePlatformSettings(null, { APP_URL: "https://a.id/" }).webhookBaseUrl).toBe("https://a.id");
  });
  it("membuang slash di akhir URL", () => {
    expect(resolvePlatformSettings({ ...emptyRow, wahaBaseUrl: "http://w:3000//" }, {}).wahaBaseUrl).toBe("http://w:3000");
  });
  it("HMAC dari env WAHA_WEBHOOK_HMAC_KEY", () => {
    expect(resolvePlatformSettings(null, { WAHA_WEBHOOK_HMAC_KEY: " k " }).webhookHmacKey).toBe("k");
  });
});
describe("maskSecret", () => {
  it("menampilkan 4 karakter terakhir", () => expect(maskSecret("sk-abcdef1234")).toBe("••••1234"));
  it("secret pendek tertutup penuh", () => expect(maskSecret("abc")).toBe("••••"));
  it("null tetap null", () => expect(maskSecret(null)).toBeNull());
});
describe("applySecretUpdate", () => {
  it("undefined → tetap", () => expect(applySecretUpdate("old", undefined)).toBe("old"));
  it("string kosong → tetap", () => expect(applySecretUpdate("old", "  ")).toBe("old"));
  it("null → dihapus", () => expect(applySecretUpdate("old", null)).toBeNull());
  it("nilai baru → diganti (trim)", () => expect(applySecretUpdate("old", " new ")).toBe("new"));
});
```

`emptyRow` = objek `PlatformSettingRow` dengan semua kolom `null`, `id: "global"`, `updatedAt: new Date()`.

- [ ] **Step 4: Jalankan** `npm test -- platform-settings` → FAIL (modul belum ada).

- [ ] **Step 5: Implementasikan `src/lib/platform-settings.ts`**

Env yang dipetakan: `WAHA_BASE_URL`, `WAHA_API_KEY`, `WEBHOOK_BASE_URL`/`APP_URL`/`NEXT_PUBLIC_APP_URL`, `WAHA_WEBHOOK_HMAC_KEY`. AI tidak punya fallback env (hanya DB → default). `updatePlatformSettings` memakai `applySecretUpdate` untuk `SECRET_FIELDS`; field non-secret: `""` → `null` (kembali ke fallback).

- [ ] **Step 6: Jalankan** `npm test -- platform-settings` → PASS. `npx tsc --noEmit` → tanpa error.

- [ ] **Step 7: Commit** `feat(settings): add global platform settings with env fallback`

---

### Task 2: Role, profil user, dan otorisasi server

**Files:**
- Create: `src/lib/supabase/admin.ts`, `src/lib/auth-server.test.ts`
- Modify: `prisma/schema.prisma` (model `UserProfile`), `src/lib/auth-server.ts`, `scripts/migrate-admin-split.ts` (DDL `user_profiles`)

**Interfaces:**
- Consumes: `getPlatformSettings()`, `DEFAULT_SYSTEM_PROMPT` (Task 1)
- Produces:
  - `createAdminClient(): SupabaseClient` — `createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })`; throw bila env kosong. URL dari `readPublicEnvFromProcess().supabaseUrl`. File diawali `import "server-only"` bila paket tersedia, kalau tidak komentar peringatan.
  - `isAdmin(user: { app_metadata?: Record<string, unknown> } | null): boolean` — `app_metadata.role === "admin"`
  - `checkUserAccess(user, profile: { isActive: boolean } | null): "ok" | "admin" | "inactive"`
  - `requireAdmin(): Promise<{ user: User; errorResponse: null } | { user: null; errorResponse: NextResponse }>` — 401 tanpa login, 403 bukan admin
  - `requireAuthUser()` — urutan: login? → `checkUserAccess` → `"admin"` 403 `{ error: "Akun admin tidak memakai fitur user." }`, `"inactive"` 403 `{ error: "Akun dinonaktifkan. Hubungi admin." }` → baru `ensureUserInitialized`
  - `getUserProfile(userId: string): Promise<UserProfile | null>`
  - `ensureUserInitialized(userId: string, email?: string, businessName?: string)` — juga `upsert` `UserProfile` (businessName default = bagian lokal email), prompt awal dari `getPlatformSettings().defaultSystemPrompt`, `AiConfiguration` baru hanya mengisi `userId` + `systemPrompt`

- [ ] **Step 1: Tambah model Prisma + DDL**

```prisma
model UserProfile {
  userId       String   @id @map("user_id")
  businessName String   @map("business_name")
  isActive     Boolean  @default(true) @map("is_active")
  createdAt    DateTime @default(now()) @map("created_at")
  updatedAt    DateTime @updatedAt @map("updated_at")

  @@map("user_profiles")
}
```

Tambahkan `CREATE TABLE IF NOT EXISTS user_profiles (...)` ke `applyDdl`. `npx prisma generate`.

- [ ] **Step 2: Tulis test yang gagal** di `src/lib/auth-server.test.ts`

```ts
describe("isAdmin", () => {
  it("true hanya bila app_metadata.role === 'admin'", () => {
    expect(isAdmin({ app_metadata: { role: "admin" } })).toBe(true);
    expect(isAdmin({ app_metadata: {} })).toBe(false);
    expect(isAdmin({ app_metadata: { role: "Admin" } })).toBe(false);
    expect(isAdmin(null)).toBe(false);
  });
});
describe("checkUserAccess", () => {
  it("admin menang atas profil", () => expect(checkUserAccess({ app_metadata: { role: "admin" } }, null)).toBe("admin"));
  it("profil nonaktif → inactive", () => expect(checkUserAccess({ app_metadata: {} }, { isActive: false })).toBe("inactive"));
  it("profil belum ada → ok (akun lama, dibuat saat init)", () => expect(checkUserAccess({ app_metadata: {} }, null)).toBe("ok"));
  it("profil aktif → ok", () => expect(checkUserAccess({ app_metadata: {} }, { isActive: true })).toBe("ok"));
});
describe("requireAuthUser", () => {
  // vi.mock("@/lib/supabase/server") → getUser mengembalikan user admin
  // vi.mock("@/lib/prisma") → spy waSession.create, aiConfiguration.create
  it("admin ditolak 403 dan tidak dibuatkan sesi WA / config AI", async () => {
    const { errorResponse } = await requireAuthUser();
    expect(errorResponse?.status).toBe(403);
    expect(prismaMock.waSession.create).not.toHaveBeenCalled();
    expect(prismaMock.aiConfiguration.create).not.toHaveBeenCalled();
  });
  it("user nonaktif ditolak 403", async () => { /* profil isActive false */ });
});
```

- [ ] **Step 3: Jalankan** `npm test -- auth-server` → FAIL.
- [ ] **Step 4: Implementasikan** perubahan di `auth-server.ts` dan `supabase/admin.ts` sesuai Interfaces.
- [ ] **Step 5: Jalankan** `npm test -- auth-server` → PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 6: Commit** `feat(auth): admin role, user profiles and access checks`

---

### Task 3: Proxy Next 16 dan keputusan redirect

**Files:**
- Create: `src/lib/route-access.ts`, `src/lib/route-access.test.ts`, `src/proxy.ts`
- Delete: `src/middleware.ts`
- Rename+Modify: `src/lib/supabase/middleware.ts` → `src/lib/supabase/proxy-session.ts`

**Interfaces:**
- Consumes: `isAdmin` (Task 2) — impor dari modul murni; jika `auth-server.ts` menarik Prisma, pindahkan `isAdmin` ke `src/lib/roles.ts` dan re-export dari `auth-server.ts`.
- Produces: `getRouteRedirect(input: { pathname: string; isAuthenticated: boolean; isAdmin: boolean }): string | null`

- [ ] **Step 1: Tulis test yang gagal**

```ts
const r = (pathname: string, isAuthenticated: boolean, admin = false) => getRouteRedirect({ pathname, isAuthenticated, isAdmin: admin });
it("API tidak pernah di-redirect", () => { expect(r("/api/contacts", false)).toBeNull(); expect(r("/api/admin/users", true)).toBeNull(); });
it("belum login ke halaman → /login", () => expect(r("/inbox", false)).toBe("/login"));
it("belum login di /login dan /auth/callback dibiarkan", () => { expect(r("/login", false)).toBeNull(); expect(r("/auth/callback", false)).toBeNull(); });
it("sudah login di /login → dashboard sesuai role", () => { expect(r("/login", true)).toBe("/"); expect(r("/login", true, true)).toBe("/admin"); });
it("admin di halaman user → /admin", () => { expect(r("/", true, true)).toBe("/admin"); expect(r("/inbox", true, true)).toBe("/admin"); });
it("user di /admin → /", () => { expect(r("/admin", true)).toBe("/"); expect(r("/admin/users", true)).toBe("/"); });
it("akses yang sah tidak di-redirect", () => { expect(r("/admin/users", true, true)).toBeNull(); expect(r("/inbox", true)).toBeNull(); });
it("/administrator bukan rute admin", () => expect(r("/administrator", true)).toBeNull());
```

- [ ] **Step 2: Jalankan** `npm test -- route-access` → FAIL.
- [ ] **Step 3: Implementasikan** `getRouteRedirect`; `proxy-session.ts` memanggilnya dengan `isAdmin(user)` dan me-redirect bila tidak null. `src/proxy.ts` mengekspor `proxy` + `config.matcher` yang sama dengan middleware lama.
- [ ] **Step 4: Jalankan** `npm test` → PASS; `npm run build` → tanpa peringatan deprecation middleware.
- [ ] **Step 5: Commit** `feat(proxy): role-based redirects, migrate middleware to proxy.ts`

---

### Task 4: WAHA & webhook memakai setting global

**Files:**
- Modify: `src/lib/waha.ts`, `src/lib/gateway/index.ts`, `src/lib/gateway/types.ts`, `src/lib/gateway/waha.adapter.ts`, `src/lib/bot-pipeline.ts` (pemanggilan `getPhoneNumberFromLid`), `src/app/api/waha/session/route.ts`, `src/app/api/waha/qr/route.ts`, `src/app/api/waha/webhook/route.ts`, `src/app/api/contacts/sync-lids/route.ts`
- Create: `src/lib/waha.test.ts`

**Interfaces:**
- Consumes: `getPlatformSettings()` (Task 1)
- Produces:
  - `getWahaConnection(extraHeaders?: Record<string, string>): Promise<{ baseUrl: string; headers: Record<string, string> }>` — menggantikan `DEFAULT_WAHA_URL` + `getWahaHeaders()` di semua fungsi `waha.ts`
  - `buildWebhookConfig(webhookUrl: string, existing: Record<string, any> | null | undefined, hmacKey: string | null): Record<string, any>` (murni, key jadi parameter)
  - `buildWebhookUrl(sessionName: string, req?: any): Promise<string>` (base URL dari setting, fallback header request)
  - `deleteWahaSession(session: string): Promise<{ success: boolean; error?: string }>` — `DELETE /api/sessions/{session}`
  - Parameter `customApiUrl` / `customApiKey` **dihapus** dari `sendText`, `sendSeen`, `startTyping`, `stopTyping`, `getPhoneNumberFromLid`, `getWahaGroups`; `GatewayConfig` kehilangan `apiUrl`/`apiKey`.
  - `getWahaHeaders` dan `getWebhookHmacKey` dihapus (semua pemakai pindah ke `getWahaConnection` / `getPlatformSettings`).

- [ ] **Step 1: Tulis test yang gagal**

```ts
describe("buildWebhookConfig", () => {
  it("memasang url, event message, dan hmac", () => {
    expect(buildWebhookConfig("https://x/api/waha/webhook?session=s", null, "k")).toEqual({ url: "https://x/api/waha/webhook?session=s", events: ["message"], hmac: { key: "k" } });
  });
  it("tanpa key tidak menimpa hmac lama", () => {
    expect(buildWebhookConfig("u", { events: ["message"], hmac: { key: "old" }, retries: 3 }, null)).toEqual({ url: "u", events: ["message"], hmac: { key: "old" }, retries: 3 });
  });
});
describe("getWahaConnection", () => {
  // vi.mock("@/lib/platform-settings") → { wahaBaseUrl: "http://waha:3000", wahaApiKey: "k" }
  it("memakai base URL dan X-Api-Key dari setting", async () => {
    expect(await getWahaConnection({ Accept: "image/png" })).toEqual({ baseUrl: "http://waha:3000", headers: { "Content-Type": "application/json", Accept: "image/png", "X-Api-Key": "k" } });
  });
});
```

- [ ] **Step 2: Jalankan** `npm test -- waha` → FAIL.
- [ ] **Step 3: Implementasikan** refactor. Di `/api/waha/session`: ping memakai `getWahaConnection()`; respons GET/POST mengirim `session` **tanpa** `apiUrl`, `apiKey`, `authUsername`, `authPassword`; `action: "update_gateway_config"` hanya mengubah `sessionName` (buang raw SQL yang menulis `api_url/api_key`). Webhook route membaca `webhookHmacKey` dari `getPlatformSettings()`.
- [ ] **Step 4: Verifikasi** `npm test` PASS; `npx tsc --noEmit` bersih; `grep -rn "process.env.WAHA_\|DEFAULT_WAHA_URL\|customApiUrl\|sessionRecord.apiUrl" src` → hanya `platform-settings.ts`.
- [ ] **Step 5: Commit** `refactor(waha): read server and webhook config from platform settings`

---

### Task 5: AI global, user nonaktif diabaikan bot

**Files:**
- Modify: `src/lib/ai-agent.ts`, `src/app/api/ai/config/route.ts`, `src/lib/bot-pipeline.ts`, `src/app/api/followup/trigger/route.ts`
- Delete: `src/app/api/ai/test-connection/route.ts` (pindah ke Task 8)
- Create: `src/lib/bot-pipeline.test.ts`, `src/app/api/followup/trigger/route.test.ts`

**Interfaces:**
- Consumes: `getPlatformSettings()` (Task 1), `getUserProfile()` (Task 2)
- Produces:
  - `processCustomerMessageWithAi` — LLM memakai `aiProviderBaseUrl`, `aiApiKey`, `aiModelName`, `aiTemperature`, `aiMaxTokens` dari setting global; `systemPrompt` tetap dari `ai_configurations` user, fallback `defaultSystemPrompt`. Cabang "ada API key" sekarang memeriksa `settings.aiApiKey`.
  - `/api/ai/config` GET → `{ systemPrompt, aiReady: boolean }` (`aiReady` = `aiApiKey` global terisi; tanpa key/model); POST hanya menerima `systemPrompt` (field lain diabaikan).
  - `executeBotPipeline` → `actionTaken: "IGNORED_INACTIVE_USER"` bila profil pemilik sesi `isActive === false`.

- [ ] **Step 1: Tulis test yang gagal**

```ts
// bot-pipeline.test.ts — vi.mock prisma: message.findUnique → null, waSession.findUnique → { id: "s1", userId: "u1" }, userProfile.findUnique → { isActive: false }
it("pesan untuk sesi milik user nonaktif diabaikan sebelum kontak dibuat", async () => {
  const res = await executeBotPipeline({ session: "s1", from: "628123@c.us", body: "halo", type: "chat", fromMe: false, wahaMessageId: "m1" } as InboundMessagePayload);
  expect(res.actionTaken).toBe("IGNORED_INACTIVE_USER");
  expect(prismaMock.contact.upsert).not.toHaveBeenCalled();
  expect(prismaMock.contact.create).not.toHaveBeenCalled();
});

// followup route.test.ts — CRON_SECRET="s"; userProfile.findMany → [{ userId: "off" }]
it("mode cron melewati rule milik user nonaktif", async () => {
  await POST(new NextRequest("http://x/api/followup/trigger", { method: "POST", headers: { authorization: "Bearer s" } }));
  expect(prismaMock.followUpRule.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ isActive: true, userId: { notIn: ["off"] } }) }));
});
```

Sesuaikan nama method HTTP / bentuk payload dengan route & tipe aktual saat menulis test.

- [ ] **Step 2: Jalankan** `npm test` → dua test baru FAIL.
- [ ] **Step 3: Implementasikan** sesuai Interfaces. Cek profil di pipeline tepat setelah `sessionRecord` ditemukan (sebelum resolusi LID).
- [ ] **Step 4: Jalankan** `npm test` PASS; `npx tsc --noEmit` bersih; `grep -n "aiConfig\.\(apiKey\|providerBaseUrl\|modelName\|maxTokens\|temperature\)" src -r` → kosong.
- [ ] **Step 5: Commit** `feat(ai): global LLM provider, skip inactive tenants in bot and cron`

---

### Task 6: Dashboard user (route group, sidebar, halaman dibersihkan, login)

**Files:**
- Move (git mv): `src/app/page.tsx` → `src/app/(user)/page.tsx`; `inbox`, `contacts`, `broadcast`, `automation`, `ai-settings`, `simulator`, `gateway` → `src/app/(user)/…`
- Create: `src/app/(user)/layout.tsx`, `src/components/InactiveAccount.tsx`, `src/app/login/layout.tsx`
- Modify: `src/app/layout.tsx` (hapus `AppLayoutWrapper`), `src/components/AppLayoutWrapper.tsx` (hapus cabang auth-page, terima `businessName`), `src/components/Sidebar.tsx`, `src/components/TopHeader.tsx`, `src/app/(user)/ai-settings/page.tsx`, `src/app/(user)/gateway/page.tsx`, `src/app/login/page.tsx`

**Interfaces:**
- Consumes: `getAuthenticatedUser`, `getUserProfile`, `checkUserAccess` (Task 2); `/api/ai/config` bentuk baru (Task 5)
- Produces: `AppLayoutWrapper({ children, businessName }: { children: React.ReactNode; businessName: string })`, `Sidebar` prop `businessName: string`; `TopHeader` menerima prop `pageInfo: Record<string, { title: string; desc: string }>` agar dipakai ulang admin (Task 9).

- [ ] **Step 1: Pindahkan halaman** dengan `git mv`; URL tidak berubah.
- [ ] **Step 2: `(user)/layout.tsx`** (server component): tanpa user → `redirect("/login")`; `checkUserAccess` → `"admin"` → `redirect("/admin")`; `"inactive"` → render `<InactiveAccount />` (judul "Akun dinonaktifkan", teks "Hubungi admin untuk mengaktifkan kembali.", tombol Keluar memanggil `supabase.auth.signOut()` lalu ke `/login`); `"ok"` → `<AppLayoutWrapper businessName={profile?.businessName ?? emailLocalPart}>`.
- [ ] **Step 3: Sidebar & header**: label menu "AI Knowledge" (`/ai-settings`) dan "WhatsApp Gateway" (`/gateway`); footer menampilkan `businessName` menggantikan "Staff Lampung Cerdas". `PAGE_INFO` `/ai-settings` → `{ title: "AI Knowledge", desc: "Persona bot dan materi pengetahuan bisnis" }`, `/gateway` → `{ title: "WhatsApp Gateway", desc: "Hubungkan nomor WhatsApp lewat QR code" }`.
- [ ] **Step 4: AI Knowledge**: hapus panel "Provider LLM" (pilihan provider, base URL, API key, model, temperature, tes koneksi) beserta state-nya; pertahankan textarea system prompt (pindah ke kartu "Persona Bot"), Uji Respon AI, Tambah Materi, Knowledge Base. Bila `aiReady === false` tampilkan info "AI belum dikonfigurasi admin; bot memakai balasan cadangan." Baris "Model {modelName}" dihapus.
- [ ] **Step 5: WhatsApp Gateway**: hapus input URL & API key server beserta state `apiUrl`/`apiKey`; POST `update_gateway_config` hanya mengirim `sessionName`.
- [ ] **Step 6: Login**: hapus mode daftar dan `supabase.auth.signUp`; ubah placeholder email `admin@wabot.id` → `nama@bisnis.com`; tambah teks "Belum punya akun? Akun dibuat oleh admin." Setelah login, `router.push("/")` (proxy mengarahkan admin ke `/admin`). `login/layout.tsx` membungkus `<main className="min-h-screen bg-[#f6f6f7]">`.
- [ ] **Step 7: Verifikasi**: `npm run build` sukses. `preview_start wabot-dev`, login sebagai user: 8 menu tampil dengan label baru, `/ai-settings` tanpa panel provider, `/gateway` tanpa form server, `/admin` → kembali ke `/`. Set `user_profiles.is_active=false` untuk akun uji → layar "Akun dinonaktifkan", tanpa redirect loop. Screenshot.
- [ ] **Step 8: Commit** `feat(ui): user dashboard route group, trimmed AI Knowledge and Gateway, close signup`

---

### Task 7: API admin — Kelola User

**Files:**
- Create: `src/app/api/admin/users/route.ts`, `src/app/api/admin/users/[id]/route.ts`, `src/lib/admin-users.ts`, `src/lib/admin-users.test.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `isAdmin`, `ensureUserInitialized` (Task 2), `createAdminClient` (Task 2), `stopWahaSession`, `deleteWahaSession` (Task 4)
- Produces (di `src/lib/admin-users.ts`, dipanggil route):
  - `interface AdminUserRow { id: string; email: string; businessName: string; isActive: boolean; waStatus: string | null; createdAt: string }`
  - `listTenantUsers(): Promise<AdminUserRow[]>` — `auth.admin.listUsers({ perPage: 1000 })`, buang user admin, gabung `user_profiles` + `wa_sessions.status`, urut `createdAt` desc
  - `createTenantUser(input: { email: string; password: string; businessName: string }): Promise<AdminUserRow>` — `auth.admin.createUser({ email, password, email_confirm: true })` lalu `ensureUserInitialized(id, email, businessName)`; password minimal 8 karakter
  - `setTenantActive(userId: string, isActive: boolean): Promise<void>` — `updateUserById(id, { ban_duration: isActive ? "none" : "876000h" })`, update profil, bila nonaktif `stopWahaSession(session.id)`
  - `resetTenantPassword(userId: string, password: string): Promise<void>` — minimal 8 karakter
  - `deleteTenantUser(userId: string, confirmEmail: string): Promise<void>` — `confirmEmail` harus sama (case-insensitive) dengan email user; urutan: `deleteWahaSession` → hapus DB milik `userId` dalam satu `prisma.$transaction` (contacts [messages cascade], followUpRule, knowledgeDocument, broadcastCampaign [logs cascade], aiConfiguration, waSession, userProfile) → `auth.admin.deleteUser`
  - Semua fungsi yang menerima `userId` melempar `AdminUserError(400, "Akun admin tidak bisa diubah dari sini.")` bila target adalah admin.
  - Routes: `GET/POST /api/admin/users`; `PATCH /api/admin/users/[id]` body `{ isActive?: boolean; password?: string; businessName?: string }`; `DELETE /api/admin/users/[id]` body `{ confirmEmail: string }`. Semua diawali `requireAdmin()`. Error → `{ error }` dengan status dari `AdminUserError`, lainnya 500.

- [ ] **Step 1: Tulis test yang gagal** (mock `@/lib/supabase/admin`, `@/lib/prisma`, `@/lib/waha`)

```ts
it("createTenantUser membuat user terkonfirmasi dan profil", async () => {
  await createTenantUser({ email: "a@b.id", password: "rahasia123", businessName: "Toko A" });
  expect(admin.auth.admin.createUser).toHaveBeenCalledWith({ email: "a@b.id", password: "rahasia123", email_confirm: true });
  expect(prismaMock.userProfile.upsert).toHaveBeenCalled();
});
it("password < 8 karakter ditolak 400", async () => {
  await expect(createTenantUser({ email: "a@b.id", password: "123", businessName: "X" })).rejects.toMatchObject({ status: 400 });
});
it("nonaktifkan: ban, profil false, sesi WAHA dihentikan", async () => {
  // prismaMock.waSession.findUnique → { id: "usr_u1", userId: "u1" }
  await setTenantActive("u1", false);
  expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u1", { ban_duration: "876000h" });
  expect(prismaMock.userProfile.update).toHaveBeenCalledWith(expect.objectContaining({ data: { isActive: false } }));
  expect(wahaMock.stopWahaSession).toHaveBeenCalledWith("usr_u1");
});
it("aktifkan: unban", async () => {
  await setTenantActive("u1", true);
  expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u1", { ban_duration: "none" });
});
it("target admin ditolak 400", async () => {
  // getUserById → app_metadata.role admin
  await expect(setTenantActive("adm", false)).rejects.toMatchObject({ status: 400 });
});
it("hapus butuh email konfirmasi yang cocok", async () => {
  await expect(deleteTenantUser("u1", "salah@x.id")).rejects.toMatchObject({ status: 400 });
  expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
});
it("listTenantUsers tidak memuat admin", async () => { /* listUsers → [admin, user] → hasil 1 baris */ });
```

- [ ] **Step 2: Jalankan** `npm test -- admin-users` → FAIL.
- [ ] **Step 3: Implementasikan** `admin-users.ts` + routes.
- [ ] **Step 4: Jalankan** `npm test` PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 5: Commit** `feat(admin): user management API`

---

### Task 8: API admin — Server, AI, Webhook

**Files:**
- Create: `src/app/api/admin/settings/route.ts`, `src/app/api/admin/server/test/route.ts`, `src/app/api/admin/server/sessions/route.ts`, `src/app/api/admin/ai/test/route.ts`, `src/app/api/admin/webhook/sync/route.ts`, `src/app/api/admin/settings/route.test.ts`

**Interfaces:**
- Consumes: `requireAdmin` (Task 2), `getPlatformSettings`, `updatePlatformSettings`, `maskSecret`, `SECRET_FIELDS` (Task 1), `getWahaConnection`, `getAllWahaSessions`, `syncWahaWebhookConfig`, `buildWebhookUrl` (Task 4)
- Produces:
  - `GET /api/admin/settings` → `PlatformSettings` dengan setiap `SECRET_FIELDS` diganti `maskSecret(...)` dan flag `{ hasWahaApiKey, hasAiApiKey, hasWebhookHmacKey }`
  - `PUT /api/admin/settings` body `PlatformSettingsPatch` → setting baru (ter-mask). `aiTemperature` 0–2, `aiMaxTokens` 50–4000, URL harus `http(s)://` → selain itu 400.
  - `POST /api/admin/server/test` body `{ wahaBaseUrl?, wahaApiKey? }` (kosong = pakai tersimpan) → `{ ok: boolean; status?: number; error?: string }` dari `GET {base}/api/sessions` timeout 5 dtk
  - `GET /api/admin/server/sessions` → `{ sessions: { name: string; status: string; ownerBusinessName: string | null; ownerEmail: string | null }[] }` (gabung `getAllWahaSessions()` dengan `wa_sessions` + `user_profiles`)
  - `POST /api/admin/ai/test` body `{ aiProviderBaseUrl?, aiApiKey?, aiModelName? }` → `{ ok, message?, error? }` (logika dari `api/ai/test-connection` lama)
  - `POST /api/admin/webhook/sync` → `{ results: { session: string; ownerBusinessName: string | null; updated: boolean; error?: string }[] }`; untuk tiap `WaSession` milik user aktif: `syncWahaWebhookConfig(id, await buildWebhookUrl(id, req))`
  - `POST /api/admin/webhook/generate-key` tidak perlu: key acak dibuat di browser (`crypto.getRandomValues`, 32 byte hex) lalu disimpan lewat `PUT /api/admin/settings`.

- [ ] **Step 1: Tulis test yang gagal**

```ts
it("non-admin ditolak 403", async () => { /* requireAdmin → 403 */ expect((await GET()).status).toBe(403); });
it("GET tidak pernah mengirim secret utuh", async () => {
  // getPlatformSettings → { ...defaults, aiApiKey: "sk-abcdef1234", wahaApiKey: "wk-9999", webhookHmacKey: "hm-5555" }
  const body = await (await GET()).json();
  expect(JSON.stringify(body)).not.toContain("sk-abcdef1234");
  expect(body.aiApiKey).toBe("••••1234");
  expect(body.hasAiApiKey).toBe(true);
});
it("PUT dengan aiApiKey kosong meneruskan string kosong (key lama tetap via applySecretUpdate)", async () => {
  await PUT(jsonReq({ aiApiKey: "", aiModelName: "gpt-4.1-mini" }));
  expect(updateMock).toHaveBeenCalledWith({ aiApiKey: "", aiModelName: "gpt-4.1-mini" });
});
it("PUT menolak temperature di luar 0–2", async () => {
  expect((await PUT(jsonReq({ aiTemperature: 3 }))).status).toBe(400);
});
```

- [ ] **Step 2: Jalankan** `npm test -- admin/settings` → FAIL.
- [ ] **Step 3: Implementasikan** semua route.
- [ ] **Step 4: Jalankan** `npm test` PASS; `npx tsc --noEmit` bersih.
- [ ] **Step 5: Commit** `feat(admin): server, AI and webhook settings API`

---

### Task 9: Dashboard admin (UI)

**Files:**
- Create: `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/app/admin/users/page.tsx`, `src/app/admin/server/page.tsx`, `src/app/admin/ai/page.tsx`, `src/app/admin/webhook/page.tsx`, `src/components/admin/AdminSidebar.tsx`, `src/components/admin/AdminLayoutWrapper.tsx`

**Interfaces:**
- Consumes: API Task 7 & 8; `TopHeader({ pageInfo })` (Task 6); `getAuthenticatedUser`, `isAdmin` (Task 2)

- [ ] **Step 1: Layout**: `admin/layout.tsx` (server) — tanpa user → `redirect("/login")`, bukan admin → `redirect("/")`; render `AdminLayoutWrapper` (struktur sama dengan `AppLayoutWrapper`, sidebar `AdminSidebar`, `TopHeader` dengan `pageInfo` admin). `admin/page.tsx` → `redirect("/admin/users")`.
- [ ] **Step 2: AdminSidebar**: brand "Lampung Cerdas" + sub "Admin Platform"; menu Kelola User (`/admin/users`, ikon `Users`), Kelola Server (`/admin/server`, `Server`), Kelola AI (`/admin/ai`, `Sparkles`), Kelola Webhook (`/admin/webhook`, `Webhook`); footer email admin + logout (salin pola dari `Sidebar`). Aktif = `pathname.startsWith(href)`.
- [ ] **Step 3: Kelola User**: tabel kolom Nama Bisnis, Email, Status Akun (badge Aktif/Nonaktif), Status WA (pakai `STATUS_STYLE` yang sama dengan Sidebar user), Dibuat; tombol "Tambah User" membuka form (email, password awal, nama bisnis). Aksi per baris: Reset Password (prompt password baru), Nonaktifkan/Aktifkan, Hapus (dialog: ketik ulang email untuk konfirmasi). Tampilkan pesan error dari API.
- [ ] **Step 4: Kelola Server**: form URL WAHA + API key (placeholder = nilai ter-mask, kosong = tidak diubah), tombol Tes Koneksi & Simpan; tabel sesi berjalan (nama sesi, status, pemilik).
- [ ] **Step 5: Kelola AI**: form base URL (pertahankan preset provider dari halaman AI lama), API key (ter-mask), model, temperature (slider 0–2), max tokens; Tes Koneksi; textarea "Prompt default untuk bisnis baru"; Simpan.
- [ ] **Step 6: Kelola Webhook**: base URL webhook (kosong = pakai env/host request), HMAC key ter-mask + tombol "Buat key acak" + "Hapus key" (kirim `null`), Simpan; tombol "Sinkronkan ke semua sesi" lalu tabel hasil (sesi, pemilik, ✓ diperbarui / sudah sinkron / ✗ error). Teks peringatan: sinkronisasi me-restart sesi yang konfigurasinya berubah.
- [ ] **Step 7: Verifikasi browser**: `preview_start wabot-dev`, login admin → mendarat di `/admin/users`; buka `/inbox` → kembali ke `/admin`. Buat user uji, nonaktifkan, aktifkan, reset password, hapus. Simpan setting AI dengan API key kosong → key lama tetap (cek tes koneksi tetap OK). Cek `read_network_requests`: tidak ada respons yang memuat API key utuh. Cek tampilan mobile (`resize_window` mobile). Screenshot tiap halaman.
- [ ] **Step 8: Commit** `feat(admin): admin dashboard pages`

---

### Task 10: Migrasi data, admin pertama, dokumentasi

**Files:**
- Modify: `scripts/migrate-admin-split.ts`, `README.md`, `prisma/supabase_schema.sql` (tambah dua tabel)
- Create: `scripts/create-admin.ts`
- Modify: `package.json` scripts `"db:migrate-admin": "tsx scripts/migrate-admin-split.ts"`, `"admin:create": "tsx scripts/create-admin.ts"`

**Interfaces:**
- Consumes: `createAdminClient` (Task 2), `applyDdl` (Task 1/2), `stopWahaSession` (Task 4)
- Produces:
  - `migrate-admin-split.ts [--apply]` — tanpa `--apply` hanya mencetak rencana (dry-run). Langkah: `applyDdl`; `listUsers` → untuk tiap user non-admin buat `user_profiles` (bila belum ada) dengan `businessName` = bagian lokal email, `isActive = (id === DEFAULT_FALLBACK_USER_ID)`; user nonaktif di-ban (`876000h`) dan sesi WAHA-nya dihentikan; seed `platform_settings` (hanya kolom yang masih `NULL`) dari `ai_configurations` milik Lampung Cerdas (base URL, api key, model, temperature, max tokens, system prompt → `defaultSystemPrompt`) dan dari `wa_sessions` Lampung Cerdas (`api_url`/`api_key` bila terisi; selain itu env). Ringkasan yang dicetak: daftar akun yang dinonaktifkan; daftar sesi dengan `api_url` berbeda dari `wahaBaseUrl` hasil seed (harus scan QR ulang bila diaktifkan).
  - `create-admin.ts --email <email> --password <pwd>` — buat user baru (`email_confirm: true`) dengan `app_metadata: { role: "admin" }`; bila email sudah ada dan **bukan** `DEFAULT_FALLBACK_USER_ID`, set role admin; tolak menaikkan akun Lampung Cerdas. Tidak membuat `wa_sessions`/`ai_configurations`/`user_profiles`.

- [ ] **Step 1: Implementasikan** kedua script; idempoten (aman dijalankan ulang).
- [ ] **Step 2: Dry-run** di DB dev: `npm run db:migrate-admin` → mencetak rencana tanpa menulis; cek Lampung Cerdas tercatat aktif dan seed WAHA URL sesuai `wa_sessions.api_url`-nya.
- [ ] **Step 3: README**: tambah env `SUPABASE_SERVICE_ROLE_KEY`; langkah manual "Supabase → Authentication → Sign In / Providers → matikan *Allow new users to sign up*"; urutan deploy: deploy kode → `npm run db:migrate-admin` (cek) → `npm run db:migrate-admin -- --apply` → `npm run admin:create -- --email … --password …`; catatan bahwa setting WAHA/AI/webhook kini diatur di `/admin` dan env jadi cadangan.
- [ ] **Step 4: Commit** `feat(scripts): admin split data migration and first-admin script`

---

### Task 11: Verifikasi menyeluruh

- [ ] **Step 1:** `npm test` → semua PASS. `npm run lint` → tanpa error baru. `npm run build` → sukses.
- [ ] **Step 2:** Di dev (setelah migrasi `--apply` ke DB dev): kirim pesan uji via Simulator user Lampung Cerdas → AI membalas dengan setting global. Panggil `POST /api/waha/webhook?session=<sesi user nonaktif>` dengan payload uji → respons `IGNORED_INACTIVE_USER`.
- [ ] **Step 3:** Cek anti-tujuan: user biasa `GET /api/admin/settings` → 403; admin `GET /api/contacts` → 403; `grep -rn "SUPABASE_SERVICE_ROLE_KEY" src` hanya di `src/lib/supabase/admin.ts`; tidak ada file `"use client"` yang mengimpor `@/lib/supabase/admin` atau `@/lib/platform-settings`.
- [ ] **Step 4:** Laporkan hasil + screenshot; catat yang tidak bisa diverifikasi lokal (WAHA sungguhan, Supabase produksi).
