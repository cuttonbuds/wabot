import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getWahaSession,
  getWahaQr,
  getWahaMe,
  startWahaSession,
  stopWahaSession,
  restartWahaSession,
  createWahaSession,
  deleteWahaSession,
  ensureWahaSession,
  syncWahaWebhookConfig,
  getWahaConnection,
  buildWebhookUrl,
} from "@/lib/waha";
import { requireAuthUser } from "@/lib/auth-server";
import { mapWahaStatus, isSettledWahaStatus } from "@/lib/waha-session-state";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Reads the session's live state from WAHA. The QR is only returned while WAHA
 * is actually waiting for a scan, and is always freshly fetched: a QR stored
 * earlier is never served again (that was the source of stale QR codes).
 * `status` is null when WAHA did not answer with a known status.
 */
async function readLiveState(sessionId: string) {
  const info = await getWahaSession(sessionId);
  const status = mapWahaStatus(info?.status);
  let me: Record<string, unknown> | null = null;
  let qr: string | null = null;
  if (status === "CONNECTED") {
    me = info?.me || (await getWahaMe(sessionId));
  } else if (status === "SCAN_QR") {
    const qrData = await getWahaQr(sessionId);
    qr = qrData?.dataUrl || null;
  }
  return { status, wahaStatus: (info?.status as string | undefined) ?? null, me, qr };
}

/** Waits (bounded) until WAHA leaves STARTING after a start/restart/stop. */
async function waitUntilSettled(sessionId: string, timeoutMs = 9000) {
  await sleep(800);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const info = await getWahaSession(sessionId);
    if (isSettledWahaStatus(info?.status)) return;
    await sleep(1000);
  }
}

/** Never expose server credentials of a session record to the browser. */
function toPublicSession<T extends Record<string, any> | null>(session: T) {
  if (!session) return session;
  const { apiUrl, apiKey, authUsername, authPassword, ...safe } = session as Record<string, any>;
  void apiUrl; void apiKey; void authUsername; void authPassword;
  return safe;
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    // 1. Ambil sesi khusus milik user ini (terisolasi berdasarkan userId)
    let session = await prisma.waSession.findUnique({
      where: { userId: user!.id },
    });

    if (!session) {
      // Buat ID sesi baru eksklusif untuk user ini
      const sessionSlug = `usr_${user!.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`;
      const cleanName = user!.email ? user!.email.split("@")[0] : "Bot";

      session = await prisma.waSession.create({
        data: {
          id: sessionSlug,
          userId: user!.id,
          sessionName: `WA Bot (${cleanName})`,
          gatewayType: "WAHA",
          status: "SCAN_QR",
        },
      });
    }

    const targetSession = session.id;

    // Lightweight mode (?light=1): return the stored session only, without touching WAHA.
    // Used by the sidebar status indicator so background polling stays cheap.
    if (req.nextUrl.searchParams.get("light") === "1") {
      return NextResponse.json({
        session: {
          id: session.id,
          sessionName: session.sessionName,
          status: session.status,
          updatedAt: session.updatedAt,
        },
        light: true,
      });
    }

    // ==========================================
    // HANDLE WAHA GATEWAY
    // ==========================================
    let wahaConnected = false;
    try {
      const { baseUrl, headers } = await getWahaConnection();
      const pingRes = await fetch(`${baseUrl}/api/sessions`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(4000),
      });
      wahaConnected = pingRes.ok || pingRes.status === 401;
    } catch {
      wahaConnected = false;
    }

    const webhookUrl = await buildWebhookUrl(targetSession, req);
    if (wahaConnected) {
      await ensureWahaSession(targetSession, webhookUrl);
    }

    const qrProxyUrl = `/api/waha/qr?session=${encodeURIComponent(targetSession)}`;
    let meInfo: Record<string, unknown> | null = null;
    let liveQrDataUrl: string | null = null;
    let wahaStatus: string | null = null;

    try {
      const live = await readLiveState(targetSession);
      meInfo = live.me;
      liveQrDataUrl = live.qr;
      wahaStatus = live.wahaStatus;
      const liveStatus = live.status ?? session.status;
      // Keep a stored QR only while the session really waits for a scan.
      const storedQr = liveStatus === "SCAN_QR" ? liveQrDataUrl : null;

      if (liveStatus !== session.status || storedQr !== session.qrCodeRaw) {
        session = await prisma.waSession.update({
          where: { id: session.id },
          data: { status: liveStatus, qrCodeRaw: storedQr },
        });
      }
    } catch (err: any) {
      console.warn(
        `[API Session] Error checking live session ${targetSession}:`,
        err.message
      );
    }

    return NextResponse.json({
      session: toPublicSession(session),
      me: meInfo,
      qr: liveQrDataUrl,
      qrUrl: qrProxyUrl,
      wahaStatus,
      webhookUrl,
      wahaConnected,
      gatewayConnected: wahaConnected,
      activeGateway: "WAHA",
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const action = body.action;

    let session = await prisma.waSession.findUnique({
      where: { userId: user!.id },
    });

    if (!session) {
      const sessionSlug = `usr_${user!.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`;
      session = await prisma.waSession.create({
        data: {
          id: sessionSlug,
          userId: user!.id,
          sessionName: `WA Bot (${user!.email ? user!.email.split("@")[0] : "Default"})`,
          gatewayType: "WAHA",
          status: "SCAN_QR",
        },
      });
    }

    // ==========================================
    // ACTION: UPDATE GATEWAY CONFIGURATION
    // ==========================================
    if (action === "update_gateway_config") {
      const sName = body.sessionName?.trim() || session.sessionName;

      session = await prisma.waSession.update({
        where: { id: session.id },
        data: { sessionName: sName },
      });

      return NextResponse.json({
        success: true,
        message: "Konfigurasi WAHA berhasil disimpan.",
        session: toPublicSession(session),
      });
    }

    const targetSession = session.id;
    let newStatus = session.status;
    let qrCodeRaw = session.qrCodeRaw;
    let meInfo = null;
    let responseMsg = "";

    // ==========================================
    // DISPATCH ACTIONS TO WAHA
    // ==========================================
    const webhookUrl = await buildWebhookUrl(targetSession, req);
    let webhookSyncNote = "";

    if (action === "create" || action === "register") {
      const createRes = await createWahaSession(targetSession, webhookUrl);
      if (!createRes.success) {
        return NextResponse.json(
          {
            success: false,
            error: `Gagal mendaftarkan sesi '${targetSession}' ke WAHA: ${createRes.error}`,
          },
          { status: 400 }
        );
      }

      // createWahaSession treats "already exists" as success; make sure such a
      // pre-existing session gets the current webhook URL + HMAC key.
      const sync = await syncWahaWebhookConfig(targetSession, webhookUrl);
      if (sync.updated) webhookSyncNote = " Webhook & HMAC key diperbarui di WAHA.";

      await startWahaSession(targetSession);
      await new Promise((r) => setTimeout(r, 1200));

      meInfo = await getWahaMe(targetSession);
      if (meInfo) {
        newStatus = "CONNECTED";
        qrCodeRaw = null;
        responseMsg = `Sesi Anda '${targetSession}' berhasil didaftarkan dan terhubung!`;
      } else {
        newStatus = "SCAN_QR";
        const qrData = await getWahaQr(targetSession);
        qrCodeRaw = qrData?.dataUrl || qrData?.raw || null;
        responseMsg = `Sesi Anda '${targetSession}' berhasil dibuat di WAHA. Silakan scan QR code.`;
      }
    } else if (
      action === "start" ||
      action === "restart" ||
      action === "stop" ||
      action === "qr" ||
      action === "reset"
    ) {
      if (action === "reset") {
        // A restart keeps the same (possibly broken) WhatsApp login. Deleting the
        // session wipes it; recreating it here also puts back the app's webhook URL.
        const delRes = await deleteWahaSession(targetSession);
        if (!delRes.success) {
          return NextResponse.json(
            { success: false, error: `Gagal mereset sesi di WAHA${delRes.error ? `: ${delRes.error}` : "."}` },
            { status: 502 }
          );
        }
        const ensured = await ensureWahaSession(targetSession, webhookUrl);
        if (!ensured.created) {
          return NextResponse.json(
            {
              success: false,
              error: "Sesi lama sudah dihapus, tapi gagal dibuat ulang di WAHA. Klik Mulai untuk mencoba lagi.",
            },
            { status: 502 }
          );
        }
        await waitUntilSettled(targetSession);
      } else if (action === "start") {
        const ensured = await ensureWahaSession(targetSession, webhookUrl, { syncWebhook: true });
        if (ensured.webhookUpdated) webhookSyncNote = " Webhook & HMAC key diperbarui di WAHA.";
        // A freshly created session was already started by ensureWahaSession.
        if (!ensured.created) await startWahaSession(targetSession);
        await waitUntilSettled(targetSession);
      } else if (action === "restart") {
        const ensured = await ensureWahaSession(targetSession, webhookUrl, { syncWebhook: true });
        if (ensured.webhookUpdated) {
          // PUT /api/sessions already stopped and restarted the session with the
          // new webhook config; a second restart would only add downtime.
          webhookSyncNote = " Webhook & HMAC key diperbarui di WAHA.";
        } else if (!ensured.created) {
          await restartWahaSession(targetSession);
        }
        await waitUntilSettled(targetSession);
      } else if (action === "stop") {
        const stopRes = await stopWahaSession(targetSession);
        if (!stopRes.success) {
          return NextResponse.json(
            { success: false, error: `Gagal menghentikan sesi di WAHA${stopRes.error ? `: ${stopRes.error}` : "."}` },
            { status: 502 }
          );
        }
        await waitUntilSettled(targetSession, 4000);
      }

      const live = await readLiveState(targetSession);
      if (!live.status) {
        return NextResponse.json(
          { success: false, error: "WAHA tidak mengembalikan status sesi. Periksa koneksi ke server WAHA." },
          { status: 502 }
        );
      }
      newStatus = live.status;
      meInfo = live.me;
      qrCodeRaw = live.status === "SCAN_QR" ? live.qr : null;
      responseMsg =
        action === "reset" && live.status === "SCAN_QR"
          ? `Sesi bot Anda (${targetSession}) sudah direset. Scan QR baru dari HP bot.`
          : live.status === "CONNECTED"
          ? `Sesi bot Anda (${targetSession}) terhubung.`
          : live.status === "SCAN_QR"
          ? `Sesi bot Anda (${targetSession}) menunggu scan QR code.`
          : live.status === "STARTING"
          ? `Sesi bot Anda (${targetSession}) sedang dimulai...`
          : live.status === "FAILED"
          ? `Sesi bot Anda (${targetSession}) gagal. Klik Restart untuk mencoba lagi.`
          : `Sesi bot Anda (${targetSession}) dihentikan.`;
    } else if (action === "check_me") {
      meInfo = await getWahaMe(targetSession);
      if (meInfo) {
        newStatus = "CONNECTED";
        qrCodeRaw = null;
        responseMsg = `Sesi '${targetSession}' terhubung dengan akun ${meInfo.pushName || meInfo.id}.`;
      } else {
        responseMsg = `Sesi '${targetSession}' belum terhubung (belum scan QR).`;
      }
    } else if (action === "connected_sim") {
      newStatus = "CONNECTED";
      qrCodeRaw = null;
      responseMsg = `Status bot Anda diubah ke Connected (Simulasi).`;
    } else if (action === "update_name" && body.sessionName) {
      session = await prisma.waSession.update({
        where: { id: session.id },
        data: { sessionName: body.sessionName.trim() },
      });
      responseMsg = "Nama bot berhasil diperbarui.";
    }

    session = await prisma.waSession.update({
      where: { id: session.id },
      data: {
        status: newStatus,
        qrCodeRaw,
        updatedAt: new Date(),
      },
    });

    if (newStatus === "CONNECTED" && !meInfo) {
      meInfo = await getWahaMe(targetSession);
    }

    return NextResponse.json({
      success: true,
      message: responseMsg + webhookSyncNote,
      session: toPublicSession(session),
      me: meInfo,
      // A QR is only meaningful while the session waits for a scan.
      qr: newStatus === "SCAN_QR" ? qrCodeRaw : null,
      qrUrl: `/api/waha/qr?session=${encodeURIComponent(targetSession)}`,
      webhookUrl,
      activeGateway: "WAHA",
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

