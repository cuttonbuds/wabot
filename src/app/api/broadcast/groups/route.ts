import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/auth-server";
import { prisma } from "@/lib/prisma";
import { gatewayGetGroups } from "@/lib/gateway";
import { createBroadcastCampaign, updateBroadcastCampaign } from "@/lib/broadcast";
import { getRunningBroadcast, startGroupBroadcast } from "@/lib/broadcast-runner";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/broadcast/groups?session={session}
 * Retrieves all WhatsApp groups for the given session ID using GET /api/{session}/groups
 */
export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const url = new URL(req.url);
    const sessionQuery = url.searchParams.get("session") || url.searchParams.get("sessionId");
    const limitQuery = url.searchParams.get("limit");
    const offsetQuery = url.searchParams.get("offset");
    const sortOrderQuery = url.searchParams.get("sortOrder") as "asc" | "desc" | null;

    const limit = limitQuery ? Math.max(1, parseInt(limitQuery, 10)) : 50;
    const offset = offsetQuery ? Math.max(0, parseInt(offsetQuery, 10)) : 0;
    const sortOrder = sortOrderQuery === "asc" ? "asc" : "desc";

    // Only the session owned by the logged-in user is ever used. No cross-tenant lookup.
    const ownSession = await prisma.waSession.findUnique({
      where: { userId: user!.id },
      select: { id: true, sessionName: true, status: true },
    });

    if (!ownSession) {
      return NextResponse.json(
        {
          success: false,
          error: "Sesi WhatsApp untuk akun ini belum tersedia. Buat sesi di halaman Gateway terlebih dahulu.",
          sessions: [],
          groups: [],
        },
        { status: 404 }
      );
    }

    const explicitSession = sessionQuery?.trim();
    if (explicitSession && explicitSession !== ownSession.id) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden. Anda hanya dapat mengakses grup dari sesi milik akun Anda sendiri.",
          sessions: [ownSession],
          groups: [],
        },
        { status: 403 }
      );
    }

    const activeSessionId = ownSession.id;

    const result = await gatewayGetGroups({
      userId: user!.id,
      sessionId: activeSessionId,
      limit,
      offset,
      sortOrder,
      excludeParticipants: true,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error || "Gagal mengambil daftar grup WhatsApp dari Gateway.",
          sessionId: activeSessionId,
          sessions: [ownSession],
          groups: [],
          limit,
          offset,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      sessionId: activeSessionId,
      sessions: [ownSession],
      groups: result.groups,
      total: result.groups.length,
      limit,
      offset,
      sortOrder,
    });
  } catch (error: any) {
    console.error("[Broadcast Groups GET Error]", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error", groups: [] },
      { status: 500 }
    );
  }
}

/**
 * POST /api/broadcast/groups
 * Creates the campaign and starts sending in the background (see lib/broadcast-runner).
 * Returns 202 right away; the page polls GET /api/broadcast/history?id={campaignId}.
 */
export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const {
      title,
      message,
      groupJids,
      groupNames = {},
      delaySeconds = 3,
      sessionId: customSessionId,
    } = body;

    if (!message || typeof message !== "string" || !message.trim()) {
      return NextResponse.json(
        { success: false, error: "Pesan broadcast tidak boleh kosong." },
        { status: 400 }
      );
    }

    const uniqueJids: string[] = Array.isArray(groupJids)
      ? Array.from(
          new Set(
            groupJids
              .filter((j: unknown): j is string => typeof j === "string")
              .map((j: string) => j.trim())
              .filter(Boolean)
          )
        )
      : [];

    if (uniqueJids.length === 0) {
      return NextResponse.json(
        { success: false, error: "Pilih minimal 1 grup WhatsApp tujuan." },
        { status: 400 }
      );
    }

    // Resolve the caller's own session BEFORE creating the campaign, so a rejected request
    // never leaves a campaign stuck in SENDING. A mismatching sessionId is rejected.
    const ownSession = await prisma.waSession.findUnique({
      where: { userId: user!.id },
      select: { id: true },
    });
    if (!ownSession) {
      return NextResponse.json(
        { success: false, error: "Sesi WhatsApp untuk akun ini belum tersedia." },
        { status: 404 }
      );
    }
    const requestedSessionId = typeof customSessionId === "string" ? customSessionId.trim() : "";
    if (requestedSessionId && requestedSessionId !== ownSession.id) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden. Anda hanya dapat broadcast melalui sesi milik akun Anda sendiri.",
        },
        { status: 403 }
      );
    }

    const running = getRunningBroadcast(user!.id);
    if (running !== null) {
      return NextResponse.json(
        {
          success: false,
          error: "Masih ada broadcast grup yang sedang berjalan. Tunggu sampai selesai sebelum mengirim yang baru.",
          campaignId: running,
        },
        { status: 409 }
      );
    }

    const campaignTitle = (title || "").trim() || `Broadcast Grup - ${new Date().toLocaleDateString("id-ID")}`;
    const cleanDelay = Math.min(Math.max(Number(delaySeconds) || 3, 1), 30);
    const cleanMessage = message.trim();
    const names: Record<string, unknown> = groupNames && typeof groupNames === "object" ? groupNames : {};

    const campaignId = await createBroadcastCampaign({
      userId: user!.id,
      title: campaignTitle,
      message: cleanMessage,
      totalGroups: uniqueJids.length,
      delaySeconds: cleanDelay,
    });

    const started = startGroupBroadcast({
      campaignId,
      userId: user!.id,
      sessionId: ownSession.id,
      message: cleanMessage,
      groups: uniqueJids.map((jid) => ({
        jid,
        name: typeof names[jid] === "string" && names[jid] ? String(names[jid]) : "Grup WhatsApp",
      })),
      delaySeconds: cleanDelay,
    });

    if (!started) {
      // Lost a race with another request from the same user.
      await updateBroadcastCampaign(campaignId, {
        status: "FAILED",
        successCount: 0,
        failedCount: uniqueJids.length,
      });
      return NextResponse.json(
        { success: false, error: "Masih ada broadcast grup yang sedang berjalan." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: `Broadcast ke ${uniqueJids.length} grup sedang dikirim di server.`,
        campaignId,
        status: "SENDING",
        totalGroups: uniqueJids.length,
        successCount: 0,
        failedCount: 0,
        delaySeconds: cleanDelay,
      },
      { status: 202 }
    );
  } catch (error: any) {
    console.error("[Broadcast Groups POST Error]", error);
    return NextResponse.json(
      { success: false, error: error.message || "Gagal memproses broadcast grup" },
      { status: 500 }
    );
  }
}
