"use client";

import { useCallback, useEffect, useState } from "react";
import { Plug, Save, RefreshCw } from "lucide-react";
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

interface SessionRow {
  name: string;
  status: string;
  ownerBusinessName: string | null;
  ownerEmail: string | null;
}

type Notice = { success: boolean; text: string } | null;

export default function AdminServerPage() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [url, setUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/server/sessions", { cache: "no-store" });
      if (!res.ok) {
        setSessionsError(await readError(res, "Gagal memuat sesi."));
        return;
      }
      const data = await res.json();
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch {
      setSessionsError("Gagal memuat sesi.");
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/settings", { cache: "no-store" });
        if (!res.ok) {
          setNotice({ success: false, text: await readError(res, "Gagal memuat pengaturan.") });
          return;
        }
        const data: PublicSettings = await res.json();
        setSettings(data);
        setUrl(data.wahaBaseUrl);
      } catch {
        setNotice({ success: false, text: "Gagal memuat pengaturan." });
      }
      await loadSessions();
    })();
  }, [loadSessions]);

  const refreshSessions = () => {
    setSessionsLoading(true);
    setSessionsError(null);
    loadSessions();
  };

  const handleTest = async () => {
    setTesting(true);
    setNotice(null);
    try {
      const body: Record<string, string> = { wahaBaseUrl: url };
      if (apiKey.trim()) body.wahaApiKey = apiKey.trim();
      const res = await fetch("/api/admin/server/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        setNotice({ success: true, text: "Koneksi ke server WAHA berhasil." });
      } else {
        setNotice({ success: false, text: data?.error || "Tes koneksi gagal." });
      }
    } catch {
      setNotice({ success: false, text: "Tes koneksi gagal." });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const body: Record<string, string> = { wahaBaseUrl: url };
      if (apiKey.trim()) body.wahaApiKey = apiKey.trim();
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setNotice({ success: false, text: await readError(res, "Gagal menyimpan pengaturan.") });
        return;
      }
      const data: PublicSettings = await res.json();
      setSettings(data);
      setUrl(data.wahaBaseUrl);
      setApiKey("");
      setNotice({ success: true, text: "Pengaturan server berhasil disimpan." });
      refreshSessions();
    } catch {
      setNotice({ success: false, text: "Gagal menyimpan pengaturan." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSave} className={`${CARD_CLASS} space-y-3`}>
        <div className="text-[14px] font-semibold">Server WAHA</div>
        <div>
          <label className={LABEL_CLASS} htmlFor="waha-url">URL server WAHA</label>
          <input
            id="waha-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className={INPUT_CLASS}
            placeholder="http://localhost:3000"
          />
          <p className="text-[11.5px] text-[#999999] mt-1">
            Menampilkan nilai yang sedang berlaku (dari pengaturan ini, atau dari env bila belum
            diatur). Menyimpan akan menetapkan nilai ini; kosongkan lalu simpan untuk kembali ke env
            WAHA_BASE_URL atau default.
          </p>
        </div>
        <div>
          <label className={LABEL_CLASS}>API key WAHA</label>
          <SecretInput
            value={apiKey}
            onChange={setApiKey}
            masked={settings?.wahaApiKey ?? null}
            hasValue={!!settings?.hasWahaApiKey}
          />
        </div>
        {notice && <Feedback success={notice.success} text={notice.text} />}
        <div className="flex gap-2 justify-end flex-wrap">
          <button type="button" onClick={handleTest} disabled={testing} className={SECONDARY_BTN}>
            <Plug className="w-4 h-4" />
            {testing ? "Menguji…" : "Tes Koneksi"}
          </button>
          <button type="submit" disabled={saving || !settings} className={PRIMARY_BTN}>
            <Save className="w-4 h-4" />
            {saving ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      </form>

      <div className="bg-white border border-[#e8e8eb] rounded-[12px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#e8e8eb] flex items-center justify-between gap-2">
          <div className="text-[14px] font-semibold">Sesi Berjalan</div>
          <button type="button" onClick={refreshSessions} disabled={sessionsLoading} className={SECONDARY_BTN}>
            <RefreshCw className={`w-4 h-4 ${sessionsLoading ? "animate-spin" : ""}`} />
            Muat Ulang
          </button>
        </div>
        {sessionsError && (
          <div className="p-3">
            <Feedback success={false} text={sessionsError} />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[560px]">
            <thead>
              <tr className="text-left text-[11.5px] text-[#666666] bg-[#f6f6f7] border-b border-[#e8e8eb]">
                <th className="px-4 py-2.5 font-medium">Nama Sesi</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Pemilik</th>
              </tr>
            </thead>
            <tbody>
              {!sessionsLoading && sessions.length === 0 && !sessionsError && (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-[#999999]">
                    Tidak ada sesi berjalan.
                  </td>
                </tr>
              )}
              {sessions.map((s) => (
                <tr key={s.name} className="border-b border-[#e8e8eb] last:border-0">
                  <td className="px-4 py-3 font-mono text-[12px]">{s.name}</td>
                  <td className="px-4 py-3">{s.status}</td>
                  <td className="px-4 py-3 text-[#666666]">
                    {s.ownerBusinessName || s.ownerEmail ? (
                      <>
                        <span className="text-[#1b1b20] font-medium">{s.ownerBusinessName ?? "-"}</span>
                        {s.ownerEmail && <span className="block text-[12px]">{s.ownerEmail}</span>}
                      </>
                    ) : (
                      "Tanpa pemilik"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
