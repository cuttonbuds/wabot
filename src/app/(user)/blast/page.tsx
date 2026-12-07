"use client";

import { useState } from "react";
import Link from "next/link";
import { ImageIcon, Plus, Send, Trash2 } from "lucide-react";
import { usePolling } from "@/hooks/usePolling";
import {
  ACTIVE_STATUSES,
  errorMessage,
  CampaignBadge,
  formatDateTime,
  formatRelative,
  ProgressBar,
} from "@/components/blast/ui";

type CampaignSummary = {
  id: number;
  title: string;
  status: string;
  pauseReason: string | null;
  hasImage: boolean;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  nextSendAt: string;
  createdAt: string;
  finishedAt: string | null;
};

/** Mirrors the server rule: finished campaigns are kept 3 days (daily quota + follow-up guard). */
const DELETE_AFTER_MS = 3 * 24 * 60 * 60_000;
const canDelete = (c: CampaignSummary) =>
  c.finishedAt !== null && Date.now() - new Date(c.finishedAt).getTime() > DELETE_AFTER_MS;

export default function BlastListPage() {
  const [campaigns, setCampaigns] = useState<CampaignSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch("/api/blast/campaigns");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat kampanye");
      setCampaigns(data.campaigns);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  usePolling(load, 15000);

  const remove = async (id: number) => {
    if (!confirm("Hapus kampanye ini beserta laporannya?")) return;
    const res = await fetch(`/api/blast/campaigns/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) alert(data.error || "Gagal menghapus");
    load();
  };

  const active = campaigns?.find((c) => ACTIVE_STATUSES.includes(c.status));
  const history = campaigns?.filter((c) => c !== active) ?? [];

  return (
    <div className="space-y-5">
      <div className="card-rounded p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[#1b1b20]">Blast Pesan</h2>
          <p className="text-[12px] text-[#666666]">
            Kirim promo ke banyak kontak secara pelan dan acak supaya nomor WhatsApp tetap aman.
          </p>
        </div>
        {active ? (
          <span className="text-[12px] text-[#666666]">
            Selesaikan atau batalkan kampanye aktif untuk membuat yang baru.
          </span>
        ) : (
          <Link href="/blast/new" className="btn-primary !py-2 !px-4 !text-[13px] w-fit">
            <Plus className="w-4 h-4" /> Kampanye Baru
          </Link>
        )}
      </div>

      {error && <p className="text-[13px] text-red-600">{error}</p>}

      {active && (
        <Link
          href={`/blast/${active.id}`}
          className="block card-rounded p-4 sm:p-5 hover:border-[#0066ff]/40 transition-colors"
        >
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Send className="w-4 h-4 text-[#0066ff] shrink-0" />
              <h3 className="text-[14px] font-semibold text-[#1b1b20] truncate">{active.title}</h3>
              {active.hasImage && <ImageIcon className="w-3.5 h-3.5 text-[#999999]" />}
            </div>
            <CampaignBadge status={active.status} />
          </div>
          <ProgressBar sent={active.sentCount} failed={active.failedCount} total={active.totalCount} />
          <div className="flex flex-wrap justify-between gap-2 mt-2 text-[12.5px] text-[#666666]">
            <span className="tabular-nums">
              {active.sentCount + active.failedCount}/{active.totalCount} diproses · ✓ {active.sentCount}{" "}
              terkirim · ✗ {active.failedCount} gagal
            </span>
            {active.status === "RUNNING" && (
              <span>Pesan berikutnya: {formatRelative(active.nextSendAt)}</span>
            )}
          </div>
          {active.pauseReason && (
            <p className="mt-2 text-[12.5px] text-amber-800 bg-amber-50 rounded-[8px] px-2 py-1">
              {active.pauseReason}
            </p>
          )}
        </Link>
      )}

      <section className="card-rounded p-4 sm:p-5">
        <h3 className="text-[14px] font-semibold text-[#1b1b20] mb-3">Riwayat kampanye</h3>
        {campaigns === null ? (
          <p className="text-[13px] text-[#666666]">Memuat…</p>
        ) : history.length === 0 ? (
          <p className="text-[13px] text-[#666666]">Belum ada riwayat kampanye.</p>
        ) : (
          <div className="divide-y divide-[#f0f0f3]">
            {history.map((c) => (
              <div key={c.id} className="flex items-center gap-3 py-2.5">
                <Link href={`/blast/${c.id}`} className="min-w-0 flex-1 group">
                  <p className="text-[13px] font-medium text-[#1b1b20] truncate group-hover:text-[#0066ff]">
                    {c.title}
                  </p>
                  <p className="text-[12px] text-[#999999]">
                    {formatDateTime(c.createdAt)} · ✓ {c.sentCount} · ✗ {c.failedCount} · total{" "}
                    {c.totalCount}
                  </p>
                </Link>
                <CampaignBadge status={c.status} />
                <button
                  type="button"
                  onClick={() => remove(c.id)}
                  disabled={!canDelete(c)}
                  title={canDelete(c) ? "Hapus kampanye" : "Bisa dihapus 3 hari setelah selesai"}
                  className="p-1.5 rounded-[8px] text-[#999999] hover:text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:hover:text-[#999999] disabled:hover:bg-transparent disabled:cursor-not-allowed"
                  aria-label="Hapus kampanye"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
