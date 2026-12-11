"use client";

import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";

export type PageInfoMap = Record<string, { title: string; desc: string }>;

interface TopHeaderProps {
  onOpenMobileMenu?: () => void;
  pageInfo: PageInfoMap;
}

export const USER_PAGE_INFO: PageInfoMap = {
  "/": { title: "Overview", desc: "Ringkasan performa penjualan dan otomasi AI" },
  "/inbox": { title: "Live Chat", desc: "Pantau dan ambil alih percakapan calon pelanggan" },
  "/contacts": { title: "Leads CRM", desc: "Direktori calon pelanggan dan tahapan konversi" },
  "/broadcast": { title: "Broadcast Grup", desc: "Kirim pesan ke beberapa grup WhatsApp" },
  "/blast": { title: "Blast Pesan", desc: "Kirim promo massal ke kontak dengan jeda anti-banned" },
  "/automation": { title: "Auto Follow-Up", desc: "Aturan follow-up otomatis untuk prospek tidak aktif" },
  "/ai-settings": { title: "AI Knowledge", desc: "Persona bot dan materi pengetahuan bisnis" },
  "/simulator": { title: "Simulator", desc: "Uji alur pipeline bot tanpa WhatsApp sungguhan" },
  "/gateway": { title: "WhatsApp Gateway", desc: "Hubungkan nomor WhatsApp lewat QR code" },
};

export const ADMIN_PAGE_INFO: PageInfoMap = {
  "/admin/dashboard": { title: "Dashboard", desc: "Pantau user mana yang aktif memakai Wasale" },
  "/admin/users": { title: "Kelola User", desc: "Tambah, nonaktifkan, dan kelola akun bisnis pengguna" },
  "/admin/server": { title: "Kelola Server", desc: "Server WAHA dan sesi WhatsApp yang berjalan" },
  "/admin/ai": { title: "Kelola AI", desc: "Provider LLM dan prompt default untuk bisnis baru" },
  "/admin/webhook": { title: "Kelola Webhook", desc: "Alamat webhook, kunci HMAC, dan sinkronisasi sesi" },
};

export default function TopHeader({ onOpenMobileMenu, pageInfo }: TopHeaderProps) {
  const pathname = usePathname();
  // Exact match first, then the longest parent path (e.g. /blast/12 → /blast).
  const parentKey = Object.keys(pageInfo)
    .filter((k) => k !== "/" && pathname.startsWith(k + "/"))
    .sort((a, b) => b.length - a.length)[0];
  const page =
    pageInfo[pathname] || (parentKey && pageInfo[parentKey]) || pageInfo["/"] || Object.values(pageInfo)[0];

  return (
    <header className="h-14 bg-white border-b border-[#e8e8eb] px-3 sm:px-6 flex items-center gap-3 sticky top-0 z-30 shrink-0">
      <button
        type="button"
        onClick={onOpenMobileMenu}
        className="md:hidden p-2 -ml-1 rounded-[8px] text-[#1b1b20] hover:bg-[#f6f6f7] transition-colors shrink-0"
        aria-label="Buka menu"
      >
        <Menu className="w-5 h-5" />
      </button>

      <div className="min-w-0">
        <h1 className="font-semibold text-[15px] text-[#1b1b20] leading-tight truncate">
          {page.title}
        </h1>
        <p className="text-[11.5px] text-[#666666] hidden sm:block truncate">{page.desc}</p>
      </div>
    </header>
  );
}
