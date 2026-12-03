import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextResponse } from "next/server";

const { requireAdminMock, getMock, prismaMock, wahaMock, adminClient } = vi.hoisted(() => ({
  requireAdminMock: vi.fn(),
  getMock: vi.fn(),
  prismaMock: {
    waSession: { findMany: vi.fn() },
    userProfile: { findMany: vi.fn() },
  },
  wahaMock: {
    getAllWahaSessions: vi.fn(),
    syncWahaWebhookConfig: vi.fn(),
    buildWebhookUrl: vi.fn(),
  },
  adminClient: { auth: { admin: { listUsers: vi.fn() } } },
}));

vi.mock("@/lib/auth-server", () => ({ requireAdmin: requireAdminMock }));
vi.mock("@/lib/platform-settings", () => ({ getPlatformSettings: getMock, MASK_PREFIX: "••••" }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/waha", () => wahaMock);
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => adminClient }));

import { POST as serverTest } from "./server/test/route";
import { GET as serverSessions } from "./server/sessions/route";
import { POST as aiTest } from "./ai/test/route";
import { POST as webhookSync } from "./webhook/sync/route";

const req = (body: unknown = {}) =>
  new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) }) as any;

const forbidden = () =>
  requireAdminMock.mockResolvedValue({
    user: null,
    errorResponse: NextResponse.json({ error: "Forbidden." }, { status: 403 }),
  });

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  requireAdminMock.mockResolvedValue({ user: { id: "a" }, errorResponse: null });
  getMock.mockResolvedValue({
    wahaBaseUrl: "http://waha:3000",
    wahaApiKey: "stored-waha-key",
    aiProviderBaseUrl: "https://api.openai.com/v1",
    aiApiKey: "stored-ai-key",
    aiModelName: "gpt-4o-mini",
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/admin/server/test", () => {
  it("403 untuk non-admin", async () => {
    forbidden();
    expect((await serverTest(req())).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("memakai nilai tersimpan saat body kosong", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    const body = await (await serverTest(req({}))).json();
    expect(body).toEqual({ ok: true, status: 200 });
    expect(fetchMock.mock.calls[0][0]).toBe("http://waha:3000/api/sessions");
    expect(fetchMock.mock.calls[0][1].headers["X-Api-Key"]).toBe("stored-waha-key");
  });

  it("memakai kandidat dari body dan tidak pernah mengembalikannya", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    const res = await serverTest(req({ wahaBaseUrl: "http://x:1/", wahaApiKey: "cand-key-777" }));
    const text = JSON.stringify(await res.json());
    expect(fetchMock.mock.calls[0][0]).toBe("http://x:1/api/sessions");
    expect(fetchMock.mock.calls[0][1].headers["X-Api-Key"]).toBe("cand-key-777");
    expect(text).not.toContain("cand-key-777");
    expect(text).toContain('"ok":false');
  });

  it("kegagalan jaringan -> ok false tanpa pesan mentah", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED 10.0.0.1"));
    const body = await (await serverTest(req({}))).json();
    expect(body.ok).toBe(false);
    expect(body.error).not.toContain("10.0.0.1");
  });

  it("kandidat ter-mask dianggap kosong; redirect dianggap gagal", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 302 });
    const body = await (await serverTest(req({ wahaApiKey: "••••9999" }))).json();
    expect(fetchMock.mock.calls[0][1].headers["X-Api-Key"]).toBe("stored-waha-key");
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
    expect(body.ok).toBe(false);
  });

  it("menolak URL non-http", async () => {
    expect((await serverTest(req({ wahaBaseUrl: "ftp://x" }))).status).toBe(400);
  });
});

describe("GET /api/admin/server/sessions", () => {
  it("403 untuk non-admin", async () => {
    forbidden();
    expect((await serverSessions()).status).toBe(403);
  });

  it("menggabungkan sesi WAHA dengan pemilik", async () => {
    wahaMock.getAllWahaSessions.mockResolvedValue([
      { name: "s1", status: "WORKING" },
      { name: "orphan", status: "STOPPED" },
    ]);
    prismaMock.waSession.findMany.mockResolvedValue([{ id: "s1", userId: "u1" }]);
    prismaMock.userProfile.findMany.mockResolvedValue([{ userId: "u1", businessName: "Toko A" }]);
    adminClient.auth.admin.listUsers.mockResolvedValue({
      data: { users: [{ id: "u1", email: "a@x.com" }] },
      error: null,
    });
    const body = await (await serverSessions()).json();
    expect(body.sessions).toEqual([
      { name: "s1", status: "WORKING", ownerBusinessName: "Toko A", ownerEmail: "a@x.com" },
      { name: "orphan", status: "STOPPED", ownerBusinessName: null, ownerEmail: null },
    ]);
  });
});

describe("POST /api/admin/ai/test", () => {
  it("403 untuk non-admin", async () => {
    forbidden();
    expect((await aiTest(req())).status).toBe(403);
  });

  it("memakai key tersimpan saat body kosong", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: [{ id: "a" }, { id: "b" }] }) });
    const body = await (await aiTest(req({}))).json();
    expect(body.ok).toBe(true);
    expect(body.message).toContain("2 model");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.openai.com/v1/models");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer stored-ai-key");
  });

  it("kandidat key tidak pernah dikembalikan; 401 -> ok false", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    const res = await aiTest(req({ aiApiKey: "cand-sk-123456" }));
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("cand-sk-123456");
    expect(text).toContain('"ok":false');
  });

  it("fallback ke chat/completions bila /models gagal", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });
    const body = await (await aiTest(req({ aiModelName: "m-x" }))).json();
    expect(body.ok).toBe(true);
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.openai.com/v1/chat/completions");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).model).toBe("m-x");
  });

  it("error provider yang memuat key tidak diteruskan ke browser", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => "Incorrect API key provided: cand-sk-123456",
        json: async () => ({ error: { message: "Incorrect API key provided: cand-sk-123456" } }),
      });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const res = await aiTest(req({ aiApiKey: "cand-sk-123456" }));
      const text = JSON.stringify(await res.json());
      expect(text).not.toContain("cand-sk-123456");
      expect(text).toContain("HTTP 401");
      // Server logs carry only the status, never the upstream body.
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).not.toContain("cand-sk-123456");
      expect(logged).toContain("401");
    } finally {
      warn.mockRestore();
    }
  });

  it("kandidat ter-mask dianggap kosong (pakai key tersimpan)", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: [] }) });
    await aiTest(req({ aiApiKey: "••••1234" }));
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer stored-ai-key");
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
  });

  it("400 bila tidak ada key sama sekali", async () => {
    getMock.mockResolvedValue({ ...(await getMock()), aiApiKey: null });
    expect((await aiTest(req({}))).status).toBe(400);
  });
});

describe("POST /api/admin/webhook/sync", () => {
  it("403 untuk non-admin", async () => {
    forbidden();
    expect((await webhookSync(req())).status).toBe(403);
  });

  it("hanya sesi milik user aktif (tanpa profil dianggap aktif), berurutan", async () => {
    prismaMock.waSession.findMany.mockResolvedValue([
      { id: "s-active", userId: "u1" },
      { id: "s-off", userId: "u2" },
      { id: "s-noprofile", userId: "u3" },
    ]);
    prismaMock.userProfile.findMany.mockResolvedValue([
      { userId: "u1", businessName: "A", isActive: true },
      { userId: "u2", businessName: "B", isActive: false },
    ]);
    wahaMock.buildWebhookUrl.mockImplementation(async (id: string) => `http://app/hook?session=${id}`);
    wahaMock.syncWahaWebhookConfig
      .mockResolvedValueOnce({ updated: true })
      .mockResolvedValueOnce({ updated: false, error: "Session not found in WAHA" });

    const body = await (await webhookSync(req())).json();
    expect(wahaMock.syncWahaWebhookConfig).toHaveBeenCalledTimes(2);
    expect(wahaMock.syncWahaWebhookConfig).toHaveBeenNthCalledWith(
      1,
      "s-active",
      "http://app/hook?session=s-active",
      undefined,
      { force: true },
    );
    expect(body.results).toEqual([
      { session: "s-active", ownerBusinessName: "A", updated: true },
      { session: "s-noprofile", ownerBusinessName: null, updated: false, error: "Session not found in WAHA" },
    ]);
  });

  it("error satu sesi tidak menghentikan sisanya", async () => {
    prismaMock.waSession.findMany.mockResolvedValue([
      { id: "a", userId: "u1" },
      { id: "b", userId: "u2" },
    ]);
    prismaMock.userProfile.findMany.mockResolvedValue([]);
    wahaMock.buildWebhookUrl.mockResolvedValue("http://x");
    wahaMock.syncWahaWebhookConfig
      .mockRejectedValueOnce(new Error("boom secret"))
      .mockResolvedValueOnce({ updated: true });
    const body = await (await webhookSync(req())).json();
    expect(body.results).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(body.results[1].updated).toBe(true);
  });
});
