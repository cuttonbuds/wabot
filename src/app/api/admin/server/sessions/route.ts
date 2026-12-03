import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import { getAllWahaSessions } from "@/lib/waha";
import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;

  try {
    const [wahaSessions, waRows, profiles] = await Promise.all([
      getAllWahaSessions(),
      prisma.waSession.findMany(),
      prisma.userProfile.findMany(),
    ]);

    // Email lookup is best-effort: sessions are still listed if Supabase fails.
    const emailById = new Map<string, string>();
    try {
      const { data } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 });
      for (const u of data?.users ?? []) if (u.email) emailById.set(u.id, u.email);
    } catch (err) {
      console.error("[admin-server-sessions] listUsers failed:", err);
    }

    const ownerBySession = new Map(waRows.map((r) => [r.id, r.userId]));
    const businessById = new Map(profiles.map((p) => [p.userId, p.businessName]));

    const sessions = (Array.isArray(wahaSessions) ? wahaSessions : []).map((s: any) => {
      const name = String(s?.name ?? "");
      const ownerId = ownerBySession.get(name);
      return {
        name,
        status: String(s?.status ?? "UNKNOWN"),
        ownerBusinessName: ownerId ? (businessById.get(ownerId) ?? null) : null,
        ownerEmail: ownerId ? (emailById.get(ownerId) ?? null) : null,
      };
    });

    return NextResponse.json({ sessions });
  } catch (error) {
    console.error("[admin-server-sessions] unexpected error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
  }
}
