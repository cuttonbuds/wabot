"use client";

import { CheckCircle2, AlertCircle } from "lucide-react";

export const INPUT_CLASS =
  "w-full px-3 py-2 text-[13px] bg-[#f6f6f7] border border-[#e8e8eb] rounded-[10px] text-[#1b1b20] focus:outline-none focus:border-[#0066ff]";
export const LABEL_CLASS = "text-[12px] font-medium text-[#666666] block mb-1";
export const CARD_CLASS = "bg-white border border-[#e8e8eb] rounded-[12px] p-4 sm:p-5";
export const PRIMARY_BTN =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-white bg-[#0066ff] rounded-[10px] hover:bg-[#0052cc] disabled:opacity-50 disabled:cursor-not-allowed transition-colors";
export const SECONDARY_BTN =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-[13px] font-medium text-[#1b1b20] bg-white border border-[#e8e8eb] rounded-[10px] hover:bg-[#f6f6f7] disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

export function Feedback({ success, text }: { success: boolean; text: string }) {
  return (
    <div
      role={success ? "status" : "alert"}
      className={`p-3 rounded-[10px] border text-[12.5px] flex items-start gap-2 ${
        success
          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
          : "bg-rose-50 text-rose-800 border-rose-200"
      }`}
    >
      {success ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
      )}
      <span className="min-w-0 break-words">{text}</span>
    </div>
  );
}

/** Secret field: always renders empty; the masked value is only a placeholder. */
export function SecretInput({
  value,
  onChange,
  masked,
  hasValue,
}: {
  value: string;
  onChange: (v: string) => void;
  masked: string | null;
  hasValue: boolean;
}) {
  return (
    <input
      type="password"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoComplete="off"
      placeholder={hasValue && masked ? `${masked} (kosongkan agar tidak berubah)` : "Belum diatur"}
      className={INPUT_CLASS}
    />
  );
}

/** Reads { error } from a failed API response without throwing. */
export async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string") return data.error;
  } catch {}
  return fallback;
}

/** Shape of GET/PUT /api/admin/settings (secrets are masked). */
export interface PublicSettings {
  wahaBaseUrl: string;
  wahaApiKey: string | null;
  webhookBaseUrl: string | null;
  webhookHmacKey: string | null;
  aiProviderBaseUrl: string;
  aiApiKey: string | null;
  aiModelName: string;
  aiTemperature: number;
  aiMaxTokens: number;
  defaultSystemPrompt: string;
  hasWahaApiKey: boolean;
  hasAiApiKey: boolean;
  hasWebhookHmacKey: boolean;
}
