import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/platform-settings", () => ({
  getPlatformSettings: vi.fn(async () => ({
    wahaBaseUrl: "http://waha:3000",
    wahaApiKey: "k",
    webhookBaseUrl: null,
    webhookHmacKey: null,
  })),
}));

import {
  buildWebhookConfig,
  checkNumberExists,
  getServerVersion,
  getWahaConnection,
  sendImage,
  sendText,
  syncWahaWebhookConfig,
} from "@/lib/waha";

describe("buildWebhookConfig", () => {
  it("memasang url, event message, dan hmac", () => {
    expect(buildWebhookConfig("https://x/api/waha/webhook?session=s", null, "k")).toEqual({
      url: "https://x/api/waha/webhook?session=s",
      events: ["message"],
      hmac: { key: "k" },
    });
  });
  it("tanpa key tidak menimpa hmac lama", () => {
    expect(
      buildWebhookConfig("u", { events: ["message"], hmac: { key: "old" }, retries: 3 }, null),
    ).toEqual({ url: "u", events: ["message"], hmac: { key: "old" }, retries: 3 });
  });
});

describe("getWahaConnection", () => {
  it("memakai base URL dan X-Api-Key dari setting", async () => {
    expect(await getWahaConnection({ Accept: "image/png" })).toEqual({
      baseUrl: "http://waha:3000",
      headers: { "Content-Type": "application/json", Accept: "image/png", "X-Api-Key": "k" },
    });
  });
});

describe("syncWahaWebhookConfig", () => {
  const url = "https://app/api/waha/webhook?session=s1";
  const syncedInfo = { name: "s1", config: { webhooks: [{ url, events: ["message"] }] } };

  it("tanpa force: config sudah sama -> tidak PUT", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await syncWahaWebhookConfig("s1", url, syncedInfo)).toEqual({ updated: false });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("force: true -> PUT walaupun config terlihat sama", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await syncWahaWebhookConfig("s1", url, syncedInfo, { force: true })).toEqual({
        updated: true,
        error: undefined,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(calledUrl).toBe("http://waha:3000/api/sessions/s1");
      expect(init.method).toBe("PUT");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("checkNumberExists", () => {
  it("memetakan numberExists:false dan mengirim phone & session di query", async () => {
    const fetchMock = vi.fn(async (_url: string) =>
      Response.json({ numberExists: false, chatId: "628123@c.us" })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await checkNumberExists("628123", "s1")).toEqual({
        supported: true,
        exists: false,
        chatId: "628123@c.us",
      });
      const url = String(fetchMock.mock.calls[0][0]);
      expect(url).toContain("/api/contacts/check-exists?");
      expect(url).toContain("phone=628123");
      expect(url).toContain("session=s1");
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("404 dianggap tidak didukung (cek dilewati)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    try {
      expect(await checkNumberExists("628123", "s1")).toEqual({ supported: false, exists: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("error jaringan dianggap tidak didukung", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    try {
      expect(await checkNumberExists("628123", "s1")).toEqual({ supported: false, exists: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("sendImage", () => {
  const file = { mimetype: "image/png", filename: "promo.png", data: "QUJD" };
  it("mengirim file base64 dan caption", async () => {
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) =>
      Response.json({ id: "msg_1" })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await sendImage("628123@c.us", file, "Halo", "s1")).toEqual({
        success: true,
        messageId: "msg_1",
      });
      expect(String(fetchMock.mock.calls[0][0])).toBe("http://waha:3000/api/sendImage");
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
      expect(body).toEqual({ session: "s1", chatId: "628123@c.us", file, caption: "Halo" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("gagal: pesan error dari body, tanpa coba ulang", async () => {
    const fetchMock = vi.fn(async () => Response.json({ message: "Plus only" }, { status: 422 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await sendImage("628123@c.us", file, "Halo", "s1")).toEqual({
        success: false,
        error: "Plus only",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("sendText", () => {
  it("lidFallback:false — gagal tidak dicoba ulang ke @lid (blast tidak boleh terkirim dua kali)", async () => {
    const fetchMock = vi.fn(async () => Response.json({ message: "boom" }, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await sendText("628123@c.us", "Halo", "s1", { lidFallback: false })).toEqual({
        success: false,
        error: "boom",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("default tetap mencoba ulang ke @lid (perilaku chat lama)", async () => {
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) =>
      Response.json({ message: "boom" }, { status: 500 })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await sendText("628123@c.us", "Halo", "s1");
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(JSON.parse(String(fetchMock.mock.calls[1][1]!.body)).chatId).toBe("628123@lid");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("getServerVersion", () => {
  it("membaca tier (uppercase) dan engine", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ version: "2025.1", engine: "WEBJS", tier: "plus" }))
    );
    try {
      expect(await getServerVersion()).toEqual({ tier: "PLUS", engine: "WEBJS", version: "2025.1" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("fallback ke /api/version bila /api/server/version 404", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/api/server/version")
        ? new Response("", { status: 404 })
        : Response.json({ version: "2024.9", engine: "NOWEB", tier: "CORE" })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await getServerVersion()).toEqual({ tier: "CORE", engine: "NOWEB", version: "2024.9" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("gagal total → semua null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    try {
      expect(await getServerVersion()).toEqual({ tier: null, engine: null, version: null });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
