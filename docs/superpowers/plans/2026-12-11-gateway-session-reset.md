# Gateway Session Reset — Implementation Plan

**Goal:** User bisa mereset sesi WAHA miliknya sendiri (hapus, buat ulang, lalu QR baru) dari halaman Gateway.
**Spec:** docs/superpowers/specs/2026-12-11-gateway-session-reset-design.md

### Task 1: action `reset` di `src/app/api/waha/session/route.ts`
- Test (`route.test.ts`, mock `@/lib/waha`, `@/lib/prisma`, `@/lib/auth-server`):
  - reset → `deleteWahaSession("usr_x")` dipanggil sebelum `ensureWahaSession("usr_x", webhookUrl)`;
    respons 200, status `SCAN_QR`, `qr` terisi, `waSession.update` menyimpan `SCAN_QR`.
  - Penghapusan gagal → 502, `ensureWahaSession` dan `waSession.update` tidak dipanggil.
  - Sesi tidak terbuat ulang (`created: false`) → 502.
  - Sesi yang di-reset adalah sesi milik user yang login (id dari `waSession.findUnique` per `userId`).
- Implementasi: tambahkan cabang `reset` ke cabang start/restart/stop yang sudah ada,
  supaya pemetaan status live tetap dipakai ulang.

### Task 2: tombol di `src/app/(user)/gateway/page.tsx`
- Tombol "Reset & Scan Ulang" tampil di semua status. Sebelum memanggil
  `handleSessionAction("reset")`, tampilkan `window.confirm`.
- Petunjuk status FAILED dan baris petunjuk "bisa kirim tapi chat tidak masuk".

### Task 3: verifikasi
- `npm test`, `npx tsc --noEmit`, lint pada file yang diubah, `npm run build`.
