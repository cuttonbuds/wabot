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
  buildNowebConfig,
  buildWebhookConfig,
  checkNumberExists,
  createWahaSession,
  getServerVersion,
  getWahaChats,
  getWahaConnection,
  getWahaLidMappings,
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

describe("buildNowebConfig", () => {
  it("default: store aktif dengan full sync", () => {
    vi.stubEnv("WAHA_NOWEB_FULL_SYNC", "");
    try {
      expect(buildNowebConfig()).toEqual({ store: { enabled: true, fullSync: true } });
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("WAHA_NOWEB_FULL_SYNC=false: store tetap aktif, riwayat ~3 bulan", () => {
    vi.stubEnv("WAHA_NOWEB_FULL_SYNC", "false");
    try {
      expect(buildNowebConfig()).toEqual({ store: { enabled: true, fullSync: false } });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("createWahaSession", () => {
  it("sesi baru dibuat dengan NOWEB store + full sync dan webhook", async () => {
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) =>
      Response.json({ name: "s1" }, { status: 201 })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect((await createWahaSession("s1", "https://app/hook")).success).toBe(true);
      expect(String(fetchMock.mock.calls[0][0])).toBe("http://waha:3000/api/sessions");
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
      expect(body).toEqual({
        name: "s1",
        config: {
          noweb: { store: { enabled: true, fullSync: true } },
          webhooks: [{ url: "https://app/hook", events: ["message"] }],
        },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("tanpa webhook tetap memasang NOWEB store", async () => {
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await createWahaSession("s1");
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
      expect(body.config).toEqual({ noweb: { store: { enabled: true, fullSync: true } } });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("syncWahaWebhookConfig menjaga config lain", () => {
  it("PUT membawa config lama (noweb store, metadata), hanya webhooks yang diganti", async () => {
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const info = {
      name: "s1",
      config: {
        noweb: { store: { enabled: true, fullSync: true } },
        metadata: { "user.id": "u1" },
        webhooks: [{ url: "https://old/hook", events: ["message"], retries: { attempts: 3 } }],
      },
    };
    try {
      expect((await syncWahaWebhookConfig("s1", "https://new/hook", info)).updated).toBe(true);
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
      expect(body.config).toEqual({
        noweb: { store: { enabled: true, fullSync: true } },
        metadata: { "user.id": "u1" },
        webhooks: [{ url: "https://new/hook", events: ["message"], retries: { attempts: 3 } }],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("sesi lama tanpa store tidak diberi store diam-diam (riwayat bisa hilang)", async () => {
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await syncWahaWebhookConfig("s1", "https://new/hook", { name: "s1", config: { webhooks: [] } });
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
      expect(body.config.noweb).toBeUndefined();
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

describe("getWahaChats", () => {
  it("memakai chats/overview dengan limit & offset", async () => {
    const fetchMock = vi.fn(async (_u: string) => Response.json([{ id: "628@c.us", name: "A" }]));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await getWahaChats("s1", { limit: 100, offset: 200 })).toEqual({
        ok: true,
        chats: [{ id: "628@c.us", name: "A" }],
      });
      expect(String(fetchMock.mock.calls[0][0])).toBe(
        "http://waha:3000/api/s1/chats/overview?limit=100&offset=200"
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("overview 404 (WAHA lama) -> fallback ke /chats urut pesan terbaru", async () => {
    const fetchMock = vi.fn(async (u: string) =>
      u.includes("/overview") ? new Response("", { status: 404 }) : Response.json([{ id: "1@c.us" }])
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await getWahaChats("s1", { limit: 100, offset: 0 })).toEqual({
        ok: true,
        chats: [{ id: "1@c.us" }],
      });
      expect(String(fetchMock.mock.calls[1][0])).toBe(
        "http://waha:3000/api/s1/chats?limit=100&offset=0&sortBy=messageTimestamp&sortOrder=desc"
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("store mati -> ok:false membawa pesan WAHA", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ message: "Enable NOWEB store" }, { status: 400 }))
    );
    try {
      expect(await getWahaChats("s1", { limit: 100, offset: 0 })).toEqual({
        ok: false,
        status: 400,
        error: "Enable NOWEB store",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("getWahaLidMappings", () => {
  it("mengembalikan daftar {lid, pn}", async () => {
    const fetchMock = vi.fn(async (_u: string) =>
      Response.json([{ lid: "111@lid", pn: "628123@c.us" }])
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await getWahaLidMappings("s1", { limit: 100, offset: 0 })).toEqual([
        { lid: "111@lid", pn: "628123@c.us" },
      ]);
      expect(String(fetchMock.mock.calls[0][0])).toBe("http://waha:3000/api/s1/lids?limit=100&offset=0");
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("gagal -> null", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    try {
      expect(await getWahaLidMappings("s1", { limit: 100, offset: 0 })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
