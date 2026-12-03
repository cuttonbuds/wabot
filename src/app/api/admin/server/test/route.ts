import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import { getPlatformSettings, MASK_PREFIX } from "@/lib/platform-settings";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const stored = await getPlatformSettings();
    const candidateUrl = typeof body?.wahaBaseUrl === "string" ? body.wahaBaseUrl.trim() : "";
    const baseUrl = (candidateUrl || stored.wahaBaseUrl).replace(/\/+$/, "");
    const rawKey = typeof body?.wahaApiKey === "string" ? body.wahaApiKey.trim() : "";
    const candidateKey = rawKey.startsWith(MASK_PREFIX) ? "" : rawKey;
    const apiKey = candidateKey || stored.wahaApiKey;

    if (!/^https?:\/\//i.test(baseUrl)) {
      return NextResponse.json(
        { ok: false, error: "URL server WAHA harus diawali http:// atau https://." },
        { status: 400 },
      );
    }

    const headers: Record<string, string> = {};
    if (apiKey) headers["X-Api-Key"] = apiKey;

    try {
      const res = await fetch(`${baseUrl}/api/sessions`, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
      });
      if (res.status >= 300 && res.status < 400) {
        return NextResponse.json({
          ok: false,
          status: res.status,
          error: "Server WAHA mengalihkan permintaan (redirect). Periksa URL server.",
        });
      }
      if (res.ok) return NextResponse.json({ ok: true, status: res.status });
      return NextResponse.json({
        ok: false,
        status: res.status,
        error:
          res.status === 401 || res.status === 403
            ? "Autentikasi gagal: API key WAHA tidak valid."
            : `Server WAHA mengembalikan status ${res.status}.`,
      });
    } catch (err: any) {
      console.warn("[admin-server-test] fetch failed:", err?.message);
      return NextResponse.json({
        ok: false,
        error: "Gagal terhubung ke server WAHA. Periksa URL dan pastikan server dapat dijangkau.",
      });
    }
  } catch (error) {
    console.error("[admin-server-test] unexpected error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
  }
}
