import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { prismaMock, requireAuthUser, importWhatsAppChats } = vi.hoisted(() => ({
  prismaMock: { waSession: { findUnique: vi.fn(async (): Promise<any> => ({ id: "usr_u1" })) } },
  requireAuthUser: vi.fn(async (): Promise<any> => ({ user: { id: "u1" }, errorResponse: null })),
  importWhatsAppChats: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth-server", () => ({ requireAuthUser }));
vi.mock("@/lib/whatsapp-import", async () => {
  class WhatsAppImportError extends Error {}
  return { importWhatsAppChats, WhatsAppImportError };
});

import { POST } from "./route";
import { WhatsAppImportError } from "@/lib/whatsapp-import";

beforeEach(() => {
  importWhatsAppChats.mockReset();
});

describe("POST /api/contacts/import-whatsapp", () => {
  it("belum login -> respons auth diteruskan", async () => {
    requireAuthUser.mockResolvedValueOnce({
      user: null,
      errorResponse: NextResponse.json({ error: "x" }, { status: 401 }),
    });
    expect((await POST()).status).toBe(401);
    expect(importWhatsAppChats).not.toHaveBeenCalled();
  });

  it("belum punya sesi WA -> 400", async () => {
    prismaMock.waSession.findUnique.mockResolvedValueOnce(null);
    expect((await POST()).status).toBe(400);
    expect(importWhatsAppChats).not.toHaveBeenCalled();
  });

  it("memakai sesi milik user dan mengembalikan ringkasan", async () => {
    importWhatsAppChats.mockResolvedValueOnce({ scanned: 3, created: 2, updated: 0, skipped: 1, unresolvedLids: 0, truncated: false });
    const res = await POST();
    expect(importWhatsAppChats).toHaveBeenCalledWith("u1", "usr_u1");
    expect(await res.json()).toEqual({
      success: true, scanned: 3, created: 2, updated: 0, skipped: 1, unresolvedLids: 0, truncated: false,
    });
  });

  it("store mati -> 400 dengan pesan petunjuk", async () => {
    importWhatsAppChats.mockRejectedValueOnce(new WhatsAppImportError("store NOWEB belum aktif"));
    const res = await POST();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("store NOWEB belum aktif");
  });
});
