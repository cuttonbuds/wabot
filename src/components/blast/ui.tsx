// Shared look for the Blast Pesan pages (matches Broadcast Grup styling).

export const INPUT_CLASS =
  "w-full px-3 py-2 text-[13px] bg-[#f6f6f7] border border-[#e8e8eb] rounded-[10px] text-[#1b1b20] focus:outline-none focus:border-[#0066ff]";
export const LABEL_CLASS = "text-[12px] font-medium text-[#666666] block mb-1";

const CAMPAIGN_BADGE: Record<string, { label: string; className: string }> = {
  RUNNING: { label: "Berjalan", className: "bg-blue-50 text-blue-700" },
  PAUSED: { label: "Dijeda", className: "bg-amber-50 text-amber-700" },
  AUTO_PAUSED: { label: "Berhenti otomatis", className: "bg-amber-100 text-amber-800" },
  COMPLETED: { label: "Selesai", className: "bg-emerald-50 text-emerald-700" },
  CANCELLED: { label: "Dibatalkan", className: "bg-[#f0f0f3] text-[#666666]" },
};

const RECIPIENT_BADGE: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Menunggu", className: "bg-[#f0f0f3] text-[#666666]" },
  SENDING: { label: "Mengirim", className: "bg-blue-50 text-blue-700" },
  SENT: { label: "Terkirim", className: "bg-emerald-50 text-emerald-700" },
  FAILED: { label: "Gagal", className: "bg-red-50 text-red-700" },
};

function Badge({ map, status }: { map: typeof CAMPAIGN_BADGE; status: string }) {
  const b = map[status] ?? { label: status, className: "bg-[#f0f0f3] text-[#666666]" };
  return (
    <span className={`px-2 py-0.5 rounded-[6px] text-[11.5px] font-medium whitespace-nowrap ${b.className}`}>
      {b.label}
    </span>
  );
}

export const CampaignBadge = ({ status }: { status: string }) => <Badge map={CAMPAIGN_BADGE} status={status} />;
export const RecipientBadge = ({ status }: { status: string }) => <Badge map={RECIPIENT_BADGE} status={status} />;

export const ACTIVE_STATUSES = ["RUNNING", "PAUSED", "AUTO_PAUSED"];

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "-";
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return "sebentar lagi";
  const min = Math.round(diff / 60000);
  if (min < 1) return "kurang dari 1 menit";
  if (min < 60) return `${min} menit lagi`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `${h} jam ${m} menit lagi` : `${h} jam lagi`;
  return formatDateTime(iso);
}

export function ProgressBar({ sent, failed, total }: { sent: number; failed: number; total: number }) {
  const pct = (n: number) => (total > 0 ? (n / total) * 100 : 0);
  return (
    <div className="h-2.5 w-full rounded-full bg-[#f0f0f3] overflow-hidden flex">
      <div className="h-full bg-emerald-500" style={{ width: `${pct(sent)}%` }} />
      <div className="h-full bg-red-400" style={{ width: `${pct(failed)}%` }} />
    </div>
  );
}

export const errorMessage = (e: unknown, fallback = "Terjadi kesalahan") =>
  e instanceof Error && e.message ? e.message : fallback;
