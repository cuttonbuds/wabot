"use client";

import { useState } from "react";
import AdminSidebar from "@/components/admin/AdminSidebar";
import TopHeader, { ADMIN_PAGE_INFO } from "@/components/TopHeader";

export default function AdminLayoutWrapper({
  children,
  adminEmail,
}: {
  children: React.ReactNode;
  adminEmail: string;
}) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen flex bg-[#f6f6f7] text-[#1b1b20] overflow-x-hidden">
      <AdminSidebar
        isMobileOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        adminEmail={adminEmail}
      />
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <TopHeader onOpenMobileMenu={() => setIsMobileMenuOpen(true)} pageInfo={ADMIN_PAGE_INFO} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <div className="max-w-[1400px] mx-auto p-3 sm:p-5 lg:p-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
