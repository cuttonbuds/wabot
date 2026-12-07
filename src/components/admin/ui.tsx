"use client";

import { CheckCircle2, AlertCircle } from "lucide-react";

import { INPUT_CLASS, LABEL_CLASS, CARD_CLASS, PRIMARY_BTN, SECONDARY_BTN } from "./styles";

export { INPUT_CLASS, LABEL_CLASS, CARD_CLASS, PRIMARY_BTN, SECONDARY_BTN };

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
