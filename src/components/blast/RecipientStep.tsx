"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Download, FileSpreadsheet, Search, Upload, Users } from "lucide-react";
import {
  parseCsvText,
  parseManualInput,
  parseRecipientRows,
  type DraftRecipient,
  type ParseResult,
} from "@/lib/blast/recipients-parse";
import { normalizePhoneNumber } from "@/lib/phone";
import { errorMessage, INPUT_CLASS, LABEL_CLASS } from "./ui";

type CrmContact = {
  id: number;
  phoneNumber: string;
  customerName: string | null;
  leadStage: string;
  leadTemperature: string;
  handlingStatus: string;
};

const STAGES = ["all", "NEW_LEAD", "DISCOVERY", "QUALIFIED", "CONSULTATION", "OFFER", "OBJECTION", "HOT_LEAD", "PAYMENT_PENDING", "PAID", "FOLLOW_UP", "LOST"];
const TEMPS = ["all", "COLD", "WARM", "HOT", "VERY_HOT"];

/** LOST and staff-handled chats are not pre-selected (still selectable). */
const isDefaultExcluded = (c: CrmContact) => c.leadStage === "LOST" || c.handlingStatus === "MANUAL_TAKEOVER";

export default function RecipientStep({
  crmSelected,
  setCrmSelected,
  fileResult,
  setFileResult,
  manualText,
  setManualText,
  total,
}: {
  crmSelected: Map<string, DraftRecipient>;
  setCrmSelected: (m: Map<string, DraftRecipient>) => void;
  fileResult: ParseResult | null;
  setFileResult: (r: ParseResult | null) => void;
  manualText: string;
  setManualText: (s: string) => void;
  total: number;
}) {
  const [tab, setTab] = useState<"crm" | "file" | "manual">("crm");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[
          { key: "crm", label: "Dari Leads CRM", icon: Users, count: crmSelected.size },
          { key: "file", label: "Import Excel / CSV", icon: FileSpreadsheet, count: fileResult?.valid.length ?? 0 },
          { key: "manual", label: "Input Manual", icon: Upload, count: parseManualInput(manualText).valid.length },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as typeof tab)}
            className={`flex items-center gap-2 px-3 py-2 rounded-[10px] text-[13px] font-medium border transition-colors ${
              tab === t.key
                ? "bg-[#ebf3ff] border-[#0066ff]/30 text-[#0066ff]"
                : "bg-white border-[#e8e8eb] text-[#1b1b20] hover:bg-[#f6f6f7]"
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
            {t.count > 0 && (
              <span className="px-1.5 rounded-[6px] bg-white/70 text-[11.5px] tabular-nums">{t.count}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "crm" && <CrmPicker selected={crmSelected} setSelected={setCrmSelected} />}
      {tab === "file" && <FileImport result={fileResult} setResult={setFileResult} />}
      {tab === "manual" && <ManualInput text={manualText} setText={setManualText} />}

      <div className="p-3 rounded-[12px] bg-[#f6f6f7] text-[13px] text-[#1b1b20]">
        Total penerima unik: <b className="tabular-nums">{total}</b>
        <span className="text-[#666666]"> (nomor yang sama dari beberapa sumber dihitung sekali, maks. 1.000)</span>
      </div>
    </div>
  );
}

function CrmPicker({
  selected,
  setSelected,
}: {
  selected: Map<string, DraftRecipient>;
  setSelected: (m: Map<string, DraftRecipient>) => void;
}) {
  const [stage, setStage] = useState("all");
  const [temp, setTemp] = useState("all");
  const [q, setQ] = useState("");
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ leadStage: stage, leadTemperature: temp });
        if (q.trim()) params.set("q", q.trim());
        const res = await fetch(`/api/contacts?${params}`, { signal: ctrl.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Gagal memuat kontak");
        setContacts(data.contacts || []);
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") setError(errorMessage(e));
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [stage, temp, q]);

  const rows = useMemo(
    () =>
      contacts
        .map((c) => ({ c, phone: normalizePhoneNumber(c.phoneNumber) }))
        .filter((x): x is { c: CrmContact; phone: string } => Boolean(x.phone)),
    [contacts]
  );

  const toDraft = (c: CrmContact, phone: string): DraftRecipient => ({
    phone,
    name: c.customerName,
    contactId: c.id,
    source: "crm",
  });

  const toggle = (c: CrmContact, phone: string) => {
    const next = new Map(selected);
    if (next.has(phone)) next.delete(phone);
    else next.set(phone, toDraft(c, phone));
    setSelected(next);
  };

  const selectDefault = () => {
    const next = new Map(selected);
    for (const { c, phone } of rows) if (!isDefaultExcluded(c)) next.set(phone, toDraft(c, phone));
    setSelected(next);
  };
  const clearShown = () => {
    const next = new Map(selected);
    for (const { phone } of rows) next.delete(phone);
    setSelected(next);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label className={LABEL_CLASS}>Lead stage</label>
          <select value={stage} onChange={(e) => setStage(e.target.value)} className={INPUT_CLASS}>
            {STAGES.map((s) => (
              <option key={s} value={s}>{s === "all" ? "Semua stage" : s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL_CLASS}>Temperature</label>
          <select value={temp} onChange={(e) => setTemp(e.target.value)} className={INPUT_CLASS}>
            {TEMPS.map((s) => (
              <option key={s} value={s}>{s === "all" ? "Semua temperature" : s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL_CLASS}>Cari</label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#999999]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nama / nomor" className={`${INPUT_CLASS} !pl-9`} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex gap-3">
          <button type="button" onClick={selectDefault} className="text-[#0066ff] font-semibold hover:underline">
            Pilih semua yang tampil
          </button>
          <button type="button" onClick={clearShown} className="text-[#666666] font-semibold hover:underline">
            Batal pilih yang tampil
          </button>
        </div>
        <span className="text-[#999999]">
          {rows.length} kontak tampil · {selected.size} dipilih · LOST &amp; Staff Takeover tidak ikut dipilih otomatis
        </span>
      </div>

      <div className="max-h-[360px] overflow-y-auto border border-[#f0f0f3] rounded-[12px] divide-y divide-[#f0f0f3]">
        {loading ? (
          <p className="p-6 text-center text-[13px] text-[#666666]">Memuat kontak…</p>
        ) : error ? (
          <p className="p-6 text-center text-[13px] text-red-600">{error}</p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-[#666666]">Tidak ada kontak yang cocok.</p>
        ) : (
          rows.map(({ c, phone }) => {
            const isSel = selected.has(phone);
            return (
              <div
                key={c.id}
                onClick={() => toggle(c, phone)}
                className={`flex items-center gap-3 px-3 py-2 cursor-pointer select-none ${isSel ? "bg-[#ebf3ff]" : "hover:bg-[#f6f6f7]"}`}
              >
                <span className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 ${isSel ? "bg-[#0066ff] border-[#0066ff] text-white" : "border-[#d4d4d8] bg-white"}`}>
                  {isSel && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-[#1b1b20] truncate">{c.customerName || "Tanpa nama"}</p>
                  <p className="text-[12px] text-[#999999]">+{phone}</p>
                </div>
                <div className="flex gap-1 shrink-0 text-[11px]">
                  <span className="px-1.5 py-0.5 rounded-[6px] bg-[#f6f6f7] text-[#666666]">{c.leadStage}</span>
                  {c.handlingStatus === "MANUAL_TAKEOVER" && (
                    <span className="px-1.5 py-0.5 rounded-[6px] bg-amber-50 text-amber-700">Staff Takeover</span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function FileImport({ result, setResult }: { result: ParseResult | null; setResult: (r: ParseResult | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      let rows: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        rows = (await readSheet(file)) as unknown[][];
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        rows = parseCsvText(await file.text());
      } else {
        throw new Error("Format file harus .xlsx atau .csv (file .xls lama: simpan ulang sebagai .xlsx).");
      }
      setResult(parseRecipientRows(rows));
    } catch (e) {
      setError(errorMessage(e, "Gagal membaca file"));
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const csv = "nama,nomor_hp\nBudi Santoso,081234567890\nSiti Rahma,628987654321\n";
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "template_blast.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <label className="flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed border-[#e8e8eb] rounded-[12px] cursor-pointer hover:bg-[#f6f6f7] text-center">
        <FileSpreadsheet className="w-7 h-7 text-[#0066ff]" />
        <span className="text-[13px] font-medium text-[#1b1b20]">{busy ? "Membaca file…" : "Klik untuk memilih file .xlsx atau .csv"}</span>
        <span className="text-[12px] text-[#666666]">Kolom yang dikenali: nama, nomor / no_hp / whatsapp</span>
        <input type="file" accept=".xlsx,.csv,.txt" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      <button type="button" onClick={downloadTemplate} className="btn-outline !py-1.5 !px-3 !text-[12px]">
        <Download className="w-3.5 h-3.5" /> Unduh template
      </button>
      {error && <p className="text-[13px] text-red-600">{error}</p>}
      {result && (
        <div className="space-y-2">
          <p className="text-[13px] text-[#1b1b20]">
            <b className="text-emerald-700">{result.valid.length} nomor valid</b>
            {result.invalid.length > 0 && <span className="text-red-600"> · {result.invalid.length} tidak valid</span>}
            <button type="button" onClick={() => setResult(null)} className="ml-3 text-[12px] text-[#666666] hover:underline">
              Hapus import
            </button>
          </p>
          {result.invalid.length > 0 && (
            <div className="max-h-[160px] overflow-y-auto text-[12px] bg-red-50 border border-red-100 rounded-[10px] p-2 space-y-0.5">
              {result.invalid.slice(0, 100).map((r) => (
                <p key={r.row} className="text-red-700">
                  Baris {r.row}: “{r.raw || "-"}” — {r.reason}
                </p>
              ))}
            </div>
          )}
          <div className="max-h-[200px] overflow-y-auto text-[12px] border border-[#f0f0f3] rounded-[10px] divide-y divide-[#f0f0f3]">
            {result.valid.slice(0, 200).map((r) => (
              <div key={r.phone} className="flex justify-between px-3 py-1.5">
                <span className="text-[#1b1b20]">{r.name || "Tanpa nama"}</span>
                <span className="text-[#666666] tabular-nums">+{r.phone}</span>
              </div>
            ))}
            {result.valid.length > 200 && (
              <p className="px-3 py-1.5 text-[#999999]">…dan {result.valid.length - 200} lainnya</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ManualInput({ text, setText }: { text: string; setText: (s: string) => void }) {
  const parsed = parseManualInput(text);
  return (
    <div className="space-y-2">
      <label className={LABEL_CLASS}>Satu nomor per baris. Boleh dengan nama: “Budi, 081234567890”</label>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        placeholder={"Budi, 081234567890\n628987654321"}
        className={`${INPUT_CLASS} font-mono`}
      />
      <p className="text-[12px] text-[#666666]">
        {parsed.valid.length} valid
        {parsed.invalid.length > 0 && (
          <span className="text-red-600"> · tidak valid: {parsed.invalid.map((r) => `baris ${r.row}`).join(", ")}</span>
        )}
      </p>
    </div>
  );
}
