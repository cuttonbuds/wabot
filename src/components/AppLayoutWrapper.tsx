"use client";

import { useState } from "react";
import Sidebar from "@/components/Sidebar";
import TopHeader, { USER_PAGE_INFO } from "@/components/TopHeader";
import { BusinessNameProvider } from "@/components/BusinessNameContext";

export default function AppLayoutWrapper({
  children,
  businessName,
}: {
  children: React.ReactNode;
  businessName: string;
}) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  return (
    <BusinessNameProvider value={businessName}>
      <div className="min-h-screen flex bg-[#f6f6f7] text-[#1b1b20] overflow-x-hidden">
        {/* Sidebar (Desktop Permanent + Mobile Off-Canvas Drawer) */}
        <Sidebar
          isMobileOpen={isMobileMenuOpen}
          onClose={() => setIsMobileMenuOpen(false)}
          businessName={businessName}
        />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
          <TopHeader
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            pageInfo={USER_PAGE_INFO}
          />
          <main className="flex-1 overflow-y-auto overflow-x-hidden">
            <div className="max-w-[1400px] mx-auto p-3 sm:p-5 lg:p-6">{children}</div>
          </main>
        </div>
      </div>
    </BusinessNameProvider>
  );
}
