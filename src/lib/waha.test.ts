import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/platform-settings", () => ({
  getPlatformSettings: vi.fn(async () => ({
    wahaBaseUrl: "http://waha:3000",
    wahaApiKey: "k",
    webhookBaseUrl: null,
    webhookHmacKey: null,
  })),
}));

import { buildWebhookConfig, getWahaConnection, syncWahaWebhookConfig } from "@/lib/waha";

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
