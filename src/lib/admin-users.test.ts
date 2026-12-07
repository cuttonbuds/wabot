import { describe, it, expect, vi, beforeEach } from "vitest";

const { admin, prismaMock, wahaMock, ensureMock } = vi.hoisted(() => {
  const admin = {
    auth: {
      admin: {
        listUsers: vi.fn(),
        getUserById: vi.fn(),
        createUser: vi.fn(),
        updateUserById: vi.fn(),
        deleteUser: vi.fn(),
      },
    },
  };
  const prismaMock = {
    waSession: { findUnique: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
    userProfile: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    contact: { deleteMany: vi.fn() },
    followUpRule: { deleteMany: vi.fn() },
    knowledgeDocument: { deleteMany: vi.fn() },
    broadcastCampaign: { deleteMany: vi.fn() },
    blastCampaign: { deleteMany: vi.fn() },
    aiConfiguration: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  };
  return {
    admin,
    prismaMock,
    wahaMock: { stopWahaSession: vi.fn(), deleteWahaSession: vi.fn() },
    ensureMock: vi.fn(),
  };
});

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/waha", () => wahaMock);
vi.mock("@/lib/auth-server", () => ({ ensureUserInitialized: ensureMock }));

import {
  AdminUserError,
  listTenantUsers,
  createTenantUser,
  setTenantActive,
  resetTenantPassword,
  updateTenantBusinessName,
  deleteTenantUser,
} from "./admin-users";

const tenant = { id: "u1", email: "budi@x.id", app_metadata: {}, created_at: "2026-01-02T00:00:00Z" };
const adminUser = { id: "adm", email: "a@x.id", app_metadata: { role: "admin" }, created_at: "2026-01-01T00:00:00Z" };

beforeEach(() => {
  vi.resetAllMocks();
  admin.auth.admin.getUserById.mockImplementation(async (id: string) => ({
    data: { user: id === "adm" ? adminUser : id === "u1" ? tenant : null },
    error: id === "adm" || id === "u1" ? null : { message: "not found" },
  }));
  admin.auth.admin.updateUserById.mockResolvedValue({ data: {}, error: null });
  admin.auth.admin.deleteUser.mockResolvedValue({ data: {}, error: null });
  admin.auth.admin.createUser.mockResolvedValue({
    data: { user: { id: "new1", email: "a@b.id", created_at: "2026-02-01T00:00:00Z" } },
    error: null,
  });
  prismaMock.waSession.findUnique.mockResolvedValue({ id: "usr_u1", userId: "u1", status: "SCAN_QR" });
  prismaMock.userProfile.findUnique.mockResolvedValue({ userId: "new1", businessName: "Toko A", isActive: true });
  prismaMock.$transaction.mockResolvedValue([]);
  wahaMock.stopWahaSession.mockResolvedValue({ success: true });
  wahaMock.deleteWahaSession.mockResolvedValue({ success: true });
  ensureMock.mockResolvedValue(undefined);
});

describe("createTenantUser", () => {
  it("membuat user terkonfirmasi dan menginisialisasi profil", async () => {
    const row = await createTenantUser({ email: " A@B.id ", password: "rahasia123", businessName: " Toko A " });
    expect(admin.auth.admin.createUser).toHaveBeenCalledWith({
      email: "a@b.id",
      password: "rahasia123",
      email_confirm: true,
    });
    expect(ensureMock).toHaveBeenCalledWith("new1", "a@b.id", "Toko A");
    expect(row).toMatchObject({ id: "new1", email: "a@b.id", businessName: "Toko A", isActive: true });
  });
  it("password < 8 karakter ditolak 400", async () => {
    await expect(createTenantUser({ email: "a@b.id", password: "123", businessName: "X" })).rejects.toMatchObject({ status: 400 });
    expect(admin.auth.admin.createUser).not.toHaveBeenCalled();
  });
  it("email tanpa @ atau businessName kosong ditolak 400", async () => {
    await expect(createTenantUser({ email: "abc", password: "rahasia123", businessName: "X" })).rejects.toMatchObject({ status: 400 });
    await expect(createTenantUser({ email: "a@b.id", password: "rahasia123", businessName: "  " })).rejects.toMatchObject({ status: 400 });
  });
  it("email sudah terdaftar -> 409", async () => {
    admin.auth.admin.createUser.mockResolvedValue({ data: { user: null }, error: { message: "User already registered" } });
    await expect(createTenantUser({ email: "a@b.id", password: "rahasia123", businessName: "X" })).rejects.toMatchObject({ status: 409 });
  });
  it("init diam-diam gagal (profil/sesi tidak ada) -> 500, user auth dihapus", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    await expect(createTenantUser({ email: "a@b.id", password: "rahasia123", businessName: "X" })).rejects.toMatchObject({ status: 500 });
    expect(admin.auth.admin.deleteUser).toHaveBeenCalledWith("new1");
  });
  it("kode error email_exists -> 409", async () => {
    admin.auth.admin.createUser.mockResolvedValue({ data: { user: null }, error: { message: "x", code: "email_exists" } });
    await expect(createTenantUser({ email: "a@b.id", password: "rahasia123", businessName: "X" })).rejects.toMatchObject({ status: 409 });
  });
  it("inisialisasi gagal -> user auth dihapus dan error dilempar ulang", async () => {
    ensureMock.mockRejectedValue(new Error("db down"));
    await expect(createTenantUser({ email: "a@b.id", password: "rahasia123", businessName: "X" })).rejects.toThrow("db down");
    expect(admin.auth.admin.deleteUser).toHaveBeenCalledWith("new1");
  });
});

describe("setTenantActive", () => {
  it("nonaktifkan: ban, profil false, sesi WAHA dihentikan", async () => {
    await setTenantActive("u1", false);
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u1", { ban_duration: "876000h" });
    expect(prismaMock.userProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" }, update: { isActive: false }, create: { userId: "u1", businessName: "budi", isActive: false } })
    );
    expect(wahaMock.stopWahaSession).toHaveBeenCalledWith("usr_u1");
  });
  it("user tanpa profil tetap bisa dinonaktifkan (upsert)", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    await setTenantActive("u1", false);
    expect(prismaMock.userProfile.upsert).toHaveBeenCalled();
    expect(wahaMock.stopWahaSession).toHaveBeenCalledWith("usr_u1");
  });
  it("error Supabase tidak membocorkan pesan mentah", async () => {
    admin.auth.admin.updateUserById.mockResolvedValue({ data: null, error: { message: "secret internal" } });
    await expect(setTenantActive("u1", true)).rejects.toMatchObject({ status: 500, message: "Gagal memproses akun di Supabase." });
  });
  it("aktifkan: unban", async () => {
    await setTenantActive("u1", true);
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u1", { ban_duration: "none" });
    expect(wahaMock.stopWahaSession).not.toHaveBeenCalled();
  });
  it("target admin ditolak 400", async () => {
    await expect(setTenantActive("adm", false)).rejects.toMatchObject({ status: 400 });
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });
  it("user tidak ada -> 404", async () => {
    await expect(setTenantActive("zzz", false)).rejects.toMatchObject({ status: 404 });
  });
});

describe("resetTenantPassword / updateTenantBusinessName", () => {
  it("password valid diteruskan ke Supabase", async () => {
    await resetTenantPassword("u1", "passwordbaru");
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u1", { password: "passwordbaru" });
  });
  it("password pendek ditolak 400", async () => {
    await expect(resetTenantPassword("u1", "123")).rejects.toMatchObject({ status: 400 });
  });
  it("target admin ditolak 400", async () => {
    await expect(resetTenantPassword("adm", "passwordbaru")).rejects.toMatchObject({ status: 400 });
  });
  it("businessName diperbarui (trim), kosong ditolak", async () => {
    await updateTenantBusinessName("u1", "  Toko Baru ");
    expect(prismaMock.userProfile.upsert).toHaveBeenCalledWith({
      where: { userId: "u1" },
      update: { businessName: "Toko Baru" },
      create: { userId: "u1", businessName: "Toko Baru" },
    });
    await expect(updateTenantBusinessName("u1", " ")).rejects.toMatchObject({ status: 400 });
  });
});

describe("deleteTenantUser", () => {
  it("butuh email konfirmasi yang cocok", async () => {
    await expect(deleteTenantUser("u1", "salah@x.id")).rejects.toMatchObject({ status: 400 });
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(wahaMock.deleteWahaSession).not.toHaveBeenCalled();
  });
  it("target admin ditolak 400 (tidak bisa hapus diri sendiri / admin lain)", async () => {
    await expect(deleteTenantUser("adm", "a@x.id")).rejects.toMatchObject({ status: 400 });
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it("urutan: ban auth user -> WAHA -> transaksi DB -> hapus auth user", async () => {
    const order: string[] = [];
    admin.auth.admin.updateUserById.mockImplementation(async () => (order.push("ban"), { data: {}, error: null }));
    wahaMock.deleteWahaSession.mockImplementation(async () => (order.push("waha"), { success: true }));
    prismaMock.$transaction.mockImplementation(async () => (order.push("db"), []));
    admin.auth.admin.deleteUser.mockImplementation(async () => (order.push("auth"), { data: {}, error: null }));
    await deleteTenantUser("u1", "BUDI@x.id");
    expect(order).toEqual(["ban", "waha", "db", "auth"]);
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u1", { ban_duration: "876000h" });
    expect(wahaMock.deleteWahaSession).toHaveBeenCalledWith("usr_u1");
    expect(prismaMock.contact.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(prismaMock.userProfile.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(prismaMock.blastCampaign.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
  });
  it("WAHA gagal tetap lanjut", async () => {
    wahaMock.deleteWahaSession.mockResolvedValue({ success: false, error: "down" });
    await deleteTenantUser("u1", "budi@x.id");
    expect(admin.auth.admin.deleteUser).toHaveBeenCalledWith("u1");
  });
  it("ban gagal -> tidak ada yang dihapus", async () => {
    admin.auth.admin.updateUserById.mockResolvedValue({ data: {}, error: { message: "x", status: 500 } });
    await expect(deleteTenantUser("u1", "budi@x.id")).rejects.toBeInstanceOf(AdminUserError);
    expect(wahaMock.deleteWahaSession).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
  });
  it("transaksi DB gagal -> user auth tidak dihapus (tetap di-ban)", async () => {
    prismaMock.$transaction.mockRejectedValue(new Error("tx"));
    await expect(deleteTenantUser("u1", "budi@x.id")).rejects.toThrow("tx");
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u1", { ban_duration: "876000h" });
  });
});

describe("listTenantUsers", () => {
  it("tidak memuat admin, digabung profil + status WA, urut terbaru dulu", async () => {
    const older = { ...tenant, id: "u0", email: "old@x.id", created_at: "2025-01-01T00:00:00Z" };
    admin.auth.admin.listUsers.mockResolvedValue({ data: { users: [adminUser, older, tenant] }, error: null });
    prismaMock.userProfile.findMany.mockResolvedValue([{ userId: "u1", businessName: "Toko Budi", isActive: false }]);
    prismaMock.waSession.findMany.mockResolvedValue([{ userId: "u1", status: "WORKING" }]);
    const rows = await listTenantUsers();
    expect(admin.auth.admin.listUsers).toHaveBeenCalledWith({ perPage: 1000 });
    expect(rows.map((r) => r.id)).toEqual(["u1", "u0"]);
    expect(rows[0]).toMatchObject({ businessName: "Toko Budi", isActive: false, waStatus: "WORKING" });
    expect(rows[1]).toMatchObject({ businessName: "old", isActive: false, waStatus: null });
  });
});

it("AdminUserError membawa status", () => {
  expect(new AdminUserError(418, "x").status).toBe(418);
});
