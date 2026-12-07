"use client";

import { useState } from "react";
import { AlertTriangle, Ban, Pause, Play } from "lucide-react";
import { CampaignBadge, formatDateTime, formatRelative, ProgressBar } from "./ui";

export type CampaignDetail = {
  campaign: {
    id: number;
    title: string;
    status: string;
    pauseReason: string | null;
    hasImage: boolean;
    message: string;
    delayMinSec: number;
    delayMaxSec: number;
    windowStart: string;
    windowEnd: string;
    dailyLimit: number;
    totalCount: number;
    sentCount: number;
    failedCount: number;
    nextSendAt: string;
    createdAt: string;
    finishedAt: string | null;
  };
  counts: { pending: number; sent: number; failed: number };
  sentToday: number;
  estimatedFinish: string | null;
  recipients: {
    id: number;
    phone: string;
    name: string | null;
    status: string;
    error: string | null;
    sentAt: string | null;
    renderedMessage: string | null;
  }[];
  totalRecipients: number;
  page: number;
  pageSize: number;
};

function Stat({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="p-3 rounded-[12px] bg-[#f6f6f7]">
      <p className="text-[12px] text-[#666666]">{label}</p>
      <p className={`text-[20px] font-semibold tabular-nums ${cls}`}>{value}</p>
    </div>
  );
}

export default function CampaignProgress({
  detail,
  onChanged,
}: {
  detail: CampaignDetail;
  onChanged: () => void;
}) {
  const { campaign: c, counts } = detail;
  const [busy, setBusy] = useState(false);
  const isActive = ["RUNNING", "PAUSED", "AUTO_PAUSED"].includes(c.status);

  const act = async (action: "pause" | "resume" | "cancel") => {
    if (action === "cancel" && !confirm("Batalkan kampanye? Nomor yang belum terkirim tidak akan dikirimi.")) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/blast/campaigns/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) alert(data.error || "Gagal mengubah status");
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <section className="card-rounded p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[16px] font-semibold text-[#1b1b20] truncate">{c.title}</h2>
            <CampaignBadge status={c.status} />
          </div>
          <p className="text-[12px] text-[#666666]">
            Dibuat {formatDateTime(c.createdAt)} · jeda {c.delayMinSec / 60}–{c.delayMaxSec / 60} menit · jam{" "}
            {c.windowStart}–{c.windowEnd} WIB · maks {c.dailyLimit}/hari
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          {c.status === "RUNNING" && (
            <button type="button" disabled={busy} onClick={() => act("pause")} className="btn-outline !py-2 !px-3 !text-[13px]">
              <Pause className="w-4 h-4" /> Jeda
            </button>
          )}
          {(c.status === "PAUSED" || c.status === "AUTO_PAUSED") && (
            <button type="button" disabled={busy} onClick={() => act("resume")} className="btn-primary !py-2 !px-3 !text-[13px]">
              <Play className="w-4 h-4" /> Lanjutkan
            </button>
          )}
          {isActive && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act("cancel")}
              className="btn-outline !py-2 !px-3 !text-[13px] !text-red-600"
            >
              <Ban className="w-4 h-4" /> Batalkan
            </button>
          )}
        </div>
      </div>

      {c.pauseReason && (
        <div className="p-3 rounded-[12px] bg-amber-50 border border-amber-200 text-[13px] text-amber-900 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {c.pauseReason}
        </div>
      )}

      <ProgressBar sent={counts.sent} failed={counts.failed} total={c.totalCount} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Terkirim" value={counts.sent} cls="text-emerald-600" />
        <Stat label="Gagal" value={counts.failed} cls="text-red-600" />
        <Stat label={isActive ? "Menunggu" : "Tidak dikirim"} value={counts.pending} cls="text-[#1b1b20]" />
        <Stat label="Terkirim hari ini (akun)" value={detail.sentToday} cls="text-[#0066ff]" />
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[12.5px] text-[#666666]">
        {c.status === "RUNNING" && counts.pending > 0 && (
          <span>
            Pesan berikutnya: <b className="text-[#1b1b20]">{formatRelative(c.nextSendAt)}</b>
          </span>
        )}
        {detail.estimatedFinish && (
          <span>
            Perkiraan selesai: <b className="text-[#1b1b20]">{formatDateTime(detail.estimatedFinish)}</b>
          </span>
        )}
        {c.finishedAt && <span>Selesai: {formatDateTime(c.finishedAt)}</span>}
      </div>

      <details className="text-[13px]">
        <summary className="cursor-pointer text-[#666666]">
          Lihat template pesan{c.hasImage ? " (dengan gambar)" : ""}
        </summary>
        <pre className="mt-2 p-3 rounded-[10px] bg-[#f6f6f7] whitespace-pre-wrap font-sans text-[#1b1b20]">
          {c.message}
        </pre>
      </details>
    </section>
  );
}
