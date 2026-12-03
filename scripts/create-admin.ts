import { DEFAULT_FALLBACK_USER_ID } from "./migrate-admin-split";

export interface ExistingUser {
  id: string;
  app_metadata?: Record<string, unknown> | null;
}

export type AdminDecision =
  | { action: "create" }
  | { action: "promote"; userId: string }
  | { action: "already-admin" }
  | { action: "reject"; reason: string };

/** Promoting also clears any ban: an admin must be able to log in. */
export function buildPromoteUpdate(existing: ExistingUser | null): {
  app_metadata: Record<string, unknown>;
  ban_duration: string;
} {
  return { app_metadata: { ...(existing?.app_metadata ?? {}), role: "admin" }, ban_duration: "none" };
}

/**
 * Admins have no tenant data. Promoting a former tenant leaves its WaSession,
 * WAHA session and data in place; tell the operator to clean them up.
 */
export function promoteSessionWarning(session: { id: string } | null): string | null {
  if (!session) return null;
  return (
    `PERINGATAN: akun ini masih punya sesi WhatsApp '${session.id}' beserta datanya ` +
    `(kontak, pesan, konfigurasi AI). Data tersebut tetap ada setelah dinaikkan ke admin. ` +
    `Hapus sesi di WAHA secara manual, atau hapus tenant ini dulu dari /admin lalu buat admin baru.`
  );
}

export function parseArgs(argv: string[]): { email?: string; password?: string } {
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    const v = i >= 0 ? argv[i + 1] : undefined;
    return v && !v.startsWith("--") ? v : undefined;
  };
  return { email: get("--email"), password: get("--password") };
}

export function decideAdminAction(input: {
  existing: ExistingUser | null;
  password: string | undefined;
  fallbackUserId?: string;
}): AdminDecision {
  const { existing, password } = input;
  if (!existing) {
    if (!password || password.length < 8) {
      return { action: "reject", reason: "Password wajib diisi (minimal 8 karakter) untuk akun baru." };
    }
    return { action: "create" };
  }
  if (existing.id === (input.fallbackUserId ?? DEFAULT_FALLBACK_USER_ID)) {
    return { action: "reject", reason: "Akun Lampung Cerdas tidak boleh dijadikan admin." };
  }
  if (existing.app_metadata?.role === "admin") return { action: "already-admin" };
  return { action: "promote", userId: existing.id };
}

async function main() {
  try {
    process.loadEnvFile?.();
  } catch {
    // no .env file; rely on the process environment
  }
  const { email, password } = parseArgs(process.argv.slice(2));
  if (!email) {
    console.error("Pemakaian: npm run admin:create -- --email <email> --password <password>");
    process.exit(1);
  }
  const target = email.trim().toLowerCase();

  const { createAdminClient } = await import("../src/lib/supabase/admin");
  const admin = createAdminClient();

  let existing: ExistingUser | null = null;
  for (let page = 1; !existing; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers gagal: ${error.status ?? ""}`);
    existing = data.users.find((u) => (u.email ?? "").toLowerCase() === target) ?? null;
    if (data.users.length < 1000) break;
  }

  const decision = decideAdminAction({ existing, password });
  switch (decision.action) {
    case "reject":
      console.error(decision.reason);
      process.exit(1);
    case "already-admin":
      console.log(`${target} sudah admin.`);
      return;
    case "promote": {
      const { error } = await admin.auth.admin.updateUserById(
        decision.userId,
        buildPromoteUpdate(existing),
      );
      if (error) throw new Error(`Gagal menaikkan ke admin: status ${error.status ?? "?"}`);
      console.log(`${target} sekarang admin.`);
      const { PrismaClient } = await import("@prisma/client");
      const prisma = new PrismaClient();
      try {
        const session = await prisma.waSession.findUnique({
          where: { userId: decision.userId },
          select: { id: true },
        });
        const warning = promoteSessionWarning(session);
        if (warning) console.warn(warning);
      } catch {
        console.warn("Tidak bisa memeriksa sesi WhatsApp milik akun ini; periksa manual di WAHA.");
      } finally {
        await prisma.$disconnect();
      }
      return;
    }
    case "create": {
      const { error } = await admin.auth.admin.createUser({
        email: target,
        password,
        email_confirm: true,
        app_metadata: { role: "admin" },
      });
      if (error) throw new Error(`Gagal membuat admin: status ${error.status ?? "?"}`);
      console.log(`Admin ${target} dibuat.`);
      return;
    }
  }
}

if (process.argv[1] && /create-admin\.[cm]?[jt]s$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error("Create-admin error:", e instanceof Error ? e.message : "unknown error");
    process.exit(1);
  });
}
