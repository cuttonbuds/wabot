"use client";

import { ShieldCheck } from "lucide-react";
import { estimateFinish, parseHHMM } from "@/lib/blast/schedule";
import { formatDateTime, INPUT_CLASS, LABEL_CLASS } from "./ui";

export type BlastSettings = {
  delayMinMin: number;
  delayMaxMin: number;
  windowStart: string;
  windowEnd: string;
  dailyLimit: number;
};

export function settingsError(s: BlastSettings): string | null {
  if (!Number.isInteger(s.delayMinMin) || !Number.isInteger(s.delayMaxMin)) return "Jeda harus bilangan bulat (menit).";
  if (s.delayMinMin < 1 || s.delayMaxMin > 30) return "Jeda harus antara 1–30 menit.";
  if (s.delayMinMin > s.delayMaxMin) return "Jeda minimum tidak boleh melebihi maksimum.";
  const a = parseHHMM(s.windowStart);
  const b = parseHHMM(s.windowEnd);
  if (a === null || b === null || a >= b) return "Jam mulai harus lebih awal dari jam selesai.";
  if (!Number.isInteger(s.dailyLimit) || s.dailyLimit < 1 || s.dailyLimit > 500) return "Batas harian harus 1–500.";
  return null;
}

export default function SettingsStep({
  settings,
  setSettings,
  recipientCount,
  title,
  hasImage,
}: {
  settings: BlastSettings;
  setSettings: (s: BlastSettings) => void;
  recipientCount: number;
  title: string;
  hasImage: boolean;
}) {
  const set = <K extends keyof BlastSettings>(k: K, v: BlastSettings[K]) => setSettings({ ...settings, [k]: v });
  const err = settingsError(settings);
  const eta =
    !err && recipientCount > 0
      ? estimateFinish({
          remaining: recipientCount,
          delayMinSec: settings.delayMinMin * 60,
          delayMaxSec: settings.delayMaxMin * 60,
          windowStart: settings.windowStart,
          windowEnd: settings.windowEnd,
          dailyLimit: settings.dailyLimit,
          sentToday: 0,
          now: new Date(),
        })
      : null;

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-[12px] bg-emerald-50 border border-emerald-100 text-[12.5px] text-emerald-900 flex gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          Anti-banned: jeda acak di antara minimum–maksimum, hanya kirim di jam kirim (WIB), dibatasi per hari,
          simulasi mengetik, cek nomor terdaftar, dan berhenti otomatis bila 5 pesan berturut-turut gagal.
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className={LABEL_CLASS}>Jeda minimum (menit)</label>
          <input type="number" min={1} max={30} value={settings.delayMinMin} onChange={(e) => set("delayMinMin", Number(e.target.value))} className={INPUT_CLASS} />
        </div>
        <div>
          <label className={LABEL_CLASS}>Jeda maksimum (menit)</label>
          <input type="number" min={1} max={30} value={settings.delayMaxMin} onChange={(e) => set("delayMaxMin", Number(e.target.value))} className={INPUT_CLASS} />
        </div>
        <div>
          <label className={LABEL_CLASS}>Jam mulai (WIB)</label>
          <input type="time" value={settings.windowStart} onChange={(e) => set("windowStart", e.target.value)} className={INPUT_CLASS} />
        </div>
        <div>
          <label className={LABEL_CLASS}>Jam selesai (WIB)</label>
          <input type="time" value={settings.windowEnd} onChange={(e) => set("windowEnd", e.target.value)} className={INPUT_CLASS} />
        </div>
        <div>
          <label className={LABEL_CLASS}>Batas pesan per hari</label>
          <input type="number" min={1} max={500} value={settings.dailyLimit} onChange={(e) => set("dailyLimit", Number(e.target.value))} className={INPUT_CLASS} />
        </div>
      </div>
      {err && <p className="text-[13px] text-red-600">{err}</p>}

      <div className="p-4 rounded-[12px] bg-[#f6f6f7] text-[13px] text-[#1b1b20] space-y-1">
        <p><span className="text-[#666666]">Kampanye:</span> {title.trim() || "(tanpa judul)"}</p>
        <p><span className="text-[#666666]">Penerima:</span> <b className="tabular-nums">{recipientCount}</b> nomor{hasImage ? " · dengan gambar" : ""}</p>
        <p>
          <span className="text-[#666666]">Perkiraan selesai:</span>{" "}
          {eta ? formatDateTime(eta.toISOString()) : "-"}{" "}
          <span className="text-[#999999]">(perkiraan kasar)</span>
        </p>
        <p className="text-[12px] text-[#666666]">
          Balasan penerima otomatis dilayani bot AI. Nomor baru disimpan ke Leads CRM.
        </p>
      </div>
    </div>
  );
}
