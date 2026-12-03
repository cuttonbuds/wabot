"use client";

import { useEffect, useState } from "react";
import { Save, Dices, Trash2, RefreshCw, AlertTriangle } from "lucide-react";
import {
  CARD_CLASS,
  Feedback,
  INPUT_CLASS,
  LABEL_CLASS,
  PRIMARY_BTN,
  SECONDARY_BTN,
  SecretInput,
  readError,
  type PublicSettings,
} from "@/components/admin/ui";

interface SyncResult {
  session: string;
  ownerBusinessName: string | null;
  updated: boolean;
  error?: string;
}

type Notice = { success: boolean; text: string } | null;

function normalizeUrl(v: string | null | undefined): string {
  return (v ?? "").trim().replace(/\/+$/, "");
}

function randomHexKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export default function AdminWebhookPage() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [hmac, setHmac] = useState("");
  const [clearHmac, setClearHmac] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [results, setResults] = useState<SyncResult[] | null>(null);

  const apply = (data: PublicSettings) => {
    setSettings(data);
    setBaseUrl(data.webhookBaseUrl ?? "");
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/settings", { cache: "no-store" });
        if (!res.ok) {
          setNotice({ success: false, text: await readError(res, "Gagal memuat pengaturan.") });
          return;
        }
        apply(await res.json());
      } catch {
        setNotice({ success: false, text: "Gagal memuat pengaturan." });
      }
    })();
  }, []);

  const keyChanging = clearHmac || hmac.trim() !== "";
  const urlChanging =
    !!settings && normalizeUrl(baseUrl) !== normalizeUrl(settings.webhookBaseUrl);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    let shouldSync = false;
    try {
      const body: Record<string, string | null> = { webhookBaseUrl: baseUrl };
      if (clearHmac) body.webhookHmacKey = null;
      else if (hmac.trim()) body.webhookHmacKey = hmac.trim();
      const previousUrl = normalizeUrl(settings?.webhookBaseUrl);
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setNotice({ success: false, text: await readError(res, "Gagal menyimpan pengaturan.") });
        return;
      }
      const saved: PublicSettings = await res.json();
      apply(saved);
      setHmac("");
      setClearHmac(false);
      // A new/removed HMAC key or a new base URL must reach WAHA right away,
      // otherwise inbound messages are rejected until someone syncs.
      shouldSync = "webhookHmacKey" in body || normalizeUrl(saved.webhookBaseUrl) !== previousUrl;
      setNotice({
        success: true,
        text: shouldSync
          ? "Pengaturan webhook disimpan. Menyinkronkan ke semua sesi…"
          : "Pengaturan webhook berhasil disimpan.",
      });
    } catch {
      setNotice({ success: false, text: "Gagal menyimpan pengaturan." });
    } finally {
      setSaving(false);
    }
    if (shouldSync) {
      const ok = await runSync();
      setNotice(
        ok
          ? { success: true, text: "Pengaturan webhook disimpan dan disinkronkan ke semua sesi. Lihat hasil di bawah." }
          : {
              success: false,
              text: "Pengaturan disimpan, tetapi sinkronisasi gagal. Tekan \"Sinkronkan ke semua sesi\" untuk mencoba lagi.",
            },
      );
    }
  };

  /** Returns true when the sync request itself succeeded (per-session errors are shown in the table). */
  const runSync = async (): Promise<boolean> => {
    setSyncing(true);
    setSyncError(null);
    setResults(null);
    try {
      const res = await fetch("/api/admin/webhook/sync", { method: "POST" });
      if (!res.ok) {
        setSyncError(await readError(res, "Gagal menyinkronkan sesi."));
        return false;
      }
      const data = await res.json();
      setResults(Array.isArray(data.results) ? data.results : []);
      return true;
    } catch {
      setSyncError("Gagal menyinkronkan sesi.");
      return false;
    } finally {
      setSyncing(false);
    }
  };

  const handleSync = () => {
    void runSync();
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSave} className={`${CARD_CLASS} space-y-3`}>
        <div className="text-[14px] font-semibold">Pengaturan Webhook</div>
        <div>
          <label className={LABEL_CLASS} htmlFor="wh-base">Base URL webhook</label>
          <input
            id="wh-base"
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            className={INPUT_CLASS}
            placeholder="https://contoh.com"
          />
          <p className="text-[11.5px] text-[#999999] mt-1">
            Menampilkan nilai yang sedang berlaku (dari pengaturan ini, atau dari env bila belum
            diatur). Menyimpan akan menetapkan nilai ini; kosongkan lalu simpan untuk kembali ke env
            (WEBHOOK_BASE_URL / APP_URL) atau host dari request.
          </p>
        </div>
        <div>
          <label className={LABEL_CLASS}>HMAC key</label>
          <SecretInput
            value={hmac}
            onChange={(v) => {
              setHmac(v);
              setClearHmac(false);
            }}
            masked={settings?.webhookHmacKey ?? null}
            hasValue={!!settings?.hasWebhookHmacKey && !clearHmac}
          />
          <div className="flex gap-2 mt-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setHmac(randomHexKey());
                setClearHmac(false);
              }}
              className={SECONDARY_BTN}
            >
              <Dices className="w-4 h-4" />
              Buat key acak
            </button>
            <button
              type="button"
              onClick={() => {
                setHmac("");
                setClearHmac(true);
              }}
              disabled={!settings?.hasWebhookHmacKey}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-rose-600 bg-white border border-rose-200 rounded-[10px] hover:bg-rose-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" />
              Hapus key
            </button>
          </div>
          {clearHmac && (
            <p className="text-[11.5px] text-rose-600 mt-1">HMAC key akan dihapus saat Anda menekan Simpan.</p>
          )}
          {hmac && (
            <p className="text-[11.5px] text-[#666666] mt-1">
              Key baru terisi ({hmac.length} karakter). Tekan Simpan untuk menerapkan.
            </p>
          )}
        </div>
        {(keyChanging || urlChanging) && (
          <div className="p-3 rounded-[10px] border border-amber-200 bg-amber-50 text-amber-800 text-[12.5px] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Semua sesi akan di-restart dan pesan masuk ditolak sampai sinkronisasi selesai. Setelah
              disimpan, sinkronisasi ke semua sesi dijalankan otomatis.
            </span>
          </div>
        )}
        {notice && <Feedback success={notice.success} text={notice.text} />}
        <div className="flex justify-end">
          <button type="submit" disabled={saving || syncing || !settings} className={PRIMARY_BTN}>
            <Save className="w-4 h-4" />
            {saving ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      </form>

      <div className={`${CARD_CLASS} space-y-3`}>
        <div className="text-[14px] font-semibold">Sinkronisasi Sesi</div>
        <div className="p-3 rounded-[10px] border border-amber-200 bg-amber-50 text-amber-800 text-[12.5px] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Sinkronisasi mengirim ulang konfigurasi webhook (URL + HMAC key) ke semua sesi milik user
            aktif dan me-restart sesi tersebut.
          </span>
        </div>
        <button type="button" onClick={handleSync} disabled={syncing || saving} className={SECONDARY_BTN}>
          <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Menyinkronkan…" : "Sinkronkan ke semua sesi"}
        </button>
        {syncError && <Feedback success={false} text={syncError} />}
        {results && (
          <div className="border border-[#e8e8eb] rounded-[10px] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] min-w-[520px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-[#666666] bg-[#f6f6f7] border-b border-[#e8e8eb]">
                    <th className="px-4 py-2.5 font-medium">Sesi</th>
                    <th className="px-4 py-2.5 font-medium">Pemilik</th>
                    <th className="px-4 py-2.5 font-medium">Hasil</th>
                  </tr>
                </thead>
                <tbody>
                  {results.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-[#999999]">
                        Tidak ada sesi untuk disinkronkan.
                      </td>
                    </tr>
                  )}
                  {results.map((r) => (
                    <tr key={r.session} className="border-b border-[#e8e8eb] last:border-0">
                      <td className="px-4 py-3 font-mono text-[12px]">{r.session}</td>
                      <td className="px-4 py-3 text-[#666666]">{r.ownerBusinessName ?? "-"}</td>
                      <td className="px-4 py-3">
                        {r.error ? (
                          <span className="text-rose-700">✗ {r.error}</span>
                        ) : r.updated ? (
                          <span className="text-emerald-700">✓ diperbarui</span>
                        ) : (
                          <span className="text-[#666666]">sudah sinkron</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
