import Link from "next/link";
import { formatDistanceStrict } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { Activity, AlertTriangle, CheckCircle2, Clock, MinusCircle, type LucideIcon } from "lucide-react";
import { STATUS_STYLE } from "@/components/wa-status";
import { CARD_CLASS } from "@/components/admin/styles";
import { DailyColumnChart, type ChartSeries } from "@/components/admin/usage-charts";
import { getAdminDashboardStats } from "@/lib/admin-stats-data";
import { ACTIVITY_LEVELS, RANGE_OPTIONS, parseRange, type ActivityLevel, type AdminDashboardStats } from "@/lib/admin-stats";

const NUM = new Intl.NumberFormat("id-ID");

// Status colors (icon + label always accompany them, never color alone).
const LEVEL_STYLE: Record<ActivityLevel, { color: string; icon: LucideIcon }> = {
  TODAY: { color: "#0aac23", icon: Activity },
  WEEK: { color: "#257de0", icon: CheckCircle2 },
  MONTH: { color: "#fbb315", icon: Clock },
  DORMANT: { color: "#dc3c3d", icon: AlertTriangle },
  NEVER: { color: "#c2c2c2", icon: MinusCircle },
};

const MESSAGE_SERIES: ChartSeries[] = [
  { key: "customer", label: "Dari customer", color: "#257de0" },
  { key: "ai", label: "Dibalas AI", color: "#f47230" },
  { key: "agent", label: "Dibalas agen", color: "#00b894" },
];
const ACTIVE_SERIES: ChartSeries[] = [{ key: "activeUsers", label: "User aktif", color: "#257de0" }];

function pct(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

function lastSeen(iso: string | null, now: Date) {
  if (!iso) return "Belum pernah";
  return `${formatDistanceStrict(new Date(iso), now, { locale: localeId })} lalu`;
}

function StatTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className={CARD_CLASS}>
      <div className="text-[12px] font-medium text-[#666666]">{label}</div>
      <div className="mt-1 text-[26px] font-bold text-[#1b1b20] leading-tight">{value}</div>
      <div className="mt-0.5 text-[11.5px] text-[#999999]">{sub}</div>
    </div>
  );
}

function LevelBadge({ level }: { level: ActivityLevel }) {
  const { color, icon: Icon } = LEVEL_STYLE[level];
  const label = ACTIVITY_LEVELS.find((l) => l.key === level)!.label;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#1b1b20] whitespace-nowrap">
      <Icon className="w-3.5 h-3.5 shrink-0" style={{ color }} aria-hidden="true" />
      {label}
    </span>
  );
}

function ActivityBreakdown({ stats }: { stats: AdminDashboardStats }) {
  const total = stats.totals.users;
  const levels = ACTIVITY_LEVELS.filter((l) => stats.activity[l.key] > 0);
  return (
    <div className={CARD_CLASS}>
      <h2 className="text-[14px] font-semibold text-[#1b1b20]">Sebaran aktivitas user</h2>
      <p className="text-[12px] text-[#666666] mt-0.5">Berdasarkan pesan terakhir (masuk atau keluar) di nomor WhatsApp tiap user.</p>

      {total > 0 && (
        <div className="flex gap-[2px] h-3 mt-4 rounded-[4px] overflow-hidden" aria-hidden="true">
          {levels.map((l) => (
            <div
              key={l.key}
              title={`${l.label}: ${stats.activity[l.key]}`}
              style={{ flexGrow: stats.activity[l.key], flexBasis: 0, background: LEVEL_STYLE[l.key].color }}
            />
          ))}
        </div>
      )}

      <ul className="mt-4 space-y-2.5">
        {ACTIVITY_LEVELS.map((l) => {
          const { color, icon: Icon } = LEVEL_STYLE[l.key];
          const count = stats.activity[l.key];
          return (
            <li key={l.key} className="flex items-start gap-2.5">
              <Icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color }} aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <div className="text-[12.5px] font-medium text-[#1b1b20]">{l.label}</div>
                <div className="text-[11px] text-[#999999]">{l.hint}</div>
              </div>
              <div className="text-right">
                <div className="text-[14px] font-semibold text-[#1b1b20] tabular-nums">{count}</div>
                <div className="text-[10.5px] text-[#999999] tabular-nums">{pct(count, total)}%</div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function UsersTable({ stats, now }: { stats: AdminDashboardStats; now: Date }) {
  const maxMessages = Math.max(1, ...stats.users.map((u) => u.messages));
  return (
    <div className={`${CARD_CLASS} !p-0 overflow-hidden`}>
      <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3">
        <h2 className="text-[14px] font-semibold text-[#1b1b20]">Aktivitas per user</h2>
        <p className="text-[12px] text-[#666666] mt-0.5">
          Diurutkan dari yang terakhir aktif. Angka pesan, kontak baru, dan broadcast dihitung dalam {stats.range} hari terakhir.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-y border-[#e8e8eb] bg-[#fafafb] text-left text-[11.5px] text-[#666666]">
              <th className="font-medium px-4 sm:px-5 py-2.5">Bisnis</th>
              <th className="font-medium px-3 py-2.5">Aktivitas</th>
              <th className="font-medium px-3 py-2.5">Terakhir aktif</th>
              <th className="font-medium px-3 py-2.5 min-w-[160px]">Pesan</th>
              <th className="font-medium px-3 py-2.5 text-right">Kontak baru</th>
              <th className="font-medium px-3 py-2.5 text-right">Broadcast</th>
              <th className="font-medium px-3 py-2.5">WhatsApp</th>
              <th className="font-medium px-4 sm:px-5 py-2.5">Akun</th>
            </tr>
          </thead>
          <tbody>
            {stats.users.length === 0 && (
              <tr>
                <td colSpan={8} className="px-5 py-8 text-center text-[#999999]">
                  Belum ada user.
                </td>
              </tr>
            )}
            {stats.users.map((u) => {
              const wa = u.waStatus ? STATUS_STYLE[u.waStatus] : undefined;
              return (
                <tr key={u.id} className="border-b border-[#f0f0f2] last:border-b-0 hover:bg-[#fafafb]">
                  <td className="px-4 sm:px-5 py-3 max-w-[220px]">
                    <div className="font-semibold text-[#1b1b20] truncate">{u.businessName}</div>
                    <div className="text-[11.5px] text-[#999999] truncate">{u.email}</div>
                  </td>
                  <td className="px-3 py-3">
                    <LevelBadge level={u.level} />
                  </td>
                  <td className="px-3 py-3 text-[#666666] whitespace-nowrap">{lastSeen(u.lastActivityAt, now)}</td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <span className="w-12 text-right font-semibold text-[#1b1b20] tabular-nums">{NUM.format(u.messages)}</span>
                      <div className="flex-1 h-1.5 rounded-full bg-[#f0f0f2] min-w-[60px]">
                        {u.messages > 0 && (
                          <div
                            className="h-full rounded-full bg-[#257de0]"
                            style={{ width: `${Math.max(2, (u.messages / maxMessages) * 100)}%` }}
                          />
                        )}
                      </div>
                    </div>
                    {u.messages > 0 && (
                      <div className="text-[10.5px] text-[#999999] mt-0.5 pl-14 tabular-nums">
                        {NUM.format(u.customer)} masuk · {NUM.format(u.ai)} AI · {NUM.format(u.agent)} agen
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[#1b1b20]">{NUM.format(u.newContacts)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-[#1b1b20]">{NUM.format(u.broadcastsSent)}</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5 text-[12px] text-[#666666]">
                      <span className={`w-2 h-2 rounded-full ${wa?.dot ?? "bg-[#c2c2c2]"}`} />
                      {wa?.label ?? "Belum ada sesi"}
                    </span>
                  </td>
                  <td className="px-4 sm:px-5 py-3 whitespace-nowrap">
                    {u.isActive ? (
                      <span className="text-[11.5px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">Aktif</span>
                    ) : (
                      <span className="text-[11.5px] font-medium text-[#666666] bg-[#f6f6f7] border border-[#e8e8eb] rounded-full px-2 py-0.5">Nonaktif</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const range = parseRange((await searchParams).range);
  const now = new Date();

  let stats: AdminDashboardStats;
  try {
    stats = await getAdminDashboardStats(range, now);
  } catch (err) {
    console.error("[admin-dashboard] gagal memuat statistik:", err);
    return (
      <div>
        <div className="p-3 rounded-[10px] border bg-rose-50 text-rose-800 border-rose-200 text-[12.5px]" role="alert">
          Gagal memuat statistik pemakaian. Coba muat ulang halaman.
        </div>
      </div>
    );
  }

  const { totals } = stats;
  const outgoing = totals.aiMessages + totals.agentMessages;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[12.5px] text-[#666666]">
          Data per {now.toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" })} WIB
        </p>
        <nav className="inline-flex bg-white border border-[#e8e8eb] rounded-[10px] p-0.5" aria-label="Rentang waktu">
          {RANGE_OPTIONS.map((r) => (
            <Link
              key={r}
              href={`/admin/dashboard?range=${r}`}
              aria-current={r === range ? "page" : undefined}
              className={`px-3 py-1.5 text-[12.5px] rounded-[8px] font-medium transition-colors ${
                r === range ? "bg-[#ebf3ff] text-[#0066ff]" : "text-[#666666] hover:bg-[#f6f6f7]"
              }`}
            >
              {r} hari
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          label="User aktif 7 hari"
          value={`${totals.activeWeek} / ${totals.users}`}
          sub={`${pct(totals.activeWeek, totals.users)}% user ada pesan minggu ini`}
        />
        <StatTile
          label="Total user"
          value={NUM.format(totals.users)}
          sub={`${totals.activeAccounts} akun aktif · ${totals.users - totals.activeAccounts} nonaktif`}
        />
        <StatTile
          label="WhatsApp terhubung"
          value={`${totals.connected} / ${totals.users}`}
          sub={`${pct(totals.connected, totals.users)}% nomor siap dipakai`}
        />
        <StatTile
          label={`Pesan ${range} hari`}
          value={NUM.format(totals.messages)}
          sub={outgoing > 0 ? `${pct(totals.aiMessages, outgoing)}% balasan oleh AI` : "Belum ada balasan"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${CARD_CLASS} lg:col-span-2`}>
          <h2 className="text-[14px] font-semibold text-[#1b1b20]">User aktif per hari</h2>
          <p className="text-[12px] text-[#666666] mt-0.5 mb-4">Jumlah user yang nomornya mengirim atau menerima pesan pada hari itu.</p>
          <DailyColumnChart
            ariaLabel={`User aktif per hari, ${range} hari terakhir`}
            series={ACTIVE_SERIES}
            data={stats.daily.map((d) => ({ day: d.day, values: { activeUsers: d.activeUsers } }))}
          />
        </div>
        <ActivityBreakdown stats={stats} />
      </div>

      <div className={CARD_CLASS}>
        <h2 className="text-[14px] font-semibold text-[#1b1b20]">Pesan per hari</h2>
        <p className="text-[12px] text-[#666666] mt-0.5 mb-4">Semua user digabung: pesan masuk dari customer dan balasan oleh AI atau agen.</p>
        <DailyColumnChart
          ariaLabel={`Pesan per hari, ${range} hari terakhir`}
          series={MESSAGE_SERIES}
          height={200}
          data={stats.daily.map((d) => ({ day: d.day, values: { customer: d.customer, ai: d.ai, agent: d.agent } }))}
        />
      </div>

      <UsersTable stats={stats} now={now} />
    </div>
  );
}
