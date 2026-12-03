// SERVER ONLY: tenant user management for admins (uses the Supabase service role).
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { prisma } from "@/lib/prisma";
import { ensureUserInitialized } from "@/lib/auth-server";
import { isAdmin } from "@/lib/roles";
import { stopWahaSession, deleteWahaSession } from "@/lib/waha";

export class AdminUserError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AdminUserError";
    this.status = status;
  }
}

export interface AdminUserRow {
  id: string;
  email: string;
  businessName: string;
  isActive: boolean;
  waStatus: string | null;
  createdAt: string;
}

const MIN_PASSWORD = 8;
const BAN_FOREVER = "876000h";

function assertPassword(password: string) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    throw new AdminUserError(400, `Password minimal ${MIN_PASSWORD} karakter.`);
  }
}

function fallbackBusinessName(email: string) {
  return email.split("@")[0] || "Bisnis";
}

/** Loads the auth user; 404 if missing, 400 if it is an admin. */
async function loadTenantAuthUser(userId: string): Promise<User> {
  const client = createAdminClient();
  const { data, error } = await client.auth.admin.getUserById(userId);
  if (error || !data?.user) {
    throw new AdminUserError(404, "User tidak ditemukan.");
  }
  if (isAdmin(data.user)) {
    throw new AdminUserError(400, "Akun admin tidak bisa diubah dari sini.");
  }
  return data.user;
}

export async function listTenantUsers(): Promise<AdminUserRow[]> {
  const client = createAdminClient();
  const { data, error } = await client.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw new AdminUserError(500, error.message);

  const tenants = (data?.users ?? []).filter((u) => !isAdmin(u));
  const [profiles, sessions] = await Promise.all([
    prisma.userProfile.findMany(),
    prisma.waSession.findMany(),
  ]);
  const profileById = new Map(profiles.map((p) => [p.userId, p]));
  const statusById = new Map(sessions.map((s) => [s.userId, s.status]));

  return tenants
    .map((u): AdminUserRow => {
      const email = u.email ?? "";
      const profile = profileById.get(u.id);
      return {
        id: u.id,
        email,
        businessName: profile?.businessName ?? fallbackBusinessName(email),
        isActive: profile?.isActive ?? true,
        waStatus: statusById.get(u.id) ?? null,
        createdAt: u.created_at,
      };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

export async function createTenantUser(input: {
  email: string;
  password: string;
  businessName: string;
}): Promise<AdminUserRow> {
  const email = (input.email ?? "").trim().toLowerCase();
  const businessName = (input.businessName ?? "").trim();
  if (!email.includes("@")) throw new AdminUserError(400, "Email tidak valid.");
  if (!businessName) throw new AdminUserError(400, "Nama bisnis wajib diisi.");
  assertPassword(input.password);

  const client = createAdminClient();
  const { data, error } = await client.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
  });
  if (error || !data?.user) {
    const msg = error?.message ?? "Gagal membuat user.";
    if (/already|registered|exists/i.test(msg)) {
      throw new AdminUserError(409, "Email sudah terdaftar.");
    }
    throw new AdminUserError(500, msg);
  }
  const created = data.user;

  try {
    await ensureUserInitialized(created.id, email, businessName);
  } catch (err) {
    // Don't leave a half-created tenant behind (best effort).
    try {
      await client.auth.admin.deleteUser(created.id);
    } catch (cleanupErr) {
      console.warn("[admin-users] gagal membersihkan user setengah jadi:", cleanupErr);
    }
    throw err;
  }

  const [profile, session] = await Promise.all([
    prisma.userProfile.findUnique({ where: { userId: created.id } }),
    prisma.waSession.findUnique({ where: { userId: created.id } }),
  ]);
  return {
    id: created.id,
    email,
    businessName: profile?.businessName ?? businessName,
    isActive: profile?.isActive ?? true,
    waStatus: session?.status ?? null,
    createdAt: created.created_at,
  };
}

export async function updateTenantBusinessName(userId: string, businessName: string): Promise<void> {
  await loadTenantAuthUser(userId);
  const name = (businessName ?? "").trim();
  if (!name) throw new AdminUserError(400, "Nama bisnis wajib diisi.");
  await prisma.userProfile.update({ where: { userId }, data: { businessName: name } });
}

export async function resetTenantPassword(userId: string, password: string): Promise<void> {
  await loadTenantAuthUser(userId);
  assertPassword(password);
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password });
  if (error) throw new AdminUserError(500, error.message);
}

export async function setTenantActive(userId: string, isActive: boolean): Promise<void> {
  await loadTenantAuthUser(userId);
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, {
    ban_duration: isActive ? "none" : BAN_FOREVER,
  });
  if (error) throw new AdminUserError(500, error.message);

  await prisma.userProfile.update({ where: { userId }, data: { isActive } });

  if (!isActive) {
    const session = await prisma.waSession.findUnique({ where: { userId } });
    if (session) {
      const res = await stopWahaSession(session.id);
      if (!res.success) {
        console.warn(`[admin-users] gagal menghentikan sesi WAHA ${session.id}: ${res.error ?? "unknown"}`);
      }
    }
  }
}

export async function deleteTenantUser(userId: string, confirmEmail: string): Promise<void> {
  const user = await loadTenantAuthUser(userId);
  if ((confirmEmail ?? "").trim().toLowerCase() !== (user.email ?? "").toLowerCase()) {
    throw new AdminUserError(400, "Email konfirmasi tidak cocok.");
  }

  const session = await prisma.waSession.findUnique({ where: { userId } });
  if (session) {
    const res = await deleteWahaSession(session.id);
    if (!res.success) {
      console.warn(`[admin-users] gagal menghapus sesi WAHA ${session.id}: ${res.error ?? "unknown"}`);
    }
  }

  // Messages and broadcast logs are removed by cascade.
  await prisma.$transaction([
    prisma.contact.deleteMany({ where: { userId } }),
    prisma.followUpRule.deleteMany({ where: { userId } }),
    prisma.knowledgeDocument.deleteMany({ where: { userId } }),
    prisma.broadcastCampaign.deleteMany({ where: { userId } }),
    prisma.aiConfiguration.deleteMany({ where: { userId } }),
    prisma.waSession.deleteMany({ where: { userId } }),
    prisma.userProfile.deleteMany({ where: { userId } }),
  ]);

  const { error } = await createAdminClient().auth.admin.deleteUser(userId);
  if (error) throw new AdminUserError(500, error.message);
}
