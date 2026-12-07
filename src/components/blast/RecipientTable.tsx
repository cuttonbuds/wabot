"use client";

import { Download } from "lucide-react";
import type { CampaignDetail } from "./CampaignProgress";
import { formatDateTime, INPUT_CLASS, RecipientBadge } from "./ui";

const FILTERS = [
  { value: "", label: "Semua" },
  { value: "SENT", label: "Terkirim" },
  { value: "FAILED", label: "Gagal" },
  { value: "PENDING", label: "Menunggu" },
];

export default function RecipientTable({
  campaignId,
  recipients,
  total,
  page,
  pageSize,
  status,
  onStatus,
  onPage,
}: {
  campaignId: string;
  recipients: CampaignDetail["recipients"];
  total: number;
  page: number;
  pageSize: number;
  status: string;
  onStatus: (s: string) => void;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section className="card-rounded p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-semibold text-[#1b1b20]">Laporan per nomor</h3>
        <div className="flex gap-2">
          <select value={status} onChange={(e) => onStatus(e.target.value)} className={`${INPUT_CLASS} !w-auto`}>
            {FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <a href={`/api/blast/campaigns/${campaignId}/export`} className="btn-outline !py-2 !px-3 !text-[13px]">
            <Download className="w-4 h-4" /> Export CSV
          </a>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[12px] text-[#666666] border-b border-[#f0f0f3]">
              <th className="py-2 pr-3 font-medium">Nomor</th>
              <th className="py-2 pr-3 font-medium">Nama</th>
              <th className="py-2 pr-3 font-medium">Status</th>
              <th className="py-2 pr-3 font-medium">Keterangan</th>
              <th className="py-2 font-medium">Waktu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f0f0f3]">
            {recipients.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-[#666666]">
                  Tidak ada data.
                </td>
              </tr>
            ) : (
              recipients.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="py-2 pr-3 tabular-nums whitespace-nowrap">+{r.phone}</td>
                  <td className="py-2 pr-3">{r.name || "-"}</td>
                  <td className="py-2 pr-3">
                    <RecipientBadge status={r.status} />
                  </td>
                  <td className="py-2 pr-3 text-[12px] text-[#666666] max-w-[320px]">
                    {r.error ? (
                      <span className="text-red-600">{r.error}</span>
                    ) : r.renderedMessage ? (
                      <span className="line-clamp-2" title={r.renderedMessage}>
                        {r.renderedMessage}
                      </span>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="py-2 text-[12px] text-[#666666] whitespace-nowrap">
                    {r.status === "PENDING" ? "-" : formatDateTime(r.sentAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-[12px] text-[#666666]">
        <span className="tabular-nums">
          {total} nomor · hal {page}/{pages}
        </span>
        <div className="flex gap-2">
          <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="btn-outline !py-1 !px-2 !text-[12px]">
            Sebelumnya
          </button>
          <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className="btn-outline !py-1 !px-2 !text-[12px]">
            Berikutnya
          </button>
        </div>
      </div>
    </section>
  );
}
