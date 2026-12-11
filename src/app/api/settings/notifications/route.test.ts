import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const { prismaMock, requireAuthUser, gatewaySendText } = vi.hoisted(() => ({
  prismaMock: {
    userProfile: {
      findUnique: vi.fn(async (): Promise<any> => ({ userId: "u1", handoffNotifyPhone: "6281111" })),
      update: vi.fn(async (): Promise<any> => ({})),
    },
    waSession: { findUnique: vi.fn(async (): Promise<any> => ({ id: "s1", userId: "u1" })) },
  },
  requireAuthUser: vi.fn(async (): Promise<any> => ({ user: { id: "u1" }, errorResponse: null })),
  gatewaySendText: vi.fn(async (): Promise<any> => ({ success: true })),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth-server", () => ({ requireAuthUser }));
vi.mock("@/lib/gateway", () => ({ gatewaySendText }));
vi.mock("@/lib/platform-settings", () => ({ getPlatformSettings: vi.fn() }));

import { GET, PUT, POST } from "./route";
import { HANDOFF_TEST_MESSAGE } from "@/lib/handoff-notify";

function putRequest(body: unknown) {
  return new NextRequest("http://localhost/api/settings/notifications", {
    method: "PUT",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/api/settings/notifications", () => {
  it("belum login -> respons auth diteruskan untuk GET/PUT/POST", async () => {
    const unauthorized = () => ({
      user: null,
      errorResponse: NextResponse.json({ error: "x" }, { status: 401 }),
    });
    requireAuthUser.mockResolvedValueOnce(unauthorized());
    expect((await GET()).status).toBe(401);
    requireAuthUser.mockResolvedValueOnce(unauthorized());
    expect((await PUT(putRequest({ handoffNotifyPhone: "0812" }))).status).toBe(401);
    requireAuthUser.mockResolvedValueOnce(unauthorized());
    expect((await POST()).status).toBe(401);
    expect(prismaMock.userProfile.update).not.toHaveBeenCalled();
    expect(gatewaySendText).not.toHaveBeenCalled();
  });

  it("GET mengembalikan nomor tersimpan", async () => {
    const res = await GET();
    expect(prismaMock.userProfile.findUnique).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(await res.json()).toEqual({ handoffNotifyPhone: "6281111" });
  });

  it("PUT menormalisasi dan menyimpan nomor", async () => {
    const res = await PUT(putRequest({ handoffNotifyPhone: "0812-3456-7890" }));
    expect(prismaMock.userProfile.update).toHaveBeenCalledWith({
      where: { userId: "u1" },
      data: { handoffNotifyPhone: "6281234567890" },
    });
    expect(await res.json()).toEqual({ success: true, handoffNotifyPhone: "6281234567890" });
  });

  it("PUT string kosong menyimpan null (notifikasi mati)", async () => {
    await PUT(putRequest({ handoffNotifyPhone: "" }));
    expect(prismaMock.userProfile.update).toHaveBeenCalledWith({
      where: { userId: "u1" },
      data: { handoffNotifyPhone: null },
    });
  });

  it("PUT nomor tidak valid -> 400 tanpa menyimpan", async () => {
    const res = await PUT(putRequest({ handoffNotifyPhone: "abc" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Nomor WhatsApp tidak valid. Contoh: 081234567890" });
    expect(prismaMock.userProfile.update).not.toHaveBeenCalled();
  });

  it("PUT body bukan JSON -> 400", async () => {
    const res = await PUT(putRequest("{not json"));
    expect(res.status).toBe(400);
    expect(prismaMock.userProfile.update).not.toHaveBeenCalled();
  });

  it("POST tanpa nomor tersimpan -> 400", async () => {
    prismaMock.userProfile.findUnique.mockResolvedValueOnce({ userId: "u1", handoffNotifyPhone: null });
    const res = await POST();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Simpan nomor notifikasi dulu." });
    expect(gatewaySendText).not.toHaveBeenCalled();
  });

  it("POST tanpa sesi WA -> 400", async () => {
    prismaMock.waSession.findUnique.mockResolvedValueOnce(null);
    const res = await POST();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Hubungkan WhatsApp dulu di menu Gateway." });
    expect(gatewaySendText).not.toHaveBeenCalled();
  });

  it("POST mengirim pesan tes lewat sesi user", async () => {
    const res = await POST();
    expect(gatewaySendText).toHaveBeenCalledWith("6281111", HANDOFF_TEST_MESSAGE, {
      userId: "u1",
      sessionId: "s1",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
  });

  it("POST gateway gagal -> 502 dengan pesan", async () => {
    gatewaySendText.mockResolvedValueOnce({ success: false, error: "x" });
    const res = await POST();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Gagal mengirim pesan tes: x" });
  });
});
