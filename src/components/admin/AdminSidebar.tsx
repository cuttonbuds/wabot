"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { LayoutDashboard, Users, Server, Sparkles, Webhook, LogOut, X } from "lucide-react";

const NAV_ITEMS = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/users", label: "Kelola User", icon: Users },
  { href: "/admin/server", label: "Kelola Server", icon: Server },
  { href: "/admin/ai", label: "Kelola AI", icon: Sparkles },
  { href: "/admin/webhook", label: "Kelola Webhook", icon: Webhook },
];

interface AdminSidebarProps {
  isMobileOpen?: boolean;
  onClose?: () => void;
  adminEmail: string;
}

export default function AdminSidebar({ isMobileOpen = false, onClose, adminEmail }: AdminSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.error(e);
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  return (
    <>
      {isMobileOpen && (
        <div onClick={onClose} className="fixed inset-0 bg-black/30 z-40 md:hidden" aria-hidden="true" />
      )}

      <aside
        className={`bg-white border-r border-[#e8e8eb] flex flex-col shrink-0 h-screen select-none z-50
          fixed inset-y-0 left-0 w-64 max-w-[85vw] md:static md:translate-x-0
          transition-transform duration-200 ease-out
          ${isMobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}
        `}
      >
        <div className="h-14 px-4 border-b border-[#e8e8eb] flex items-center justify-between">
          <Link href="/admin/dashboard" onClick={() => onClose?.()} className="flex items-center gap-2.5 min-w-0">
            <Image
              src="/logo.png"
              alt="Lampung Cerdas"
              width={28}
              height={28}
              priority
              className="w-7 h-7 rounded-[8px] object-contain shrink-0"
            />
            <div className="min-w-0 leading-tight">
              <div className="font-bold text-[13.5px] text-[#1b1b20] truncate">Lampung Cerdas</div>
              <div className="text-[10.5px] text-[#999999] truncate">Admin Platform</div>
            </div>
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="md:hidden p-1.5 rounded-[8px] text-[#666666] hover:bg-[#f6f6f7]"
            aria-label="Tutup menu"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <nav className="flex-1 py-3 px-2.5 space-y-0.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => onClose?.()}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13px] font-medium transition-colors ${
                  isActive ? "bg-[#ebf3ff] text-[#0066ff] font-semibold" : "text-[#1b1b20] hover:bg-[#f6f6f7]"
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-[#0066ff]" : "text-[#666666]"}`} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#e8e8eb]">
          <div className="flex items-center justify-between gap-2 px-2">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-[#1b1b20] truncate">{adminEmail}</div>
              <div className="text-[10.5px] text-[#999999] truncate">Administrator</div>
            </div>
            <button
              onClick={handleLogout}
              className="p-1.5 rounded-[8px] text-[#666666] hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
              title="Keluar"
              aria-label="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
