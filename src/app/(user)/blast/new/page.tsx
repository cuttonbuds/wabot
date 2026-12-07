"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Loader2, Send } from "lucide-react";
import { errorMessage } from "@/components/blast/ui";
import RecipientStep from "@/components/blast/RecipientStep";
import MessageStep from "@/components/blast/MessageStep";
import SettingsStep, { settingsError, type BlastSettings } from "@/components/blast/SettingsStep";
import {
  mergeRecipients,
  parseManualInput,
  type DraftRecipient,
  type ParseResult,
} from "@/lib/blast/recipients-parse";
import { validateTemplate } from "@/lib/blast/spintax";

const STEPS = ["Penerima", "Pesan", "Pengaturan & Mulai"];
const MAX_RECIPIENTS = 1000;

export default function NewBlastPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);

  const [crmSelected, setCrmSelected] = useState<Map<string, DraftRecipient>>(new Map());
  const [fileResult, setFileResult] = useState<ParseResult | null>(null);
  const [manualText, setManualText] = useState("");

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [image, setImage] = useState<File | null>(null);

  const [settings, setSettings] = useState<BlastSettings>({
    delayMinMin: 5,
    delayMaxMin: 15,
    windowStart: "08:00",
    windowEnd: "20:00",
    dailyLimit: 50,
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recipients = useMemo(
    () =>
      mergeRecipients(
        fileResult?.valid ?? [],
        parseManualInput(manualText).valid,
        [...crmSelected.values()]
      ),
    [crmSelected, fileResult, manualText]
  );

  const stepError = (s: number): string | null => {
    if (s === 0) {
      if (recipients.length === 0) return "Tambahkan minimal 1 penerima.";
      if (recipients.length > MAX_RECIPIENTS)
        return `Maksimal 1.000 penerima (saat ini ${recipients.length}).`;
    }
    if (s === 1) {
      const v = validateTemplate(message);
      if (!v.ok) return v.error;
    }
    if (s === 2) return settingsError(settings);
    return null;
  };

  const next = () => {
    const e = stepError(step);
    setError(e);
    if (!e) setStep(step + 1);
  };

  const submit = async () => {
    const e = stepError(0) || stepError(1) || stepError(2);
    if (e) return setError(e);
    if (!confirm(`Mulai blast ke ${recipients.length} nomor? Pengiriman berjalan di latar belakang.`)) return;

    setSubmitting(true);
    setError(null);
    try {
      const form = new FormData();
      form.set(
        "payload",
        JSON.stringify({
          title,
          message,
          recipients: recipients.map((r) => ({ phone: r.phone, name: r.name })),
          delayMinSec: settings.delayMinMin * 60,
          delayMaxSec: settings.delayMaxMin * 60,
          windowStart: settings.windowStart,
          windowEnd: settings.windowEnd,
          dailyLimit: settings.dailyLimit,
        })
      );
      if (image) form.set("image", image);
      const res = await fetch("/api/blast/campaigns", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal membuat kampanye");
      router.push(`/blast/${data.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <Link
        href="/blast"
        className="inline-flex items-center gap-1 text-[13px] text-[#666666] hover:text-[#1b1b20]"
      >
        <ArrowLeft className="w-4 h-4" /> Kembali ke daftar kampanye
      </Link>

      <ol className="flex flex-wrap gap-2">
        {STEPS.map((label, i) => (
          <li
            key={label}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-[12.5px] font-medium ${
              i === step
                ? "bg-[#0066ff] text-white"
                : i < step
                  ? "bg-[#ebf3ff] text-[#0066ff]"
                  : "bg-[#f0f0f3] text-[#666666]"
            }`}
          >
            <span className="tabular-nums">{i + 1}</span> {label}
          </li>
        ))}
      </ol>

      <section className="card-rounded p-4 sm:p-5">
        {step === 0 && (
          <RecipientStep
            crmSelected={crmSelected}
            setCrmSelected={setCrmSelected}
            fileResult={fileResult}
            setFileResult={setFileResult}
            manualText={manualText}
            setManualText={setManualText}
            total={recipients.length}
          />
        )}
        {step === 1 && (
          <MessageStep
            title={title}
            setTitle={setTitle}
            message={message}
            setMessage={setMessage}
            image={image}
            setImage={setImage}
          />
        )}
        {step === 2 && (
          <SettingsStep
            settings={settings}
            setSettings={setSettings}
            recipientCount={recipients.length}
            title={title}
            hasImage={Boolean(image)}
          />
        )}
      </section>

      {error && <p className="text-[13px] text-red-600">{error}</p>}

      <div className="flex justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setStep(step - 1);
          }}
          disabled={step === 0 || submitting}
          className="btn-outline !py-2 !px-3 !text-[13px]"
        >
          <ArrowLeft className="w-4 h-4" /> Sebelumnya
        </button>
        {step < STEPS.length - 1 ? (
          <button type="button" onClick={next} className="btn-primary !py-2 !px-4 !text-[13px]">
            Lanjut <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={submitting}
            className="btn-primary !py-2 !px-4 !text-[13px]"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {submitting ? "Memulai…" : "Mulai Blast"}
          </button>
        )}
      </div>
    </div>
  );
}
