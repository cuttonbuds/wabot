import { describe, it, expect, vi, beforeEach } from "vitest";

const { getUser, prismaMock } = vi.hoisted(() => ({
  getUser: vi.fn(),
  prismaMock: {
    waSession: { findUnique: vi.fn(), create: vi.fn() },
    aiConfiguration: { findUnique: vi.fn(), create: vi.fn() },
    userProfile: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser } }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/platform-settings", () => ({
  getPlatformSettings: async () => ({ defaultSystemPrompt: "PROMPT" }),
}));

import { requireAuthUser, requireAdmin, ensureUserInitialized, getUserProfile } from "./auth-server";

const adminUser = { id: "a1", email: "a@x.com", app_metadata: { role: "admin" } };
const tenant = { id: "u1", email: "budi@x.com", app_metadata: {} };

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.waSession.findUnique.mockResolvedValue(null);
  prismaMock.aiConfiguration.findUnique.mockResolvedValue(null);
  prismaMock.userProfile.findUnique.mockResolvedValue(null);
});

describe("requireAuthUser", () => {
  it("tanpa login -> 401", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const { errorResponse } = await requireAuthUser();
    expect(errorResponse?.status).toBe(401);
  });

  it("admin ditolak 403 dan tidak dibuatkan sesi WA / config AI", async () => {
    getUser.mockResolvedValue({ data: { user: adminUser }, error: null });
    const { errorResponse } = await requireAuthUser();
    expect(errorResponse?.status).toBe(403);
    expect(prismaMock.waSession.create).not.toHaveBeenCalled();
    expect(prismaMock.aiConfiguration.create).not.toHaveBeenCalled();
  });

  it("user nonaktif ditolak 403", async () => {
    getUser.mockResolvedValue({ data: { user: tenant }, error: null });
    prismaMock.userProfile.findUnique.mockResolvedValue({ isActive: false });
    const { errorResponse } = await requireAuthUser();
    expect(errorResponse?.status).toBe(403);
    expect(prismaMock.waSession.create).not.toHaveBeenCalled();
  });

  it("profil belum ada -> inactive 403, tanpa inisialisasi (sign-up terbuka tidak membuat tenant)", async () => {
    getUser.mockResolvedValue({ data: { user: tenant }, error: null });
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    const { user, errorResponse } = await requireAuthUser();
    expect(user).toBeNull();
    expect(errorResponse?.status).toBe(403);
    expect(prismaMock.userProfile.upsert).not.toHaveBeenCalled();
    expect(prismaMock.waSession.create).not.toHaveBeenCalled();
    expect(prismaMock.aiConfiguration.create).not.toHaveBeenCalled();
  });

  it("user aktif lolos dan diinisialisasi", async () => {
    getUser.mockResolvedValue({ data: { user: tenant }, error: null });
    prismaMock.userProfile.findUnique.mockResolvedValue({ isActive: true });
    const { user, errorResponse } = await requireAuthUser();
    expect(errorResponse).toBeNull();
    expect(user?.id).toBe("u1");
    expect(prismaMock.userProfile.upsert).toHaveBeenCalled();
  });
});

describe("requireAdmin", () => {
  it("tanpa login -> 401", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await requireAdmin()).errorResponse?.status).toBe(401);
  });
  it("bukan admin -> 403", async () => {
    getUser.mockResolvedValue({ data: { user: tenant }, error: null });
    expect((await requireAdmin()).errorResponse?.status).toBe(403);
  });
  it("admin lolos tanpa inisialisasi", async () => {
    getUser.mockResolvedValue({ data: { user: adminUser }, error: null });
    const r = await requireAdmin();
    expect(r.errorResponse).toBeNull();
    expect(prismaMock.waSession.create).not.toHaveBeenCalled();
    expect(prismaMock.userProfile.upsert).not.toHaveBeenCalled();
  });
});

describe("ensureUserInitialized", () => {
  it("memakai prompt default dari platform settings dan businessName dari email", async () => {
    await ensureUserInitialized("u1", "budi@x.com");
    expect(prismaMock.aiConfiguration.create).toHaveBeenCalledWith({
      data: { userId: "u1", systemPrompt: "PROMPT" },
    });
    expect(prismaMock.userProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" }, create: { userId: "u1", businessName: "budi", isActive: true } })
    );
  });
});

describe("getUserProfile", () => {
  it("tabel user_profiles belum ada (P2021) -> null, tidak melempar", async () => {
    prismaMock.userProfile.findUnique.mockRejectedValue(
      Object.assign(new Error("table missing"), { code: "P2021" }),
    );
    await expect(getUserProfile("u1")).resolves.toBeNull();
  });
  it("pesan 'relation ... does not exist' -> null", async () => {
    prismaMock.userProfile.findUnique.mockRejectedValue(
      new Error('relation "user_profiles" does not exist'),
    );
    await expect(getUserProfile("u1")).resolves.toBeNull();
  });
  it("error lain tetap dilempar", async () => {
    prismaMock.userProfile.findUnique.mockRejectedValue(new Error("connection refused"));
    await expect(getUserProfile("u1")).rejects.toThrow("connection refused");
  });
  it("hanya memilih kolom inti, supaya kolom fitur yang belum dimigrasi tidak mematikan login/bot", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValue(null);
    await getUserProfile("u1");
    expect(prismaMock.userProfile.findUnique).toHaveBeenCalledWith({
      where: { userId: "u1" },
      select: { userId: true, businessName: true, isActive: true, createdAt: true, updatedAt: true },
    });
  });
});
