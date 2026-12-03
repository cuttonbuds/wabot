import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import { getPlatformSettings, MASK_PREFIX } from "@/lib/platform-settings";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const TIMEOUT_MS = 10_000;

function pick(value: unknown): string {
  if (typeof value !== "string") return "";
  const t = value.trim();
  return t.startsWith(MASK_PREFIX) ? "" : t;
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const stored = await getPlatformSettings();
    const baseUrl = (pick(body?.aiProviderBaseUrl) || stored.aiProviderBaseUrl).replace(/\/+$/, "");
    const apiKey = pick(body?.aiApiKey) || stored.aiApiKey || "";
    const modelName = pick(body?.aiModelName) || stored.aiModelName;

    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "API Key belum diisi. Masukkan API Key terlebih dahulu." },
        { status: 400 },
      );
    }
    if (!/^https?:\/\//i.test(baseUrl)) {
      return NextResponse.json(
        { ok: false, error: "Base URL harus diawali http:// atau https://." },
        { status: 400 },
      );
    }

    const authHeaders = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };

    // 1. Probe /models
    try {
      const modelsRes = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers: authHeaders,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (modelsRes.ok) {
        const data = await modelsRes.json().catch(() => null);
        const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
        const count = list
          .map((m: any) => (typeof m === "string" ? m : m?.id || m?.name))
          .filter(Boolean).length;
        return NextResponse.json({
          ok: true,
          message: `Koneksi berhasil! Ditemukan ${count} model dari provider.`,
        });
      }
      if (modelsRes.status === 401) {
        return NextResponse.json({
          ok: false,
          error: "Autentikasi gagal (401 Unauthorized): API Key tidak valid atau sudah kedaluwarsa.",
        });
      }
    } catch (err: any) {
      console.warn("[admin-ai-test] /models probe failed, trying chat completions:", err?.message);
    }

    // 2. Fallback: minimal chat completion
    try {
      const chatRes = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: authHeaders,
        redirect: "manual",
        body: JSON.stringify({
          model: modelName,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 5,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (chatRes.ok) {
        return NextResponse.json({
          ok: true,
          message: "Koneksi berhasil terhubung ke LLM Provider!",
        });
      }
      // Never forward upstream text: providers may echo the submitted key.
      const upstream = await chatRes.text().catch(() => "");
      console.warn(`[admin-ai-test] chat probe HTTP ${chatRes.status}:`, upstream.slice(0, 500));
      return NextResponse.json({
        ok: false,
        error: `Provider menolak permintaan (HTTP ${chatRes.status}).`,
      });
    } catch (err: any) {
      console.warn("[admin-ai-test] chat probe failed:", err?.message);
      return NextResponse.json({
        ok: false,
        error: "Gagal terhubung ke Base URL. Pastikan URL provider benar dan dapat dijangkau.",
      });
    }
  } catch (error) {
    console.error("[admin-ai-test] unexpected error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
  }
}
