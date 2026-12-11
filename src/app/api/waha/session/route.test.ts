import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { prismaMock, requireAuthUser, waha } = vi.hoisted(() => ({
  prismaMock: {
    waSession: {
      findUnique: vi.fn(async (): Promise<any> => ({
        id: "usr_x",
        userId: "u1",
        status: "CONNECTED",
        qrCodeRaw: null,
      })),
      create: vi.fn(),
      update: vi.fn(async ({ data }: any): Promise<any> => ({ id: "usr_x", userId: "u1", ...data })),
    },
  },
  requireAuthUser: vi.fn(async (): Promise<any> => ({ user: { id: "u1" }, errorResponse: null })),
  waha: {
    getWahaSession: vi.fn(async (): Promise<any> => ({ status: "SCAN_QR_CODE" })),
    getWahaQr: vi.fn(async (): Promise<any> => ({ dataUrl: "data:image/png;base64,QR" })),
    getWahaMe: vi.fn(async (): Promise<any> => null),
    startWahaSession: vi.fn(async () => ({ success: true })),
    stopWahaSession: vi.fn(async () => ({ success: true })),
    restartWahaSession: vi.fn(async () => ({ success: true })),
    createWahaSession: vi.fn(async () => ({ success: true })),
    deleteWahaSession: vi.fn(async (): Promise<any> => ({ success: true })),
    ensureWahaSession: vi.fn(async (): Promise<any> => ({ created: true, webhookUpdated: false, info: {} })),
    syncWahaWebhookConfig: vi.fn(async () => ({ updated: false })),
    getWahaConnection: vi.fn(),
    buildWebhookUrl: vi.fn(async () => "https://app.test/api/waha/webhook?session=usr_x"),
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth-server", () => ({ requireAuthUser }));
vi.mock("@/lib/waha", () => waha);

import { POST } from "./route";

function post(body: unknown) {
  return new NextRequest("http://localhost/api/waha/session", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 });
});

describe("POST /api/waha/session action=reset", () => {
  it("menghapus sesi milik user, membuat ulang dengan webhook aplikasi, lalu menampilkan QR", async () => {
    const order: string[] = [];
    waha.deleteWahaSession.mockImplementationOnce(async () => (order.push("delete"), { success: true }));
    waha.ensureWahaSession.mockImplementationOnce(
      async () => (order.push("ensure"), { created: true, webhookUpdated: false, info: {} })
    );

    const res = await POST(post({ action: "reset" }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(prismaMock.waSession.findUnique).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(waha.deleteWahaSession).toHaveBeenCalledWith("usr_x");
    expect(waha.ensureWahaSession).toHaveBeenCalledWith(
      "usr_x",
      "https://app.test/api/waha/webhook?session=usr_x"
    );
    expect(order).toEqual(["delete", "ensure"]);
    expect(json.session.status).toBe("SCAN_QR");
    expect(json.qr).toBe("data:image/png;base64,QR");
    expect(prismaMock.waSession.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "SCAN_QR" }) })
    );
  });

  it("penghapusan di WAHA gagal -> 502 dan tidak ada yang diubah", async () => {
    waha.deleteWahaSession.mockResolvedValueOnce({ success: false, error: "down" });

    const res = await POST(post({ action: "reset" }));

    expect(res.status).toBe(502);
    expect((await res.json()).error).toContain("down");
    expect(waha.ensureWahaSession).not.toHaveBeenCalled();
    expect(prismaMock.waSession.update).not.toHaveBeenCalled();
  });

  it("sesi tidak terbuat ulang -> 502", async () => {
    waha.ensureWahaSession.mockResolvedValueOnce({ created: false, webhookUpdated: false, info: null });

    const res = await POST(post({ action: "reset" }));

    expect(res.status).toBe(502);
    expect(prismaMock.waSession.update).not.toHaveBeenCalled();
  });
});
