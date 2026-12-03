import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/platform-settings", () => ({
  getPlatformSettings: vi.fn(async () => ({
    wahaBaseUrl: "http://waha:3000",
    wahaApiKey: "k",
    webhookBaseUrl: null,
    webhookHmacKey: null,
  })),
}));

import { buildWebhookConfig, getWahaConnection } from "@/lib/waha";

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
