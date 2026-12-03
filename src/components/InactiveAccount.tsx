"use client";

import { useState } from "react";
import { LogOut, ShieldAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function InactiveAccount() {
  const [loading, setLoading] = useState(false);

  const handleSignOut = async () => {
    setLoading(true);
    try {
      await createClient().auth.signOut();
    } catch (e) {
      console.error(e);
    } finally {
      window.location.href = "/login";
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f6f7] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#e8e8eb] rounded-[20px] p-6 sm:p-8 shadow-xs text-center space-y-4">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-[14px] bg-rose-50 border border-rose-200">
          <ShieldAlert className="w-6 h-6 text-rose-600" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-[#1b1b20] tracking-tight">
            Akun dinonaktifkan
          </h1>
          <p className="text-[13px] text-[#666666]">
            Hubungi admin untuk mengaktifkan kembali.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={loading}
          className="btn-outline w-full !py-2.5 !text-[13px]"
        >
          <LogOut className="w-4 h-4" />
          <span>{loading ? "Keluar..." : "Keluar"}</span>
        </button>
      </div>
    </div>
  );
}
