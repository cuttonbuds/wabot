import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import { prisma } from "@/lib/prisma";
import { buildWebhookUrl, syncWahaWebhookConfig } from "@/lib/waha";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;

  try {
    const [sessions, profiles] = await Promise.all([
      prisma.waSession.findMany(),
      prisma.userProfile.findMany(),
    ]);
    const profileById = new Map(profiles.map((p) => [p.userId, p]));

    const results: {
      session: string;
      ownerBusinessName: string | null;
      updated: boolean;
      error?: string;
    }[] = [];

    // Sequential: each sync may restart a WAHA session.
    for (const s of sessions) {
      const profile = profileById.get(s.userId);
      if (profile && profile.isActive === false) continue; // no profile = active
      const ownerBusinessName = profile?.businessName ?? null;
      try {
        // force: the admin explicitly asked to push the current config (e.g. a
        // new HMAC key, which WAHA may not expose on GET for comparison).
        const res = await syncWahaWebhookConfig(s.id, await buildWebhookUrl(s.id, req), undefined, {
          force: true,
        });
        results.push({
          session: s.id,
          ownerBusinessName,
          updated: res.updated,
          ...(res.error ? { error: res.error } : {}),
        });
      } catch (err) {
        console.error(`[admin-webhook-sync] session ${s.id} failed:`, err);
        results.push({
          session: s.id,
          ownerBusinessName,
          updated: false,
          error: "Gagal menyinkronkan webhook.",
        });
      }
    }

    return NextResponse.json({ results });
  } catch (error) {
    console.error("[admin-webhook-sync] unexpected error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
  }
}
