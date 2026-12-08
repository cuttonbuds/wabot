/**
 * WAHA (WhatsApp HTTP API) Gateway Service Client
 * Specs based on WAHA API documentation with X-Api-Key header support
 */

import { getPlatformSettings } from "@/lib/platform-settings";

const DEFAULT_SESSION = process.env.WAHA_SESSION_NAME || "default";

/**
 * Resolves the WAHA server URL and request headers (Content-Type + X-Api-Key)
 * from the global platform settings.
 */
export async function getWahaConnection(
  extraHeaders: Record<string, string> = {},
): Promise<{ baseUrl: string; headers: Record<string, string> }> {
  const settings = await getPlatformSettings();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...extraHeaders,
  };
  if (settings.wahaApiKey) {
    headers["X-Api-Key"] = settings.wahaApiKey;
  }
  return { baseUrl: settings.wahaBaseUrl, headers };
}

/**
 * Builds the webhook URL for a given session. The tenant is resolved strictly
 * from the (HMAC-verified) session name, so no user id is part of the URL.
 * Base URL: platform setting, else request headers/origin, else localhost.
 */
export async function buildWebhookUrl(sessionName: string, req?: any): Promise<string> {
  const settings = await getPlatformSettings();
  let baseUrl = settings.webhookBaseUrl;

  if (!baseUrl && req) {
    try {
      const headers = "headers" in req ? req.headers : null;
      const proto = headers?.get("x-forwarded-proto") || "http";
      const host = headers?.get("x-forwarded-host") || headers?.get("host");
      if (host) {
        baseUrl = `${proto}://${host}`.replace(/\/+$/, "");
      } else if (req.nextUrl?.origin) {
        baseUrl = req.nextUrl.origin.replace(/\/+$/, "");
      }
    } catch {}
  }

  return `${baseUrl || "http://localhost:3000"}/api/waha/webhook?session=${encodeURIComponent(sessionName)}`;
}

/**
 * Builds the webhook config entry registered on a WAHA session, including the HMAC key
 * so that WAHA signs every delivery (X-Webhook-Hmac / X-Webhook-Hmac-Algorithm).
 */
export function buildWebhookConfig(
  webhookUrl: string,
  existing: Record<string, any> | null | undefined,
  hmacKey: string | null,
): Record<string, any> {
  if (!hmacKey) {
    console.warn(
      "[WAHA] HMAC key webhook kosong. Webhook didaftarkan tanpa hmac; /api/waha/webhook menerima request tanpa verifikasi."
    );
  }

  // Start from the entry already stored on the session (if any) so settings
  // made by hand in the WAHA dashboard, such as retries or extra events, are
  // kept. Only url, the "message" event and the HMAC key are enforced.
  const existingEvents: string[] = Array.isArray(existing?.events) ? existing!.events : [];
  const events = existingEvents.includes("message")
    ? existingEvents
    : [...existingEvents, "message"];

  const entry: Record<string, any> = {
    ...(existing || {}),
    url: webhookUrl,
    events,
  };
  if (hmacKey) {
    entry.hmac = { ...(existing?.hmac || {}), key: hmacKey };
  }
  return entry;
}

/**
 * 1. Generate QR untuk scan
 * GET /api/{session}/auth/qr (fallback /api/sessions/{session}/auth/qr)
 */
export interface WahaQrResult {
  raw: string;
  dataUrl: string;
  base64?: string;
  proxyUrl: string;
}

/**
 * 1. Generate QR untuk scan
 * GET /api/{session}/auth/qr (fallback /api/sessions/{session}/auth/qr)
 */
export async function getWahaQr(session: string = DEFAULT_SESSION): Promise<WahaQrResult | null> {
  const cleanSession = encodeURIComponent(session);
  const proxyUrl = `/api/waha/qr?session=${cleanSession}`;

  // Try /api/{session}/auth/qr
  try {
    const { baseUrl, headers } = await getWahaConnection({ Accept: "application/json, image/png" });
    const res = await fetch(`${baseUrl}/api/${cleanSession}/auth/qr`, {
headers,
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const json = await res.json();
        const base64 = json.data || json.qr || json.raw || "";
        if (base64) {
          const mime = json.mimetype || "image/png";
          const dataUrl = base64.startsWith("data:") ? base64 : `data:${mime};base64,${base64}`;
          return { raw: dataUrl, dataUrl, base64, proxyUrl };
        }
      } else {
        const buffer = await res.arrayBuffer();
        if (buffer.byteLength > 0) {
          const base64 = Buffer.from(buffer).toString("base64");
          const dataUrl = `data:image/png;base64,${base64}`;
          return { raw: dataUrl, dataUrl, base64, proxyUrl };
        }
      }
    }
  } catch (err: any) {
    console.warn(`[WAHA] getWahaQr /api/${cleanSession}/auth/qr error:`, err.message);
  }

  // Fallback /api/sessions/{session}/auth/qr
  try {
    const { baseUrl, headers } = await getWahaConnection({ Accept: "application/json, image/png" });
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}/auth/qr`, {
headers,
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const json = await res.json();
        const base64 = json.data || json.qr || json.raw || "";
        if (base64) {
          const mime = json.mimetype || "image/png";
          const dataUrl = base64.startsWith("data:") ? base64 : `data:${mime};base64,${base64}`;
          return { raw: dataUrl, dataUrl, base64, proxyUrl };
        }
      } else {
        const buffer = await res.arrayBuffer();
        if (buffer.byteLength > 0) {
          const base64 = Buffer.from(buffer).toString("base64");
          const dataUrl = `data:image/png;base64,${base64}`;
          return { raw: dataUrl, dataUrl, base64, proxyUrl };
        }
      }
    }
  } catch (err: any) {
    console.warn(`[WAHA] getWahaQr fallback error:`, err.message);
  }

  return null;
}

/**
 * NOWEB session config for new sessions. NOWEB keeps no store by default, so
 * contacts, chats and message history endpoints return nothing; enabling the
 * store makes WAHA sync them after the QR scan. fullSync emulates a desktop
 * client (~1 year of history instead of ~3 months); set
 * WAHA_NOWEB_FULL_SYNC=false to keep the store but sync less.
 *
 * WAHA warns not to change these values after the QR is scanned (chat history
 * can be lost), so they are only set when a session is created, never on PUT.
 */
export function buildNowebConfig(): { store: { enabled: boolean; fullSync: boolean } } {
  const fullSync = process.env.WAHA_NOWEB_FULL_SYNC?.trim().toLowerCase() !== "false";
  return { store: { enabled: true, fullSync } };
}

/**
 * Buat sesi baru di WAHA jika belum terdaftar
 * POST /api/sessions
 * Body: { "name": "{{name_session}}", "config": { "noweb": {...}, "webhooks": [...] } }
 */
export async function createWahaSession(
  name: string,
  webhookUrl?: string
): Promise<{ success: boolean; data?: any; error?: string }> {
  const cleanName = name.trim();
  try {
    const bodyPayload: any = { name: cleanName, config: { noweb: buildNowebConfig() } };

    if (webhookUrl) {
      bodyPayload.config.webhooks = [
        buildWebhookConfig(webhookUrl, null, (await getPlatformSettings()).webhookHmacKey),
      ];
    }

    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions`, {
      method: "POST",
headers,
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(10000),
    });

    const data = await res.json().catch(() => null);

    if (res.ok || res.status === 201) {
      return { success: true, data };
    }

    // Session might already exist
    if (res.status === 409 || data?.message?.toLowerCase().includes("already exists")) {
      return { success: true, data };
    }

    return { success: false, error: data?.message || `HTTP ${res.status}` };
  } catch (err: any) {
    console.warn(`[WAHA] createWahaSession error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

/**
 * Checks whether the webhook config stored on a WAHA session already matches
 * what this app would register (same URL, "message" event, same HMAC key).
 */
export function isWahaWebhookConfigSynced(
  sessionInfo: any,
  webhookUrl: string,
  expectedKey: string | null,
): boolean {
  const webhooks: any[] = Array.isArray(sessionInfo?.config?.webhooks)
    ? sessionInfo.config.webhooks
    : [];
  if (webhooks.length !== 1) return false;

  const existing = webhooks[0];
  if (existing?.url !== webhookUrl) return false;

  const events: string[] = Array.isArray(existing?.events) ? existing.events : [];
  if (!events.includes("message")) return false;

  if (!expectedKey) {
    // Nothing to enforce; never treat a missing env key as a reason to PUT.
    return true;
  }

  const existingHmac = existing?.hmac;
  if (!existingHmac) return false;

  const existingKey = typeof existingHmac.key === "string" ? existingHmac.key.trim() : "";
  if (!existingKey) {
    // WAHA stores a key but does not necessarily return it on GET. An hmac
    // block with no readable key is assumed to be in sync; a wrong key is
    // surfaced by the webhook route's 401 log instead.
    return true;
  }

  return existingKey === expectedKey;
}

/**
 * Update webhook config of an existing session.
 * PUT /api/sessions/{session}
 * Body: { "config": { ...existingConfig, "webhooks": [...] } }
 *
 * WAHA treats the PUT body as the full new config, so the session's current
 * config (NOWEB store, metadata, proxy, ...) is sent back unchanged and only
 * the webhooks are replaced. Dropping config.noweb here would turn the store
 * off on a paired session.
 *
 * WAHA stops, updates and restarts a running session on PUT, so callers must
 * only invoke this from explicit user actions, never from status polling.
 */
export async function updateWahaSessionWebhook(
  session: string,
  webhookUrl: string,
  existingWebhook?: Record<string, any> | null,
  existingConfig?: Record<string, any> | null
): Promise<{ success: boolean; error?: string }> {
  const cleanSession = encodeURIComponent(session.trim());
  try {
    const { webhookHmacKey } = await getPlatformSettings();
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}`, {
      method: "PUT",
headers,
      body: JSON.stringify({
        config: {
          ...(existingConfig || {}),
          webhooks: [buildWebhookConfig(webhookUrl, existingWebhook, webhookHmacKey)],
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (res.ok) return { success: true };

    const data = await res.json().catch(() => null);
    const message = Array.isArray(data?.message)
      ? data.message.join("; ")
      : data?.message || `HTTP ${res.status}`;
    console.warn(`[WAHA] updateWahaSessionWebhook '${session}' failed: ${message}`);
    return { success: false, error: message };
  } catch (err: any) {
    console.warn(`[WAHA] updateWahaSessionWebhook error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

/**
 * Makes sure the webhook (URL + HMAC key) registered on a WAHA session matches
 * this app's env. Only issues a PUT when something differs, unless
 * `options.force` is set (admin "Sinkronkan": WAHA may not return the stored
 * HMAC key on GET, so a changed key cannot be detected and must be pushed).
 * Returns whether a PUT was performed (which restarts the session in WAHA).
 */
export async function syncWahaWebhookConfig(
  session: string,
  webhookUrl: string,
  sessionInfo?: any,
  options?: { force?: boolean }
): Promise<{ updated: boolean; error?: string }> {
  const cleanSession = session.trim();

  // Without an env key only the URL and "message" event are enforced; any
  // hmac block already stored on the session is passed through untouched.
  const info = sessionInfo ?? (await getWahaSession(cleanSession));
  if (!info) return { updated: false, error: "Session not found in WAHA" };

  const { webhookHmacKey } = await getPlatformSettings();
  if (!options?.force && isWahaWebhookConfigSynced(info, webhookUrl, webhookHmacKey)) {
    return { updated: false };
  }

  const existingWebhooks: any[] = Array.isArray(info?.config?.webhooks) ? info.config.webhooks : [];
  const existingWebhook = existingWebhooks[0] || null;

  console.log(`[WAHA] Webhook config sesi '${cleanSession}' berbeda dengan env. Menyinkronkan via PUT /api/sessions...`);
  const res = await updateWahaSessionWebhook(cleanSession, webhookUrl, existingWebhook, info?.config);
  return { updated: res.success, error: res.error };
}

/**
 * Pastikan session terdaftar di WAHA.
 * Jika belum terdaftar, buat sesi baru dengan:
 * POST /api/sessions
 * Body: { "name": "{{name_session}}" }
 * dan jalankan startWahaSession.
 *
 * Dengan `syncWebhook: true`, sesi yang sudah ada juga diperiksa dan webhook
 * (URL + HMAC key) disamakan dengan env lewat PUT. Jangan aktifkan dari polling
 * status karena PUT me-restart sesi yang sedang berjalan.
 */
export async function ensureWahaSession(
  session: string = DEFAULT_SESSION,
  webhookUrl?: string,
  options?: { syncWebhook?: boolean }
): Promise<{ created: boolean; webhookUpdated: boolean; info: any | null }> {
  const cleanSession = session.trim();
  let info = await getWahaSession(cleanSession);

  // Jika session belum terdaftar di WAHA (null / 404)
  if (!info) {
    console.log(`[WAHA] Sesi '${cleanSession}' belum terdaftar di WAHA. Membuat sesi via POST /api/sessions...`);
    const createRes = await createWahaSession(cleanSession, webhookUrl);
    if (createRes.success) {
      // Jalankan sesi baru agar engine aktif dan menghasilkan QR Code
      await startWahaSession(cleanSession);
      await new Promise((r) => setTimeout(r, 1200));
      info = await getWahaSession(cleanSession);
      return { created: true, webhookUpdated: false, info };
    }
    return { created: false, webhookUpdated: false, info: null };
  }

  let webhookUpdated = false;
  if (options?.syncWebhook && webhookUrl) {
    const sync = await syncWahaWebhookConfig(cleanSession, webhookUrl, info);
    webhookUpdated = sync.updated;
    if (webhookUpdated) {
      await new Promise((r) => setTimeout(r, 1500));
      info = await getWahaSession(cleanSession);
    }
  }

  return { created: false, webhookUpdated, info };
}

/**
 * 2. Get Informasi Akun Terhubung
 * GET /api/sessions/{session}/me
 */
export async function getWahaMe(session: string = DEFAULT_SESSION): Promise<any | null> {
  const cleanSession = encodeURIComponent(session.trim());
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}/me`, {
      method: "GET",
headers,
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const text = await res.text();
      if (!text || !text.trim()) return null;
      return JSON.parse(text);
    }
  } catch (err: any) {
    console.warn(`[WAHA] getWahaMe error: ${err.message}`);
  }
  return null;
}

/**
 * 3. Stop Koneksi WAHA
 * POST /api/sessions/{session}/stop
 */
export async function stopWahaSession(session: string = DEFAULT_SESSION): Promise<{ success: boolean; error?: string }> {
  const cleanSession = encodeURIComponent(session);
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}/stop`, {
      method: "POST",
headers,
      signal: AbortSignal.timeout(8000),
    });

    return { success: res.ok };
  } catch (err: any) {
    console.warn(`[WAHA] stopWahaSession error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

/**
 * Start Koneksi WAHA
 * POST /api/sessions/{session}/start or POST /api/sessions/start
 */
export async function startWahaSession(session: string = DEFAULT_SESSION): Promise<{ success: boolean; error?: string }> {
  const cleanSession = encodeURIComponent(session);
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}/start`, {
      method: "POST",
headers,
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) return { success: true };
  } catch {}

  // Fallback to POST /api/sessions/start with body { name: session }
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/start`, {
      method: "POST",
headers,
      body: JSON.stringify({ name: session }),
      signal: AbortSignal.timeout(10000),
    });
    return { success: res.ok };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Restart Koneksi WAHA
 */
export async function restartWahaSession(session: string = DEFAULT_SESSION): Promise<{ success: boolean; error?: string }> {
  const cleanSession = encodeURIComponent(session);
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}/restart`, {
      method: "POST",
headers,
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return { success: true };
  } catch {}

  // Fallback: Stop then Start
  try {
    await stopWahaSession(session);
    await new Promise((r) => setTimeout(r, 1000));
    return await startWahaSession(session);
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Delete a session from WAHA.
 * DELETE /api/sessions/{session}
 */
export async function deleteWahaSession(
  session: string
): Promise<{ success: boolean; error?: string }> {
  const cleanSession = encodeURIComponent(session.trim());
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}`, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok || res.status === 404) return { success: true };
    const data = await res.json().catch(() => null);
    return { success: false, error: data?.message || `HTTP ${res.status}` };
  } catch (err: any) {
    console.warn(`[WAHA] deleteWahaSession error: ${err.message}`);
    return { success: false, error: err.message };
  }
}

/**
 * Get Sesi Info
 * GET /api/sessions/{session}
 */
export async function getWahaSession(session: string = DEFAULT_SESSION): Promise<any | null> {
  const cleanSession = encodeURIComponent(session);
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}`, {
      method: "GET",
headers,
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      return await res.json();
    }
  } catch {}
  return null;
}

/**
 * Get All Sessions
 * GET /api/sessions?all=true
 */
export async function getAllWahaSessions(): Promise<any[]> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sessions?all=true`, {
      method: "GET",
headers,
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      return await res.json();
    }
  } catch (err: any) {
    console.warn("[WAHA] getAllWahaSessions error:", err.message);
  }
  return [];
}

/**
 * 4. Send Text Message
 * POST /api/sendText
 * Body: { "chatId": "", "text": "", "linkPreview": true, "linkPreviewHighQuality": false, "session": "" }
 */
export function extractWahaMessageId(idVal: any): string {
  if (!idVal) return `waha_${Date.now()}`;
  if (typeof idVal === "string") return idVal;
  if (typeof idVal === "object") {
    return idVal._serialized || idVal.id || JSON.stringify(idVal);
  }
  return String(idVal);
}

const GROUP_SEND_TIMEOUT_MS = 60_000;

export async function sendText(
  chatId: string,
  text: string,
  session: string = DEFAULT_SESSION,
  /** lidFallback:false — never retry to @lid (blast: one attempt, never two delivered copies). */
  opts: { lidFallback?: boolean } = {}
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const formattedChatId = formatChatId(chatId);
    // A group send makes NOWEB fetch every member's devices and hand out sender keys first;
    // in big groups that alone can take well over 12s, and the message usually still goes out.
    const isGroup = formattedChatId.endsWith("@g.us");
    const timeoutMs = isGroup ? GROUP_SEND_TIMEOUT_MS : 12000;
    const payload = {
      chatId: formattedChatId,
      text,
      linkPreview: true,
      linkPreviewHighQuality: false,
      session,
    };

    let res = await fetch(`${baseUrl}/api/sendText`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    // Fallback: If sending to @c.us failed with 500/bad request, try @lid
    if (!res.ok && opts.lidFallback !== false && formattedChatId.endsWith("@c.us")) {
      const lidCandidate = formattedChatId.replace(/@c\.us$/, "@lid");
      try {
        const retryRes = await fetch(`${baseUrl}/api/sendText`, {
          method: "POST",
          headers,
          body: JSON.stringify({ ...payload, chatId: lidCandidate }),
          signal: AbortSignal.timeout(8000),
        });
        if (retryRes.ok) {
          res = retryRes;
        }
      } catch {}
    }

    if (res.ok) {
      const data = await res.json();
      return { success: true, messageId: extractWahaMessageId(data.id) };
    }

    const errData = await res.json().catch(() => ({}));
    return {
      success: false,
      error: errData.message || res.statusText || "Gagal mengirim pesan via WAHA",
    };
  } catch (err: any) {
    const isTimeout = err.name === "TimeoutError" || err.message?.includes("timeout");
    console.warn(`[WAHA] sendText error for ${chatId}:`, err.message);
    const isGroup = formatChatId(chatId).endsWith("@g.us");
    return {
      success: false,
      error: isTimeout
        ? isGroup
          ? `Timeout: WAHA belum merespons dalam ${GROUP_SEND_TIMEOUT_MS / 1000} detik. Pesan mungkin tetap terkirim; cek grup sebelum mengirim ulang.`
          : "Timeout: Gateway WAHA tidak merespons. Pastikan sesi WhatsApp terhubung."
        : `Gagal mengirim pesan: ${err.message}`,
    };
  }
}

/**
 * Checks whether a phone number is registered on WhatsApp.
 * GET /api/contacts/check-exists?phone=&session=
 * Unsupported engine / network error → { supported: false, exists: true } so callers skip the check
 * instead of failing the send.
 */
export async function checkNumberExists(
  phone: string,
  session: string = DEFAULT_SESSION
): Promise<{ supported: boolean; exists: boolean; chatId?: string }> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const qs = new URLSearchParams({ phone, session });
    const res = await fetch(`${baseUrl}/api/contacts/check-exists?${qs.toString()}`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { supported: false, exists: true };
    const data = await res.json();
    if (typeof data?.numberExists !== "boolean") return { supported: false, exists: true };
    return {
      supported: true,
      exists: data.numberExists,
      ...(data.chatId ? { chatId: String(data.chatId) } : {}),
    };
  } catch (err: any) {
    console.warn(`[WAHA] checkNumberExists error for ${phone}:`, err.message);
    return { supported: false, exists: true };
  }
}

/**
 * Sends an image with caption. POST /api/sendImage (WAHA Plus).
 * No @lid retry: a blast must never risk delivering the same message twice.
 */
export async function sendImage(
  chatId: string,
  file: { mimetype: string; filename: string; data: string },
  caption: string,
  session: string = DEFAULT_SESSION
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/sendImage`, {
      method: "POST",
      headers,
      body: JSON.stringify({ session, chatId: formatChatId(chatId), file, caption }),
      signal: AbortSignal.timeout(30000),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return { success: true, messageId: extractWahaMessageId(data.id) };
    }
    const errData = await res.json().catch(() => ({}));
    return {
      success: false,
      error: errData.message || res.statusText || "Gagal mengirim gambar via WAHA",
    };
  } catch (err: any) {
    const isTimeout = err.name === "TimeoutError" || err.message?.includes("timeout");
    return {
      success: false,
      error: isTimeout
        ? "Timeout: Gateway WAHA tidak merespons saat mengirim gambar."
        : `Gagal mengirim gambar: ${err.message}`,
    };
  }
}

/**
 * Detects the WAHA edition (CORE/PLUS) and engine.
 * GET /api/server/version, falling back to GET /api/version.
 */
export async function getServerVersion(): Promise<{
  tier: "CORE" | "PLUS" | null;
  engine: string | null;
  version: string | null;
}> {
  const empty = { tier: null, engine: null, version: null };
  let baseUrl: string;
  let headers: Record<string, string>;
  try {
    ({ baseUrl, headers } = await getWahaConnection());
  } catch {
    return empty;
  }
  for (const path of ["/api/server/version", "/api/version"]) {
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const tierRaw = String(data?.tier ?? "").toUpperCase();
      return {
        tier: tierRaw === "PLUS" || tierRaw === "CORE" ? tierRaw : null,
        engine: data?.engine ? String(data.engine) : null,
        version: data?.version ? String(data.version) : null,
      };
    } catch (err: any) {
      console.warn(`[WAHA] getServerVersion ${path} error:`, err.message);
    }
  }
  return empty;
}

/**
 * 5. Send Seen (Centang Biru)
 * POST /api/sendSeen
 * Body: { "chatId": "", "messageIds": [""], "participant": null, "session": "default" }
 */
export async function sendSeen(
  chatId: string,
  messageId?: string,
  session: string = DEFAULT_SESSION
): Promise<{ success: boolean; error?: string }> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const formattedChatId = formatChatId(chatId);
    const payload = {
      chatId: formattedChatId,
      messageIds: messageId ? [messageId] : [],
      participant: null,
      session,
    };

    const res = await fetch(`${baseUrl}/api/sendSeen`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    return { success: res.ok };
  } catch (err: any) {
    console.warn(`[WAHA] sendSeen fallback for ${chatId}:`, err.message);
    return { success: false, error: err.message };
  }
}

/**
 * 6. Send Typing Status
 * POST /api/startTyping
 * Body: { "chatId": "", "session": "default" }
 */
export async function startTyping(
  chatId: string,
  session: string = DEFAULT_SESSION
): Promise<{ success: boolean; error?: string }> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const payload = {
      chatId: formatChatId(chatId),
      session,
    };

    const res = await fetch(`${baseUrl}/api/startTyping`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    return { success: res.ok };
  } catch (err: any) {
    console.warn(`[WAHA] startTyping error for ${chatId}:`, err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Stop Typing Status
 * POST /api/stopTyping
 * Body: { "chatId": "", "session": "default" }
 */
export async function stopTyping(
  chatId: string,
  session: string = DEFAULT_SESSION
): Promise<{ success: boolean; error?: string }> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const payload = {
      chatId: formatChatId(chatId),
      session,
    };

    const res = await fetch(`${baseUrl}/api/stopTyping`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    return { success: res.ok };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * One page of the session's chats, newest first.
 * GET /api/{session}/chats/overview?limit=&offset= (id, name, lastMessage),
 * falling back to GET /api/{session}/chats on WAHA versions without overview.
 * NOWEB answers with an error unless the session's store is enabled.
 */
export async function getWahaChats(
  session: string,
  page: { limit: number; offset: number },
): Promise<{ ok: true; chats: any[] } | { ok: false; status: number; error: string }> {
  const cleanSession = encodeURIComponent(session.trim());
  const qs = `limit=${page.limit}&offset=${page.offset}`;
  const urls = [
    `/api/${cleanSession}/chats/overview?${qs}`,
    `/api/${cleanSession}/chats?${qs}&sortBy=messageTimestamp&sortOrder=desc`,
  ];
  let last: { ok: false; status: number; error: string } = { ok: false, status: 0, error: "WAHA tidak merespons" };
  try {
    const { baseUrl, headers } = await getWahaConnection();
    for (const path of urls) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        return { ok: true, chats: Array.isArray(data) ? data : [] };
      }
      const data = await res.json().catch(() => null);
      const message = Array.isArray(data?.message) ? data.message.join("; ") : data?.message;
      last = { ok: false, status: res.status, error: message || `HTTP ${res.status}` };
      if (res.status !== 404) break;
    }
  } catch (err: any) {
    last = { ok: false, status: 0, error: err.message };
  }
  console.warn(`[WAHA] getWahaChats '${session}' gagal: ${last.error}`);
  return last;
}

/**
 * One page of the session's LID -> phone number mappings.
 * GET /api/{session}/lids?limit=&offset= -> [{ lid: "123@lid", pn: "628..@c.us" | null }]
 */
export async function getWahaLidMappings(
  session: string,
  page: { limit: number; offset: number },
): Promise<Array<{ lid: string; pn: string | null }> | null> {
  const cleanSession = encodeURIComponent(session.trim());
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const res = await fetch(`${baseUrl}/api/${cleanSession}/lids?limit=${page.limit}&offset=${page.offset}`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return Array.isArray(data) ? data : null;
  } catch (err: any) {
    console.warn(`[WAHA] getWahaLidMappings '${session}' error: ${err.message}`);
    return null;
  }
}

/**
 * Helper to ensure standard WhatsApp chatId format (628xxx@c.us or xxx@lid)
 */
export function formatChatId(phoneOrChatId: string): string {
  if (!phoneOrChatId) return "";
  let clean = phoneOrChatId.trim();

  // Strip multi-device suffix like :0@s.whatsapp.net or :1@c.us
  clean = clean.replace(/:\d+@/, "@");

  if (clean.includes("@")) {
    // Standardize @s.whatsapp.net to @c.us
    if (clean.endsWith("@s.whatsapp.net")) {
      return clean.replace(/@s\.whatsapp\.net$/, "@c.us");
    }
    return clean;
  }

  const digits = clean.replace(/[^0-9]/g, "");
  return `${digits}@c.us`;
}

/**
 * Helper to check if a phone string is a WhatsApp LID (@lid) vs real phone number
 */
export function isWhatsAppLid(num: string | null | undefined): boolean {
  if (!num) return false;
  const clean = num.replace(/[^0-9]/g, "");
  if (num.toLowerCase().includes("@lid")) return true;
  // Indonesian standard phone numbers: 628... or 08... (10 to 13 digits)
  if (clean.startsWith("628") || clean.startsWith("08")) {
    return clean.length > 13;
  }
  // Generic WhatsApp LIDs are 14-16 digits
  return clean.length >= 14;
}

/**
 * 7. Resolve real phone number from WhatsApp LID (@lid)
 * GET /api/{session}/lids/{lid} (fallback /api/sessions/{session}/lids/{lid})
 */
export async function getPhoneNumberFromLid(
  lid: string,
  session: string = DEFAULT_SESSION
): Promise<{ phoneNumber?: string; name?: string; pushName?: string; raw?: any } | null> {
  const cleanLid = encodeURIComponent(lid.replace(/[^0-9]/g, ""));
  const cleanSession = encodeURIComponent(session.trim());
  const { baseUrl, headers } = await getWahaConnection();

  // 1. Try GET /api/{session}/lids/{lid}
  try {
    const res = await fetch(`${baseUrl}/api/${cleanSession}/lids/${cleanLid}`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data = await res.json();
      const resolvedPhone =
        data.phoneNumber ||
        data.phone ||
        data.pn ||
        (typeof data.id === "string" && data.id.includes("@c.us") ? data.id.split("@")[0] : null) ||
        (typeof data.id === "object" && data.id?.user ? data.id.user : null) ||
        data.number;

      if (resolvedPhone) {
        return {
          phoneNumber: String(resolvedPhone).replace(/[^0-9]/g, ""),
          name: data.name || data.pushName,
          pushName: data.pushName,
          raw: data,
        };
      }
    }
  } catch (err: any) {
    console.warn(`[WAHA] getPhoneNumberFromLid error for ${lid}:`, err.message);
  }

  // 2. Fallback GET /api/sessions/{session}/lids/{lid}
  try {
    const res = await fetch(`${baseUrl}/api/sessions/${cleanSession}/lids/${cleanLid}`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data = await res.json();
      const resolvedPhone =
        data.phoneNumber ||
        data.phone ||
        data.pn ||
        (typeof data.id === "string" && data.id.includes("@c.us") ? data.id.split("@")[0] : null) ||
        (typeof data.id === "object" && data.id?.user ? data.id.user : null) ||
        data.number;

      if (resolvedPhone) {
        return {
          phoneNumber: String(resolvedPhone).replace(/[^0-9]/g, ""),
          name: data.name || data.pushName,
          pushName: data.pushName,
          raw: data,
        };
      }
    }
  } catch {}

  // 3. Fallback GET /api/contacts?session={session}&contactId={lid}@lid
  try {
    const res = await fetch(`${baseUrl}/api/contacts?session=${cleanSession}&contactId=${cleanLid}@lid`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data = await res.json();
      const resolvedPhone =
        data.phoneNumber ||
        data.phone ||
        data.pn ||
        (typeof data.id === "string" && data.id.includes("@c.us") ? data.id.split("@")[0] : null) ||
        (typeof data.id === "object" && data.id?.user ? data.id.user : null);

      if (resolvedPhone) {
        return {
          phoneNumber: String(resolvedPhone).replace(/[^0-9]/g, ""),
          name: data.name || data.pushName,
          pushName: data.pushName,
          raw: data,
        };
      }
    }
  } catch {}

  return null;
}

export interface WahaGroupItem {
  id: string;
  name: string;
  participantsCount?: number;
  pictureUrl?: string | null;
  desc?: string | null;
  isCommunity?: boolean;
  announce?: boolean;
}

export interface GetWahaGroupsOptions {
  limit?: number;
  offset?: number;
  sortOrder?: "asc" | "desc";
  excludeParticipants?: boolean;
}

/**
 * 8. Fetch WhatsApp Groups for a session
 * Uses GET /api/{session}/groups with pagination (limit, offset, sortOrder) and excludeParticipants
 */
export async function getWahaGroups(
  session: string = DEFAULT_SESSION,
  options?: GetWahaGroupsOptions
): Promise<{ success: boolean; groups: WahaGroupItem[]; error?: string; rawStatus?: string; total?: number }> {
  try {
    const { baseUrl, headers } = await getWahaConnection();
    const cleanSession = encodeURIComponent(session || DEFAULT_SESSION);

    // Build URL with query parameters
    const url = new URL(`${baseUrl}/api/${cleanSession}/groups`);
    if (options?.limit !== undefined) url.searchParams.set("limit", String(options.limit));
    if (options?.offset !== undefined) url.searchParams.set("offset", String(options.offset));
    if (options?.sortOrder) url.searchParams.set("sortOrder", options.sortOrder);
    
    // Always exclude participants by default to keep response lightweight
    if (options?.excludeParticipants !== false) {
      url.searchParams.set("excludeParticipants", "true");
    }

    console.log(`[WAHA] Fetching groups from: ${url.toString()}`);

    const res = await fetch(url.toString(), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(15000),
    });

    const bodyText = await res.text();
    let bodyJson: any = null;
    try {
      bodyJson = JSON.parse(bodyText);
    } catch {}

    if (res.ok) {
      // WAHA can return either an Array of groups or a Dictionary object keyed by JID
      let rawList: any[] = [];
      if (Array.isArray(bodyJson)) {
        rawList = bodyJson;
      } else if (bodyJson && typeof bodyJson === "object") {
        rawList = Object.values(bodyJson);
      }

      const groups: WahaGroupItem[] = rawList.map((g: any) => {
        const rawId = typeof g.id === "object" ? g.id?._serialized || g.id?.user : g.id;
        const id = String(rawId || "").includes("@") ? String(rawId) : `${rawId}@g.us`;
        const name = g.subject || g.name || "Grup WhatsApp";

        // Size / participants count (without loading heavy participants array)
        const participantsCount =
          typeof g.size === "number"
            ? g.size
            : Array.isArray(g.participants)
            ? g.participants.length
            : typeof g.participantsCount === "number"
            ? g.participantsCount
            : undefined;

        return {
          id,
          name,
          participantsCount,
          pictureUrl: g.picture || g.pictureUrl || null,
          desc: g.desc || null,
          isCommunity: Boolean(g.isCommunity),
          announce: Boolean(g.announce),
        };
      });

      return { success: true, groups, total: groups.length };
    }

    // Handle Unprocessable Entity (e.g. Session FAILED or SCAN_QR)
    const errorMsg =
      bodyJson?.error ||
      bodyJson?.message ||
      `Gateway merespons HTTP ${res.status}: ${res.statusText}`;

    const sessionStatus = bodyJson?.status;
    const hint = sessionStatus
      ? `Sesi '${session}' di WAHA berstatus ${sessionStatus}. Gateway membutuhkan status WORKING. Silakan buka menu WA Gateway untuk scan QR atau hubungkan sesi.`
      : errorMsg;

    return {
      success: false,
      groups: [],
      error: hint,
      rawStatus: sessionStatus || String(res.status),
    };
  } catch (err: any) {
    console.error("[WAHA] getWahaGroups error:", err);
    return {
      success: false,
      groups: [],
      error: err.message || "Gagal menghubungi WhatsApp Gateway",
    };
  }
}




