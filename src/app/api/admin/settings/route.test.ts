import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { requireAdminMock, getMock, updateMock } = vi.hoisted(() => ({
  requireAdminMock: vi.fn(),
  getMock: vi.fn(),
  updateMock: vi.fn(),
}));

vi.mock("@/lib/auth-server", () => ({ requireAdmin: requireAdminMock }));
vi.mock("@/lib/platform-settings", async () => {
  const actual = await vi.importActual<typeof import("@/lib/platform-settings")>(
    "@/lib/platform-settings",
  );
  return { ...actual, getPlatformSettings: getMock, updatePlatformSettings: updateMock };
});

import { GET, PUT } from "./route";

const defaults = {
  wahaBaseUrl: "http://localhost:3000",
  wahaApiKey: null,
  webhookBaseUrl: null,
  webhookHmacKey: null,
  aiProviderBaseUrl: "https://api.openai.com/v1",
  aiApiKey: null,
  aiModelName: "gpt-4o-mini",
  aiTemperature: 0.6,
  aiMaxTokens: 600,
  defaultSystemPrompt: "x",
};

const jsonReq = (body: unknown) =>
  new Request("http://localhost/api/admin/settings", {
    method: "PUT",
    body: JSON.stringify(body),
  }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  requireAdminMock.mockResolvedValue({ user: { id: "a" }, errorResponse: null });
  getMock.mockResolvedValue({
    ...defaults,
    aiApiKey: "sk-abcdef1234",
    wahaApiKey: "wk-9999",
    webhookHmacKey: "hm-5555",
  });
  updateMock.mockResolvedValue({ ...defaults, aiApiKey: "sk-abcdef1234" });
});

describe("admin settings route", () => {
  it("non-admin ditolak 403", async () => {
    requireAdminMock.mockResolvedValue({
      user: null,
      errorResponse: NextResponse.json({ error: "Forbidden." }, { status: 403 }),
    });
    expect((await GET()).status).toBe(403);
    expect((await PUT(jsonReq({}))).status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("GET tidak pernah mengirim secret utuh", async () => {
    const body = await (await GET()).json();
    const text = JSON.stringify(body);
    expect(text).not.toContain("sk-abcdef1234");
    expect(text).not.toContain("wk-9999");
    expect(text).not.toContain("hm-5555");
    expect(body.aiApiKey).toBe("••••1234");
    expect(body.hasAiApiKey).toBe(true);
    expect(body.hasWahaApiKey).toBe(true);
    expect(body.hasWebhookHmacKey).toBe(true);
  });

  it("GET flag false dan secret null saat belum ada key", async () => {
    getMock.mockResolvedValue(defaults);
    const body = await (await GET()).json();
    expect(body.aiApiKey).toBeNull();
    expect(body.hasAiApiKey).toBe(false);
  });

  it("PUT dengan aiApiKey kosong meneruskan string kosong", async () => {
    await PUT(jsonReq({ aiApiKey: "", aiModelName: "gpt-4.1-mini" }));
    expect(updateMock).toHaveBeenCalledWith({ aiApiKey: "", aiModelName: "gpt-4.1-mini" });
  });

  it("PUT meneruskan nilai ter-mask apa adanya agar applySecretUpdate menahannya", async () => {
    await PUT(jsonReq({ aiApiKey: "••••1234" }));
    expect(updateMock).toHaveBeenCalledWith({ aiApiKey: "••••1234" });
  });

  it("PUT response ter-mask", async () => {
    const res = await PUT(jsonReq({ aiModelName: "m" }));
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("sk-abcdef1234");
    expect(body.aiApiKey).toBe("••••1234");
  });

  it("PUT mengabaikan key tak dikenal", async () => {
    await PUT(jsonReq({ aiModelName: "m", evil: "x", id: "other" }));
    expect(updateMock).toHaveBeenCalledWith({ aiModelName: "m" });
  });

  it("PUT mengonversi angka dari string", async () => {
    await PUT(jsonReq({ aiTemperature: "1.5", aiMaxTokens: "300" }));
    expect(updateMock).toHaveBeenCalledWith({ aiTemperature: 1.5, aiMaxTokens: 300 });
  });

  it.each([
    [{ aiTemperature: 3 }],
    [{ aiTemperature: -0.1 }],
    [{ aiTemperature: "abc" }],
    [{ aiMaxTokens: 10 }],
    [{ aiMaxTokens: 5000 }],
    [{ aiMaxTokens: 100.5 }],
    [{ aiMaxTokens: "x" }],
    [{ wahaBaseUrl: "ftp://x" }],
    [{ webhookBaseUrl: "example.com" }],
    [{ aiProviderBaseUrl: "javascript:alert(1)" }],
  ])("PUT menolak nilai tidak valid %j dengan 400", async (payload) => {
    expect((await PUT(jsonReq(payload))).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("PUT menerima URL kosong/null dan http(s)", async () => {
    const res = await PUT(
      jsonReq({ wahaBaseUrl: "", webhookBaseUrl: null, aiProviderBaseUrl: "https://x.io/v1" }),
    );
    expect(res.status).toBe(200);
  });

  it("PUT body tidak valid 400", async () => {
    const req = new Request("http://localhost/x", { method: "PUT", body: "nope" }) as any;
    expect((await PUT(req)).status).toBe(400);
  });

  it("PUT 500 generik tanpa bocor error mentah", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateMock.mockRejectedValue(new Error("db password=secret"));
    const res = await PUT(jsonReq({ aiModelName: "m" }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});
