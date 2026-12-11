"use client";

import { useEffect, useState } from "react";
import { AlertCircle, BellRing, CheckCircle2, Save, Send } from "lucide-react";

const INPUT_CLASS =
  "w-full px-3 py-2 text-[13px] bg-[#f6f6f7] border border-[#e8e8eb] rounded-[10px] text-[#1b1b20] focus:outline-none focus:border-[#0066ff]";

type Notice = { success: boolean; text: string } | null;

/** Kartu pengaturan nomor WA yang dikabari saat AI menyerahkan chat ke manusia. */
export default function HandoffNotifyCard() {
  const [phone, setPhone] = useState("");
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/settings/notifications");
        if (res.ok) {
          const data = await res.json();
          setSavedPhone(data.handoffNotifyPhone);
          setPhone(data.handoffNotifyPhone ?? "");
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/settings/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handoffNotifyPhone: phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ success: false, text: data.error || "Gagal menyimpan nomor." });
        return;
      }
      setSavedPhone(data.handoffNotifyPhone);
      setPhone(data.handoffNotifyPhone ?? "");
      setNotice({
        success: true,
        text: data.handoffNotifyPhone ? "Nomor notifikasi tersimpan." : "Notifikasi dimatikan.",
      });
    } catch {
      setNotice({ success: false, text: "Gagal menyimpan nomor. Periksa koneksi Anda." });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setNotice(null);
    try {
      const res = await fetch("/api/settings/notifications", { method: "POST" });
      const data = await res.json();
      setNotice(
        res.ok
          ? { success: true, text: "Pesan tes terkirim. Cek WhatsApp di nomor tersebut." }
          : { success: false, text: data.error || "Gagal mengirim pesan tes." },
      );
    } catch {
      setNotice({ success: false, text: "Gagal mengirim pesan tes. Periksa koneksi Anda." });
    } finally {
      setTesting(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="card-rounded p-4 sm:p-5 space-y-4">
      <div className="pb-3 border-b border-[#f0f0f3] flex items-start gap-2">
        <BellRing className="w-4 h-4 text-[#0066ff] shrink-0 mt-1" />
        <div>
          <h2 className="text-[15px] font-semibold text-[#1b1b20]">Notifikasi Handoff</h2>
          <p className="text-[12px] text-[#666666]">
            Kabari nomor ini lewat WhatsApp saat customer minta bicara dengan CS
          </p>
        </div>
      </div>

      <div className="p-3 rounded-[12px] bg-amber-50 border border-amber-200 text-amber-900 text-[12px] flex items-start gap-2">
        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <span>
          Gunakan nomor yang berbeda dari nomor bot. Kalau sama, pesan masuk sebagai pesan ke diri sendiri dan HP
          tidak berbunyi.
        </span>
      </div>

      {loading ? (
        <div className="h-10 rounded-[8px] bg-[#f6f6f7] animate-pulse" />
      ) : (
        <>
          <div>
            <label className="text-[12px] font-medium text-[#666666] block mb-1">
              Nomor WhatsApp notifikasi (kosongkan untuk mematikan)
            </label>
            <input
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="081234567890"
              className={INPUT_CLASS}
            />
          </div>

          {notice && (
            <div
              className={`p-3 rounded-[12px] border text-[12px] flex items-start gap-2 ${
                notice.success
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-rose-50 text-rose-800 border-rose-200"
              }`}
            >
              {notice.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="btn-primary flex-1 !py-2 !text-[13px]">
              <Save className="w-4 h-4" />
              <span>{saving ? "Menyimpan…" : "Simpan"}</span>
            </button>
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || !savedPhone}
              title={savedPhone ? undefined : "Simpan nomor dulu"}
              className="btn-secondary flex-1 !py-2 !text-[13px]"
            >
              <Send className="w-4 h-4" />
              <span>{testing ? "Mengirim…" : "Kirim Tes"}</span>
            </button>
          </div>
        </>
      )}
    </form>
  );
}
