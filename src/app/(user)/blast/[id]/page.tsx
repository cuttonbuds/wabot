"use client";

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { errorMessage } from "@/components/blast/ui";
import { usePolling } from "@/hooks/usePolling";
import CampaignProgress, { type CampaignDetail } from "@/components/blast/CampaignProgress";
import RecipientTable from "@/components/blast/RecipientTable";

export default function BlastDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const qs = new URLSearchParams({ page: String(page) });
      if (status) qs.set("status", status);
      const res = await fetch(`/api/blast/campaigns/${id}?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat kampanye");
      setDetail(data);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  usePolling(load, 10000, true, [id, status, page]);

  return (
    <div className="space-y-5">
      <Link
        href="/blast"
        className="inline-flex items-center gap-1 text-[13px] text-[#666666] hover:text-[#1b1b20]"
      >
        <ArrowLeft className="w-4 h-4" /> Semua kampanye
      </Link>
      {error && <p className="text-[13px] text-red-600">{error}</p>}
      {!detail ? (
        !error && <p className="text-[13px] text-[#666666]">Memuat…</p>
      ) : (
        <>
          <CampaignProgress detail={detail} onChanged={load} />
          <RecipientTable
            campaignId={id}
            recipients={detail.recipients}
            total={detail.totalRecipients}
            page={detail.page}
            pageSize={detail.pageSize}
            status={status}
            onStatus={(s) => {
              setStatus(s);
              setPage(1);
            }}
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}
